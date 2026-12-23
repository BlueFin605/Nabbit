import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Provider } from '@angular/core';
import { appConfig } from './app.config';
import { LIST_ENTRY_SLOT } from './features/lists/entry-slot';
import { ShopThisListButton } from './features/search-links/shop-this-list-button';
import { nativeProviders } from './native-providers';

const source = (file: string) => readFileSync(join(__dirname, file), 'utf8');

describe('app config: the list screen slot (C6, NFR6.2, PD7)', () => {
  it('fills the slot with "Shop this list" in the web build', () => {
    const slot = (appConfig.providers as Provider[]).filter(
      (p) => typeof p === 'object' && 'provide' in p && p.provide === LIST_ENTRY_SLOT,
    );
    expect(slot).toEqual([{ provide: LIST_ENTRY_SLOT, useValue: ShopThisListButton }]);
    expect(nativeProviders).toEqual(slot);
  });

  it('fills the slot with "Send to supermarket" in the app build only', () => {
    // The app providers import Capacitor, so the file is read rather than loaded.
    expect(source('native-providers.app.ts')).toContain('{ provide: LIST_ENTRY_SLOT, useValue: SendToSupermarketButton }');
    expect(source('native-providers.ts')).not.toMatch(/features\/send\/|SendToSupermarketButton/);
    expect(source('app.config.ts')).not.toMatch(/SendToSupermarketButton/);
  });

  it('keeps the web button out of the app build', () => {
    // The app build swaps the web providers file for this one, and nothing else may pull the button in.
    expect(source('native-providers.app.ts')).not.toMatch(/search-links|ShopThisListButton/);
    expect(source('app.config.ts')).not.toMatch(/search-links|ShopThisListButton/);
    expect(source('../../angular.json')).toContain('src/app/native-providers.app.ts');
  });
});
