/**
 * Pure rules for web updates in the Android app (NFR3.7, NFR9.1, NFR9.3, NFR9.4). No phone calls, no state:
 * every function answers from its inputs, so the same question asked again (after a failure, or for the same
 * bundle twice) gets the same answer and never leaves a second installed bundle.
 */

/** Where updates may come from: the site's exact origin and one folder on it (path with a trailing slash). */
export interface UpdateSite {
  siteOrigin: string;
  updateFolder: string;
}

/** C9's manifest plus the `checksum` (SHA-256 of the zip) this unit adds. */
export interface UpdateManifest {
  bundleVersion: string;
  minNativeVersion: string;
  url: string;
  checksum: string;
}

export type RefusalReason = 'bad-manifest' | 'untrusted-address' | 'not-newer';

export type UpdateDecision =
  | { kind: 'none'; reason?: RefusalReason }
  | { kind: 'available'; manifest: UpdateManifest }
  | { kind: 'native-required'; manifest: UpdateManifest };

/** The last dot-separated number of a version such as `1.0.12` (the release run number); 0 when unreadable. */
export function versionNumber(version: string): number {
  const n = parseInt(version.split('.').pop() ?? '', 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * True only when `address` is HTTPS-equal to the site's origin (scheme, host and port compared on the parsed
 * address, never as text), carries no user info, and its path sits inside the update folder. The folder
 * must end with `/`, so `/android-evil/x` and `/android/bundles-evil/x` do not match. `../` segments are
 * resolved by the parser before the path is compared.
 */
export function isAllowedUpdateUrl(address: string, site: UpdateSite): boolean {
  let url: URL;
  let origin: URL;
  try {
    url = new URL(address);
    origin = new URL(site.siteOrigin);
  } catch {
    return false;
  }
  if (!site.updateFolder.startsWith('/') || !site.updateFolder.endsWith('/')) return false;
  if (url.username !== '' || url.password !== '') return false;
  if (url.protocol !== origin.protocol || url.host !== origin.host) return false;
  return url.pathname.startsWith(site.updateFolder);
}

/** The manifest, or null unless all four fields are non-empty strings. Unknown fields are ignored. */
export function parseManifest(data: unknown): UpdateManifest | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const fields = ['bundleVersion', 'minNativeVersion', 'url', 'checksum'] as const;
  const out: Partial<UpdateManifest> = {};
  for (const field of fields) {
    const value = record[field];
    if (typeof value !== 'string' || value.trim() === '') return null;
    out[field] = value;
  }
  return out as UpdateManifest;
}

export interface DecideInput {
  manifest: unknown;
  site: UpdateSite;
  /** Version of the web part now running. */
  runningVersion: string;
  /** Version of the installed native app. */
  nativeVersion: string;
}

/** Decides between nothing, an available update and "a new install file is needed", in that order of checks. */
export function decideUpdate(input: DecideInput): UpdateDecision {
  const manifest = parseManifest(input.manifest);
  if (!manifest) return { kind: 'none', reason: 'bad-manifest' };
  if (!isAllowedUpdateUrl(manifest.url, input.site)) return { kind: 'none', reason: 'untrusted-address' };
  if (versionNumber(manifest.bundleVersion) <= versionNumber(input.runningVersion)) {
    return { kind: 'none', reason: 'not-newer' };
  }
  if (versionNumber(input.nativeVersion) < versionNumber(manifest.minNativeVersion)) {
    return { kind: 'native-required', manifest };
  }
  return { kind: 'available', manifest };
}
