import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { finishedRowText, spokenDuration, timerWord } from './format';
import { TimerAlerts } from './timer-alerts';
import { TimerStore, settle } from './timer-store';
import {
  MAX_TIMERS,
  RANGE_LABEL_MAX,
  STEP_TEXT_MAX,
  TIMER_NOW,
  TIMER_TICKER,
  TITLE_MAX,
  makeTimerKey,
  type StartResult,
  type Timer,
  type TimerAlertsPort,
  type TimerSpec,
} from './timer.model';

/** The ONE interval (NFR3.6): 250 ms. */
const TICK_MS = 250;

/** What the service alerts through: the real alerts by default, and a token so specs pass fakes. */
export const TIMER_ALERTS = new InjectionToken<TimerAlertsPort>('TIMER_ALERTS', {
  providedIn: 'root',
  factory: () => inject(TimerAlerts),
});

/** When a timer ends, or would end if it were resumed now: the order of the lists. */
function endKey(t: Timer): number {
  if (t.status === 'running') return t.endsAt ?? 0;
  if (t.status === 'paused') return (t.pausedAt ?? 0) + (t.remainingMs ?? 0);
  return t.finishedAt ?? 0;
}

const byEnd = (a: Timer, b: Timer): number =>
  endKey(a) - endKey(b) || a.startedAt - b.startedAt || a.timerKey.localeCompare(b.timerKey);

/**
 * All step timers of the app. One interval drives everything while a timer is running or a finished one is on screen;
 * remaining time is always derived from `endsAt`, never counted down, so a reload, a throttled tab or a long sleep
 * cannot drift (NFR3). Persists after every state change and never on a tick that changes nothing.
 */
@Injectable({ providedIn: 'root' })
export class TimerService {
  private readonly store = inject(TimerStore);
  private readonly alerts = inject(TIMER_ALERTS);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly nowFn = inject(TIMER_NOW);
  private readonly ticker = inject(TIMER_TICKER);
  private readonly doc = inject(DOCUMENT);

  private readonly list = signal<readonly Timer[]>([]);
  /** All timers, by end time. */
  readonly timers = this.list.asReadonly();
  /** The exact time of the last tick or change. Rows read it through a computed string, so only a changed second repaints. */
  readonly now = signal(this.nowFn());
  /** Running and paused timers: running ones by when they end, then paused ones (which end at nothing), so the soonest is always a running one. */
  readonly active = computed(() => {
    const live = this.list().filter((t) => t.status !== 'finished');
    return [...live.filter((t) => t.status === 'running'), ...live.filter((t) => t.status === 'paused')];
  });
  /** Finished timers, the one that finished first at the top. */
  readonly finished = computed(() =>
    this.list()
      .filter((t) => t.status === 'finished')
      .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0) || byEnd(a, b)),
  );
  /** Lets the shell lift snackbars above the tray. */
  readonly trayVisible = computed(() => this.active().length > 0);
  private readonly byKey = computed(() => new Map(this.list().map((t) => [t.timerKey, t])));

  private stopClock: (() => void) | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.list.set([...this.store.read(this.nowFn())].sort(byEnd));
    this.now.set(this.nowFn());
    this.alerts.armAudioUnlock();

    // ST3: a timer that ended in the background finishes and alerts as soon as the page is shown again.
    const onShown = () => {
      if (this.doc.visibilityState === 'visible') this.tick();
    };
    const win = this.doc.defaultView;
    this.doc.addEventListener('visibilitychange', onShown);
    win?.addEventListener('pageshow', onShown);
    destroyRef.onDestroy(() => {
      this.doc.removeEventListener('visibilitychange', onShown);
      win?.removeEventListener('pageshow', onShown);
      this.stopClock?.();
      this.stopClock = null;
    });

    // Timers found finished on load (T7a) alert late, once (A6).
    this.alertNewlyFinished(this.nowFn());
    this.syncClock();
  }

  get(timerKey: string): Timer | undefined {
    return this.byKey().get(timerKey);
  }

  /** Running or paused timers of one recipe: what the Instructions tab label counts (W3). */
  countFor(recipeId: string): number {
    return this.active().filter((t) => t.recipeId === recipeId).length;
  }

  /** T8: derived from the clock and the stored times, never a counter. */
  remainingMs(timer: Timer): number {
    if (timer.status === 'running') return Math.max(0, (timer.endsAt ?? 0) - this.now());
    if (timer.status === 'paused') return timer.remainingMs ?? 0;
    return 0;
  }

  /** T1 and ST4. */
  start(spec: TimerSpec): StartResult {
    const timerKey = makeTimerKey(spec.recipeId, spec.stepPath, spec.durationIndex);
    if (this.byKey().has(timerKey)) return 'exists';
    if (this.list().length >= MAX_TIMERS) return 'full';
    const now = this.nowFn();
    const timer: Timer = {
      timerKey,
      recipeId: spec.recipeId,
      stepPath: [...spec.stepPath],
      durationIndex: spec.durationIndex,
      recipeTitle: spec.recipeTitle.slice(0, TITLE_MAX),
      stepText: spec.stepText.slice(0, STEP_TEXT_MAX),
      durationSeconds: spec.durationSeconds,
      ...(spec.rangeLabel ? { rangeLabel: spec.rangeLabel.slice(0, RANGE_LABEL_MAX) } : {}),
      status: 'running',
      startedAt: now,
      endsAt: now + spec.durationSeconds * 1000,
    };
    this.commit([...this.list(), timer], now);
    // Inside the tap that started the timer, so the browser accepts the permission prompt (S-13).
    this.safely(() => this.alerts.requestPermissionOnce());
    this.say(`${timerWord(spec.durationSeconds)} timer started`);
    return 'started';
  }

  /** T2. */
  pause(timerKey: string): void {
    const t = this.get(timerKey);
    if (!t || t.status !== 'running') return;
    const now = this.nowFn();
    // Already at its end but not yet ticked: it has finished, so settle and alert it instead of pausing at 0.
    if ((t.endsAt ?? 0) <= now) {
      this.tick();
      return;
    }
    const { endsAt, ...rest } = t;
    const remainingMs = Math.max(0, (endsAt ?? now) - now);
    this.replace({ ...rest, status: 'paused', remainingMs, pausedAt: now }, now);
    this.say(`Timer paused at ${spokenDuration(Math.ceil(remainingMs / 1000))}`);
  }

  /** T3. */
  resume(timerKey: string): void {
    const t = this.get(timerKey);
    if (!t || t.status !== 'paused') return;
    const now = this.nowFn();
    const { remainingMs, pausedAt, ...rest } = t;
    void pausedAt;
    this.replace({ ...rest, status: 'running', endsAt: now + (remainingMs ?? 0) }, now);
    this.say(`Timer resumed, ${spokenDuration(Math.ceil((remainingMs ?? 0) / 1000))} left`);
  }

  /** T4. */
  cancel(timerKey: string): void {
    const t = this.get(timerKey);
    if (!t || t.status === 'finished') return;
    this.remove(t);
    this.say('Timer cancelled');
  }

  /** T6. Silent. The sound stops when no finished timer is left inside its window (A2). */
  dismiss(timerKey: string): void {
    const t = this.get(timerKey);
    if (!t || t.status !== 'finished') return;
    this.remove(t);
    const now = this.nowFn();
    this.safely(() => this.alerts.tick(now, this.finished()));
  }

  /** One pass of the clock: finish what has ended, expire what is old, alert, and repaint. */
  private tick(): void {
    const now = this.nowFn();
    this.now.set(now);
    const settled = settle(this.list(), now);
    if (settled.changed) {
      this.list.set([...settled.timers].sort(byEnd));
      this.store.write(this.list());
    }
    this.alertNewlyFinished(now);
    this.safely(() => this.alerts.tick(now, this.finished()));
    this.syncClock();
  }

  /** A finished timer with no `alertedAt` has not been alerted yet; every alert path sets it (A6). */
  private alertNewlyFinished(now: number): void {
    const fresh = this.list()
      .filter((t) => t.status === 'finished' && t.alertedAt === undefined)
      .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0) || byEnd(a, b));
    if (!fresh.length) return;
    const keys = new Set(fresh.map((t) => t.timerKey));
    const stamped = this.list().map((t) => (keys.has(t.timerKey) ? { ...t, alertedAt: now } : t));
    this.list.set(stamped);
    this.store.write(stamped);
    const group = fresh.map((t) => ({ ...t, alertedAt: now }));
    this.safely(() => this.alerts.announceFinish(group, { now }));
    for (const t of group) {
      this.say(finishedRowText(t, now));
    }
  }

  private replace(next: Timer, now: number): void {
    this.commit(
      this.list().map((t) => (t.timerKey === next.timerKey ? next : t)),
      now,
    );
  }

  private remove(timer: Timer): void {
    this.commit(
      this.list().filter((t) => t.timerKey !== timer.timerKey),
      this.nowFn(),
    );
  }

  /** Every state change: sort, save, and keep the clock only while something needs it. */
  private commit(next: readonly Timer[], now: number): void {
    this.list.set([...next].sort(byEnd));
    this.now.set(now);
    this.store.write(this.list());
    this.syncClock();
  }

  /** A timer needs the clock while it is running, and while a finished one is on screen (its "ago" text, chime and expiry). */
  private syncClock(): void {
    const needed = this.list().some((t) => t.status !== 'paused');
    if (needed && !this.stopClock) {
      this.stopClock = this.ticker.start(() => this.tick(), TICK_MS);
    } else if (!needed && this.stopClock) {
      this.stopClock();
      this.stopClock = null;
    }
  }

  /** The polite live region (A5). Called on a state change only, never from a tick, and never throws. */
  private say(text: string): void {
    this.safely(() => {
      void Promise.resolve(this.announcer.announce(text, 'polite')).catch(() => undefined);
    });
  }

  private safely(fn: () => void): void {
    try {
      fn();
    } catch {
      console.warn('[timers] an alert step failed');
    }
  }
}
