import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

interface Written {
  imageBaseUrl: string;
  nativeApp?: { siteOrigin: string };
}

describe('scripts/build-env.mjs', () => {
  const script = resolve(__dirname, '../../scripts/build-env.mjs');
  const deployVars = {
    NG_APP_API_BASE_URL: 'https://api.nabbit.example.com',
    NG_APP_COGNITO_REGION: 'ap-southeast-2',
    NG_APP_COGNITO_USER_POOL_ID: 'ap-southeast-2_abc',
    NG_APP_COGNITO_CLIENT_ID: 'client',
    NG_APP_COGNITO_DOMAIN: 'auth.nabbit.example.com',
    NG_APP_COGNITO_REDIRECT_URI: 'https://nabbit.example.com/callback',
  };
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'build-env-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Runs the script into a temp folder with only the given NG_APP_* variables, and reads both files back. */
  function run(vars: Record<string, string>): { web: Written; app: Written } {
    const env: NodeJS.ProcessEnv = { PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'], ...vars };
    execFileSync(process.execPath, [script, dir], { stdio: 'pipe', env });
    const read = (file: string): Written => {
      const text = readFileSync(join(dir, file), 'utf8');
      return JSON.parse(text.slice(text.indexOf('= {') + 2, text.lastIndexOf('}') + 1)) as Written;
    };
    return { web: read('environment.production.ts'), app: read('environment.app.ts') };
  }

  it('keeps /img on the web and points the app at <site origin>/img', () => {
    const { web, app } = run(deployVars);
    expect(web.imageBaseUrl).toBe('/img');
    expect(app.imageBaseUrl).toBe('https://nabbit.example.com/img');
    expect(app.nativeApp?.siteOrigin).toBe('https://nabbit.example.com');
  });

  it('uses an absolute NG_APP_IMAGE_BASE_URL as it is in both builds, without a trailing slash', () => {
    const { web, app } = run({ ...deployVars, NG_APP_IMAGE_BASE_URL: 'https://cdn.example.com/img/' });
    expect(web.imageBaseUrl).toBe('https://cdn.example.com/img');
    expect(app.imageBaseUrl).toBe('https://cdn.example.com/img');
  });

  it('puts the site origin in front of a relative NG_APP_IMAGE_BASE_URL for the app only', () => {
    const { web, app } = run({ ...deployVars, NG_APP_IMAGE_BASE_URL: '/images/' });
    expect(web.imageBaseUrl).toBe('/images');
    expect(app.imageBaseUrl).toBe('https://nabbit.example.com/images');
  });

  it('gives the placeholder app build an absolute image base too', () => {
    const { web, app } = run({});
    expect(web.imageBaseUrl).toBe('/img');
    expect(app.imageBaseUrl).toBe('https://nabbit.invalid/img');
  });
});
