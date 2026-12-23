import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { routes } from '../../app.routes';
import { authGuard } from '../../core/auth/auth-guard';
import { PLATFORM } from '../../core/native/native-tokens';
import { nativeOnlyGuard } from './native-only-guard';

function run(isNativeApp: boolean) {
  TestBed.configureTestingModule({ providers: [{ provide: PLATFORM, useValue: { isNativeApp, nativeVersion: isNativeApp ? '1.0.1' : '' } }] });
  return TestBed.runInInjectionContext(() => nativeOnlyGuard({} as ActivatedRouteSnapshot, { url: '/supermarkets' } as RouterStateSnapshot));
}

describe('nativeOnlyGuard', () => {
  it('lets the app through', () => {
    expect(run(true)).toBe(true);
  });

  it('sends a browser to the home page (D11)', () => {
    const result = run(false);
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/');
  });
});

describe('supermarkets routes', () => {
  it('are lazy, sign-in guarded and app-only', () => {
    for (const path of ['supermarkets', 'supermarkets/:supermarket/setup']) {
      const route = routes.find((r) => r.path === path);
      expect(route).toBeDefined();
      expect(route!.canActivate).toEqual([authGuard, nativeOnlyGuard]);
      expect(typeof route!.loadComponent).toBe('function');
    }
  });

  it('load the two pages', async () => {
    const [list, setup] = ['supermarkets', 'supermarkets/:supermarket/setup'].map((p) => routes.find((r) => r.path === p)!);
    const a = await (list.loadComponent as () => Promise<{ name: string }>)();
    const b = await (setup.loadComponent as () => Promise<{ name: string }>)();
    expect(a.name).toBe('SupermarketsPage');
    expect(b.name).toBe('SetupPage');
  });
});
