import type { NativeRequestShape } from '../../core/native/native-request';
import { limitedRequest, SEARCH_REQUEST_LIMIT_MS } from './limited-request';

const shape: NativeRequestShape = { method: 'GET', url: '/x', headers: {}, body: '' };

describe('limited request', () => {
  it('passes the limit to every request, with the request unchanged', async () => {
    const calls: unknown[] = [];
    const inner = (req: NativeRequestShape, options?: { limitMs?: number }) => {
      calls.push([req, options]);
      return Promise.resolve({ failure: 'timeout' as const });
    };
    await expect(limitedRequest(inner, SEARCH_REQUEST_LIMIT_MS)(shape)).resolves.toEqual({ failure: 'timeout' });
    expect(calls).toEqual([[shape, { limitMs: 4000 }]]);
  });

  it('never raises a shorter limit the caller asked for', async () => {
    let seen: number | undefined;
    const inner = (_req: NativeRequestShape, options?: { limitMs?: number }) => {
      seen = options?.limitMs;
      return Promise.resolve({ failure: 'offline' as const });
    };
    await limitedRequest(inner, 4000)(shape, { limitMs: 1000 });
    expect(seen).toBe(1000);
    await limitedRequest(inner, 4000)(shape, { limitMs: 9000 });
    expect(seen).toBe(4000);
  });
});
