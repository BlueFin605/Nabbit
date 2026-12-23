import { SerialQueue } from './serial-queue';
import { AttemptGate } from './attempt-gate';
import { deferred } from './testing/supermarket-fakes';

describe('SerialQueue', () => {
  it('runs jobs of one key one at a time, in order', async () => {
    const q = new SerialQueue();
    const log: string[] = [];
    const gate = deferred<void>();
    const a = q.run('k', async () => {
      log.push('a start');
      await gate.promise;
      log.push('a end');
    });
    const b = q.run('k', () => {
      log.push('b');
      return Promise.resolve();
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['a start']);
    gate.resolve();
    await Promise.all([a, b]);
    expect(log).toEqual(['a start', 'a end', 'b']);
  });

  it('does not make different keys wait for each other', async () => {
    const q = new SerialQueue();
    const gate = deferred<void>();
    void q.run('one', () => gate.promise);
    const done = await q.run('two', () => Promise.resolve('two done'));
    expect(done).toBe('two done');
    gate.resolve();
  });

  it('passes a result back and keeps going after a job fails', async () => {
    const q = new SerialQueue();
    await expect(q.run('k', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(q.run('k', () => Promise.resolve(7))).resolves.toBe(7);
  });

  it('interleaving: a sign-in write and a late signed-out rewrite started together leave the newer sign-in', async () => {
    const q = new SerialQueue();
    let stored = { connectionId: 'old', token: 'old-token' as string | null };
    const slowRead = deferred<void>();
    // the new sign-in writes a newer connection; its read is slow
    const signIn = q.run('k', async () => {
      await slowRead.promise;
      stored = { connectionId: 'new', token: 'new-token' };
    });
    // a late "signed out" for the OLD connection arrives at the same time and checks the id inside its job
    const lateSignedOut = q.run('k', () => {
      if (stored.connectionId === 'old') stored = { ...stored, token: null };
      return Promise.resolve();
    });
    slowRead.resolve();
    await Promise.all([signIn, lateSignedOut]);
    expect(stored).toEqual({ connectionId: 'new', token: 'new-token' });
  });
});

describe('AttemptGate', () => {
  it('numbers attempts per supermarket and kind and says which one is current', () => {
    const g = new AttemptGate();
    const first = g.begin('new-world', 'setup');
    expect(g.isCurrent('new-world', 'setup', first)).toBe(true);
    const second = g.begin('new-world', 'setup');
    expect(second).toBeGreaterThan(first);
    expect(g.isCurrent('new-world', 'setup', first)).toBe(false);
    expect(g.isCurrent('new-world', 'setup', second)).toBe(true);
  });

  it('keeps supermarkets and kinds apart', () => {
    const g = new AttemptGate();
    const nw = g.begin('new-world', 'setup');
    g.begin('paknsave', 'setup');
    g.begin('new-world', 'check');
    expect(g.isCurrent('new-world', 'setup', nw)).toBe(true);
  });

  it('invalidate drops the running attempt without starting one', () => {
    const g = new AttemptGate();
    const n = g.begin('paknsave', 'disconnect');
    g.invalidate('paknsave', 'disconnect');
    expect(g.isCurrent('paknsave', 'disconnect', n)).toBe(false);
  });

  it('an attempt that was never begun is not current', () => {
    expect(new AttemptGate().isCurrent('new-world', 'check', 1)).toBe(false);
  });
});
