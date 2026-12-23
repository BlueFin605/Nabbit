import { DEFAULT_LIMIT_MS, nativeRequest, type NativeHttp, type TimerClock } from './native-request';

/** A clock whose timers fire only when the test says so, so no spec waits. */
function fakeClock() {
  let next = 1;
  const pending = new Map<number, { fn: () => void; ms: number }>();
  const clock: TimerClock = {
    setTimeout: (fn, ms) => {
      const id = next++;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      pending.delete(id as number);
    },
  };
  return {
    clock,
    pending,
    fireAll: () => {
      for (const [id, t] of [...pending]) {
        pending.delete(id);
        t.fn();
      }
    },
  };
}

const REQ = { method: 'GET', url: 'https://supermarket.example/api/stores', headers: { a: 'b' }, body: '' };

describe('nativeRequest (C3 request shape, NFR1.3)', () => {
  it('shapes a reply as { status, headers, body } with a string body', async () => {
    const http: NativeHttp = jest.fn().mockResolvedValue({ status: 200, headers: { 'x-a': '1' }, data: { ok: true } });
    const { clock } = fakeClock();
    const reply = await nativeRequest(http, clock)(REQ);
    expect(reply).toEqual({ status: 200, headers: { 'x-a': '1' }, body: '{"ok":true}' });
  });

  it('passes a string reply through unchanged and sends the request fields to the phone', async () => {
    const http = jest.fn().mockResolvedValue({ status: 429, headers: {}, data: 'slow down' });
    const { clock } = fakeClock();
    const reply = await nativeRequest(http, clock)({ ...REQ, method: 'POST', body: 'q=1' });
    expect(reply).toEqual({ status: 429, headers: {}, body: 'slow down' });
    expect(http).toHaveBeenCalledWith({ method: 'POST', url: REQ.url, headers: REQ.headers, data: 'q=1' });
  });

  it('passes an error status back as a reply, not a failure', async () => {
    const http = jest.fn().mockResolvedValue({ status: 500, headers: {}, data: '' });
    const { clock } = fakeClock();
    expect(await nativeRequest(http, clock)(REQ)).toMatchObject({ status: 500 });
  });

  it('defaults the limit to 10 seconds over the whole call and clears the timer afterwards', async () => {
    const http = jest.fn().mockResolvedValue({ status: 200, headers: {}, data: '' });
    const { clock, pending } = fakeClock();
    const spy = jest.spyOn(clock, 'setTimeout');
    await nativeRequest(http, clock)(REQ);
    expect(DEFAULT_LIMIT_MS).toBe(10_000);
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 10_000);
    expect(pending.size).toBe(0);
  });

  it('uses the caller limit when one is given', async () => {
    const http = jest.fn().mockResolvedValue({ status: 200, headers: {}, data: '' });
    const { clock } = fakeClock();
    const spy = jest.spyOn(clock, 'setTimeout');
    await nativeRequest(http, clock)(REQ, { limitMs: 3_000 });
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 3_000);
  });

  it('ends as timeout when the call is slower than the limit, and ignores a late reply', async () => {
    let resolveHttp: (v: unknown) => void = () => undefined;
    const http = jest.fn().mockReturnValue(new Promise((r) => (resolveHttp = r)));
    const { clock, fireAll } = fakeClock();
    const result = nativeRequest(http, clock)(REQ);
    fireAll();
    expect(await result).toEqual({ failure: 'timeout' });
    resolveHttp({ status: 200, headers: {}, data: 'late' });
    await Promise.resolve();
  });

  it.each([
    ['Unable to resolve host "x.example": No address associated with hostname', 'offline'],
    ['Network is unreachable', 'offline'],
    ['java.net.UnknownHostException: x.example', 'offline'],
    ['Connection refused', 'blocked'],
    ['Cleartext HTTP traffic to x not permitted', 'blocked'],
    ['SSLHandshakeException: certificate rejected', 'blocked'],
    ['connect timed out', 'timeout'],
    ['SocketTimeoutException: Read timed out', 'timeout'],
    ['something nobody planned for', 'blocked'],
  ])('maps the phone error "%s" to %s and never retries', async (message, failure) => {
    const http = jest.fn().mockRejectedValue(new Error(message));
    const { clock } = fakeClock();
    expect(await nativeRequest(http, clock)(REQ)).toEqual({ failure });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('maps a plain-object rejection (Capacitor rejects with { message })', async () => {
    const http = jest.fn().mockRejectedValue({ message: 'Unable to resolve host' });
    const { clock } = fakeClock();
    expect(await nativeRequest(http, clock)(REQ)).toEqual({ failure: 'offline' });
  });

  it('writes nothing to the console, success or failure (NFR3.2)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined),
    );
    const { clock } = fakeClock();
    await nativeRequest(jest.fn().mockResolvedValue({ status: 200, headers: {}, data: 'secret-token' }), clock)(REQ);
    await nativeRequest(jest.fn().mockRejectedValue(new Error('Connection refused secret-token')), clock)(REQ);
    for (const s of spies) {
      expect(s).not.toHaveBeenCalled();
      s.mockRestore();
    }
  });
});
