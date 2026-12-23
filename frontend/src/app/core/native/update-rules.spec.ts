import {
  decideUpdate,
  isAllowedUpdateUrl,
  parseManifest,
  versionNumber,
  type UpdateSite,
} from './update-rules';

const SITE: UpdateSite = { siteOrigin: 'https://nabbit.example.com', updateFolder: '/android/bundles/' };

const manifest = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  bundleVersion: '1.0.12',
  minNativeVersion: '1',
  url: 'https://nabbit.example.com/android/bundles/1.0.12.zip',
  checksum: 'a'.repeat(64),
  ...over,
});

describe('isAllowedUpdateUrl (NFR3.7 exact-origin rule)', () => {
  it('accepts a file inside the update folder on the site origin', () => {
    expect(isAllowedUpdateUrl('https://nabbit.example.com/android/bundles/1.0.12.zip', SITE)).toBe(true);
    expect(isAllowedUpdateUrl('https://nabbit.example.com/android/bundles/latest.json', SITE)).toBe(true);
  });

  it.each([
    ['a sibling folder sharing the prefix', 'https://nabbit.example.com/android-evil/1.zip'],
    ['a folder name that extends the update folder', 'https://nabbit.example.com/android/bundles-evil/1.zip'],
    ['the update folder itself with no trailing slash', 'https://nabbit.example.com/android/bundles'],
    ['another host', 'https://evil.example.com/android/bundles/1.zip'],
    ['a lookalike host that starts with the site host', 'https://nabbit.example.com.evil.com/android/bundles/1.zip'],
    ['another port', 'https://nabbit.example.com:8443/android/bundles/1.zip'],
    ['plain http', 'http://nabbit.example.com/android/bundles/1.zip'],
    ['user info in the address', 'https://nabbit.example.com@evil.com/android/bundles/1.zip'],
    ['user info naming the site', 'https://user:pw@nabbit.example.com/android/bundles/1.zip'],
    ['a ../ escape', 'https://nabbit.example.com/android/bundles/../secret/1.zip'],
    ['an encoded ../ escape', 'https://nabbit.example.com/android/bundles/%2e%2e/secret/1.zip'],
    ['not an address at all', 'not a url'],
    ['an empty string', ''],
  ])('refuses %s', (_label, url) => {
    expect(isAllowedUpdateUrl(url, SITE)).toBe(false);
  });

  it('refuses everything when the site origin itself is unusable', () => {
    expect(isAllowedUpdateUrl('https://nabbit.example.com/android/bundles/1.zip', { ...SITE, siteOrigin: 'nope' })).toBe(
      false,
    );
  });
});

describe('parseManifest (C9 shape plus checksum)', () => {
  it('accepts a manifest with all four fields', () => {
    expect(parseManifest(manifest())).toEqual(manifest());
  });

  it('ignores fields it does not know (additive contract)', () => {
    expect(parseManifest(manifest({ extra: 'x' }))).toEqual(manifest());
  });

  it.each(['bundleVersion', 'minNativeVersion', 'url', 'checksum'])('refuses a manifest without %s', (field) => {
    const m = manifest();
    delete m[field];
    expect(parseManifest(m)).toBeNull();
  });

  it('refuses an empty checksum', () => {
    expect(parseManifest(manifest({ checksum: '' }))).toBeNull();
  });

  it.each([null, undefined, 'text', 42, [], { bundleVersion: 7 }])('refuses a non-manifest value %p', (value) => {
    expect(parseManifest(value)).toBeNull();
  });
});

describe('versionNumber', () => {
  it('reads the last dot-separated number', () => {
    expect(versionNumber('1.0.12')).toBe(12);
    expect(versionNumber('7')).toBe(7);
  });

  it('is 0 for anything unreadable', () => {
    expect(versionNumber('builtin')).toBe(0);
    expect(versionNumber('')).toBe(0);
  });
});

describe('decideUpdate (NFR9.1, NFR9.3, NFR9.4)', () => {
  const base = { site: SITE, runningVersion: '1.0.10', nativeVersion: '1.0.10' };

  it('offers a newer bundle the installed app can run', () => {
    const d = decideUpdate({ ...base, manifest: manifest() });
    expect(d).toEqual({ kind: 'available', manifest: manifest() });
  });

  it('says a new install file is needed and applies nothing when the native version is too low', () => {
    const d = decideUpdate({ ...base, nativeVersion: '1.0.3', manifest: manifest({ minNativeVersion: '5' }) });
    expect(d.kind).toBe('native-required');
  });

  it('runs a bundle whose minimum equals the installed native version', () => {
    const d = decideUpdate({ ...base, nativeVersion: '1.0.5', manifest: manifest({ minNativeVersion: '5' }) });
    expect(d.kind).toBe('available');
  });

  it('does nothing for the same version (same bundle twice leaves one)', () => {
    const d = decideUpdate({ ...base, runningVersion: '1.0.12', manifest: manifest() });
    expect(d).toEqual({ kind: 'none', reason: 'not-newer' });
  });

  it('does nothing for an older version', () => {
    const d = decideUpdate({ ...base, runningVersion: '1.0.20', manifest: manifest() });
    expect(d).toEqual({ kind: 'none', reason: 'not-newer' });
  });

  it('refuses a manifest with no checksum', () => {
    const m = manifest();
    delete m['checksum'];
    expect(decideUpdate({ ...base, manifest: m })).toEqual({ kind: 'none', reason: 'bad-manifest' });
  });

  it('refuses a bundle address outside the update folder, even when it is newer', () => {
    const d = decideUpdate({
      ...base,
      manifest: manifest({ url: 'https://nabbit.example.com/android-evil/1.0.12.zip' }),
    });
    expect(d).toEqual({ kind: 'none', reason: 'untrusted-address' });
  });

  it('checks the address before the native version, so a lookalike never reaches the install-file screen', () => {
    const d = decideUpdate({
      ...base,
      nativeVersion: '1.0.1',
      manifest: manifest({ minNativeVersion: '9', url: 'https://evil.example.com/android/bundles/x.zip' }),
    });
    expect(d).toEqual({ kind: 'none', reason: 'untrusted-address' });
  });

  it('gives the same answer when asked again after a failure (no state is kept)', () => {
    const input = { ...base, manifest: manifest() };
    expect(decideUpdate(input)).toEqual(decideUpdate(input));
  });
});
