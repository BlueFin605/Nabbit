import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * SD11: a source scan of this feature folder (every .ts and .html file, specs included) for the mistakes that would
 * put a password, token, connectionId or email somewhere it must not go. Plain file reading, no build tooling.
 * This file is left out of its own scan because its patterns necessarily spell the words it looks for.
 * Blind spots (a value passed through a variable) are covered by the per-rule tests of the service (SD17).
 */

const ROOT = __dirname;
const SELF = 'source-scan.spec.ts';

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return listFiles(full);
    return /\.(ts|html)$/.test(e.name) && e.name !== SELF ? [full] : [];
  });
}

interface Source {
  path: string;
  isSpec: boolean;
  /** The raw text. */
  raw: string;
  /** The text with comments removed. */
  code: string;
}

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const files: Source[] = listFiles(ROOT).map((full) => {
  const raw = readFileSync(full, 'utf8');
  const path = relative(ROOT, full).replace(/\\/g, '/');
  return { path, isSpec: /\.spec\.ts$/.test(path) || path.startsWith('testing/'), raw, code: stripComments(raw) };
});

const nonSpec = files.filter((f) => !f.isSpec);

function hits(list: Source[], pattern: RegExp, field: 'raw' | 'code' = 'code'): string[] {
  return list.filter((f) => pattern.test(f[field])).map((f) => f.path);
}

describe('feature folder source scan (SD11)', () => {
  it('finds the files it is meant to scan', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files.some((f) => f.path === 'connection-service.ts')).toBe(true);
    expect(files.some((f) => f.path === 'connection-service.write.spec.ts')).toBe(true);
  });

  it('(a) logs nothing: no console, logger or analytics anywhere', () => {
    expect(hits(files, /\bconsole\b|\blogger\b|\banalytics\b|\blog\s*\(/i)).toEqual([]);
  });

  it('(b) uses no browser storage, cookie or IndexedDB, however it is reached', () => {
    expect(hits(files, /localStorage|sessionStorage|document\s*\.\s*cookie|indexedDB/i)).toEqual([]);
    expect(hits(files, /\bwindow\s*\[/)).toEqual([]);
    expect(hits(files, /\[\s*['"`](local|session)Storage/)).toEqual([]);
  });

  it('(c) has no real address and no supermarket host name, in sources or in specs (NFR12.1)', () => {
    expect(hits(files, /https?:\/\//i, 'raw')).toEqual([]);
    expect(hits(files, /newworld\.co|paknsave\.co|foodstuffs/i, 'raw')).toEqual([]);
  });

  it('(d) HttpClient is not used; ApiClient is used only by the service for the one clear call', () => {
    expect(hits(files, /\bHttpClient\b/)).toEqual([]);
    const usesApiClient = nonSpec.filter((f) => /\bApiClient\b/.test(f.code)).map((f) => f.path);
    expect(usesApiClient).toEqual(['connection-service.ts']);
    const service = files.find((f) => f.path === 'connection-service.ts')!;
    const calls = service.code.match(/this\.history\.\w+/g) ?? [];
    expect(calls).toEqual(['this.history.clearChoices']);
  });

  it('(e) puts nothing in the router state: no query parameters, fragment, navigation state or window history', () => {
    expect(hits(nonSpec, /queryParams|\bfragment\s*:|window\s*\.\s*history|history\s*\.\s*(push|replace)State|\bstate\s*:\s*\{/)).toEqual([]);
  });

  it('(f) never turns an error, request, reply or the connection into text', () => {
    expect(hits(nonSpec, /\bString\s*\(/)).toEqual([]);
    expect(nonSpec.filter((f) => /JSON\s*\.\s*stringify/.test(f.code)).map((f) => f.path)).toEqual(['connection-state.ts']);
    expect(hits(nonSpec, /\b(err|error|e|ex|exception)\s*\.\s*(message|stack|toString)\b/)).toEqual([]);
    expect(hits(nonSpec, /\$\{\s*(err|error|e|ex|exception|request|reply|response|connection)\b/)).toEqual([]);
    expect(hits(nonSpec, /catch\s*\(\s*\w+/)).toEqual([]);
  });

  it('(g) interpolates no password, token, connectionId or email into a template or innerHTML', () => {
    expect(hits(nonSpec, /\{\{[^}]*\b(password|token|connectionId|email)\b[^}]*\}\}/i)).toEqual([]);
    expect(hits(nonSpec, /innerHTML|bypassSecurityTrust/)).toEqual([]);
  });

  it('(h) the shared package, the storage and the token are used only by the service', () => {
    expect(hits(files, /@nabbit\/supermarket-kit/, 'raw')).toEqual([]);
    expect(hits(files, /\bimport\s*\(\s*['"`][^'"`]*supermarket-kit/)).toEqual([]);
    const allowedStorage = new Set(['connection-service.ts']);
    const storageUsers = nonSpec.filter((f) => /NATIVE_BRIDGE|secureStorage|\bSecureStorage\b/.test(f.code)).map((f) => f.path);
    expect(storageUsers.filter((p) => !allowedStorage.has(p))).toEqual([]);
    const portUsers = nonSpec.filter((f) => /\bSUPERMARKET_ACCESS\b/.test(f.code)).map((f) => f.path);
    expect(portUsers.sort()).toEqual(['connection-service.ts', 'supermarket-port.ts']);
    const tokenUsers = nonSpec.filter((f) => /\.\s*token\b/.test(f.code)).map((f) => f.path);
    expect(tokenUsers.filter((p) => p !== 'connection-service.ts' && p !== 'connection-state.ts')).toEqual([]);
  });

  it('keeps fake secrets obviously fake and out of any stored-looking real format', () => {
    expect(hits(files, /eyJ[A-Za-z0-9_-]{10,}/, 'raw')).toEqual([]);
  });
});
