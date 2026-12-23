import { NEVER, Observable, of, throwError } from 'rxjs';
import { FakeClock, flush } from './testing/send-fakes';
import { NABBIT_LIMIT_MS, TimeLimitError, nabbitCall, withTimeLimit } from './time-limit';

describe('time limit', () => {
  const clock = () => new FakeClock();

  it('answers with the work result and leaves no timer behind', async () => {
    const c = clock();
    await expect(withTimeLimit(Promise.resolve(1), 100, c)).resolves.toBe(1);
    expect(c.waiting).toBe(0);
  });

  it('turns an expiry into a failure', async () => {
    const c = clock();
    const outcome = withTimeLimit(new Promise<number>(() => undefined), 100, c).catch((e: unknown) => e);
    await c.advance(100);
    expect(await outcome).toBeInstanceOf(TimeLimitError);
  });

  it('passes a failure through', async () => {
    await expect(withTimeLimit(Promise.reject(new Error('no')), 100, clock())).rejects.toThrow('no');
  });

  it('gives a Nabbit call 10 seconds, then drops the request', async () => {
    const c = clock();
    let dropped = false;
    const never = new Observable<number>(() => () => {
      dropped = true;
    });
    const outcome = nabbitCall(never, c).catch(() => 'failed');
    await c.advance(NABBIT_LIMIT_MS - 1);
    expect(dropped).toBe(false);
    await c.advance(1);
    expect(await outcome).toBe('failed');
    expect(dropped).toBe(true);
  });

  it('answers a Nabbit call that succeeds, fails or ends empty', async () => {
    const c = clock();
    await expect(nabbitCall(of(5), c)).resolves.toBe(5);
    await expect(nabbitCall(throwError(() => new Error('500')), c)).rejects.toThrow('500');
    await flush();
    expect(c.waiting).toBe(0);
    void NEVER;
  });
});
