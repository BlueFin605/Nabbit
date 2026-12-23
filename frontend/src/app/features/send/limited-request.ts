import type { RequestFunction } from './send-port';

/** Each search request gets this, so the search and its one retry fit inside a row's 10 seconds. */
export const SEARCH_REQUEST_LIMIT_MS = 4_000;

/** The request function with a limit on each request. Used for searches only; a write gets it unchanged. */
export function limitedRequest(request: RequestFunction, limitMs: number): RequestFunction {
  return (req, options) => request(req, { limitMs: Math.min(options?.limitMs ?? limitMs, limitMs) });
}
