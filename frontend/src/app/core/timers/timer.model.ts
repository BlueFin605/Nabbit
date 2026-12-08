import { InjectionToken } from '@angular/core';

export type TimerStatus = 'running' | 'paused' | 'finished';

/** One stored step timer (functional spec 3.1). Times are milliseconds since the epoch. */
export interface Timer {
  /** `recipeId|stepPath joined by -|durationIndex`, always rebuilt from the three parts. */
  readonly timerKey: string;
  readonly recipeId: string;
  readonly stepPath: readonly number[];
  readonly durationIndex: number;
  /** Saved at start so every alert reads the same text even if the recipe is edited or deleted (A6). */
  readonly recipeTitle: string;
  readonly stepText: string;
  readonly durationSeconds: number;
  readonly rangeLabel?: string;
  readonly status: TimerStatus;
  readonly startedAt: number;
  /** Running only. */
  readonly endsAt?: number;
  /** Paused only: the frozen time left. */
  readonly remainingMs?: number;
  /** Paused only: for the 24 h paused expiry. */
  readonly pausedAt?: number;
  /** Finished only. */
  readonly finishedAt?: number;
  /** Finished only: set once the alert for this timer has been shown. */
  readonly alertedAt?: number;
}

/** What a chip hands to `TimerService.start`. */
export interface TimerSpec {
  recipeId: string;
  recipeTitle: string;
  stepPath: readonly number[];
  stepText: string;
  durationIndex: number;
  durationSeconds: number;
  rangeLabel?: string;
}

export type StartResult = 'started' | 'exists' | 'full';

/** The one versioned local-storage key (ST1). */
export const TIMERS_KEY = 'nabbit.timers.v1';
/** At most this many timers are kept (ST4). */
export const MAX_TIMERS = 100;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** The sound window after a finish (A2). */
export const SOUND_WINDOW_MS = 60_000;
export const TITLE_MAX = 200;
export const STEP_TEXT_MAX = 500;
export const RANGE_LABEL_MAX = 40;
export const MAX_DURATION_SECONDS = 86_400;
export const MAX_STEP_PATH = 8;
export const MAX_DURATION_INDEX = 19;
export const RECIPE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The identity of a timer: recipe id, step path and duration index (ADR-003). */
export function makeTimerKey(recipeId: string, stepPath: readonly number[], durationIndex: number): string {
  return `${recipeId}|${stepPath.join('-')}|${durationIndex}`;
}

/** The clock. Specs replace it with a fake. */
export const TIMER_NOW = new InjectionToken<() => number>('TIMER_NOW', {
  providedIn: 'root',
  factory: () => () => Date.now(),
});

/** The one app-wide interval (NFR3.6). `start` returns a function that stops it. Specs replace it with a fake. */
export interface TimerTicker {
  start(fn: () => void, intervalMs: number): () => void;
}
export const TIMER_TICKER = new InjectionToken<TimerTicker>('TIMER_TICKER', {
  providedIn: 'root',
  factory: () => ({
    start: (fn, intervalMs) => {
      const handle = setInterval(fn, intervalMs);
      return () => clearInterval(handle);
    },
  }),
});

/** What the service needs from the alerts (sound, vibration, notifications). Kept as an interface so the service stands alone. */
export interface TimerAlertsPort {
  /** One group of timers that finished together, in end-time order, alerted at `now`. */
  announceFinish(timers: readonly Timer[], ctx: { now: number }): void;
  /** Asks for notification permission, once. Only ever called from inside a start tap (S-13). */
  requestPermissionOnce(): void;
  /** Adds the one-time global gesture listener that unlocks audio (A2). */
  armAudioUnlock(): void;
  /** Drives the chime repeat from the service's one clock. `finished` is every finished timer still on screen. */
  tick(now: number, finished: readonly Timer[]): void;
  stopSound(): void;
}
