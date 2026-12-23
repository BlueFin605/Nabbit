import { FakeClock, deferred, flush } from './testing/send-fakes';
import { SearchQueue, type JobContext, type JobStep } from './search-queue';

const ok: JobStep = { kind: 'done', success: true };
const limited = (retryAfter?: number): JobStep => ({ kind: 'rate-limited', retryAfter });

describe('search queue', () => {
  let clock: FakeClock;
  let queue: SearchQueue;
  let delayed: boolean[];
  let started: string[];
  let timedOut: string[];
  let gaveUp: string[];
  let runs: Map<string, { resolve: (s: JobStep) => void; ctx: JobContext }>;

  beforeEach(() => {
    clock = new FakeClock();
    delayed = [];
    started = [];
    timedOut = [];
    gaveUp = [];
    runs = new Map();
    queue = new SearchQueue(clock, (d) => delayed.push(d));
  });

  const add = (key: string, front = false, startTimer = true) =>
    queue.add(
      {
        key,
        run: (ctx) => {
          started.push(key);
          if (startTimer) ctx.startTimer();
          const d = deferred<JobStep>();
          runs.set(key, { resolve: d.resolve, ctx });
          return d.promise;
        },
        timedOut: () => timedOut.push(key),
        gaveUp: () => gaveUp.push(key),
      },
      front,
    );
  const finish = async (key: string, step: JobStep = ok) => {
    runs.get(key)!.resolve(step);
    await flush();
  };

  it('runs three at a time, in list order', async () => {
    ['a', 'b', 'c', 'd', 'e'].forEach((k) => add(k));
    expect(started).toEqual(['a', 'b', 'c']);
    await finish('a');
    expect(started).toEqual(['a', 'b', 'c', 'd']);
  });

  it('a job added to the front runs before the waiting ones', async () => {
    ['a', 'b', 'c', 'd'].forEach((k) => add(k));
    add('again', true);
    await finish('a');
    expect(started[3]).toBe('again');
  });

  it('fails a row after 10 seconds, frees its place and ignores its late answer', async () => {
    ['a', 'b', 'c', 'd'].forEach((k) => add(k));
    await clock.advance(9_999);
    expect(timedOut).toEqual([]);
    const live = runs.get('a')!.ctx;
    await clock.advance(1);
    expect(timedOut).toEqual(['a', 'b', 'c']);
    expect(live.isLive()).toBe(false);
    expect(started).toContain('d');
    await finish('a', limited());
    expect(delayed).toEqual([]);
  });

  it('does not time a job until it starts its timer, and reports what is left', async () => {
    add('a', false, false);
    await clock.advance(60_000);
    expect(timedOut).toEqual([]);
    const ctx = runs.get('a')!.ctx;
    expect(ctx.remainingMs()).toBe(10_000);
    ctx.startTimer();
    await clock.advance(4_000);
    expect(ctx.remainingMs()).toBe(6_000);
  });

  it('a rate limit pauses for the given time, then runs one at a time', async () => {
    ['a', 'b', 'c', 'd', 'e'].forEach((k) => add(k));
    await finish('a', limited(7));
    expect(delayed).toEqual([true]);
    await finish('b');
    await finish('c');
    expect(started).toEqual(['a', 'b', 'c']);
    await clock.advance(7_000);
    expect(delayed).toEqual([true, false]);
    expect(started).toEqual(['a', 'b', 'c', 'a']);
    await finish('a');
    expect(started).toEqual(['a', 'b', 'c', 'a', 'd']);
  });

  it('waits 5 seconds when no time is given, and never more than 30', async () => {
    add('a');
    await finish('a', limited());
    await clock.advance(4_999);
    expect(started).toEqual(['a']);
    await clock.advance(1);
    expect(started).toEqual(['a', 'a']);
    await finish('a', limited(600));
    await clock.advance(30_000);
    expect(started).toEqual(['a', 'a', 'a']);
  });

  it('counts answers of searches already running as the same episode', async () => {
    ['a', 'b', 'c'].forEach((k) => add(k));
    await finish('a', limited());
    await finish('b', limited());
    await finish('c', limited());
    expect(gaveUp).toEqual([]);
    expect(delayed).toEqual([true]);
  });

  it('gives up after three episodes with no success between them', async () => {
    ['a', 'b'].forEach((k) => add(k));
    await finish('a', limited(1));
    await finish('b');
    await clock.advance(1_000);
    add('c');
    await finish('a', limited(1));
    await clock.advance(1_000);
    await finish('a', limited(1));
    await clock.advance(1_000);
    await finish('a', limited(1));
    expect(gaveUp).toEqual(['a', 'c']);
    expect(delayed[delayed.length - 1]).toBe(false);
    expect(clock.waiting).toBe(0);
  });

  it('a success resets the run of rate limits', async () => {
    add('a');
    await finish('a', limited(1));
    await clock.advance(1_000);
    await finish('a', limited(1));
    await clock.advance(1_000);
    await finish('a');
    add('b');
    await finish('b', limited(1));
    await clock.advance(1_000);
    expect(gaveUp).toEqual([]);
  });

  it('stops the row timer during a pause and gives a fresh 10 seconds afterwards', async () => {
    ['a', 'b'].forEach((k) => add(k));
    await clock.advance(8_000);
    await finish('a', limited(20));
    await clock.advance(20_000);
    expect(timedOut).toEqual([]);
    await clock.advance(9_999);
    expect(timedOut).toEqual([]);
    await clock.advance(1);
    expect(timedOut).toContain('b');
  });

  it('cancel and stop end jobs without calling them back', async () => {
    ['a', 'b', 'c', 'd', 'e'].forEach((k) => add(k));
    queue.cancel('d');
    queue.cancel('a');
    expect(runs.get('a')!.ctx.isLive()).toBe(false);
    expect(started).toEqual(['a', 'b', 'c', 'e']);
    queue.stop();
    expect(runs.get('e')!.ctx.isLive()).toBe(false);
    expect(clock.waiting).toBe(0);
    await finish('e', limited());
    expect(timedOut).toEqual([]);
    expect(delayed).toEqual([]);
  });

  it('a job that throws shows as given up and frees its place', async () => {
    queue.add({ key: 'x', run: () => Promise.reject(new Error('boom')), timedOut: () => undefined, gaveUp: () => gaveUp.push('x') });
    await flush();
    expect(gaveUp).toEqual(['x']);
  });
});
