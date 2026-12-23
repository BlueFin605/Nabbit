/**
 * The phone's native request for supermarket calls (C4 `nativeRequest`, C3 request shape). Plain code: the phone's
 * HTTP call and the clock are handed in, so it runs under Node in unit tests.
 *
 * Rules (NFR1.3, NFR3.2, NFR3.3): one attempt, never a retry (the caller applies the one retry to repeat-safe
 * reads); the limit covers the whole call, set by a timer around it; failures end as the values C3 names
 * (`timeout`, `offline`, `blocked`); nothing in a request or reply is logged.
 */

export const DEFAULT_LIMIT_MS = 10_000;

export interface NativeRequestShape {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

export type NativeFailure = 'timeout' | 'offline' | 'blocked';

export type NativeReply = { status: number; headers: Record<string, string>; body: string } | { failure: NativeFailure };

/** The phone's HTTP call, as the bridge adapter wraps it (`CapacitorHttp.request`). */
export type NativeHttp = (options: {
  method: string;
  url: string;
  headers: Record<string, string>;
  data: string;
}) => Promise<{ status: number; headers?: Record<string, string>; data?: unknown }>;

export interface TimerClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const REAL_CLOCK: TimerClock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type NativeRequestFn = (req: NativeRequestShape, options?: { limitMs?: number }) => Promise<NativeReply>;

function messageOf(err: unknown): string {
  if (typeof err === 'string') return err;
  if (typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return '';
}

/**
 * Maps what the phone reports to C3's failure values. Timeouts first, then no-network signs; anything else
 * (refused connection, certificate or clear-text refusal, unknown) is `blocked`.
 */
export function classifyFailure(err: unknown): NativeFailure {
  const message = messageOf(err);
  if (/time(d)?[ -]?out/i.test(message)) return 'timeout';
  if (/unable to resolve host|unknownhost|no address associated|network is unreachable|no internet|offline/i.test(message)) {
    return 'offline';
  }
  return 'blocked';
}

function bodyOf(data: unknown): string {
  if (data === undefined || data === null) return '';
  return typeof data === 'string' ? data : JSON.stringify(data);
}

export function nativeRequest(http: NativeHttp, clock: TimerClock = REAL_CLOCK): NativeRequestFn {
  return (req, options) => {
    const limit = options?.limitMs ?? DEFAULT_LIMIT_MS;
    return new Promise<NativeReply>((resolve) => {
      let settled = false;
      const settle = (reply: NativeReply): void => {
        if (settled) return;
        settled = true;
        clock.clearTimeout(timer);
        resolve(reply);
      };
      const timer = clock.setTimeout(() => settle({ failure: 'timeout' }), limit);
      http({ method: req.method, url: req.url, headers: req.headers, data: req.body }).then(
        (res) => settle({ status: res.status, headers: res.headers ?? {}, body: bodyOf(res.data) }),
        (err: unknown) => settle({ failure: classifyFailure(err) }),
      );
    });
  };
}
