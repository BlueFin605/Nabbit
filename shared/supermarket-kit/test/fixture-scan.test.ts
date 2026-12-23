/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { PLACEHOLDER, scanForSecrets } from './support/secret-scan';
import knownProductIds from './fixtures/known-product-ids.json';

const fixtures = import.meta.glob('./fixtures/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('fixture scan (BR6.1, NFR3.6)', () => {
  it('holds no token-like text in any recorded reply', () => {
    const dirty: Record<string, string[]> = {};
    for (const [path, text] of Object.entries(fixtures)) {
      if (path.endsWith('known-product-ids.json')) continue;
      const found = scanForSecrets(text, knownProductIds);
      if (found.length > 0) dirty[path] = found;
    }
    expect(dirty).toEqual({});
  });

  it('keeps the known product id list as a list of strings', () => {
    expect(Array.isArray(knownProductIds)).toBe(true);
    for (const id of knownProductIds) expect(typeof id).toBe('string');
  });

  it('fails on a seeded three-part token (in-memory only)', () => {
    const seeded = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NSJ9', 'c2lnbmF0dXJlMTIz'].join('.');
    expect(scanForSecrets(`{"body":"${seeded}"}`, [])).toContain('sign-in token (three-part)');
  });

  it('fails on a seeded Bearer value, credential headers and an email address', () => {
    expect(scanForSecrets('{"x":"Bearer abc123def"}', [])).toContain('Bearer value');
    expect(scanForSecrets('{"headers":{"Authorization":"abc"}}', [])).toContain('credential header value');
    expect(scanForSecrets('{"headers":{"Set-Cookie":"sid=1"}}', [])).toContain('credential header value');
    expect(scanForSecrets('{"headers":{"cookie":"sid=1"}}', [])).toContain('credential header value');
    expect(scanForSecrets('{"user":"someone@example.com"}', [])).toContain('email address');
  });

  it('accepts the fixed placeholder where a secret was scrubbed', () => {
    const scrubbed = `{"headers":{"Authorization":"${PLACEHOLDER}"},"x":"Bearer ${PLACEHOLDER}"}`;
    expect(scanForSecrets(scrubbed, [])).toEqual([]);
  });

  it('fails on an unbroken run of 32 or more letters and digits unless it is a known product id', () => {
    const run = 'a1B2c3D4e5F6a1B2c3D4e5F6a1B2c3D4e5F6';
    expect(scanForSecrets(`{"id":"${run}"}`, [])).toContain('unlisted long identifier');
    expect(scanForSecrets(`{"id":"${run}"}`, [run])).toEqual([]);
    expect(scanForSecrets('{"id":"short-id-123"}', [])).toEqual([]);
  });

  it('reports labels only, never the secret text', () => {
    const found = scanForSecrets('{"x":"Bearer topsecretvalue"}', []);
    expect(JSON.stringify(found)).not.toContain('topsecretvalue');
  });
});
