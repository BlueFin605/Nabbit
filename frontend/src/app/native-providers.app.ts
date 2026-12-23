// Android app build only: replaces native-providers.ts (see angular.json, configuration "app").
import type { EnvironmentProviders, Provider } from '@angular/core';
import { nativeProviders as phoneProviders } from './core/native/native-plugins';
import { LIST_ENTRY_SLOT } from './features/lists/entry-slot';
import { SendToSupermarketButton } from './features/send/send-to-supermarket-button';

export const nativeProviders: (Provider | EnvironmentProviders)[] = [
  ...phoneProviders,
  // The list screen's slot holds "Send to supermarket" in the app (C6).
  { provide: LIST_ENTRY_SLOT, useValue: SendToSupermarketButton },
];
