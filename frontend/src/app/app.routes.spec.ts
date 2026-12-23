import { routes } from './app.routes';
import { authGuard } from './core/auth/auth-guard';
import { SearchLinksPage } from './features/search-links/search-links-page';
import { SendPage } from './features/send/send-page';
import { nativeOnlyGuard } from './features/supermarkets/native-only-guard';

describe('route table', () => {
  it('has a public android route: no guard of any kind (AC1.1.4, BR1.1, NFR6.1)', () => {
    const route = routes.find((r) => r.path === 'android');
    expect(route).toBeDefined();
    expect(route!.canActivate).toBeUndefined();
    expect(route!.canMatch).toBeUndefined();
    expect(route!.redirectTo).toBeUndefined();
    expect(route!.loadComponent).toEqual(expect.any(Function));
  });

  it('has a lazy search-link route behind sign-in, before the catch-all (C7)', async () => {
    const paths = routes.map((r) => r.path);
    const route = routes.find((r) => r.path === 'lists/:listId/shop');
    expect(route?.canActivate).toEqual([authGuard]);
    expect(paths.indexOf('lists/:listId/shop')).toBeLessThan(paths.indexOf('**'));
    await expect(route!.loadComponent!()).resolves.toBe(SearchLinksPage);
  });

  it('has a lazy send route for the app, behind sign-in, before the catch-all (NFR6.1)', async () => {
    const paths = routes.map((r) => r.path);
    const route = routes.find((r) => r.path === 'lists/:listId/send');
    expect(route?.canActivate).toEqual([authGuard, nativeOnlyGuard]);
    expect(paths.indexOf('lists/:listId/send')).toBeLessThan(paths.indexOf('**'));
    await expect(route!.loadComponent!()).resolves.toBe(SendPage);
  });

  it('puts android before the catch-all route, which stays last (BR1.6, NFR6.3)', () => {
    const paths = routes.map((r) => r.path);
    expect(paths.indexOf('android')).toBeGreaterThan(-1);
    expect(paths.indexOf('android')).toBeLessThan(paths.indexOf('**'));
    expect(paths[paths.length - 1]).toBe('**');
  });
});
