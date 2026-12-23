import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * SD1, SD3, SD5, SD6, SD8: a source scan of this feature folder's .ts and .html files (specs and test fakes left
 * out, so the scan does not match itself) for credentials, search addresses, raw markup, storage, logging and
 * requests of its own.
 */

const ROOT = __dirname;

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'testing' ? [] : listFiles(full);
    return /\.(ts|html)$/.test(e.name) && !e.name.endsWith('.spec.ts') ? [full] : [];
  });
}

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const files = listFiles(ROOT).map((full) => {
  const raw = readFileSync(full, 'utf8');
  return { path: relative(ROOT, full).replace(/\\/g, '/'), raw, code: stripComments(raw) };
});

function hits(pattern: RegExp, field: 'raw' | 'code' = 'code'): string[] {
  return files.filter((f) => pattern.test(f[field])).map((f) => f.path);
}

describe('search-links source scan', () => {
  it('finds the files it is meant to scan', () => {
    expect(files.map((f) => f.path).sort()).toEqual([
      'list-read.ts',
      'search-link-row.ts',
      'search-links-page.ts',
      'search-links.ts',
      'shop-this-list-button.ts',
      'supermarket-picker.ts',
    ]);
  });

  it('touches no credential code: nothing from the supermarkets feature, the phone bridge or secure storage (NFR3.1)', () => {
    expect(hits(/from\s+['"][^'"]*(\/supermarkets\/|native-request|secure-storage|native-plugins|@capacitor|@capgo|@aparajita)/)).toEqual([]);
    expect(hits(/NATIVE_BRIDGE|secureStorage|SecureStorage|nativeRequest/)).toEqual([]);
  });

  it('writes no search address and takes only the link builder from the shared package (NFR3.3, NFR8.1)', () => {
    expect(hits(/https?:\/\//i, 'raw')).toEqual([]);
    expect(hits(/\/shop\/search|[?&]q=|newworld\.co|paknsave\.co/i, 'raw')).toEqual([]);
    expect(hits(/@nabbit\/supermarket-kit(?!\/src\/link['"])/)).toEqual([]);
  });

  it('binds no raw markup (NFR3.5)', () => {
    expect(hits(/innerHTML|outerHTML|insertAdjacentHTML|bypassSecurityTrust/i)).toEqual([]);
  });

  it('uses no storage, cookie or log line of its own (NFR3.6)', () => {
    expect(hits(/localStorage|sessionStorage|indexedDB|document\s*\.\s*cookie|\bconsole\b/)).toEqual([]);
  });

  it('makes no request of its own: no fetch, XHR, HTTP client, image or redirect (NFR3.8, NFR12.1)', () => {
    expect(hits(/\bfetch\b|XMLHttpRequest|\bHttpClient\b|sendBeacon|<img\b|window\s*\.\s*(open|location)/)).toEqual([]);
    const apiCalls = files.flatMap((f) => f.code.match(/(?<![/\w-])api\s*\.\s*\w+/g) ?? []);
    expect(apiCalls).toEqual(['api.getList']);
  });
});
