import type { EnvironmentProviders, Provider } from '@angular/core';
import { LIST_ENTRY_SLOT } from './features/lists/entry-slot';
import { ShopThisListButton } from './features/search-links/shop-this-list-button';

/**
 * The providers that differ between the two builds. This file is the web build's list; the `app` build
 * configuration replaces it with `native-providers.app.ts` (angular.json fileReplacements), so no Capacitor code
 * reaches the web bundle and no web-only code reaches the app.
 */
export const nativeProviders: (Provider | EnvironmentProviders)[] = [
  // The list screen's slot holds "Shop this list" on the web (C6); in the app another feature provides it.
  { provide: LIST_ENTRY_SLOT, useValue: ShopThisListButton },
];
