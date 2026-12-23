import { InjectionToken } from '@angular/core';
import type { Observable, Subscription } from 'rxjs';
import { REAL_CLOCK, type TimerClock } from '../../core/native/native-request';

/** The timers and the time the flow runs on. Specs hand in one they move by hand (PD8). */
export interface SendClock extends TimerClock {
  now(): number;
}

export const SEND_CLOCK = new InjectionToken<SendClock>('SEND_CLOCK', {
  providedIn: 'root',
  factory: () => ({ ...REAL_CLOCK, now: () => Date.now() }),
});

/** Every call to Nabbit ends within this (NFR1.5). */
export const NABBIT_LIMIT_MS = 10_000;

export class TimeLimitError extends Error {
  constructor() {
    super('time limit passed');
  }
}

export function withTimeLimit<T>(work: Promise<T>, ms: number, clock: TimerClock): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = clock.setTimeout(() => reject(new TimeLimitError()), ms);
    work.then(
      (value) => {
        clock.clearTimeout(timer);
        resolve(value);
      },
      (error: Error) => {
        clock.clearTimeout(timer);
        // Passed on unchanged: an HTTP failure is not an Error instance, and the caller reads its status.
        reject(error);
      },
    );
  });
}

/** One Nabbit call with the limit; the request is dropped when the limit passes. */
export function nabbitCall<T>(source: Observable<T>, clock: TimerClock, ms: number = NABBIT_LIMIT_MS): Promise<T> {
  let subscription: Subscription | null = null;
  const work = new Promise<T>((resolve, reject) => {
    subscription = source.subscribe({
      next: resolve,
      error: reject,
      complete: () => resolve(undefined as T),
    });
  });
  return withTimeLimit(work, ms, clock).finally(() => subscription?.unsubscribe());
}
