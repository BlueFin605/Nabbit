import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * SD1, SD2, SD12: a source scan of this feature folder's .ts and .html files (specs and test stand-ins left out,
 * so the scan does not match itself) for logging, phone storage, direct web requests, any mention of a token and
 * any call that writes a Nabbit list.
 */

const ROOT = __dirname;

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'testing' ? [] : listFiles(full);
    return /\.(ts|html)$/.test(e.name) && !e.name.endsWith('.spec.ts') ? [full] : [];
  });
}

const files = listFiles(ROOT).map((full) => ({ path: relative(ROOT, full).replace(/\\/g, '/'), raw: readFileSync(full, 'utf8') }));

/** The raw text, comments included: nothing here has a reason to mention any of these. */
const hits = (pattern: RegExp): string[] => files.filter((f) => pattern.test(f.raw)).map((f) => f.path);

describe('send feature source scan', () => {
  it('finds the files it is meant to scan', () => {
    expect(files.length).toBeGreaterThan(15);
    expect(files.map((f) => f.path)).toEqual(expect.arrayContaining(['send-runner.ts', 'send-session.ts', 'send-page.ts']));
  });

  it('logs nothing (NFR3.2)', () => {
    expect(hits(/\bconsole\b|\blogger\b|\banalytics\b|\blog\s*\(/i)).toEqual([]);
  });

  it('keeps nothing on the phone (NFR10.1)', () => {
    expect(hits(/localStorage|sessionStorage|indexedDB|document\s*\.\s*cookie|secureStorage|NATIVE_BRIDGE/i)).toEqual([]);
  });

  it('makes no web request of its own (NFR12.1)', () => {
    expect(hits(/\bfetch\s*\(|XMLHttpRequest|\bHttpClient\b|sendBeacon|WebSocket|https?:\/\/|nativeRequest\s*\(/)).toEqual([]);
  });

  it('never mentions a token (NFR3.1, D8)', () => {
    expect(hits(/\btokens?\b|\.\s*token\b|headers\s*\[/i)).toEqual([]);
  });

  it('has no call that writes a Nabbit list (D9, NFR9.4)', () => {
    expect(hits(/\b(replaceList|addItems|patchItem|deleteItem|deleteList|createList)\b/)).toEqual([]);
  });
});
