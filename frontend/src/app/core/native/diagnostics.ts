/**
 * Diagnostics for the Android app (NFR10.1). Keeps only: the installed app version, the web part version, the last
 * update result and a short reason. Reasons are short lowercase codes (`untrusted-address`, `timeout`); anything
 * else, such as free text from a reply, a token, a list or a name, is replaced by `unspecified`, and long
 * reasons are cut. The result is also written through the injected log function (the phone's log). Nothing
 * leaves the phone.
 */

export const MAX_REASON_LENGTH = 40;

export type UpdateResult =
  | { kind: 'applied'; version: string }
  | { kind: 'refused'; reason: string }
  | { kind: 'rolled-back'; version: string }
  | { kind: 'check-failed'; reason: string };

export interface DiagnosticsSnapshot {
  installedVersion: string;
  webVersion: string;
  lastUpdate: UpdateResult | null;
}

/** Where the last result is kept across restarts (the app's browser storage). */
export interface DiagnosticsStore {
  read(): string | null;
  write(value: string): void;
}

export interface Diagnostics {
  snapshot(): DiagnosticsSnapshot;
  setWebVersion(version: string): void;
  record(result: UpdateResult): void;
}

export interface DiagnosticsDeps {
  store: DiagnosticsStore;
  log: (line: string) => void;
  installedVersion: string;
}

const REASON = /^[a-z0-9][a-z0-9-]*$/;
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.-]{0,31}$/;

function cleanReason(reason: unknown): string {
  return typeof reason === 'string' && REASON.test(reason) ? reason.slice(0, MAX_REASON_LENGTH) : 'unspecified';
}

function cleanVersion(version: unknown): string | null {
  return typeof version === 'string' && VERSION.test(version) ? version : null;
}

/** Rebuilds a result from only the fields this component keeps; null when it is not one. */
function sanitise(value: unknown): UpdateResult | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  switch (v['kind']) {
    case 'applied':
    case 'rolled-back': {
      const version = cleanVersion(v['version']);
      return version ? { kind: v['kind'], version } : null;
    }
    case 'refused':
    case 'check-failed':
      return { kind: v['kind'], reason: cleanReason(v['reason']) };
    default:
      return null;
  }
}

function describe(result: UpdateResult): string {
  return 'version' in result
    ? `nabbit-update ${result.kind} version=${result.version}`
    : `nabbit-update ${result.kind} reason=${result.reason}`;
}

export function createDiagnostics(deps: DiagnosticsDeps): Diagnostics {
  let webVersion = cleanVersion(deps.installedVersion) ?? 'unknown';
  const installedVersion = webVersion;
  let lastUpdate: UpdateResult | null = null;
  try {
    const stored = deps.store.read();
    lastUpdate = stored ? sanitise(JSON.parse(stored)) : null;
  } catch {
    lastUpdate = null;
  }

  return {
    snapshot: () => ({ installedVersion, webVersion, lastUpdate }),
    setWebVersion: (version) => {
      webVersion = cleanVersion(version) ?? webVersion;
    },
    record: (result) => {
      const clean = sanitise(result);
      if (!clean) return;
      lastUpdate = clean;
      try {
        deps.store.write(JSON.stringify(clean));
      } catch {
        /* storage unavailable: the result is kept for this run only */
      }
      try {
        deps.log(describe(clean));
      } catch {
        /* a failing log never breaks the app */
      }
    },
  };
}
