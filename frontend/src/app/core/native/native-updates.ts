/**
 * Web updates for the Android app (NFR1.2, NFR3.7, NFR9.1 to NFR9.4, AC1.3.1 to AC1.3.3). Named `native-updates` so it
 * does not clash with the web build's service-worker `AppUpdates`.
 *
 * Plain code: the phone's HTTP call, the updater plugin, the clock and the native version are handed in. On open
 * it confirms the running web part started (so the plugin keeps it; one not confirmed within 10 seconds is rolled
 * back), then checks the manifest once with a 5-second limit and decides with the pure rules. A failure never
 * reaches the screen: it is only recorded in diagnostics. The user chooses whether to apply.
 */
import type { Diagnostics } from './diagnostics';
import { nativeRequest, type NativeHttp, type TimerClock } from './native-request';
import { decideUpdate, versionNumber, type UpdateDecision, type UpdateManifest, type UpdateSite } from './update-rules';

export const MANIFEST_LIMIT_MS = 5_000;

export interface UpdaterBundle {
  id: string;
  version?: string;
}

/** The updater plugin's calls this service needs (wrapped in `native-plugins.ts`). */
export interface UpdaterSeam {
  current: () => Promise<{ bundleVersion: string }>;
  download: (options: { url: string; version: string; checksum: string }) => Promise<UpdaterBundle>;
  set: (bundle: UpdaterBundle) => Promise<void>;
  notifyAppReady: () => Promise<unknown>;
  /** Reports a bundle the plugin rolled back (it failed to start). */
  onUpdateFailed: (callback: (version: string) => void) => Promise<{ remove: () => Promise<void> | void }>;
}

export interface NativeUpdatesDeps {
  site: UpdateSite;
  manifestUrl: string;
  http: NativeHttp;
  updater: UpdaterSeam;
  clock: TimerClock;
  nativeVersion: () => Promise<string>;
  diagnostics: Diagnostics;
  now?: () => number;
}

export interface NativeUpdates {
  /** On open: confirm the running web part, then check once (a second call does nothing). Never throws. */
  start(): Promise<void>;
  decision(): UpdateDecision;
  /** True while an offer (update or new install file) should be on screen. */
  promptVisible(): boolean;
  /** "Later": hides the offer for this open. The next open checks again. */
  dismiss(): void;
  /** Downloads, checks and switches to the offered bundle; no-op unless an update is available. Never throws. */
  apply(): Promise<void>;
  onChange(listener: (decision: UpdateDecision) => void): () => void;
}

export function createNativeUpdates(deps: NativeUpdatesDeps): NativeUpdates {
  const now = deps.now ?? (() => Date.now());
  const listeners = new Set<(decision: UpdateDecision) => void>();
  let decision: UpdateDecision = { kind: 'none' };
  let started = false;
  let dismissed = false;
  let inflight: Promise<void> | null = null;
  let held: { version: string; bundle: UpdaterBundle } | null = null;
  let switched: string | null = null;
  let runningVersion = deps.diagnostics.snapshot().installedVersion;

  const emit = (): void => listeners.forEach((l) => l(decision));
  const setDecision = (next: UpdateDecision): void => {
    decision = next;
    emit();
  };

  async function confirmAndRecord(): Promise<void> {
    try {
      await deps.updater.onUpdateFailed((version) => deps.diagnostics.record({ kind: 'rolled-back', version }));
    } catch {
      /* no listener: a rollback still happens, it is just not recorded */
    }
    try {
      await deps.updater.notifyAppReady();
    } catch {
      /* the plugin could not be told; the check still runs */
    }
    try {
      const { bundleVersion } = await deps.updater.current();
      if (bundleVersion !== 'builtin') {
        runningVersion = bundleVersion;
        deps.diagnostics.setWebVersion(bundleVersion);
        const last = deps.diagnostics.snapshot().lastUpdate;
        const alreadyApplied = last?.kind === 'applied' && last.version === bundleVersion;
        const rollbackNewer =
          last?.kind === 'rolled-back' && versionNumber(last.version) > versionNumber(bundleVersion);
        if (!alreadyApplied && !rollbackNewer) deps.diagnostics.record({ kind: 'applied', version: bundleVersion });
      }
    } catch {
      /* the running version stays the installed one */
    }
  }

  async function check(): Promise<void> {
    const reply = await nativeRequest(deps.http, deps.clock)(
      { method: 'GET', url: `${deps.manifestUrl}?t=${now()}`, headers: {}, body: '' },
      { limitMs: MANIFEST_LIMIT_MS },
    );
    if ('failure' in reply) {
      deps.diagnostics.record({ kind: 'check-failed', reason: reply.failure === 'timeout' ? 'timeout' : 'network' });
      return;
    }
    if (reply.status !== 200) {
      deps.diagnostics.record({ kind: 'check-failed', reason: `http-${reply.status}` });
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(reply.body);
    } catch {
      deps.diagnostics.record({ kind: 'refused', reason: 'bad-manifest' });
      return;
    }
    const result = decideUpdate({
      manifest: data,
      site: deps.site,
      runningVersion,
      nativeVersion: await deps.nativeVersion(),
    });
    if (result.kind === 'none' && result.reason && result.reason !== 'not-newer') {
      deps.diagnostics.record({ kind: 'refused', reason: result.reason });
    }
    setDecision(result);
  }

  async function doApply(manifest: UpdateManifest): Promise<void> {
    if (switched === manifest.bundleVersion) return;
    try {
      if (held?.version !== manifest.bundleVersion) {
        const bundle = await deps.updater.download({
          url: manifest.url,
          version: manifest.bundleVersion,
          checksum: manifest.checksum,
        });
        held = { version: manifest.bundleVersion, bundle };
      }
      await deps.updater.set(held.bundle);
      switched = manifest.bundleVersion;
    } catch {
      deps.diagnostics.record({ kind: 'check-failed', reason: 'download-failed' });
    }
  }

  return {
    async start() {
      if (started) return;
      started = true;
      await confirmAndRecord();
      try {
        await check();
      } catch {
        deps.diagnostics.record({ kind: 'check-failed', reason: 'unspecified' });
      }
    },
    decision: () => decision,
    promptVisible: () => !dismissed && (decision.kind === 'available' || decision.kind === 'native-required'),
    dismiss() {
      dismissed = true;
      emit();
    },
    apply() {
      if (decision.kind !== 'available') return Promise.resolve();
      inflight ??= doApply(decision.manifest).finally(() => {
        inflight = null;
      });
      return inflight;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
