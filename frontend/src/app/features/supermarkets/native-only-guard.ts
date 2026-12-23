import { inject } from '@angular/core';
import { Router } from '@angular/router';
import type { CanActivateFn } from '@angular/router';
import { PLATFORM } from '../../core/native/native-tokens';

/** The Supermarkets routes exist for the Android app only (D11): in a browser the person goes to the home page. */
export const nativeOnlyGuard: CanActivateFn = () => {
  if (inject(PLATFORM).isNativeApp) return true;
  return inject(Router).createUrlTree(['/']);
};
