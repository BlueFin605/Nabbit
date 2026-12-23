import { InjectionToken } from '@angular/core';
import type { Diagnostics } from './diagnostics';
import type { NativeRequestFn } from './native-request';
import type { NativeUpdates } from './native-updates';
import type { SecureStorage } from './secure-storage';

/**
 * The Android app's pieces as Angular tokens. Every token defaults to the web version's answer (no app), so
 * web code can inject them freely; the app's providers (see `native-plugins.ts`) replace them. This file imports
 * no Capacitor package.
 */

/** C4 `platform`: the two facts web code may ask. */
export interface Platform {
  readonly isNativeApp: boolean;
  /** Installed native app version (for example 1.0.12); empty in a browser. */
  readonly nativeVersion: string;
}

export const PLATFORM = new InjectionToken<Platform>('PLATFORM', {
  providedIn: 'root',
  factory: () => ({ isNativeApp: false, nativeVersion: '' }),
});

/** C4 `secureStorage` and `nativeRequest`, for the supermarket access unit only. Null in a browser. */
export interface NativeBridge {
  secureStorage: SecureStorage;
  nativeRequest: NativeRequestFn;
}

export const NATIVE_BRIDGE = new InjectionToken<NativeBridge | null>('NATIVE_BRIDGE', {
  providedIn: 'root',
  factory: () => null,
});

/** What the shell shows and starts after first render. Null in a browser. */
export interface NativeShell {
  updates: NativeUpdates;
  diagnostics: Diagnostics;
  /** Starts the sign-in return listener and the update check. Safe to call once. */
  start(): void;
}

export const NATIVE_SHELL = new InjectionToken<NativeShell | null>('NATIVE_SHELL', {
  providedIn: 'root',
  factory: () => null,
});
