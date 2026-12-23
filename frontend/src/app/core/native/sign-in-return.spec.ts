import { handleAppLink, listenForAppLinks, parseAppLink, type ReturnRouter } from './sign-in-return';

const SCHEME = 'com.bluefin605.nabbit';

function fakeRouter(): ReturnRouter & { navigate: jest.Mock; navigateByUrl: jest.Mock } {
  return { navigate: jest.fn().mockResolvedValue(true), navigateByUrl: jest.fn().mockResolvedValue(true) };
}

describe('parseAppLink (FR1.2.a)', () => {
  it('reads the code and state of a sign-in return', () => {
    expect(parseAppLink(`${SCHEME}://callback?code=a&state=b`, SCHEME)).toEqual({
      kind: 'callback',
      code: 'a',
      state: 'b',
    });
  });

  it('keeps an encoded code exactly as decoded', () => {
    expect(parseAppLink(`${SCHEME}://callback?code=a%2Fb%3D&state=s%20t`, SCHEME)).toEqual({
      kind: 'callback',
      code: 'a/b=',
      state: 's t',
    });
  });

  it('reads the error pair of a failed sign-in', () => {
    expect(
      parseAppLink(`${SCHEME}://callback?error=access_denied&error_description=User%20cancelled`, SCHEME),
    ).toEqual({ kind: 'callback-error', error: 'access_denied', description: 'User cancelled' });
  });

  it('reads the sign-out return', () => {
    expect(parseAppLink(`${SCHEME}://signout`, SCHEME)).toEqual({ kind: 'signout' });
    expect(parseAppLink(`${SCHEME}://signout/`, SCHEME)).toEqual({ kind: 'signout' });
  });

  it.each([
    ['a missing code', `${SCHEME}://callback?state=b`],
    ['a missing state', `${SCHEME}://callback?code=a`],
    ['an empty code', `${SCHEME}://callback?code=&state=b`],
    ['no query at all', `${SCHEME}://callback`],
    ['an error with no name', `${SCHEME}://callback?error_description=x`],
    ['another scheme', `com.evil.app://callback?code=a&state=b`],
    ['a lookalike scheme', `${SCHEME}x://callback?code=a&state=b`],
    ['another host', `${SCHEME}://evil?code=a&state=b`],
    ['an extra path on callback', `${SCHEME}://callback/extra?code=a&state=b`],
    ['an extra path on signout', `${SCHEME}://signout/extra`],
    ['an https link', 'https://nabbit.example.com/callback?code=a&state=b'],
    ['not an address', 'nonsense'],
    ['an empty string', ''],
  ])('refuses %s', (_label, link) => {
    expect(parseAppLink(link, SCHEME)).toBeNull();
  });
});

describe('handleAppLink (FR1.2.b, FR1.2.c)', () => {
  it('hands the existing /callback route the code and state', async () => {
    const router = fakeRouter();
    const closeBrowser = jest.fn();
    expect(await handleAppLink(`${SCHEME}://callback?code=a&state=b`, { scheme: SCHEME, router, closeBrowser })).toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(['/callback'], {
      queryParams: { code: 'a', state: 'b' },
      replaceUrl: true,
    });
    expect(closeBrowser).toHaveBeenCalledTimes(1);
  });

  it('hands the callback route the error pair so it shows the existing refusal', async () => {
    const router = fakeRouter();
    await handleAppLink(`${SCHEME}://callback?error=access_denied&error_description=No`, { scheme: SCHEME, router });
    expect(router.navigate).toHaveBeenCalledWith(['/callback'], {
      queryParams: { error: 'access_denied', error_description: 'No' },
      replaceUrl: true,
    });
  });

  it('takes the user to /signin after the sign-out return', async () => {
    const router = fakeRouter();
    await handleAppLink(`${SCHEME}://signout`, { scheme: SCHEME, router });
    expect(router.navigate).toHaveBeenCalledWith(['/signin'], { replaceUrl: true });
  });

  it('does nothing for a stranger\'s link: no navigation, browser left alone', async () => {
    const router = fakeRouter();
    const closeBrowser = jest.fn();
    for (const link of ['com.evil.app://callback?code=a&state=b', `${SCHEME}://callback?code=a`, `${SCHEME}://other`]) {
      expect(await handleAppLink(link, { scheme: SCHEME, router, closeBrowser })).toBe(false);
    }
    expect(router.navigate).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(closeBrowser).not.toHaveBeenCalled();
  });

  it('still navigates when closing the browser fails', async () => {
    const router = fakeRouter();
    const closeBrowser = jest.fn().mockRejectedValue(new Error('no tab'));
    await handleAppLink(`${SCHEME}://signout`, { scheme: SCHEME, router, closeBrowser });
    expect(router.navigate).toHaveBeenCalled();
  });
});

describe('listenForAppLinks', () => {
  it('passes every opened link to the handler and returns a stop function', async () => {
    const router = fakeRouter();
    let deliver: (url: string) => void = () => undefined;
    const remove = jest.fn().mockResolvedValue(undefined);
    const stop = await listenForAppLinks(
      (cb) => {
        deliver = cb;
        return Promise.resolve({ remove });
      },
      { scheme: SCHEME, router },
    );
    deliver(`${SCHEME}://signout`);
    await Promise.resolve();
    expect(router.navigate).toHaveBeenCalledWith(['/signin'], { replaceUrl: true });
    await stop();
    expect(remove).toHaveBeenCalled();
  });
});
