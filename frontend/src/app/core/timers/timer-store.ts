import { Injectable, InjectionToken, inject } from '@angular/core';
import {
  DAY_MS,
  MAX_DURATION_INDEX,
  MAX_DURATION_SECONDS,
  MAX_STEP_PATH,
  MAX_TIMERS,
  RANGE_LABEL_MAX,
  RECIPE_ID_PATTERN,
  STEP_TEXT_MAX,
  TIMERS_KEY,
  TITLE_MAX,
  makeTimerKey,
  type Timer,
  type TimerStatus,
} from './timer.model';

/** Where timers are kept. Defaults to `localStorage`; null when the browser refuses access to it. Specs pass a fake. */
export const TIMER_STORAGE = new InjectionToken<Storage | null>('TIMER_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  },
});

const own = (raw: object, field: string): unknown =>
  Object.prototype.hasOwnProperty.call(raw, field) ? (raw as Record<string, unknown>)[field] : undefined;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStatus = (v: unknown): v is TimerStatus => v === 'running' || v === 'paused' || v === 'finished';

/**
 * Builds a timer from untrusted data, field by field, from a fresh object (ST2). Returns null unless every rule
 * holds. Only the named fields are ever read, so `__proto__`, `constructor` and `prototype` are never copied.
 */
function rebuild(raw: unknown, now: number): Timer | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;

  const status = own(raw, 'status');
  if (!isStatus(status)) return null;
  const startedAt = own(raw, 'startedAt');
  if (!finite(startedAt)) return null;

  const durationSeconds = own(raw, 'durationSeconds');
  if (!finite(durationSeconds) || !Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > MAX_DURATION_SECONDS) {
    return null;
  }
  const recipeId = own(raw, 'recipeId');
  if (typeof recipeId !== 'string' || !RECIPE_ID_PATTERN.test(recipeId)) return null;
  const path = own(raw, 'stepPath');
  if (!Array.isArray(path) || path.length < 1 || path.length > MAX_STEP_PATH) return null;
  const stepPath: number[] = [];
  for (const n of path as unknown[]) {
    if (!finite(n) || !Number.isInteger(n) || n < 0) return null;
    stepPath.push(n);
  }
  const durationIndex = own(raw, 'durationIndex');
  if (!finite(durationIndex) || !Number.isInteger(durationIndex) || durationIndex < 0 || durationIndex > MAX_DURATION_INDEX) return null;

  const timerKey = makeTimerKey(recipeId, stepPath, durationIndex);
  if (own(raw, 'timerKey') !== timerKey) return null;

  const recipeTitle = own(raw, 'recipeTitle');
  const stepText = own(raw, 'stepText');
  if (typeof recipeTitle !== 'string' || typeof stepText !== 'string') return null;
  const rangeLabel = own(raw, 'rangeLabel');

  const base = {
    timerKey,
    recipeId,
    stepPath,
    durationIndex,
    recipeTitle: recipeTitle.slice(0, TITLE_MAX),
    stepText: stepText.slice(0, STEP_TEXT_MAX),
    durationSeconds,
    ...(typeof rangeLabel === 'string' ? { rangeLabel: rangeLabel.slice(0, RANGE_LABEL_MAX) } : {}),
    status,
    startedAt: Math.min(startedAt, now),
  };

  if (status === 'running') {
    const endsAt = own(raw, 'endsAt');
    if (!finite(endsAt)) return null;
    // T7b: an endsAt later than now + duration is clamped (clock set back, or edited data).
    return { ...base, endsAt: Math.min(endsAt, now + durationSeconds * 1000) };
  }
  if (status === 'paused') {
    const remainingMs = own(raw, 'remainingMs');
    const pausedAt = own(raw, 'pausedAt');
    if (!finite(remainingMs) || remainingMs < 0 || remainingMs > durationSeconds * 1000 || !finite(pausedAt)) return null;
    return { ...base, remainingMs, pausedAt: Math.min(pausedAt, now) };
  }
  const finishedAt = own(raw, 'finishedAt');
  if (!finite(finishedAt)) return null;
  const alertedAt = own(raw, 'alertedAt');
  if (alertedAt !== undefined && !finite(alertedAt)) return null;
  return {
    ...base,
    finishedAt: Math.min(finishedAt, now),
    ...(alertedAt !== undefined ? { alertedAt: Math.min(alertedAt, now) } : {}),
  };
}

/**
 * T7a, T7b and T7, in that order, on a list that is already valid: a running timer whose end has passed becomes
 * finished with `finishedAt = endsAt`; an end beyond now + duration is clamped; a finished timer more than 24 h after
 * `finishedAt`, or a paused one more than 24 h after `pausedAt`, is dropped. Pure: returns the same array when nothing
 * changed, so a tick that changes nothing costs no write and no signal notification.
 */
export function settle(list: readonly Timer[], now: number): { timers: readonly Timer[]; changed: boolean } {
  let changed = false;
  const out: Timer[] = [];
  for (const t of list) {
    let next = t;
    if (next.status === 'running' && next.endsAt !== undefined) {
      const cap = now + next.durationSeconds * 1000;
      if (next.endsAt > cap) {
        next = { ...next, endsAt: cap };
        changed = true;
      }
      if (next.endsAt !== undefined && next.endsAt <= now) {
        const { endsAt, ...rest } = next;
        next = { ...rest, status: 'finished', finishedAt: endsAt };
        changed = true;
      }
    }
    const dropped =
      (next.status === 'finished' && next.finishedAt !== undefined && now - next.finishedAt > DAY_MS) ||
      (next.status === 'paused' && next.pausedAt !== undefined && now - next.pausedAt > DAY_MS);
    if (dropped) {
      changed = true;
      continue;
    }
    out.push(next);
  }
  return changed ? { timers: out, changed } : { timers: list, changed };
}

/**
 * Reads and writes the one timers key. The only place that touches storage for timers. Stored data is untrusted: it
 * is rebuilt field by field on every read, and a storage failure never reaches the page (it is logged once).
 */
@Injectable({ providedIn: 'root' })
export class TimerStore {
  private readonly storage = inject(TIMER_STORAGE);
  private warned = false;

  /** The stored timers, validated and settled at `now`. A cleaned list that differs from storage is written back once. */
  read(now: number): Timer[] {
    try {
      const storage = this.requireStorage();
      const raw = storage.getItem(TIMERS_KEY);
      if (raw === null) return [];
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        storage.removeItem(TIMERS_KEY);
        return [];
      }
      if (!Array.isArray(parsed)) {
        storage.removeItem(TIMERS_KEY);
        return [];
      }
      const seen = new Set<string>();
      const valid: Timer[] = [];
      for (const element of parsed as unknown[]) {
        const t = rebuild(element, now);
        if (!t || seen.has(t.timerKey)) continue;
        seen.add(t.timerKey);
        valid.push(t);
      }
      const settled = settle(valid, now).timers;
      const kept = [...settled].sort((a, b) => a.startedAt - b.startedAt).slice(0, MAX_TIMERS);
      const timers = kept.length === settled.length ? [...settled] : kept;
      if (JSON.stringify(timers) !== raw) this.write(timers);
      return timers;
    } catch {
      this.warn();
      return [];
    }
  }

  write(timers: readonly Timer[]): void {
    try {
      this.requireStorage().setItem(TIMERS_KEY, JSON.stringify(timers));
    } catch {
      this.warn();
    }
  }

  private requireStorage(): Storage {
    if (!this.storage) throw new Error('storage unavailable');
    return this.storage;
  }

  /** Names the failed operation only: never a stored value, a title or a recipe id (SEC-6). */
  private warn(): void {
    if (this.warned) return;
    this.warned = true;
    console.warn('[timers] timer storage unavailable');
  }
}
