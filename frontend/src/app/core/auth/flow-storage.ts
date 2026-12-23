import { environment } from '../../../environments/environment';

/**
 * Where the short-lived sign-in values (one-time proof, state, return address, signed-out flag) are kept.
 * The web build keeps them in sessionStorage. In the Android app the web view can be recreated while the user is in
 * the phone's browser, which would lose sessionStorage, so they go in localStorage (where the tokens already
 * live) and are removed at the callback as before.
 */
export function flowStorage(): Storage {
  return environment.nativeApp ? localStorage : sessionStorage;
}
