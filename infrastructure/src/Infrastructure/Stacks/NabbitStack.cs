using Amazon.CDK;
using Amazon.CDK.AwsApigatewayv2Authorizers;
using Amazon.CDK.AwsApigatewayv2Integrations;
using Amazon.CDK.AWS.CertificateManager;
using Amazon.CDK.AWS.CloudFront;
using Amazon.CDK.AWS.CloudFront.Origins;
using Amazon.CDK.AWS.Cognito;
using Amazon.CDK.AWS.DynamoDB;
using Amazon.CDK.AWS.IAM;
using Amazon.CDK.AWS.Lambda;
using Amazon.CDK.AWS.Logs;
using Distribution = Amazon.CDK.AWS.CloudFront.Distribution;
using Amazon.CDK.AWS.Route53;
using Amazon.CDK.AWS.Route53.Targets;
using Amazon.CDK.AWS.S3;
using Constructs;
using Apigw = Amazon.CDK.AWS.Apigatewayv2;

namespace Infrastructure.Stacks
{
    /// <summary>The whole Nabbit backend and hosting in one stack. See infrastructure/SYSDOC.md.</summary>
    public class NabbitStack : Stack
    {
        public Table DataTable { get; }
        public IUserPool UserPool { get; }
        public UserPoolClient UserPoolClient { get; }
        public Bucket ImageBucket { get; }
        public Bucket SpaBucket { get; }
        public Distribution Distribution { get; }
        public Apigw.HttpApi Api { get; }
        public Amazon.CDK.AWS.Lambda.Function ApiFunction { get; }
        public Amazon.CDK.AWS.Lambda.Function ImportFunction { get; }

        /// <summary>Reserved concurrency applied to the import function.</summary>
        public int ImportReservedConcurrency { get; }

        public NabbitStack(Construct scope, string id, IStackProps props, NabbitConfig config, ICertificate globalCert) : base(scope, id, props)
        {
            ImportReservedConcurrency = config.ImportReservedConcurrency;
            var origin = $"https://{config.Domain}";
            var zone = config.ResolveZone(this, "Zone");

            // ---- Data ----
            DataTable = new Table(this, "DataTable", new TableProps
            {
                TableName = config.Name("data"),
                PartitionKey = new Amazon.CDK.AWS.DynamoDB.Attribute { Name = "pk", Type = AttributeType.STRING },
                SortKey = new Amazon.CDK.AWS.DynamoDB.Attribute { Name = "sk", Type = AttributeType.STRING },
                BillingMode = BillingMode.PAY_PER_REQUEST,
                TimeToLiveAttribute = "ttl",
                PointInTimeRecoverySpecification = new PointInTimeRecoverySpecification { PointInTimeRecoveryEnabled = true },
                RemovalPolicy = RemovalPolicy.RETAIN,
            });

            // ---- Auth ----
            // External identity (context identityUserPoolId + identityDomain): import a shared pool instead of creating one.
            // The pool, prefix domain and Google IdP then live outside this stack; the client lists Google by name only.
            UserPoolIdentityProviderGoogle googleIdp = null;
            if (config.ExternalIdentity is { } ext)
            {
                UserPool = Amazon.CDK.AWS.Cognito.UserPool.FromUserPoolId(this, "UserPool", ext.PoolId);
            }
            else
            {
                var ownPool = new UserPool(this, "UserPool", new UserPoolProps
                {
                    UserPoolName = config.Name("users"),
                    SelfSignUpEnabled = true,
                    SignInAliases = new SignInAliases { Email = true },
                    AutoVerify = new AutoVerifiedAttrs { Email = true },
                    UserVerification = new UserVerificationConfig { EmailStyle = VerificationEmailStyle.CODE },
                    AccountRecovery = AccountRecovery.EMAIL_ONLY,
                    PasswordPolicy = new PasswordPolicy
                    {
                        MinLength = 12,
                        RequireLowercase = true,
                        RequireUppercase = true,
                        RequireDigits = true,
                        RequireSymbols = false,
                    },
                    RemovalPolicy = RemovalPolicy.RETAIN,
                });
                UserPool = ownPool;

                // Google IdP: real credentials live in SSM SecureString (path from config googleOauthSecretName).
                // CDK creates the IdP with placeholders; deploy-infra.ps1 injects the live values post-deploy
                // via update-identity-provider, so the secret never enters the template and can rotate freely.
                googleIdp = new UserPoolIdentityProviderGoogle(this, "GoogleProvider", new UserPoolIdentityProviderGoogleProps
                {
                    UserPool = ownPool,
                    ClientId = "PLACEHOLDER_SYNCED_POST_DEPLOY",
                    ClientSecretValue = SecretValue.UnsafePlainText("PLACEHOLDER_SYNCED_POST_DEPLOY"),
                    Scopes = new[] { "openid", "email", "profile" },
                    AttributeMapping = new AttributeMapping
                    {
                        Email = ProviderAttribute.GOOGLE_EMAIL,
                        GivenName = ProviderAttribute.GOOGLE_GIVEN_NAME,
                        FamilyName = ProviderAttribute.GOOGLE_FAMILY_NAME,
                    },
                });
            }

            UserPoolClient = UserPool.AddClient("WebClient", new UserPoolClientOptions
            {
                UserPoolClientName = config.Name("web"),
                GenerateSecret = false,
                PreventUserExistenceErrors = true,
                OAuth = new OAuthSettings
                {
                    Flows = new OAuthFlows { AuthorizationCodeGrant = true },
                    Scopes = new[] { OAuthScope.OPENID, OAuthScope.EMAIL, OAuthScope.PROFILE },
                    CallbackUrls = new[] { $"{origin}/", $"{origin}/auth/callback", $"{origin}/callback", $"{config.AppScheme}://callback" },
                    LogoutUrls = new[] { $"{origin}/", $"{config.AppScheme}://signout" },
                },
                SupportedIdentityProviders = new[] { UserPoolClientIdentityProvider.COGNITO, UserPoolClientIdentityProvider.Custom("Google") },
            });
            if (googleIdp != null) UserPoolClient.Node.AddDependency(googleIdp);

            // ---- Storage ----
            // Browser uploads directly via presigned POST from the SPA origin; reads go through CloudFront, so POST only.
            ImageBucket = PrivateBucket("ImageBucket", config.Name("images"), new[]
            {
                new CorsRule
                {
                    AllowedOrigins = new[] { origin, NabbitConfig.AppWebViewOrigin },
                    AllowedMethods = new[] { HttpMethods.POST },
                    AllowedHeaders = new[] { "*" },
                    MaxAge = 3000,
                },
            });
            SpaBucket = PrivateBucket("SpaBucket", config.Name("spa"));

            // ---- API ----
            var apiLogs = new LogGroup(this, "ApiLogs", new LogGroupProps
            {
                LogGroupName = $"/aws/lambda/{config.Name("api")}",
                Retention = RetentionDays.ONE_MONTH,
                RemovalPolicy = RemovalPolicy.DESTROY,
            });

            ApiFunction = new Amazon.CDK.AWS.Lambda.Function(this, "ApiFunction", new Amazon.CDK.AWS.Lambda.FunctionProps
            {
                FunctionName = config.Name("api"),
                Runtime = Runtime.NODEJS_24_X,
                Architecture = Architecture.ARM_64,
                Handler = "index.handler",
                Code = Code.FromAsset(config.ApiCodePath),
                MemorySize = 512,
                Timeout = Duration.Seconds(29),
                LogGroup = apiLogs,
                Environment = new System.Collections.Generic.Dictionary<string, string>
                {
                    { "TABLE_NAME", DataTable.TableName },
                    { "IMAGE_BUCKET", ImageBucket.BucketName },
                    { "IMAGE_BASE_URL", $"{origin}/img" },
                    { "USER_POOL_ID", UserPool.UserPoolId },
                    { "USER_POOL_CLIENT_ID", UserPoolClient.UserPoolClientId },
                    { "ALLOWED_ORIGIN", origin },
                },
            });
            DataTable.GrantReadWriteData(ApiFunction);

            // Dedicated import Lambda: fetches arbitrary URLs, so it gets its own reserved-concurrency cap
            // (a flood cannot exhaust the account) and only the table (no image bucket, no user pool).
            var importLogs = new LogGroup(this, "ImportLogs", new LogGroupProps
            {
                LogGroupName = $"/aws/lambda/{config.Name("import")}",
                Retention = RetentionDays.ONE_MONTH,
                RemovalPolicy = RemovalPolicy.DESTROY,
            });
            ImportFunction = new Amazon.CDK.AWS.Lambda.Function(this, "ImportFunction", new Amazon.CDK.AWS.Lambda.FunctionProps
            {
                FunctionName = config.Name("import"),
                Runtime = Runtime.NODEJS_24_X,
                Architecture = Architecture.ARM_64,
                Handler = "index.handler",
                Code = Code.FromAsset(config.ImportCodePath),
                MemorySize = 512,
                Timeout = Duration.Seconds(29),
                ReservedConcurrentExecutions = config.ImportReservedConcurrency > 0 ? config.ImportReservedConcurrency : (double?)null,
                LogGroup = importLogs,
                Environment = new System.Collections.Generic.Dictionary<string, string>
                {
                    { "TABLE_NAME", DataTable.TableName },
                    { "IMAGE_BUCKET", ImageBucket.BucketName },
                    { "IMPORT_CONTACT_URL", $"https://{config.Domain}" },
                },
            });
            // The import Lambda bumps the per-user rate counter (UpdateItem) and resolves the owner alias item (GetItem); nothing else.
            ImportFunction.AddToRolePolicy(new PolicyStatement(new PolicyStatementProps
            {
                Effect = Effect.ALLOW,
                Actions = new[] { "dynamodb:UpdateItem", "dynamodb:GetItem" },
                Resources = new[] { DataTable.TableArn },
            }));
            // Optional LLM fallback parser. Bedrock Converse is authorised by bedrock:InvokeModel (there is no separate
            // Converse action), scoped to the configured model only. The API Lambda gets nothing Bedrock-related.
            if (!string.IsNullOrWhiteSpace(config.LlmModelId))
            {
                var modelId = config.LlmModelId.Trim();
                ImportFunction.AddEnvironment("LLM_MODEL_ID", modelId);
                if (config.LlmGlobalDailyLimit is int globalLimit)
                    ImportFunction.AddEnvironment("LLM_GLOBAL_DAILY_LIMIT", globalLimit.ToString(System.Globalization.CultureInfo.InvariantCulture));
                ImportFunction.AddToRolePolicy(new PolicyStatement(new PolicyStatementProps
                {
                    Effect = Effect.ALLOW,
                    Actions = new[] { "bedrock:InvokeModel" },
                    Resources = BedrockModelArns(modelId, config.Region, Account),
                }));
            }
            // Optional YouTube Data API fallback (title + description when the watch page is walled). The key lives in an SSM
            // SecureString whose NAME is config youtubeApiKeyParam; the Lambda may read that one parameter only.
            if (!string.IsNullOrWhiteSpace(config.YoutubeApiKeyParam))
            {
                var param = config.YoutubeApiKeyParam.Trim();
                ImportFunction.AddEnvironment("YOUTUBE_API_KEY_PARAM", param);
                ImportFunction.AddToRolePolicy(new PolicyStatement(new PolicyStatementProps
                {
                    Effect = Effect.ALLOW,
                    Actions = new[] { "ssm:GetParameter" },
                    Resources = new[] { $"arn:aws:ssm:{config.Region}:{Account}:parameter/{param.TrimStart('/')}" },
                }));
            }
            // Presigned POST uploads only need s3:PutObject; the API never reads or deletes image objects itself.
            ImageBucket.GrantPut(ApiFunction);
            // The import Lambda stores images fetched for POST /recipes/images/import: PutObject only, no read/delete/list.
            ImageBucket.GrantPut(ImportFunction);

            var authorizer = new HttpUserPoolAuthorizer("JwtAuthorizer", UserPool, new HttpUserPoolAuthorizerProps
            {
                UserPoolClients = new[] { UserPoolClient },
                IdentitySource = new[] { "$request.header.Authorization" },
            });

            var apiCert = new Certificate(this, "ApiCert", new CertificateProps
            {
                DomainName = config.ApiDomain,
                Validation = CertificateValidation.FromDns(zone),
            });
            var apiDomain = new Apigw.DomainName(this, "ApiDomain", new Apigw.DomainNameProps
            {
                DomainName = config.ApiDomain,
                Certificate = apiCert,
            });

            Api = new Apigw.HttpApi(this, "HttpApi", new Apigw.HttpApiProps
            {
                ApiName = config.Name("api"),
                // Deliberately NO DefaultIntegration/DefaultAuthorizer: a $default route with an authorizer also matches
                // OPTIONS, so the browser's unauthenticated preflight would get 401 with no CORS headers. With only explicit
                // non-OPTIONS routes, API Gateway answers preflight itself from CorsPreflight below.
                DefaultDomainMapping = new Apigw.DomainMappingOptions { DomainName = apiDomain },
                CorsPreflight = new Apigw.CorsPreflightOptions
                {
                    AllowOrigins = new[] { origin, NabbitConfig.AppWebViewOrigin },
                    AllowCredentials = true,
                    AllowHeaders = new[] { "Authorization", "Content-Type" },
                    AllowMethods = new[]
                    {
                        Apigw.CorsHttpMethod.GET, Apigw.CorsHttpMethod.POST, Apigw.CorsHttpMethod.PUT,
                        Apigw.CorsHttpMethod.PATCH, Apigw.CorsHttpMethod.DELETE, Apigw.CorsHttpMethod.OPTIONS,
                    },
                    MaxAge = Duration.Hours(1),
                },
            });
            // API-wide throttle (all routes, imports included): 20 requests a second steady, burst 40. The HttpApi construct has
            // no throttle option, so set the default stage's route settings through its underlying resource and keep the stage
            // itself (it and the domain mapping are not replaced).
            var defaultStage = (Apigw.CfnStage)Api.DefaultStage!.Node.DefaultChild!;
            defaultStage.DefaultRouteSettings = new Apigw.CfnStage.RouteSettingsProperty
            {
                ThrottlingRateLimit = 20,
                ThrottlingBurstLimit = 40,
            };

            // Explicit proxy route (no OPTIONS) so every routed method carries the authorizer and OPTIONS falls through to CorsPreflight.
            Api.AddRoutes(new Apigw.AddRoutesOptions
            {
                Path = "/{proxy+}",
                Methods = new[] { Apigw.HttpMethod.GET, Apigw.HttpMethod.POST, Apigw.HttpMethod.PUT, Apigw.HttpMethod.PATCH, Apigw.HttpMethod.DELETE },
                Integration = new HttpLambdaIntegration("ProxyIntegration", ApiFunction),
                Authorizer = authorizer,
            });

            // The more specific route wins over /{proxy+}, sending imports to their own capped Lambda.
            Api.AddRoutes(new Apigw.AddRoutesOptions
            {
                Path = "/recipes/import",
                Methods = new[] { Apigw.HttpMethod.POST },
                Integration = new HttpLambdaIntegration("ImportIntegration", ImportFunction),
                Authorizer = authorizer,
            });
            Api.AddRoutes(new Apigw.AddRoutesOptions
            {
                Path = "/recipes/images/import",
                Methods = new[] { Apigw.HttpMethod.POST },
                Integration = new HttpLambdaIntegration("ImageImportIntegration", ImportFunction),
                Authorizer = authorizer,
            });

            // ---- Hosting (SPA + images through CloudFront) ----
            var stripImgPrefix = new Amazon.CDK.AWS.CloudFront.Function(this, "StripImgPrefix", new Amazon.CDK.AWS.CloudFront.FunctionProps
            {
                FunctionName = config.Name("strip-img"),
                Runtime = FunctionRuntime.JS_2_0,
                Code = FunctionCode.FromInline(
                    "function handler(event) { var r = event.request; r.uri = r.uri.replace(/^\\/img/, ''); return r; }"),
            });

            Distribution = new Distribution(this, "Distribution", new DistributionProps
            {
                Comment = config.Name("web"),
                DomainNames = new[] { config.Domain },
                Certificate = globalCert,
                DefaultRootObject = "index.html",
                MinimumProtocolVersion = SecurityPolicyProtocol.TLS_V1_2_2021,
                DefaultBehavior = new BehaviorOptions
                {
                    Origin = S3BucketOrigin.WithOriginAccessControl(SpaBucket),
                    ViewerProtocolPolicy = ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
                    CachePolicy = CachePolicy.CACHING_OPTIMIZED,
                },
                AdditionalBehaviors = new System.Collections.Generic.Dictionary<string, IBehaviorOptions>
                {
                    {
                        "img/*", new BehaviorOptions
                        {
                            Origin = S3BucketOrigin.WithOriginAccessControl(ImageBucket),
                            ViewerProtocolPolicy = ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
                            CachePolicy = CachePolicy.CACHING_OPTIMIZED,
                            AllowedMethods = AllowedMethods.ALLOW_GET_HEAD,
                            FunctionAssociations = new[]
                            {
                                new FunctionAssociation { Function = stripImgPrefix, EventType = FunctionEventType.VIEWER_REQUEST },
                            },
                        }
                    },
                },
                // SPA fallback: unknown paths return index.html so client-side routing works.
                ErrorResponses = new[]
                {
                    new ErrorResponse { HttpStatus = 403, ResponseHttpStatus = 200, ResponsePagePath = "/index.html", Ttl = Duration.Seconds(0) },
                    new ErrorResponse { HttpStatus = 404, ResponseHttpStatus = 200, ResponsePagePath = "/index.html", Ttl = Duration.Seconds(0) },
                },
            });

            // ---- DNS + Cognito Hosted UI prefix domain ----
            new ARecord(this, "SpaAlias", new ARecordProps
            {
                Zone = zone,
                RecordName = config.Domain + ".",
                Target = RecordTarget.FromAlias(new CloudFrontTarget(Distribution)),
            });
            if (config.ExternalIdentity == null)
            {
                UserPool.AddDomain("AuthDomain", new UserPoolDomainOptions
                {
                    CognitoDomain = new CognitoDomainOptions { DomainPrefix = config.AuthDomainPrefix },
                });
            }

            new ARecord(this, "ApiAlias", new ARecordProps
            {
                Zone = zone,
                RecordName = config.ApiDomain + ".",
                Target = RecordTarget.FromAlias(new ApiGatewayv2DomainProperties(apiDomain.RegionalDomainName, apiDomain.RegionalHostedZoneId)),
            });

            // ---- Outputs ----
            Out("TableName", DataTable.TableName);
            Out("UserPoolId", UserPool.UserPoolId);
            Out("UserPoolClientId", UserPoolClient.UserPoolClientId);
            Out("ImageBucketName", ImageBucket.BucketName);
            Out("SpaBucketName", SpaBucket.BucketName);
            Out("DistributionId", Distribution.DistributionId);
            Out("AuthDomain", config.ExternalIdentity?.Domain ?? config.AuthDomain);
            Out("ApiUrl", $"https://{config.ApiDomain}");
            Out("ImportReservedConcurrency", config.ImportReservedConcurrency.ToString());
        }

        private Bucket PrivateBucket(string id, string name, ICorsRule[] cors = null) => new Bucket(this, id, new BucketProps
        {
            BucketName = name,
            BlockPublicAccess = BlockPublicAccess.BLOCK_ALL,
            Encryption = BucketEncryption.S3_MANAGED,
            EnforceSSL = true,
            Cors = cors,
            RemovalPolicy = RemovalPolicy.RETAIN,
        });

        private static readonly string[] ProfilePrefixes = { "us-gov", "global", "apac", "us", "eu", "au", "jp", "ca" };

        /// <summary>
        /// IAM resources for a Bedrock model id. A plain id gets the foundation-model ARN. A cross-region inference-profile id
        /// (prefix such as "us.") needs the account's inference-profile ARN plus the underlying foundation-model ARN in whichever
        /// region the profile routes to (region segment wildcarded; the model id stays pinned).
        /// </summary>
        internal static string[] BedrockModelArns(string modelId, string region, string account)
        {
            var dot = modelId.IndexOf('.');
            if (dot > 0 && System.Array.IndexOf(ProfilePrefixes, modelId[..dot]) >= 0)
            {
                return new[]
                {
                    $"arn:aws:bedrock:{region}:{account}:inference-profile/{modelId}",
                    $"arn:aws:bedrock:*::foundation-model/{modelId[(dot + 1)..]}",
                };
            }
            return new[] { $"arn:aws:bedrock:{region}::foundation-model/{modelId}" };
        }

        private void Out(string id, string value) => new CfnOutput(this, id, new CfnOutputProps { Value = value });
    }
}
