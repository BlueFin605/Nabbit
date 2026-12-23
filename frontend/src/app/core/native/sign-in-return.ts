/**
 * Sign-in return for the Android app (FR1.2.a to FR1.2.c). Cognito's Hosted UI returns to the app by a custom
 * link (`<scheme>://callback?code=..&state=..`, or `<scheme>://signout`). This turns the link into the web
 * app's existing `/callback` or `/signin` route; the exchange itself, with the stored proof, is the existing
 * sign-in code's. A link from anywhere else is ignored. Plain code: the listener, router and browser-close call are handed in.
 */

export type AppLink =
  | { kind: 'callback'; code: string; state: string }
  | { kind: 'callback-error'; error: string; description?: string }
  | { kind: 'signout' };

/** The two router calls this needs; a fake in tests. */
export interface ReturnRouter {
  navigate: (commands: unknown[], extras?: { queryParams?: Record<string, string>; replaceUrl?: boolean }) => Promise<unknown>;
  navigateByUrl: (url: string, extras?: { replaceUrl?: boolean }) => Promise<unknown>;
}

export interface ReturnDeps {
  scheme: string;
  router: ReturnRouter;
  /** Closes the phone's browser tab the sign-in ran in; optional. */
  closeBrowser?: () => Promise<void> | void;
}

export function parseAppLink(link: string, scheme: string): AppLink | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== `${scheme}:`) return null;
  if (url.pathname !== '' && url.pathname !== '/') return null;
  if (url.username !== '' || url.password !== '' || url.port !== '') return null;

  if (url.hostname === 'signout') return { kind: 'signout' };
  if (url.hostname !== 'callback') return null;

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (code && state) return { kind: 'callback', code, state };
  const error = url.searchParams.get('error');
  if (error && !code) {
    const description = url.searchParams.get('error_description');
    return description ? { kind: 'callback-error', error, description } : { kind: 'callback-error', error };
  }
  return null;
}

/** True when the link was ours and the router was told; false (and nothing done) for any other link. */
export async function handleAppLink(link: string, deps: ReturnDeps): Promise<boolean> {
  const parsed = parseAppLink(link, deps.scheme);
  if (!parsed) return false;
  try {
    await deps.closeBrowser?.();
  } catch {
    /* the tab may already be gone */
  }
  if (parsed.kind === 'signout') {
    await deps.router.navigate(['/signin'], { replaceUrl: true });
  } else if (parsed.kind === 'callback') {
    await deps.router.navigate(['/callback'], { queryParams: { code: parsed.code, state: parsed.state }, replaceUrl: true });
  } else {
    const queryParams: Record<string, string> = { error: parsed.error };
    if (parsed.description) queryParams['error_description'] = parsed.description;
    await deps.router.navigate(['/callback'], { queryParams, replaceUrl: true });
  }
  return true;
}

/** Starts listening for opened links through the handed-in listener; returns a function that stops it. */
export async function listenForAppLinks(
  onAppUrlOpen: (callback: (url: string) => void) => Promise<{ remove(): Promise<void> | void }>,
  deps: ReturnDeps,
): Promise<() => Promise<void>> {
  const handle = await onAppUrlOpen((url) => {
    void handleAppLink(url, deps).catch(() => undefined);
  });
  return async () => {
    await handle.remove();
  };
}
