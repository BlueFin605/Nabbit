import { LiveAnnouncer } from '@angular/cdk/a11y';
import type { Provider } from '@angular/core';
import { TIMER_ALERTS } from '../core/timers/timer.service';
import { TIMER_STORAGE } from '../core/timers/timer-store';
import { TIMER_NOW, TIMER_TICKER } from '../core/timers/timer.model';

export const T0 = 1_800_000_000_000;

/** One fake clock for the timers: the time, and the one interval the service creates. */
export function fakeTimerClock(start = T0) {
  const clock = {
    time: start,
    fn: null as null | (() => void),
    advance(ms: number) {
      for (let left = ms; left > 0; left -= 250) {
        clock.time += Math.min(250, left);
        clock.fn?.();
      }
    },
  };
  return clock;
}

/** Providers that give the timer service a fake clock, in-memory storage and recording alerts and announcer. */
export function timerFakeProviders(clock = fakeTimerClock()) {
  const data = new Map<string, string>();
  const announce = jest.fn().mockResolvedValue(undefined);
  const alerts = { announceFinish: jest.fn(), requestPermissionOnce: jest.fn(), armAudioUnlock: jest.fn(), tick: jest.fn(), stopSound: jest.fn() };
  const providers: Provider[] = [
    {
      provide: TIMER_STORAGE,
      useValue: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
      },
    },
    { provide: TIMER_NOW, useValue: () => clock.time },
    {
      provide: TIMER_TICKER,
      useValue: {
        start: (fn: () => void) => {
          clock.fn = fn;
          return () => {
            clock.fn = null;
          };
        },
      },
    },
    { provide: TIMER_ALERTS, useValue: alerts },
    { provide: LiveAnnouncer, useValue: { announce } },
  ];
  return { providers, clock, data, announce, alerts };
}

/** A ResizeObserver a spec can trigger by hand, with `borderBoxSize`. */
export class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observe = jest.fn();
  readonly unobserve = jest.fn();
  readonly disconnect = jest.fn();
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }
  /** Reports a border-box height to the callback. */
  trigger(blockSize: number): void {
    this.callback(
      [{ borderBoxSize: [{ blockSize, inlineSize: 0 }] } as unknown as ResizeObserverEntry],
      this,
    );
  }
  static install(): void {
    FakeResizeObserver.instances = [];
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver;
  }
  static uninstall(): void {
    delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
    FakeResizeObserver.instances = [];
  }
  static last(): FakeResizeObserver {
    return FakeResizeObserver.instances[FakeResizeObserver.instances.length - 1];
  }
}
