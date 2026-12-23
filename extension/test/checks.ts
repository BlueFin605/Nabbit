// The two allow-list checks that keep the extension skeleton doing nothing. Each returns the problems it
// found; an empty list means the file is acceptable. Anything not named here is a problem.

const MANIFEST_KEYS = ['manifest_version', 'name', 'version', 'description', 'action'];
const POPUP = 'popup.html';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

/** One to four dot-separated whole numbers, each up to 65535, with no leading zero and not all zero. */
function isVersion(value: unknown): boolean {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,3}$/.test(value)) return false;
  const parts = value.split('.').map(Number);
  return parts.every((part) => part <= 65535) && parts.some((part) => part > 0);
}

function actionProblems(action: unknown, fileExists: (path: string) => boolean): string[] {
  if (!isObject(action)) return ['action must be an object'];
  const problems = Object.keys(action)
    .filter((key) => key !== 'default_popup')
    .map((key) => `action entry "${key}" is not allowed`);
  if (action.default_popup !== POPUP) problems.push(`action.default_popup must be "${POPUP}"`);
  else if (!fileExists(POPUP)) problems.push(`action.default_popup names a file that does not exist: ${POPUP}`);
  return problems;
}

export function manifestProblems(text: string, fileExists: (path: string) => boolean): string[] {
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    return ['the manifest is not valid JSON'];
  }
  if (!isObject(manifest)) return ['the manifest is not a JSON object'];

  const problems = Object.keys(manifest)
    .filter((key) => !MANIFEST_KEYS.includes(key))
    .map((key) => `manifest entry "${key}" is not allowed`);
  if (manifest.manifest_version !== 3) problems.push('manifest_version must be the number 3');
  if (!isText(manifest.name)) problems.push('name must be non-empty text');
  if (!isText(manifest.description)) problems.push('description must be non-empty text');
  if (!isVersion(manifest.version)) problems.push('version must be one to four whole numbers, not all zero');
  return [...problems, ...actionProblems(manifest.action, fileExists)];
}

/** The only tags a page may hold, each with the attributes it may carry. */
const PAGE_TAGS: Readonly<Record<string, readonly string[]>> = {
  html: ['lang'],
  head: [],
  meta: ['charset', 'name', 'content'],
  title: [],
  body: [],
  h1: [],
  p: [],
};

const DOCTYPE = /<!doctype html>/iy;
/** A whole tag whose attributes, if any, are all quoted. */
const TAG = /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+=(?:"[^"<>]*"|'[^'<>]*'))*)\s*>/y;
const ATTRIBUTE = /([a-z-]+)=(?:"([^"]*)"|'([^']*)')/g;

/** A meta tag declares the character set or the viewport, and nothing else. */
function isAllowedMeta(attributes: Map<string, string>): boolean {
  if (attributes.size === 1) return attributes.has('charset');
  return attributes.size === 2 && attributes.get('name') === 'viewport' && attributes.has('content');
}

function tagProblems([tag, slash, name, rest]: RegExpExecArray): string[] {
  const allowed = Object.hasOwn(PAGE_TAGS, name) ? PAGE_TAGS[name] : undefined;
  if (!allowed) return [`tag is not allowed: ${tag}`];
  if (slash) return rest === '' && name !== 'meta' ? [] : [`closing tag is not allowed: ${tag}`];

  const problems: string[] = [];
  const attributes = new Map<string, string>();
  for (const [, key, double, single] of rest.matchAll(ATTRIBUTE)) {
    if (!allowed.includes(key)) problems.push(`attribute "${key}" is not allowed on <${name}>`);
    if (attributes.has(key)) problems.push(`attribute "${key}" is repeated on <${name}>`);
    attributes.set(key, double ?? single);
  }
  if (name === 'meta' && !isAllowedMeta(attributes)) problems.push(`this <meta> is not allowed: ${tag}`);
  return problems;
}

export function pageProblems(html: string): string[] {
  const problems: string[] = [];
  for (let at = html.indexOf('<'); at !== -1; at = html.indexOf('<', at + 1)) {
    DOCTYPE.lastIndex = at;
    if (DOCTYPE.test(html)) continue;
    TAG.lastIndex = at;
    const tag = TAG.exec(html);
    if (tag) problems.push(...tagProblems(tag));
    else problems.push(`not an allowed tag: ${html.slice(at, at + 30)}`);
  }
  return problems;
}
