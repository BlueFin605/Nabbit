import type { TimerClock } from '../core/native/native-request';

/** A clock whose timers fire only when the test says so, so no spec waits. */
export function fakeTimerClock() {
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
    /** The limits (ms) of the timers that are still waiting. */
    limits: () => [...pending.values()].map((t) => t.ms),
    fireAll: () => {
      for (const [id, t] of [...pending]) {
        pending.delete(id);
        t.fn();
      }
    },
  };
}
