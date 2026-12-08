import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  AUDIO_CONTEXT_FACTORY,
  NOTIFICATION,
  PAGE_HIDDEN,
  SW_REGISTRATION,
  TimerAlerts,
  VIBRATE,
  type AudioContextLike,
  type NotificationApi,
} from './timer-alerts';
import { SOUND_WINDOW_MS, TIMER_NOW, type Timer } from './timer.model';

const NOW = 1_800_000_000_000;
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const finished = (over: Partial<Timer> = {}): Timer => ({
  timerKey: 'r1|2-1|0',
  recipeId: 'r1',
  stepPath: [2, 1],
  durationIndex: 0,
  recipeTitle: 'Pancakes',
  stepText: 'Simmer 10 minutes',
  durationSeconds: 600,
  status: 'finished',
  startedAt: NOW - 600_000,
  finishedAt: NOW,
  alertedAt: NOW,
  ...over,
});
const other = (finishedAt = NOW): Timer =>
  finished({ timerKey: 'r2|0|0', recipeId: 'r2', stepPath: [0], recipeTitle: 'Soup', stepText: 'Boil 5 minutes', finishedAt });

function fakeAudio(opts: { resumeFails?: boolean; createFails?: boolean } = {}) {
  const oscillators: { start: jest.Mock }[] = [];
  const resume = jest.fn(() => (opts.resumeFails ? Promise.reject(new Error('blocked')) : Promise.resolve()));
  const ctx: AudioContextLike = {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume,
    createOscillator: () => {
      if (opts.createFails) throw new Error('blocked');
      const osc = {
        type: 'sine',
        frequency: { setValueAtTime: jest.fn() },
        connect: jest.fn(),
        start: jest.fn(),
        stop: jest.fn(),
      };
      oscillators.push(osc);
      return osc;
    },
    createGain: () => ({ gain: { setValueAtTime: jest.fn(), exponentialRampToValueAtTime: jest.fn() }, connect: jest.fn() }),
  };
  const factory = jest.fn(() => ctx);
  return { ctx, factory, resume, chimes: () => oscillators.length };
}

function fakeNotification(initial: NotificationPermission = 'granted', requestResult: NotificationPermission = 'granted') {
  let permission = initial;
  const created: { title: string; options: Record<string, unknown>; n: { onclick: null | (() => void); close: jest.Mock } }[] = [];
  const api = {
    permission: jest.fn(() => permission),
    request: jest.fn(() => {
      permission = requestResult;
      return Promise.resolve(requestResult);
    }),
    create: jest.fn((title: string, options: Record<string, unknown>) => {
      const n = { onclick: null as null | (() => void), close: jest.fn() };
      created.push({ title, options, n });
      return n;
    }),
  };
  return { api: api as unknown as NotificationApi, mocks: api, created };
}

interface Opts {
  audio?: ReturnType<typeof fakeAudio> | null;
  vibrate?: jest.Mock | null;
  notification?: ReturnType<typeof fakeNotification> | null;
  registration?: { showNotification: jest.Mock } | null | 'rejects';
  hidden?: boolean;
}

function setup(opts: Opts = {}) {
  TestBed.resetTestingModule();
  const clock = { now: NOW };
  const audio = opts.audio === undefined ? fakeAudio() : opts.audio;
  const vibrate = opts.vibrate === undefined ? jest.fn(() => true) : opts.vibrate;
  const notification = opts.notification === undefined ? fakeNotification() : opts.notification;
  const registration = opts.registration === undefined ? null : opts.registration;
  const getRegistration =
    registration === 'rejects' ? jest.fn(() => Promise.reject(new Error('no sw'))) : jest.fn(() => Promise.resolve(registration ?? undefined));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: TIMER_NOW, useValue: () => clock.now },
      { provide: AUDIO_CONTEXT_FACTORY, useValue: audio ? audio.factory : null },
      { provide: VIBRATE, useValue: vibrate },
      { provide: NOTIFICATION, useValue: notification ? notification.api : null },
      { provide: SW_REGISTRATION, useValue: getRegistration },
      { provide: PAGE_HIDDEN, useValue: () => opts.hidden === true },
    ],
  });
  const alerts = TestBed.inject(TimerAlerts);
  const router = TestBed.inject(Router);
  const navigate = jest.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  return { alerts, clock, audio, vibrate, notification, registration, getRegistration, navigate };
}

const gesture = (type = 'pointerdown') => document.dispatchEvent(new Event(type));

describe('TimerAlerts', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  describe('requestPermissionOnce (A4, S-13)', () => {
    it('asks when the permission is still default', async () => {
      const { alerts, notification } = setup({ notification: fakeNotification('default', 'granted') });
      alerts.requestPermissionOnce();
      await flush();
      expect(notification!.mocks.request).toHaveBeenCalledTimes(1);
    });

    it.each(['granted', 'denied'] as const)('does not ask when it is already %s', (state) => {
      const { alerts, notification } = setup({ notification: fakeNotification(state) });
      alerts.requestPermissionOnce();
      expect(notification!.mocks.request).not.toHaveBeenCalled();
    });

    it('S-13: after a refusal, a later start does not ask again', async () => {
      const { alerts, notification } = setup({ notification: fakeNotification('default', 'denied') });
      alerts.requestPermissionOnce();
      await flush();
      alerts.requestPermissionOnce();
      expect(notification!.mocks.request).toHaveBeenCalledTimes(1);
    });

    it('does not ask a second time even when the prompt was dismissed and the state stays default', async () => {
      const { alerts, notification } = setup({ notification: fakeNotification('default', 'default') });
      alerts.requestPermissionOnce();
      await flush();
      alerts.requestPermissionOnce();
      expect(notification!.mocks.request).toHaveBeenCalledTimes(1);
    });

    it('asks nothing when the browser has no Notification API (AC4.2.4)', () => {
      const { alerts } = setup({ notification: null });
      expect(() => alerts.requestPermissionOnce()).not.toThrow();
    });

    it('survives a request that rejects or throws', async () => {
      const bad = fakeNotification('default');
      bad.mocks.request.mockImplementation(() => Promise.reject(new Error('nope')));
      const a = setup({ notification: bad });
      a.alerts.requestPermissionOnce();
      await flush();
      const thrower = fakeNotification('default');
      thrower.mocks.request.mockImplementation(() => {
        throw new Error('sync');
      });
      const b = setup({ notification: thrower });
      expect(() => b.alerts.requestPermissionOnce()).not.toThrow();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('sound (A2)', () => {
    it('chimes once for a group of timers finishing together, after a gesture unlocked the audio', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture();
      alerts.announceFinish([finished(), other()], { now: NOW });
      expect(audio!.chimes()).toBe(1);
    });

    it('creates the audio context on the first gesture of any kind, then removes its listeners', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      expect(audio!.factory).not.toHaveBeenCalled();
      gesture('keydown');
      expect(audio!.factory).toHaveBeenCalledTimes(1);
      expect(audio!.resume).toHaveBeenCalledTimes(1);
      gesture('pointerdown');
      gesture('touchstart');
      expect(audio!.factory).toHaveBeenCalledTimes(1);
    });

    it.each(['click', 'touchend'])('unlocks on %s, which count as user activation on touch phones', (type) => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture(type);
      expect(audio!.factory).toHaveBeenCalledTimes(1);
    });

    it('keeps listening and retries resume() while the context is still suspended', async () => {
      const audio = fakeAudio();
      (audio.ctx as { state: string }).state = 'suspended';
      const { alerts } = setup({ audio });
      alerts.armAudioUnlock();
      gesture('pointerdown');
      await flush();
      gesture('click');
      await flush();
      expect(audio.factory).toHaveBeenCalledTimes(1);
      expect(audio.resume).toHaveBeenCalledTimes(2);
      (audio.ctx as { state: string }).state = 'running';
      gesture('click');
      await flush();
      expect(audio.resume).toHaveBeenCalledTimes(2);
      gesture('click');
      expect(audio.resume).toHaveBeenCalledTimes(2);
    });

    it('arming twice adds only one listener set', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      alerts.armAudioUnlock();
      gesture();
      expect(audio!.factory).toHaveBeenCalledTimes(1);
    });

    it('a finish before any gesture is silent, then chimes at the first later gesture inside the 60 s window', () => {
      const { alerts, audio, clock } = setup();
      alerts.armAudioUnlock();
      alerts.announceFinish([finished()], { now: NOW });
      expect(audio!.chimes()).toBe(0);
      clock.now = NOW + 20_000;
      gesture();
      expect(audio!.chimes()).toBe(1);
    });

    it('a finish before any gesture does not chime at a gesture after its window has passed', () => {
      const { alerts, audio, clock } = setup();
      alerts.armAudioUnlock();
      alerts.announceFinish([finished()], { now: NOW });
      clock.now = NOW + SOUND_WINDOW_MS + 1;
      gesture();
      expect(audio!.chimes()).toBe(0);
    });

    it('repeats every 4 seconds from tick(now), until 60 seconds after the finish, with no interval of its own', () => {
      const setIntervalSpy = jest.spyOn(globalThis, 'setInterval');
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture();
      const t = finished();
      alerts.announceFinish([t], { now: NOW });
      expect(audio!.chimes()).toBe(1);
      for (let ms = 250; ms <= 80_000; ms += 250) alerts.tick(NOW + ms, [t]);
      // at 0, 4, 8 ... 60 seconds
      expect(audio!.chimes()).toBe(16);
      expect(setIntervalSpy).not.toHaveBeenCalled();
    });

    it('does not chime between repeats', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture();
      const t = finished();
      alerts.announceFinish([t], { now: NOW });
      alerts.tick(NOW + 3_999, [t]);
      expect(audio!.chimes()).toBe(1);
      alerts.tick(NOW + 4_000, [t]);
      expect(audio!.chimes()).toBe(2);
    });

    it.each([
      [0, true],
      [59_000, true],
      [60_000, true],
      [61_000, false],
      [119_000, false],
      [61 * 60_000, false],
      [25 * 3600_000, false],
    ])('A6: a timer found %d ms after it finished sounds: %s', (lateBy, sounds) => {
      const { alerts, audio, vibrate } = setup();
      alerts.armAudioUnlock();
      gesture();
      alerts.announceFinish([finished({ finishedAt: NOW - lateBy })], { now: NOW });
      expect(audio!.chimes()).toBe(sounds ? 1 : 0);
      expect(vibrate).toHaveBeenCalledTimes(sounds ? 1 : 0);
    });

    it('a late chime repeats to the end of its own window', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture();
      const t = finished({ finishedAt: NOW - 50_000 });
      alerts.announceFinish([t], { now: NOW });
      for (let ms = 250; ms <= 30_000; ms += 250) alerts.tick(NOW + ms, [t]);
      // now, +4 s, +8 s: the window ends at +10 s
      expect(audio!.chimes()).toBe(3);
    });

    it('T6: dismissing one of several rows leaves the sound going; dismissing the last stops it', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture();
      const a = finished();
      const b = other(NOW + 20_000);
      alerts.announceFinish([a], { now: NOW });
      alerts.announceFinish([b], { now: NOW + 20_000 });
      expect(audio!.chimes()).toBe(2);
      alerts.tick(NOW + 24_000, [b]);
      expect(audio!.chimes()).toBe(3);
      alerts.tick(NOW + 28_000, []);
      expect(audio!.chimes()).toBe(3);
      alerts.tick(NOW + 32_000, []);
      expect(audio!.chimes()).toBe(3);
    });

    it('with two rows, the sound lasts until the newest window ends', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture();
      const a = finished();
      const b = other(NOW + 30_000);
      alerts.announceFinish([a], { now: NOW });
      alerts.announceFinish([b], { now: NOW + 30_000 });
      const before = audio!.chimes();
      // a's window ended at +60 s, b's lasts until +90 s: still chiming at +72 s
      alerts.tick(NOW + 72_000, [a, b]);
      expect(audio!.chimes()).toBeGreaterThan(before);
      alerts.tick(NOW + 95_000, [a, b]);
      const after = audio!.chimes();
      alerts.tick(NOW + 99_000, [a, b]);
      expect(audio!.chimes()).toBe(after);
    });

    it('stopSound ends the repeat', () => {
      const { alerts, audio } = setup();
      alerts.armAudioUnlock();
      gesture();
      const t = finished();
      alerts.announceFinish([t], { now: NOW });
      alerts.stopSound();
      alerts.tick(NOW + 4_000, [t]);
      expect(audio!.chimes()).toBe(1);
    });

    it('blocked audio: a factory that throws, a context that fails, a resume that rejects, no factory at all', async () => {
      const throwing = { ...fakeAudio(), factory: jest.fn(() => { throw new Error('blocked'); }) } as unknown as ReturnType<typeof fakeAudio>;
      const a = setup({ audio: throwing });
      a.alerts.armAudioUnlock();
      expect(() => gesture()).not.toThrow();
      expect(() => a.alerts.announceFinish([finished()], { now: NOW })).not.toThrow();

      const b = setup({ audio: fakeAudio({ createFails: true }) });
      b.alerts.armAudioUnlock();
      gesture();
      expect(() => b.alerts.announceFinish([finished()], { now: NOW })).not.toThrow();

      const c = setup({ audio: fakeAudio({ resumeFails: true }) });
      c.alerts.armAudioUnlock();
      gesture();
      await flush();
      expect(() => c.alerts.announceFinish([finished()], { now: NOW })).not.toThrow();

      const d = setup({ audio: null });
      d.alerts.armAudioUnlock();
      expect(() => gesture()).not.toThrow();
      expect(() => d.alerts.announceFinish([finished()], { now: NOW })).not.toThrow();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('vibration (A3)', () => {
    it('vibrates once for a group', () => {
      const { alerts, vibrate } = setup();
      alerts.announceFinish([finished(), other()], { now: NOW });
      expect(vibrate).toHaveBeenCalledTimes(1);
      expect(vibrate).toHaveBeenCalledWith([200, 100, 200]);
    });

    it('is fine with no vibration support, or vibration that throws', () => {
      const a = setup({ vibrate: null });
      expect(() => a.alerts.announceFinish([finished()], { now: NOW })).not.toThrow();
      const b = setup({ vibrate: jest.fn(() => { throw new Error('blocked'); }) });
      expect(() => b.alerts.announceFinish([finished()], { now: NOW })).not.toThrow();
    });
  });

  describe('system notification (A4)', () => {
    it('shows through the service worker registration when the page is hidden and permission is granted', async () => {
      const registration = { showNotification: jest.fn(() => Promise.resolve()) };
      const { alerts } = setup({ hidden: true, registration });
      alerts.announceFinish([finished()], { now: NOW });
      await flush();
      expect(registration.showNotification).toHaveBeenCalledTimes(1);
    });

    it('sends exactly the declarative click payload the installed worker reads', async () => {
      const registration = { showNotification: jest.fn(() => Promise.resolve()) };
      const { alerts } = setup({ hidden: true, registration });
      alerts.announceFinish([finished()], { now: NOW });
      await flush();
      expect(registration.showNotification).toHaveBeenCalledWith('Pancakes', {
        body: 'Simmer 10 minutes — done',
        tag: 'r1|2-1|0',
        data: {
          onActionClick: {
            default: { operation: 'navigateLastFocusedOrOpen', url: '/recipes/r1?tab=instructions&step=2-1' },
          },
        },
      });
    });

    it('reads like the banner row for a timer found late', async () => {
      const registration = { showNotification: jest.fn(() => Promise.resolve()) };
      const { alerts } = setup({ hidden: true, registration });
      alerts.announceFinish([finished({ finishedAt: NOW - 7 * 60_000 })], { now: NOW });
      await flush();
      const call = registration.showNotification.mock.calls[0] as unknown as [string, { body: string }];
      expect(call[0]).toBe('Pancakes');
      expect(call[1].body).toBe('Simmer 10 minutes — finished 7 minutes ago');
    });

    it('builds the link from the router, so a tampered id is encoded and cannot break out of the path', async () => {
      const registration = { showNotification: jest.fn(() => Promise.resolve()) };
      const { alerts } = setup({ hidden: true, registration });
      alerts.announceFinish([finished({ recipeId: 'x/../<script>?a=b#c' })], { now: NOW });
      await flush();
      const options = registration.showNotification.mock.calls[0] as unknown as [string, { data: { onActionClick: { default: { url: string } } } }];
      const url = options[1].data.onActionClick.default.url;
      expect(url.startsWith('/recipes/')).toBe(true);
      expect(url).not.toMatch(/[<>#]|\.\.\//);
      expect(url.split('?')).toHaveLength(2);
    });

    it('falls back to a page notification whose click focuses the window and navigates to the same link', async () => {
      const { alerts, notification, navigate } = setup({ hidden: true, registration: null });
      const focus = jest.spyOn(window, 'focus').mockImplementation(() => undefined);
      alerts.announceFinish([finished()], { now: NOW });
      await flush();
      expect(notification!.created).toHaveLength(1);
      const { title, options, n } = notification!.created[0];
      expect(title).toBe('Pancakes');
      expect(options).toEqual({ body: 'Simmer 10 minutes — done', tag: 'r1|2-1|0' });
      n.onclick?.();
      expect(focus).toHaveBeenCalled();
      expect(navigate).toHaveBeenCalledWith('/recipes/r1?tab=instructions&step=2-1');
      expect(n.close).toHaveBeenCalled();
    });

    it('falls back too when the registration lookup fails', async () => {
      const { alerts, notification } = setup({ hidden: true, registration: 'rejects' });
      alerts.announceFinish([finished()], { now: NOW });
      await flush();
      expect(notification!.created).toHaveLength(1);
    });

    it('falls back when showNotification itself fails', async () => {
      const registration = { showNotification: jest.fn(() => Promise.reject(new Error('no'))) };
      const { alerts, notification } = setup({ hidden: true, registration });
      alerts.announceFinish([finished()], { now: NOW });
      await flush();
      expect(notification!.created).toHaveLength(1);
    });

    it.each([
      ['the page is visible', { hidden: false }],
      ['permission is not granted', { hidden: true, notification: fakeNotification('default') }],
      ['permission is denied', { hidden: true, notification: fakeNotification('denied') }],
    ])('shows nothing when %s', async (_name, opts) => {
      const registration = { showNotification: jest.fn(() => Promise.resolve()) };
      const { alerts, notification } = setup({ registration, ...opts });
      alerts.announceFinish([finished()], { now: NOW });
      await flush();
      expect(registration.showNotification).not.toHaveBeenCalled();
      expect(notification?.created ?? []).toHaveLength(0);
    });

    it('with no Notification API and no registration, nothing happens and nothing throws', async () => {
      const { alerts } = setup({ hidden: true, notification: null, registration: null });
      expect(() => alerts.announceFinish([finished()], { now: NOW })).not.toThrow();
      await flush();
    });

    it('shows one notification per timer in the group, even when the sound window has passed', async () => {
      const registration = { showNotification: jest.fn(() => Promise.resolve()) };
      const { alerts } = setup({ hidden: true, registration });
      alerts.announceFinish([finished({ finishedAt: NOW - 5 * 60_000 }), other()], { now: NOW });
      await flush();
      expect(registration.showNotification).toHaveBeenCalledTimes(2);
    });
  });
});
