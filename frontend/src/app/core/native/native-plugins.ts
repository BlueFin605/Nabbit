/**
 * The only file that imports a Capacitor package. Thin adapters over the phone's plugins, plus the Angular providers
 * that wire them to the plain services (`update-rules`, `native-request`, `secure-storage`, `diagnostics`,
 * `sign-in-return`, `native-updates`). It holds no rules and has no spec: specs hand the services stand-ins.
 *
 * Reached only from `app/native-providers.app.ts`, which the Android build swaps in for the web build's empty list.
 */
import { provideAppInitializer, type EnvironmentProviders, type Provider, inject } from '@angular/core';
import { Router } from '@angular/router';
import { SecureStorage as SecureStoragePlugin } from '@aparajita/capacitor-secure-storage';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { CapacitorHttp } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { environment } from '../../../environments/environment';
import { BROWSER_NAVIGATE } from '../auth/auth';
import { createDiagnostics, type DiagnosticsStore } from './diagnostics';
import { nativeRequest, REAL_CLOCK, type NativeHttp } from './native-request';
import { NATIVE_BRIDGE, NATIVE_SHELL, PLATFORM, type NativeShell, type Platform } from './native-tokens';
import { createNativeUpdates, type UpdaterSeam } from './native-updates';
import { createSecureStorage } from './secure-storage';
import { listenForAppLinks } from './sign-in-return';

const LAST_UPDATE_KEY = 'nabbit.diag.lastUpdate';

const nativeHttp: NativeHttp = async (options) => {
  const res = await CapacitorHttp.request({
    url: options.url,
    method: options.method,
    headers: options.headers,
    data: options.data === '' ? undefined : options.data,
  });
  return { status: res.status, headers: res.headers, data: res.data };
};

const updater: UpdaterSeam = {
  current: async () => ({ bundleVersion: (await CapacitorUpdater.current()).bundle.version }),
  download: async (o) => {
    const b = await CapacitorUpdater.download(o);
    return { id: b.id, version: b.version };
  },
  set: (b) => CapacitorUpdater.set({ id: b.id }),
  notifyAppReady: () => CapacitorUpdater.notifyAppReady(),
  onUpdateFailed: (cb) => CapacitorUpdater.addListener('updateFailed', (e) => cb(e.bundle.version)),
};

const secureStorage = createSecureStorage({
  get: (key) => SecureStoragePlugin.getItem(key),
  set: (key, value) => SecureStoragePlugin.setItem(key, value),
  remove: (key) => SecureStoragePlugin.removeItem(key),
});

const diagnosticsStore: DiagnosticsStore = {
  read: () => localStorage.getItem(LAST_UPDATE_KEY),
  write: (value) => localStorage.setItem(LAST_UPDATE_KEY, value),
};

function settings() {
  const native = environment.nativeApp;
  if (!native) throw new Error('The app build has no nativeApp settings');
  return native;
}

/** C4 `platform`; `nativeVersion` is filled in by the app initializer below, before the first screen. */
const platform: { isNativeApp: boolean; nativeVersion: string } = { isNativeApp: true, nativeVersion: '' };

function createShell(router: Router): NativeShell {
  const native = settings();
  const diagnostics = createDiagnostics({
    store: diagnosticsStore,
    log: (line) => console.info(line),
    installedVersion: platform.nativeVersion || 'unknown',
  });
  const updates = createNativeUpdates({
    site: { siteOrigin: native.siteOrigin, updateFolder: native.updateFolder },
    manifestUrl: `${native.siteOrigin}${native.updateFolder}latest.json`,
    http: nativeHttp,
    updater,
    clock: REAL_CLOCK,
    nativeVersion: () => Promise.resolve(platform.nativeVersion),
    diagnostics,
  });
  let started = false;
  return {
    updates,
    diagnostics,
    start() {
      if (started) return;
      started = true;
      void listenForAppLinks((cb) => App.addListener('appUrlOpen', (e) => cb(e.url)), {
        scheme: native.scheme,
        router,
        closeBrowser: () => Browser.close(),
      }).catch(() => undefined);
      void updates.start();
    },
  };
}

export const nativeProviders: (Provider | EnvironmentProviders)[] = [
  { provide: PLATFORM, useValue: platform satisfies Platform },
  { provide: BROWSER_NAVIGATE, useValue: (url: string) => Browser.open({ url }) },
  { provide: NATIVE_BRIDGE, useValue: { secureStorage, nativeRequest: nativeRequest(nativeHttp, REAL_CLOCK) } },
  { provide: NATIVE_SHELL, useFactory: () => createShell(inject(Router)) },
  provideAppInitializer(async () => {
    platform.nativeVersion = (await App.getInfo()).version;
  }),
];
