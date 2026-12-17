import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Injectable, InjectionToken, inject, signal, type Signal } from '@angular/core';
import type { UnitMode } from '@nabbit/recipe-core';

/** Browser storage key for the display mode. */
export const UNITS_KEY = 'nabbit.unitMode';

/** Where the mode is kept. Defaults to `localStorage`; null when the browser refuses access to it. Specs pass a fake. */
export const UNITS_STORAGE = new InjectionToken<Storage | null>('UNITS_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  },
});

const LABELS: Record<UnitMode, string> = { metric: 'Metric', imperial: 'Imperial', original: 'As written' };

/** On-screen label for a mode. One copy, used by both controls and the announcement. */
export function unitModeLabel(mode: UnitMode): string {
  return LABELS[mode];
}

/** Only the exact three strings are accepted; anything else means "as written". */
function toMode(stored: string | null): UnitMode {
  return stored === 'metric' || stored === 'imperial' || stored === 'original' ? stored : 'original';
}

/** The app-wide units display mode. Display only: nothing is sent to the server. */
@Injectable({ providedIn: 'root' })
export class UnitsPreference {
  private readonly storage = inject(UNITS_STORAGE);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly current = signal<UnitMode>(this.read());

  /** The current mode. Read-only for callers; change it with `setMode`. */
  readonly mode: Signal<UnitMode> = this.current.asReadonly();

  /** Sets the mode. Choosing the current mode does nothing. A storage failure is swallowed; the mode still changes. */
  setMode(mode: UnitMode): void {
    if (mode === this.current()) return;
    this.current.set(mode);
    try {
      this.storage?.setItem(UNITS_KEY, mode);
    } catch {
      // Blocked or full storage: the choice holds for this session only.
    }
    try {
      void Promise.resolve(this.announcer.announce(`Units: ${unitModeLabel(mode)}`, 'polite')).catch(() => undefined);
    } catch {
      // An announcement failure must never break the change.
    }
  }

  private read(): UnitMode {
    try {
      return toMode(this.storage?.getItem(UNITS_KEY) ?? null);
    } catch {
      return 'original';
    }
  }
}
