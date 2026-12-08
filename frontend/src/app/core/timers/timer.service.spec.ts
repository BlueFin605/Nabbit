import { LiveAnnouncer } from '@angular/cdk/a11y';
import { computed, effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { formatCountdown } from './format';
import { TIMER_ALERTS, TimerService } from './timer.service';
import { TimerAlerts } from './timer-alerts';
import { TIMER_STORAGE } from './timer-store';
import {
  DAY_MS,
  MAX_TIMERS,
  TIMERS_KEY,
  TIMER_NOW,
  TIMER_TICKER,
  makeTimerKey,
  type Timer,
  type TimerAlertsPort,
  type TimerSpec,
} from './timer.model';

const T0 = 1_800_000_000_000;

function fakeStorage(failOn: ('getItem' | 'setItem')[] = []) {
  const data = new Map<string, string>();
  const mocks = {
    getItem: jest.fn((k: string) => {
      if (failOn.includes('getItem')) throw new Error('blocked');
      return data.get(k) ?? null;
    }),
    setItem: jest.fn((k: string, v: string) => {
      if (failOn.includes('setItem')) throw new Error('quota');
      data.set(k, v);
    }),
    removeItem: jest.fn((k: string) => void data.delete(k)),
  };
  return { data, mocks, storage: mocks as unknown as Storage };
}

/** One clock for the whole feature: the time, plus the one interval the service is allowed to create. */
function fakeClock(start = T0) {
  const clock = {
    time: start,
    created: 0,
    stopped: 0,
    fn: null as null | (() => void),
    now: () => clock.time,
    ticker: {
      start: (fn: () => void) => {
        clock.created++;
        clock.fn = fn;
        return () => {
          clock.stopped++;
          if (clock.fn === fn) clock.fn = null;
        };
      },
    },
    /** Moves time forward in 250 ms steps, running the interval at each step the way the browser would. */
    advance(ms: number) {
      let left = ms;
      while (left > 0) {
        const step = Math.min(250, left);
        clock.time += step;
        left -= step;
        clock.fn?.();
      }
    },
    /** Moves time forward with no tick at all (a hidden, throttled page). */
    jump(ms: number) {
      clock.time += ms;
    },
  };
  return clock;
}

function fakeAlerts() {
  return {
    announceFinish: jest.fn(),
    requestPermissionOnce: jest.fn(),
    armAudioUnlock: jest.fn(),
    tick: jest.fn(),
    stopSound: jest.fn(),
  } satisfies TimerAlertsPort;
}

const spec = (over: Partial<TimerSpec> = {}): TimerSpec => ({
  recipeId: 'r1',
  recipeTitle: 'Pancakes',
  stepPath: [2, 1],
  stepText: 'Simmer 10 minutes',
  durationIndex: 0,
  durationSeconds: 600,
  ...over,
});
const keyOf = (s: TimerSpec) => makeTimerKey(s.recipeId, s.stepPath, s.durationIndex);

interface Env {
  clock: ReturnType<typeof fakeClock>;
  store: ReturnType<typeof fakeStorage>;
  alerts: ReturnType<typeof fakeAlerts>;
  announce: jest.Mock;
  service: TimerService;
}

/** A fresh app on top of `store` and `clock`, like a page load. */
function boot(store = fakeStorage(), clock = fakeClock(), alerts = fakeAlerts()): Env {
  TestBed.resetTestingModule();
  const announce = jest.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({
    providers: [
      { provide: TIMER_STORAGE, useValue: store.storage },
      { provide: TIMER_NOW, useValue: clock.now },
      { provide: TIMER_TICKER, useValue: clock.ticker },
      { provide: TIMER_ALERTS, useValue: alerts },
      { provide: LiveAnnouncer, useValue: { announce } },
    ],
  });
  return { clock, store, alerts, announce, service: TestBed.inject(TimerService) };
}

const stored = (store: ReturnType<typeof fakeStorage>) => JSON.parse(store.data.get(TIMERS_KEY) ?? '[]') as Timer[];

describe('TimerService', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  describe('wiring', () => {
    it('uses the real TimerAlerts unless a spec replaces them', () => {
      TestBed.resetTestingModule();
      expect(TestBed.inject(TIMER_ALERTS)).toBe(TestBed.inject(TimerAlerts));
    });
  });

  describe('start (T1)', () => {
    it('creates a running timer that ends at now + length and saves it', () => {
      const { service, store } = boot();
      expect(service.start(spec())).toBe('started');
      const t = service.get(keyOf(spec()));
      expect(t).toMatchObject({ status: 'running', startedAt: T0, endsAt: T0 + 600_000, recipeTitle: 'Pancakes', stepText: 'Simmer 10 minutes' });
      expect(stored(store)).toHaveLength(1);
    });

    it('keeps the range label', () => {
      const { service } = boot();
      service.start(spec({ rangeLabel: '25–30 min', durationSeconds: 1500 }));
      expect(service.timers()[0].rangeLabel).toBe('25–30 min');
    });

    it('asks for notification permission from inside the start, and announces', () => {
      const { service, alerts, announce } = boot();
      service.start(spec());
      expect(alerts.requestPermissionOnce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith('10 minute timer started', 'polite');
    });

    it('arms the audio unlock when the service is created', () => {
      const { alerts } = boot();
      expect(alerts.armAudioUnlock).toHaveBeenCalledTimes(1);
    });

    it('does nothing for a key that already exists, running, paused or finished', () => {
      const { service, clock } = boot();
      service.start(spec());
      expect(service.start(spec())).toBe('exists');
      service.pause(keyOf(spec()));
      expect(service.start(spec())).toBe('exists');
      service.resume(keyOf(spec()));
      clock.advance(601_000);
      expect(service.get(keyOf(spec()))?.status).toBe('finished');
      expect(service.start(spec())).toBe('exists');
      expect(service.timers()).toHaveLength(1);
    });

    it('ST4 / S-17: refuses the 101st timer and changes nothing', () => {
      const { service, store, announce } = boot();
      for (let i = 0; i < MAX_TIMERS; i++) expect(service.start(spec({ recipeId: `r${i}` }))).toBe('started');
      store.mocks.setItem.mockClear();
      announce.mockClear();
      expect(service.start(spec({ recipeId: 'extra' }))).toBe('full');
      expect(service.timers()).toHaveLength(MAX_TIMERS);
      expect(store.mocks.setItem).not.toHaveBeenCalled();
      expect(announce).not.toHaveBeenCalled();
    });

    it('cuts long text to what storage will keep', () => {
      const { service } = boot();
      service.start(spec({ recipeTitle: 't'.repeat(300), stepText: 's'.repeat(900) }));
      expect(service.timers()[0].recipeTitle).toHaveLength(200);
      expect(service.timers()[0].stepText).toHaveLength(500);
    });

    it('T9: many timers run at once, on different recipes, each independent', () => {
      const { service, clock } = boot();
      service.start(spec({ recipeId: 'a', durationSeconds: 60 }));
      service.start(spec({ recipeId: 'b', durationSeconds: 120 }));
      service.start(spec({ recipeId: 'a', stepPath: [0], durationSeconds: 180 }));
      clock.advance(60_000);
      expect(service.get(makeTimerKey('a', [2, 1], 0))?.status).toBe('finished');
      expect(service.get(makeTimerKey('b', [2, 1], 0))?.status).toBe('running');
      expect(service.get(makeTimerKey('a', [0], 0))?.status).toBe('running');
    });
  });

  describe('finish (T5)', () => {
    it('finishes at exactly T + D and not before, with finishedAt = endsAt', () => {
      const { service, clock } = boot();
      service.start(spec({ durationSeconds: 10 }));
      clock.advance(9_750);
      expect(service.get(keyOf(spec()))?.status).toBe('running');
      clock.jump(249);
      clock.fn?.();
      expect(service.get(keyOf(spec()))?.status).toBe('running');
      clock.jump(1);
      clock.fn?.();
      expect(service.get(keyOf(spec()))).toMatchObject({ status: 'finished', finishedAt: T0 + 10_000 });
    });

    it('uses endsAt, not the tick time, as finishedAt', () => {
      const { service, clock } = boot();
      service.start(spec({ durationSeconds: 10 }));
      clock.advance(10_000);
      clock.jump(100);
      clock.fn?.();
      expect(service.get(keyOf(spec()))?.finishedAt).toBe(T0 + 10_000);
    });

    it('alerts once, in the same tick, and records alertedAt', () => {
      const { service, clock, alerts, announce, store } = boot();
      service.start(spec({ durationSeconds: 10 }));
      announce.mockClear();
      clock.advance(10_000);
      expect(alerts.announceFinish).toHaveBeenCalledTimes(1);
      const [group, ctx] = alerts.announceFinish.mock.calls[0] as [Timer[], { now: number }];
      expect(group.map((t) => t.timerKey)).toEqual([keyOf(spec())]);
      expect(ctx.now).toBe(T0 + 10_000);
      expect(service.get(keyOf(spec()))?.alertedAt).toBe(T0 + 10_000);
      expect(stored(store)[0].alertedAt).toBe(T0 + 10_000);
      expect(announce).toHaveBeenCalledTimes(1);
      clock.advance(5000);
      expect(alerts.announceFinish).toHaveBeenCalledTimes(1);
    });

    it('A7 / S-14: two timers finishing in one tick get one group call and two announcements, in end-time order', () => {
      const { service, clock, alerts, announce } = boot();
      service.start(spec({ recipeId: 'b', durationSeconds: 10 }));
      clock.jump(100);
      service.start(spec({ recipeId: 'a', durationSeconds: 10 }));
      announce.mockClear();
      clock.jump(10_000);
      clock.fn?.();
      expect(alerts.announceFinish).toHaveBeenCalledTimes(1);
      const [group] = alerts.announceFinish.mock.calls[0] as [Timer[]];
      expect(group.map((t) => t.recipeId)).toEqual(['b', 'a']);
      expect(announce).toHaveBeenCalledTimes(2);
    });

    it('announces the finish with the saved title and step (S-12)', () => {
      const { service, clock, announce } = boot();
      service.start(spec({ durationSeconds: 5 }));
      announce.mockClear();
      clock.advance(5000);
      expect(announce).toHaveBeenCalledWith('Pancakes: Simmer 10 minutes — done', 'polite');
    });

    it('catches up when the page becomes visible again (NFR3.5)', () => {
      const { service, clock, alerts } = boot();
      service.start(spec({ durationSeconds: 60 }));
      clock.jump(10 * 60_000);
      expect(service.get(keyOf(spec()))?.status).toBe('running');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(service.get(keyOf(spec()))).toMatchObject({ status: 'finished', finishedAt: T0 + 60_000 });
      expect(alerts.announceFinish).toHaveBeenCalledTimes(1);
    });

    it('does not check on visibilitychange while the page is hidden', () => {
      const { service, clock } = boot();
      service.start(spec({ durationSeconds: 60 }));
      clock.jump(10 * 60_000);
      const spy = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      spy.mockRestore();
      expect(service.get(keyOf(spec()))?.status).toBe('running');
    });
  });

  describe('pause, resume, cancel, dismiss (T2, T3, T4, T6)', () => {
    it('pausing a timer that is already past its end finishes and alerts it instead of pausing at 0', () => {
      const { service, clock, alerts, announce } = boot();
      service.start(spec({ durationSeconds: 10 }));
      clock.jump(10_100); // past endsAt, no tick yet
      announce.mockClear();
      service.pause(keyOf(spec()));
      expect(service.get(keyOf(spec()))).toMatchObject({ status: 'finished', finishedAt: T0 + 10_000 });
      expect(alerts.announceFinish).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledTimes(1);
      expect((announce.mock.calls[0] as [string])[0]).toContain('Pancakes: Simmer 10 minutes — ');
      expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('paused'), expect.anything());
    });

    it('T2 pause stores the frozen time and pausedAt, and the timer no longer finishes', () => {
      const { service, clock, announce } = boot();
      service.start(spec());
      clock.advance(420_000);
      announce.mockClear();
      service.pause(keyOf(spec()));
      expect(service.get(keyOf(spec()))).toMatchObject({ status: 'paused', remainingMs: 180_000, pausedAt: T0 + 420_000 });
      expect(announce).toHaveBeenCalledWith('Timer paused at 3 minutes', 'polite');
      clock.advance(3_600_000);
      expect(service.get(keyOf(spec()))?.status).toBe('paused');
    });

    it('T3 resume sets endsAt from the frozen time', () => {
      const { service, clock, announce } = boot();
      service.start(spec());
      clock.advance(420_000);
      service.pause(keyOf(spec()));
      clock.advance(60_000);
      service.resume(keyOf(spec()));
      expect(announce).toHaveBeenCalledWith('Timer resumed, 3 minutes left', 'polite');
      const t = service.get(keyOf(spec()));
      expect(t).toMatchObject({ status: 'running', endsAt: T0 + 480_000 + 180_000 });
      expect(t?.remainingMs).toBeUndefined();
      expect(t?.pausedAt).toBeUndefined();
    });

    it('pause and resume are ignored from the wrong state', () => {
      const { service, announce } = boot();
      service.start(spec());
      announce.mockClear();
      service.resume(keyOf(spec()));
      expect(service.get(keyOf(spec()))?.status).toBe('running');
      service.pause(keyOf(spec()));
      announce.mockClear();
      service.pause(keyOf(spec()));
      expect(announce).not.toHaveBeenCalled();
      service.pause('nope');
      service.resume('nope');
    });

    it('T4 cancel removes a running or a paused timer, and the step can start again', () => {
      const { service, announce } = boot();
      service.start(spec());
      service.start(spec({ stepPath: [0] }));
      service.pause(keyOf(spec({ stepPath: [0] })));
      announce.mockClear();
      service.cancel(keyOf(spec()));
      service.cancel(keyOf(spec({ stepPath: [0] })));
      expect(service.timers()).toEqual([]);
      expect(announce).toHaveBeenCalledWith('Timer cancelled', 'polite');
      expect(service.start(spec())).toBe('started');
    });

    it('cancel ignores a finished timer, and dismiss ignores a running one', () => {
      const { service, clock } = boot();
      service.start(spec({ durationSeconds: 5 }));
      service.start(spec({ stepPath: [0] }));
      clock.advance(5000);
      service.cancel(keyOf(spec()));
      expect(service.get(keyOf(spec()))?.status).toBe('finished');
      service.dismiss(keyOf(spec({ stepPath: [0] })));
      expect(service.get(keyOf(spec({ stepPath: [0] })))?.status).toBe('running');
    });

    it('T6 dismiss removes a finished timer silently and tells the alerts what is left', () => {
      const { service, clock, announce, alerts } = boot();
      service.start(spec({ durationSeconds: 5 }));
      service.start(spec({ stepPath: [0], durationSeconds: 5 }));
      clock.advance(5000);
      announce.mockClear();
      alerts.tick.mockClear();
      service.dismiss(keyOf(spec()));
      expect(announce).not.toHaveBeenCalled();
      expect(service.get(keyOf(spec()))).toBeUndefined();
      expect(alerts.tick).toHaveBeenCalledTimes(1);
      const [, left] = alerts.tick.mock.calls[0] as [number, Timer[]];
      expect(left.map((t) => t.timerKey)).toEqual([keyOf(spec({ stepPath: [0] }))]);
    });
  });

  describe('derived values', () => {
    it('remainingMs is derived from endsAt, never counted (T8)', () => {
      const { service, clock } = boot();
      service.start(spec());
      const t = () => service.timers()[0];
      expect(service.remainingMs(t())).toBe(600_000);
      clock.advance(1000);
      expect(service.remainingMs(t())).toBe(599_000);
      service.pause(keyOf(spec()));
      clock.advance(60_000);
      expect(service.remainingMs(t())).toBe(599_000);
      service.resume(keyOf(spec()));
      clock.advance(599_000);
      expect(service.remainingMs(service.timers()[0])).toBe(0);
    });

    it('countFor counts running and paused timers of one recipe', () => {
      const { service, clock } = boot();
      service.start(spec({ recipeId: 'a' }));
      service.start(spec({ recipeId: 'a', stepPath: [0] }));
      service.start(spec({ recipeId: 'a', stepPath: [1], durationSeconds: 5 }));
      service.start(spec({ recipeId: 'b' }));
      service.pause(makeTimerKey('a', [0], 0));
      expect(service.countFor('a')).toBe(3);
      clock.advance(5000);
      expect(service.countFor('a')).toBe(2);
      expect(service.countFor('b')).toBe(1);
      expect(service.countFor('zzz')).toBe(0);
    });

    it('splits the list into active, finished and the tray flag, sorted by end time', () => {
      const { service, clock } = boot();
      service.start(spec({ recipeId: 'late', durationSeconds: 900 }));
      service.start(spec({ recipeId: 'soon', durationSeconds: 100 }));
      service.start(spec({ recipeId: 'done', durationSeconds: 5 }));
      expect(service.trayVisible()).toBe(true);
      clock.advance(5000);
      expect(service.timers().map((t) => t.recipeId)).toEqual(['done', 'soon', 'late']);
      expect(service.active().map((t) => t.recipeId)).toEqual(['soon', 'late']);
      expect(service.finished().map((t) => t.recipeId)).toEqual(['done']);
      service.cancel(makeTimerKey('soon', [2, 1], 0));
      service.cancel(makeTimerKey('late', [2, 1], 0));
      expect(service.trayVisible()).toBe(false);
    });

    it('W4: a paused timer is never soonest ahead of a running one', () => {
      const { service, clock } = boot();
      service.start(spec({ recipeId: 'paused', durationSeconds: 100 }));
      service.start(spec({ recipeId: 'running', durationSeconds: 900 }));
      clock.advance(20_000);
      service.pause(makeTimerKey('paused', [2, 1], 0));
      expect(service.active().map((t) => t.recipeId)).toEqual(['running', 'paused']);
    });

    it('sorts finished timers by when they finished, oldest first', () => {
      const { service, clock } = boot();
      service.start(spec({ recipeId: 'second', durationSeconds: 8 }));
      service.start(spec({ recipeId: 'first', durationSeconds: 4 }));
      clock.advance(8000);
      expect(service.finished().map((t) => t.recipeId)).toEqual(['first', 'second']);
    });
  });

  describe('persistence', () => {
    it('S-6: a running timer survives a reload and keeps counting', () => {
      const a = boot();
      a.service.start(spec());
      a.clock.advance(210_000);
      const b = boot(a.store, a.clock);
      const t = b.service.get(keyOf(spec()));
      expect(t?.status).toBe('running');
      expect(b.service.remainingMs(t!)).toBe(390_000);
      b.clock.advance(10_000);
      expect(b.service.remainingMs(b.service.get(keyOf(spec()))!)).toBe(380_000);
    });

    it('S-7: a paused timer survives a reload and resumes from where it was', () => {
      const a = boot();
      a.service.start(spec());
      a.clock.advance(420_000);
      a.service.pause(keyOf(spec()));
      a.clock.jump(5 * 60_000);
      const b = boot(a.store, a.clock);
      expect(b.service.get(keyOf(spec()))).toMatchObject({ status: 'paused', remainingMs: 180_000 });
      b.service.resume(keyOf(spec()));
      expect(b.service.get(keyOf(spec()))?.endsAt).toBe(b.clock.time + 180_000);
    });

    it('S-11: corrupt data gives no timers, removes the key and shows no error', () => {
      const store = fakeStorage();
      store.data.set(TIMERS_KEY, '[1,2');
      const { service } = boot(store);
      expect(service.timers()).toEqual([]);
      expect(store.data.has(TIMERS_KEY)).toBe(false);
    });

    it('S-9: a timer that ended 7 minutes ago while closed alerts late, once', () => {
      const a = boot();
      a.service.start(spec({ durationSeconds: 300 }));
      a.clock.jump(12 * 60_000);
      const b = boot(a.store, a.clock);
      expect(b.service.get(keyOf(spec()))).toMatchObject({ status: 'finished', finishedAt: T0 + 300_000 });
      expect(b.alerts.announceFinish).toHaveBeenCalledTimes(1);
      expect(b.service.get(keyOf(spec()))?.alertedAt).toBe(b.clock.time);
    });

    it('A6: a finished timer that already has alertedAt returns silently after a reload', () => {
      const a = boot();
      a.service.start(spec({ durationSeconds: 5 }));
      a.clock.advance(5000);
      expect(a.alerts.announceFinish).toHaveBeenCalledTimes(1);
      const b = boot(a.store, a.clock);
      expect(b.service.get(keyOf(spec()))?.status).toBe('finished');
      expect(b.alerts.announceFinish).not.toHaveBeenCalled();
      expect(b.announce).not.toHaveBeenCalled();
    });

    it('T7a: a timer that ended more than 24 h ago is dropped with no alert', () => {
      const a = boot();
      a.service.start(spec({ durationSeconds: 60 }));
      a.clock.jump(DAY_MS + 61_000);
      const b = boot(a.store, a.clock);
      expect(b.service.timers()).toEqual([]);
      expect(b.alerts.announceFinish).not.toHaveBeenCalled();
    });

    it('S-15: a finished timer is dropped 24 h after it finished, on a tick', () => {
      const { service, clock } = boot();
      service.start(spec({ durationSeconds: 5 }));
      clock.advance(5000);
      clock.advance(DAY_MS - 1000);
      expect(service.get(keyOf(spec()))?.status).toBe('finished');
      clock.advance(1250);
      expect(service.get(keyOf(spec()))).toBeUndefined();
    });

    it('a paused timer is dropped 24 h after it was paused', () => {
      const a = boot();
      a.service.start(spec());
      a.service.pause(keyOf(spec()));
      a.clock.jump(DAY_MS + 1);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(a.service.timers()).toEqual([]);
    });

    it('ST5: storage that fails still lets timers run, with one warning', () => {
      const store = fakeStorage(['getItem', 'setItem']);
      const { service, clock } = boot(store);
      service.start(spec({ durationSeconds: 5 }));
      service.start(spec({ stepPath: [0] }));
      clock.advance(5000);
      expect(service.get(keyOf(spec()))?.status).toBe('finished');
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('one clock (NFR3.6, NFR6.2, NFR3.7)', () => {
    it('creates one interval for any number of timers and stops it when none needs a clock', () => {
      const { service, clock } = boot();
      expect(clock.created).toBe(0);
      service.start(spec());
      service.start(spec({ stepPath: [0] }));
      service.start(spec({ stepPath: [1] }));
      expect(clock.created).toBe(1);
      service.cancel(keyOf(spec()));
      service.cancel(keyOf(spec({ stepPath: [0] })));
      expect(clock.stopped).toBe(0);
      service.cancel(keyOf(spec({ stepPath: [1] })));
      expect(clock.stopped).toBe(1);
    });

    it('keeps the clock while a finished timer is on screen, and stops it once dismissed', () => {
      const { service, clock } = boot();
      service.start(spec({ durationSeconds: 5 }));
      clock.advance(5000);
      expect(clock.stopped).toBe(0);
      service.dismiss(keyOf(spec()));
      expect(clock.stopped).toBe(1);
    });

    it('does not run a clock for paused timers only', () => {
      const { service, clock } = boot();
      service.start(spec());
      service.pause(keyOf(spec()));
      expect(clock.stopped).toBe(1);
      service.resume(keyOf(spec()));
      expect(clock.created).toBe(2);
    });

    it('does not write storage on a tick, and does not announce', () => {
      const { service, clock, store, announce } = boot();
      service.start(spec());
      store.mocks.setItem.mockClear();
      announce.mockClear();
      clock.advance(30_000);
      expect(store.mocks.setItem).not.toHaveBeenCalled();
      expect(announce).not.toHaveBeenCalled();
      expect(service.now()).toBe(clock.time);
    });

    it('drives the alerts from the same tick', () => {
      const { service, clock, alerts } = boot();
      service.start(spec({ durationSeconds: 5 }));
      alerts.tick.mockClear();
      clock.advance(1000);
      expect(alerts.tick).toHaveBeenCalledTimes(4);
      expect((alerts.tick.mock.calls[3] as [number, Timer[]])[0]).toBe(clock.time);
    });

    it('a display string built from the service does not change across ticks inside one second', () => {
      const { service, clock } = boot();
      service.start(spec());
      const runs: string[] = [];
      TestBed.runInInjectionContext(() => {
        const text = computed(() => {
          const t = service.timers()[0];
          return formatCountdown(service.remainingMs(t));
        });
        effect(() => void runs.push(text()));
      });
      TestBed.tick();
      expect(runs).toEqual(['10:00']);
      // Three ticks inside the first second: the string is the same, so nothing re-runs.
      for (let i = 0; i < 3; i++) {
        clock.advance(250);
        TestBed.tick();
      }
      expect(runs).toEqual(['10:00']);
      clock.advance(250);
      TestBed.tick();
      expect(runs).toEqual(['10:00', '9:59']);
      for (let i = 0; i < 3; i++) {
        clock.advance(250);
        TestBed.tick();
      }
      expect(runs).toEqual(['10:00', '9:59']);
      clock.advance(250);
      TestBed.tick();
      expect(runs).toEqual(['10:00', '9:59', '9:58']);
    });
  });
});
