import { withOneRetry } from './with-one-retry';

type R = { outcome: string };
const script = (...answers: R[]) => {
  const queue = [...answers];
  let calls = 0;
  const call = (): Promise<R> => {
    calls++;
    return Promise.resolve(queue.shift() ?? { outcome: 'ok' });
  };
  return { call, count: () => calls };
};

describe('withOneRetry', () => {
  it('returns an ok answer at once with one call', async () => {
    const s = script({ outcome: 'ok' });
    expect(await withOneRetry(s.call)).toEqual({ outcome: 'ok' });
    expect(s.count()).toBe(1);
  });

  it('retries too-slow once and returns the second answer', async () => {
    const s = script({ outcome: 'too-slow' }, { outcome: 'ok' });
    expect(await withOneRetry(s.call)).toEqual({ outcome: 'ok' });
    expect(s.count()).toBe(2);
  });

  it('retries unreachable once and returns the second answer even when it fails again', async () => {
    const s = script({ outcome: 'unreachable' }, { outcome: 'too-slow' }, { outcome: 'ok' });
    expect(await withOneRetry(s.call)).toEqual({ outcome: 'too-slow' });
    expect(s.count()).toBe(2);
  });

  it('never retries signed-out, rate-limited, changed, not-supported or an unknown name', async () => {
    for (const name of ['signed-out', 'rate-limited', 'changed', 'not-supported', 'brand-new']) {
      const s = script({ outcome: name }, { outcome: 'ok' });
      expect(await withOneRetry(s.call)).toEqual({ outcome: name });
      expect(s.count()).toBe(1);
    }
  });

  it('does not retry when the attempt is no longer current', async () => {
    const s = script({ outcome: 'too-slow' }, { outcome: 'ok' });
    expect(await withOneRetry(s.call, () => false)).toEqual({ outcome: 'too-slow' });
    expect(s.count()).toBe(1);
  });

  it('asks whether the attempt is current only after the first answer', async () => {
    let asked = 0;
    const s = script({ outcome: 'unreachable' }, { outcome: 'ok' });
    await withOneRetry(s.call, () => {
      asked++;
      return true;
    });
    expect(asked).toBe(1);
  });
});
