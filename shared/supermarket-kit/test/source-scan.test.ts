/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

// Reads every file in src as raw text (never node:fs), removes comments, and looks for names the package must not use
// (BR1.1, BR1.6, BR6.2; NFR1.2, NFR3.2, NFR3.3, NFR6.1, NFR12.5). This file is outside src, so it may hold the names.
const sources = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const FORBIDDEN: { label: string; pattern: RegExp }[] = [
  { label: 'fetch', pattern: /\bfetch\b/ },
  { label: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
  { label: 'WebSocket', pattern: /\bWebSocket\b/ },
  { label: 'EventSource', pattern: /\bEventSource\b/ },
  { label: 'console', pattern: /\bconsole\b/ },
  { label: 'setTimeout', pattern: /\bsetTimeout\b/ },
  { label: 'setInterval', pattern: /\bsetInterval\b/ },
  { label: 'Buffer', pattern: /\bBuffer\b/ },
  { label: 'node:', pattern: /\bnode:/ },
  { label: 'capacitor', pattern: /capacitor/i },
  { label: 'android', pattern: /android/i },
];

/** Replace comments with spaces. Text inside a string or template literal is kept, so a name in a string is still caught. */
function stripComments(code: string): string {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
      out += ' ';
    } else if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      out += c;
      i++;
      while (i < code.length && code[i] !== quote) {
        if (code[i] === '\\') {
          out += code[i];
          i++;
        }
        out += code[i] ?? '';
        i++;
      }
      out += quote;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function findForbidden(code: string): string[] {
  const clean = stripComments(code);
  return FORBIDDEN.filter(({ pattern }) => pattern.test(clean)).map(({ label }) => label);
}

describe('source scan (S1, S7)', () => {
  it('finds the source files to scan', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(0);
  });

  it('finds no network, console, timer, node:, Buffer, Android or Capacitor name in src', () => {
    const found: Record<string, string[]> = {};
    for (const [path, code] of Object.entries(sources)) {
      const hits = findForbidden(code);
      if (hits.length > 0) found[path] = hits;
    }
    expect(found).toEqual({});
  });

  it('would catch each forbidden name when seeded in memory', () => {
    for (const { label } of FORBIDDEN) {
      const name = label === 'node:' ? "import 'node:fs';" : `const x = ${label};`;
      expect(findForbidden(name)).toContain(label);
    }
  });

  it('ignores a name in a comment, but still catches one inside a string', () => {
    expect(findForbidden('// fetch is not used\nconst a = 1;')).toEqual([]);
    expect(findForbidden('/* console.log and Buffer */ const a = 1;')).toEqual([]);
    expect(findForbidden("const a = 'fetch';")).toContain('fetch');
    expect(findForbidden("const url = 'https://example.test/'; // console")).toEqual([]);
  });
});
