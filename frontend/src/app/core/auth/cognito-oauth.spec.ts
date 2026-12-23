import { createHash, webcrypto } from 'node:crypto';
import { TextEncoder } from 'node:util';
import { buildAuthorizeUrl, handleOAuthCallback, pkceChallenge, redirectToLogin } from './cognito-oauth';

beforeAll(() => {
  // jsdom lacks WebCrypto and TextEncoder; use Node's.
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  if (!globalThis.TextEncoder) Object.assign(globalThis, { TextEncoder });
});

beforeEach(() => sessionStorage.clear());

describe('cognito-oauth (PKCE)', () => {
  it('builds an authorize URL with state and an S256 challenge matching the stored verifier', async () => {
    const url = new URL(await buildAuthorizeUrl());
    expect(url.pathname).toBe('/oauth2/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(sessionStorage.getItem('oauth_state'));
    const verifier = sessionStorage.getItem('oauth_code_verifier') as string;
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    const expected = createHash('sha256').update(verifier).digest('base64url');
    expect(url.searchParams.get('code_challenge')).toBe(expected);
  });

  it('computes the RFC 7636 example challenge', async () => {
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('rejects a callback whose state does not match', async () => {
    sessionStorage.setItem('oauth_state', 'good');
    sessionStorage.setItem('oauth_code_verifier', 'v');
    await expect(handleOAuthCallback('code', 'bad')).rejects.toMatchObject({ code: 'state_mismatch' });
  });

  it('rejects a callback when the stored proof is missing (FR1.2.b)', async () => {
    sessionStorage.setItem('oauth_state', 'good');
    await expect(handleOAuthCallback('code', 'good')).rejects.toMatchObject({ code: 'state_mismatch' });
  });

  it('hands the address to the open function instead of the window (FR1.2.a)', async () => {
    const open = jest.fn();
    await redirectToLogin(open);
    expect(open).toHaveBeenCalledTimes(1);
    expect(new URL((open.mock.calls as string[][])[0][0]).pathname).toBe('/oauth2/authorize');
  });
});
