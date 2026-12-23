import { fakeTimerClock } from '../../testing/native-fakes';
import { createDiagnostics, type Diagnostics, type DiagnosticsStore } from './diagnostics';
import {
  MANIFEST_LIMIT_MS,
  createNativeUpdates,
  type UpdaterSeam,
} from './native-updates';
import type { UpdateSite } from './update-rules';

const SITE: UpdateSite = { siteOrigin: 'https://nabbit.example.com', updateFolder: '/android/bundles/' };
const MANIFEST_URL = 'https://nabbit.example.com/android/bundles/latest.json';

const manifest = (over: Record<string, unknown> = {}) => ({
  bundleVersion: '1.0.12',
  minNativeVersion: '1',
  url: 'https://nabbit.example.com/android/bundles/1.0.12.zip',
  checksum: 'c'.repeat(64),
  ...over,
});

function memoryStore(): DiagnosticsStore {
  let value: string | null = null;
  return { read: () => value, write: (v) => (value = v) };
}

function fakeUpdater(current = 'builtin') {
  const failedListeners: ((version: string) => void)[] = [];
  const updater: UpdaterSeam = {
    current: jest.fn().mockResolvedValue({ bundleVersion: current }),
    download: jest.fn().mockResolvedValue({ id: 'b12', version: '1.0.12' }),
    set: jest.fn().mockResolvedValue(undefined),
    notifyAppReady: jest.fn().mockResolvedValue(undefined),
    onUpdateFailed: jest.fn((cb: (version: string) => void) => {
      failedListeners.push(cb);
      return Promise.resolve({ remove: () => undefined });
    }),
  };
  return { updater, failed: (version: string) => failedListeners.forEach((l) => l(version)) };
}

function setup(over: { http?: jest.Mock; current?: string; native?: string; diagnostics?: Diagnostics } = {}) {
  const { updater, failed } = fakeUpdater(over.current);
  const http = over.http ?? jest.fn().mockResolvedValue({ status: 200, data: manifest() });
  const timers = fakeTimerClock();
  const diagnostics =
    over.diagnostics ?? createDiagnostics({ store: memoryStore(), log: jest.fn(), installedVersion: '1.0.10' });
  const updates = createNativeUpdates({
    site: SITE,
    manifestUrl: MANIFEST_URL,
    http,
    updater,
    clock: timers.clock,
    nativeVersion: () => Promise.resolve(over.native ?? '1.0.10'),
    diagnostics,
    now: () => 1_000,
  });
  return { updates, updater, http, timers, diagnostics, failed };
}

describe('start (NFR9.2: confirm the running web part)', () => {
  it('confirms the web part started before it checks anything', async () => {
    const { updates, updater, http } = setup();
    const order: string[] = [];
    (updater.notifyAppReady as jest.Mock).mockImplementation(() => {
      order.push('ready');
      return Promise.resolve();
    });
    http.mockImplementation(() => {
      order.push('check');
      return Promise.resolve({ status: 200, data: manifest() });
    });
    await updates.start();
    expect(order).toEqual(['ready', 'check']);
  });

  it('checks once per open: a second start asks nothing more', async () => {
    const { updates, http } = setup();
    await updates.start();
    await updates.start();
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('records a bundle that started as applied, and the web part version', async () => {
    const { updates, diagnostics } = setup({ current: '1.0.12', http: jest.fn().mockResolvedValue({ status: 200, data: manifest() }) });
    await updates.start();
    expect(diagnostics.snapshot().webVersion).toBe('1.0.12');
    expect(diagnostics.snapshot().lastUpdate).toEqual({ kind: 'applied', version: '1.0.12' });
  });

  it('records a rollback when the plugin reports the failed bundle', async () => {
    const { updates, diagnostics, failed } = setup();
    await updates.start();
    failed('1.0.13');
    expect(diagnostics.snapshot().lastUpdate).toEqual({ kind: 'rolled-back', version: '1.0.13' });
  });

  it('keeps going if confirming fails (the check still runs, nothing thrown)', async () => {
    const { updates, updater, http } = setup();
    (updater.notifyAppReady as jest.Mock).mockRejectedValue(new Error('x'));
    await expect(updates.start()).resolves.toBeUndefined();
    expect(http).toHaveBeenCalledTimes(1);
  });
});

describe('check (NFR1.2, AC1.3.1, AC1.3.2)', () => {
  it('asks the manifest address with a 5-second limit and offers a newer bundle', async () => {
    const { updates, http, timers } = setup();
    const seen: number[][] = [];
    http.mockImplementation(() => {
      seen.push(timers.limits());
      return Promise.resolve({ status: 200, data: manifest() });
    });
    await updates.start();
    expect(MANIFEST_LIMIT_MS).toBe(5_000);
    expect(seen[0]).toContain(5_000);
    expect((http.mock.calls as { url: string }[][])[0][0].url).toContain(MANIFEST_URL);
    expect(updates.decision().kind).toBe('available');
  });

  it('does not wait past the limit: a slow manifest ends the check silently', async () => {
    const http = jest.fn().mockReturnValue(new Promise(() => undefined));
    const { updates, timers, diagnostics } = setup({ http });
    const started = updates.start();
    await new Promise((r) => setTimeout(r, 0)); // let start() reach the manifest call
    timers.fireAll();
    await started;
    expect(updates.decision().kind).toBe('none');
    expect(diagnostics.snapshot().lastUpdate).toEqual({ kind: 'check-failed', reason: 'timeout' });
  });

  it('keeps quiet when the network fails or the site answers an error status', async () => {
    const a = setup({ http: jest.fn().mockRejectedValue(new Error('Unable to resolve host')) });
    await expect(a.updates.start()).resolves.toBeUndefined();
    expect(a.updates.decision().kind).toBe('none');
    expect(a.diagnostics.snapshot().lastUpdate).toEqual({ kind: 'check-failed', reason: 'network' });

    const b = setup({ http: jest.fn().mockResolvedValue({ status: 503, data: '' }) });
    await b.updates.start();
    expect(b.diagnostics.snapshot().lastUpdate).toEqual({ kind: 'check-failed', reason: 'http-503' });
  });

  it('offers nothing when the bundle is not newer (no result recorded)', async () => {
    const { updates, diagnostics } = setup({ current: '1.0.12' });
    await updates.start();
    expect(updates.decision().kind).toBe('none');
    expect(diagnostics.snapshot().lastUpdate).toEqual({ kind: 'applied', version: '1.0.12' });
  });

  it('shows "install the new app file" and applies nothing when the native version is too low (NFR9.4)', async () => {
    const http = jest.fn().mockResolvedValue({ status: 200, data: manifest({ minNativeVersion: '9' }) });
    const { updates, updater } = setup({ http, native: '1.0.3' });
    await updates.start();
    expect(updates.decision().kind).toBe('native-required');
    await updates.apply();
    expect(updater.download).not.toHaveBeenCalled();
    expect(updater.set).not.toHaveBeenCalled();
  });

  it('refuses a lookalike address, applies nothing and records the reason (NFR3.7)', async () => {
    const http = jest.fn().mockResolvedValue({
      status: 200,
      data: manifest({ url: 'https://nabbit.example.com/android-evil/1.0.12.zip' }),
    });
    const { updates, updater, diagnostics } = setup({ http });
    await updates.start();
    expect(updates.decision().kind).toBe('none');
    expect(diagnostics.snapshot().lastUpdate).toEqual({ kind: 'refused', reason: 'untrusted-address' });
    await updates.apply();
    expect(updater.download).not.toHaveBeenCalled();
  });

  it('refuses a manifest with no checksum and records it', async () => {
    const m = manifest();
    delete (m as Partial<typeof m>).checksum;
    const { updates, diagnostics } = setup({ http: jest.fn().mockResolvedValue({ status: 200, data: m }) });
    await updates.start();
    expect(updates.decision().kind).toBe('none');
    expect(diagnostics.snapshot().lastUpdate).toEqual({ kind: 'refused', reason: 'bad-manifest' });
  });

  it('tells listeners when the decision changes', async () => {
    const { updates } = setup();
    const seen: string[] = [];
    updates.onChange((d) => seen.push(d.kind));
    await updates.start();
    expect(seen).toEqual(['available']);
  });
});

describe('apply (AC1.3.1, NFR9.1)', () => {
  it('downloads and checks the zip through the updater, then switches to it', async () => {
    const { updates, updater } = setup();
    await updates.start();
    await updates.apply();
    expect(updater.download).toHaveBeenCalledWith({
      url: 'https://nabbit.example.com/android/bundles/1.0.12.zip',
      version: '1.0.12',
      checksum: 'c'.repeat(64),
    });
    expect(updater.set).toHaveBeenCalledWith({ id: 'b12', version: '1.0.12' });
  });

  it('applying the same bundle twice downloads once and leaves one bundle', async () => {
    const { updates, updater } = setup();
    await updates.start();
    await Promise.all([updates.apply(), updates.apply()]);
    await updates.apply();
    expect(updater.download).toHaveBeenCalledTimes(1);
    expect(updater.set).toHaveBeenCalledTimes(1);
  });

  it('after a failed download a second try works and still leaves one bundle', async () => {
    const { updates, updater, diagnostics } = setup();
    (updater.download as jest.Mock).mockRejectedValueOnce(new Error('checksum mismatch'));
    await updates.start();
    await updates.apply();
    expect(updater.set).not.toHaveBeenCalled();
    expect(diagnostics.snapshot().lastUpdate).toEqual({ kind: 'check-failed', reason: 'download-failed' });
    expect(updates.decision().kind).toBe('available');
    await updates.apply();
    expect(updater.download).toHaveBeenCalledTimes(2);
    expect(updater.set).toHaveBeenCalledTimes(1);
  });

  it('does nothing when no update was offered', async () => {
    const { updates, updater } = setup({ current: '1.0.12' });
    await updates.start();
    await updates.apply();
    expect(updater.download).not.toHaveBeenCalled();
  });

  it('never shows the failure details: the diagnostics hold a code, not the plugin message', async () => {
    const { updates, updater, diagnostics } = setup();
    (updater.download as jest.Mock).mockRejectedValueOnce(new Error('Bearer abc.def.ghi leaked'));
    await updates.start();
    await updates.apply();
    expect(JSON.stringify(diagnostics.snapshot())).not.toContain('leaked');
  });
});

describe('dismiss ("Later")', () => {
  it('hides the offer for this open without applying anything', async () => {
    const { updates, updater } = setup();
    await updates.start();
    expect(updates.promptVisible()).toBe(true);
    updates.dismiss();
    expect(updates.promptVisible()).toBe(false);
    expect(updater.download).not.toHaveBeenCalled();
  });
});
