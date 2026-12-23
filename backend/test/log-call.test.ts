import { afterEach, describe, expect, it, vi } from 'vitest';
import { logCall } from '../src/log-call';

afterEach(() => vi.restoreAllMocks());

describe('logCall (NFR10.5, O1)', () => {
  it('writes one JSON line with the fixed fields', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    logCall({ route: 'POST /lists/{listId}/sends', status: 201, owner: 'o1', supermarket: 'new-world', counts: { items: 3, leftOff: 1 }, ms: 12 });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(spy.mock.calls[0]![0] as string)).toEqual({
      evt: 'history_call',
      route: 'POST /lists/{listId}/sends',
      status: 201,
      owner: 'o1',
      supermarket: 'new-world',
      counts: { items: 3, leftOff: 1 },
      ms: 12,
    });
  });

  it('leaves out the optional fields when they are not given', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    logCall({ route: 'GET /x', status: 404, owner: 'o1', ms: 1 });
    expect(Object.keys(JSON.parse(spy.mock.calls[0]![0] as string) as object).sort()).toEqual(['evt', 'ms', 'owner', 'route', 'status']);
  });

  it('drops any field outside the fixed set, even when a caller forces one in', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const sneaky = { route: 'GET /x', status: 200, owner: 'o1', ms: 1, name: 'Secret flour', counts: { items: 1, productName: 'Secret' } };
    logCall(sneaky as never);
    const line = spy.mock.calls[0]![0] as string;
    expect(line).not.toContain('Secret');
    expect(JSON.parse(line)).toMatchObject({ counts: { items: 1 } });
  });

  it('keeps only numbers in counts', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    logCall({ route: 'GET /x', status: 200, owner: 'o1', ms: 1, counts: { items: 'Secret' as never, removed: 2 } });
    expect(JSON.parse(spy.mock.calls[0]![0] as string)).toMatchObject({ counts: { removed: 2 } });
    expect(spy.mock.calls[0]![0]).not.toContain('Secret');
  });

  it('writes only through console.log, never console.error', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logCall({ route: 'GET /x', status: 500, owner: 'o1', ms: 1 });
    expect(log).toHaveBeenCalledTimes(1);
    expect(err).not.toHaveBeenCalled();
  });
});
