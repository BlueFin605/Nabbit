import { DOCUMENT } from '@angular/common';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { Router } from '@angular/router';
import { deepLink, finishedRowText } from './format';
import { SOUND_WINDOW_MS, TIMER_NOW, type Timer, type TimerAlertsPort } from './timer.model';

/** The few Web Audio members the chime uses, so a spec can pass a fake (including one that throws). */
export interface AudioContextLike {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): {
    type: string;
    frequency: { setValueAtTime(value: number, time: number): unknown };
    connect(node: unknown): unknown;
    start(when?: number): void;
    stop(when?: number): void;
  };
  createGain(): {
    gain: { setValueAtTime(value: number, time: number): unknown; exponentialRampToValueAtTime(value: number, time: number): unknown };
    connect(node: unknown): unknown;
  };
}

/** The Notification API as the alerts use it. */
export interface NotificationApi {
  permission(): NotificationPermission;
  request(): Promise<NotificationPermission>;
  create(title: string, options: { body: string; tag: string }): { onclick: (() => void) | null; close?(): void };
}

/** The registration the installed service worker gives, as far as showing a notification goes. */
export interface SwRegistrationLike {
  showNotification(title: string, options: object): Promise<void>;
}

/** Creates the audio context. Null when the browser has no Web Audio. */
export const AUDIO_CONTEXT_FACTORY = new InjectionToken<(() => AudioContextLike) | null>('AUDIO_CONTEXT_FACTORY', {
  providedIn: 'root',
  factory: () => {
    const w = inject(DOCUMENT).defaultView as (Window & { webkitAudioContext?: new () => unknown; AudioContext?: new () => unknown }) | null;
    const Ctor = w?.AudioContext ?? w?.webkitAudioContext;
    return Ctor ? () => new Ctor() as AudioContextLike : null;
  },
});

/** `navigator.vibrate`, or null where it does not exist. */
export const VIBRATE = new InjectionToken<((pattern: number[]) => boolean) | null>('VIBRATE', {
  providedIn: 'root',
  factory: () => {
    const nav = inject(DOCUMENT).defaultView?.navigator;
    return nav && typeof nav.vibrate === 'function' ? (pattern: number[]) => nav.vibrate(pattern) : null;
  },
});

/** The Notification API, or null where it does not exist. */
export const NOTIFICATION = new InjectionToken<NotificationApi | null>('NOTIFICATION', {
  providedIn: 'root',
  factory: () => {
    const w = inject(DOCUMENT).defaultView as (Window & { Notification?: typeof Notification }) | null;
    const N = w?.Notification;
    if (!N) return null;
    return {
      permission: () => N.permission,
      request: () => N.requestPermission(),
      create: (title, options) => {
        const n = new N(title, options);
        return {
          get onclick() {
            return null;
          },
          set onclick(fn: (() => void) | null) {
            n.onclick = fn ? () => fn() : null;
          },
          close: () => n.close(),
        };
      },
    };
  },
});

/** The service worker registration, or null where there is no service worker support. */
export const SW_REGISTRATION = new InjectionToken<(() => Promise<SwRegistrationLike | undefined | null>) | null>('SW_REGISTRATION', {
  providedIn: 'root',
  factory: () => {
    const sw = inject(DOCUMENT).defaultView?.navigator?.serviceWorker;
    return sw && typeof sw.getRegistration === 'function' ? () => sw.getRegistration() : null;
  },
});

/** Whether the page is hidden right now (a hidden page gets a system notification). */
export const PAGE_HIDDEN = new InjectionToken<() => boolean>('PAGE_HIDDEN', {
  providedIn: 'root',
  factory: () => {
    const doc = inject(DOCUMENT);
    return () => doc.visibilityState === 'hidden';
  },
});

/** The chime repeats this often until 60 s after the newest finish (A2). */
const CHIME_EVERY_MS = 4000;
const VIBRATION = [200, 100, 200];
const GESTURES = ['pointerdown', 'click', 'touchend', 'keydown'] as const;

/**
 * Sound, vibration and system notifications for finished timers (A2 to A4). The only code that touches those browser
 * APIs, and every call is wrapped, so a blocked or missing API is logged and ignored while the on-screen banner and the
 * announcement still happen (FR4.4). It owns no timer: the chime repeat is driven by `tick(now)` from the service's one
 * clock. Logs name the failed step only, never a title, a step or an id (SEC-6).
 */
@Injectable({ providedIn: 'root' })
export class TimerAlerts implements TimerAlertsPort {
  private readonly doc = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly nowFn = inject(TIMER_NOW);
  private readonly audioFactory = inject(AUDIO_CONTEXT_FACTORY);
  private readonly vibrateFn = inject(VIBRATE);
  private readonly notification = inject(NOTIFICATION);
  private readonly swRegistration = inject(SW_REGISTRATION);
  private readonly hidden = inject(PAGE_HIDDEN);

  private armed = false;
  private audio: AudioContextLike | null = null;
  private asked = false;
  /** timerKey -> the end of that timer's sound window. A timer in here is part of the sound. */
  private readonly sounding = new Map<string, number>();
  private nextChimeAt = 0;
  private readonly onGesture = () => this.unlockAudio();

  /** A2: browsers block sound until the person has touched the page, so listen once for any gesture. */
  armAudioUnlock(): void {
    if (this.armed || this.audio?.state === 'running') return;
    this.armed = true;
    for (const type of GESTURES) this.doc.addEventListener(type, this.onGesture, { capture: true, passive: true });
  }

  /** A4: inside the first start tap only, and only while the permission is still undecided. Never asked twice. */
  requestPermissionOnce(): void {
    if (this.asked) return;
    try {
      const api = this.notification;
      if (!api || api.permission() !== 'default') return;
      this.asked = true;
      api.request().catch(() => this.warn('notification permission request failed'));
    } catch {
      this.warn('notification permission request failed');
    }
  }

  /** A group of timers that finished together: one vibration and one chime, and a notification for each when hidden. */
  announceFinish(timers: readonly Timer[], ctx: { now: number }): void {
    const { now } = ctx;
    const fresh = timers.filter((t) => now - (t.finishedAt ?? now) <= SOUND_WINDOW_MS);
    if (fresh.length) {
      this.vibrate();
      for (const t of fresh) this.sounding.set(t.timerKey, (t.finishedAt ?? now) + SOUND_WINDOW_MS);
      if (this.audio) this.chimeNow(now);
    }
    if (this.hidden() && this.notification?.permission() === 'granted') {
      for (const t of timers) void this.notify(t, now);
    }
  }

  /** Repeats the chime every 4 s while some finished row is inside its 60 s window. Dismissed rows drop out here (T6). */
  tick(now: number, finished: readonly Timer[]): void {
    if (this.sounding.size === 0) return;
    const present = new Set(finished.map((t) => t.timerKey));
    for (const [key, until] of this.sounding) {
      if (!present.has(key) || now > until) this.sounding.delete(key);
    }
    if (this.sounding.size === 0) {
      this.nextChimeAt = 0;
      return;
    }
    if (this.audio && now >= this.nextChimeAt) this.chimeNow(now);
  }

  stopSound(): void {
    this.sounding.clear();
    this.nextChimeAt = 0;
  }

  /**
   * A gesture: create the audio context the first time, and resume it whenever it is not running. The listeners stay
   * until the context really is running, because on iOS Safari and Android Chrome a first touch may not count as user
   * activation, but a click or touchend does. A chime owed to an earlier finish plays when the context is first made.
   */
  private unlockAudio(): void {
    let created = false;
    try {
      let ctx = this.audio;
      if (!ctx) {
        ctx = this.audioFactory?.() ?? null;
        if (!ctx) {
          this.disarm();
          return;
        }
        this.audio = ctx;
        created = true;
      }
      const audio = ctx;
      if (created || audio.state !== 'running') {
        audio
          .resume()
          .then(() => {
            if (audio.state === 'running') this.disarm();
          })
          .catch(() => this.warn('audio could not start'));
      }
      if (audio.state === 'running') this.disarm();
    } catch {
      this.warn('audio could not start');
      this.disarm();
      return;
    }
    if (!created) return;
    const now = this.nowFn();
    for (const [key, until] of this.sounding) if (now > until) this.sounding.delete(key);
    if (this.sounding.size > 0) this.chimeNow(now);
  }

  private disarm(): void {
    for (const type of GESTURES) this.doc.removeEventListener(type, this.onGesture, { capture: true });
    this.armed = false;
  }

  private chimeNow(now: number): void {
    this.nextChimeAt = now + CHIME_EVERY_MS;
    const ctx = this.audio;
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.setValueAtTime(1175, t + 0.18);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.55);
    } catch {
      this.warn('chime failed');
    }
  }

  private vibrate(): void {
    try {
      this.vibrateFn?.(VIBRATION);
    } catch {
      this.warn('vibration failed');
    }
  }

  /** The step link, built only by `deepLink` and the router (SEC-2), so each part is encoded. */
  private urlFor(timer: Timer): string {
    const link = deepLink(timer.recipeId, timer.stepPath);
    return this.router.serializeUrl(this.router.createUrlTree(link.commands, { queryParams: link.queryParams }));
  }

  /**
   * A4: through the service worker registration when there is one, with the declarative click action the Angular
   * worker reads (it keeps no handler of ours); otherwise a page notification whose click opens the same link.
   */
  private async notify(timer: Timer, now: number): Promise<void> {
    let url: string;
    try {
      url = this.urlFor(timer);
    } catch {
      this.warn('notification link failed');
      return;
    }
    const title = timer.recipeTitle;
    // The banner's wording: "— done", or "— finished 7 minutes ago" for a timer found late.
    const body = finishedRowText(timer, now).slice(`${timer.recipeTitle}: `.length);
    try {
      const registration = await this.swRegistration?.();
      if (registration) {
        await registration.showNotification(title, {
          body,
          tag: timer.timerKey,
          data: { onActionClick: { default: { operation: 'navigateLastFocusedOrOpen', url } } },
        });
        return;
      }
    } catch {
      this.warn('service worker notification failed');
    }
    try {
      const n = this.notification?.create(title, { body, tag: timer.timerKey });
      if (!n) return;
      n.onclick = () => {
        try {
          this.doc.defaultView?.focus();
          void this.router.navigateByUrl(url);
          n.close?.();
        } catch {
          this.warn('notification click failed');
        }
      };
    } catch {
      this.warn('page notification failed');
    }
  }

  private warn(what: string): void {
    console.warn(`[timers] ${what}`);
  }
}
