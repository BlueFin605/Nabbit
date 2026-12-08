import { DOCUMENT } from '@angular/common';
import type { ElementRef} from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { deepLink, formatCountdown, rowLabel } from './format';
import { publishHeight } from './layout-var';
import type { Timer } from './timer.model';
import { TimerService } from './timer.service';

interface Group {
  recipeId: string;
  title: string;
  timers: Timer[];
}

/**
 * The running-timers tray (US3.2, US3.3, W4): above the bottom nav on every page while a timer is running or paused.
 * Collapsed it shows the timer that ends soonest and "+N more"; expanded it lists every running or paused timer grouped
 * by recipe, in a box that scrolls above half the screen. Each row is a link to its recipe at the step. It publishes its
 * height (expanded or not) as `--timer-tray-h`.
 */
@Component({
  selector: 'app-timer-tray',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (active().length) {
      <section #root class="tray" aria-label="Running timers" data-testid="timer-tray">
        @if (open()) {
          <div class="list" id="timer-tray-list">
            @for (g of groups(); track g.recipeId) {
              <h2 class="group">{{ g.title }}</h2>
              <ul>
                @for (t of g.timers; track t.timerKey) {
                  <li>
                    <a class="row" data-testid="timer-tray-row" [attr.aria-label]="label(t)" [routerLink]="link(t).commands" [queryParams]="link(t).queryParams">
                      <span class="clock" aria-hidden="true">{{ icon(t) }} {{ clock(t) }}</span>
                      <span class="step" aria-hidden="true">{{ t.stepText }}</span>
                    </a>
                  </li>
                }
              </ul>
            }
          </div>
        } @else {
          @if (soonest(); as t) {
            <a class="row" data-testid="timer-tray-row" [attr.aria-label]="label(t)" [routerLink]="link(t).commands" [queryParams]="link(t).queryParams">
              <span class="clock" aria-hidden="true">{{ icon(t) }} {{ clock(t) }}</span>
              <span class="step" aria-hidden="true">{{ t.recipeTitle }}: {{ t.stepText }}</span>
            </a>
          }
        }
        @if (active().length > 1) {
          <button type="button" class="toggle" data-testid="timer-tray-toggle" aria-controls="timer-tray-list" [attr.aria-expanded]="open()" (click)="toggle()">
            {{ open() ? 'Show less' : '+' + (active().length - 1) + ' more' }}
          </button>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .tray {
      position: fixed;
      bottom: var(--bottom-nav-h);
      left: 0;
      right: 0;
      z-index: 9;
      box-sizing: border-box;
      max-height: 50vh;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      background: var(--mat-sys-secondary-container, #dcedc8);
      color: var(--mat-sys-on-secondary-container, #1b5e20);
      border-top: 1px solid var(--mat-sys-outline-variant, #ddd);
      padding: 0 max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left));
    }
    @media (min-width: 900px) {
      .tray {
        left: 50%;
        right: auto;
        width: 720px;
        transform: translateX(-50%);
        border-radius: 12px 12px 0 0;
        border-left: 1px solid var(--mat-sys-outline-variant, #ddd);
        border-right: 1px solid var(--mat-sys-outline-variant, #ddd);
      }
    }
    .row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 48px;
      color: inherit;
      text-decoration: none;
    }
    .clock {
      flex: none;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .step {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .group {
      margin: 8px 0 0;
      font-size: 0.9rem;
      font-weight: 600;
      opacity: 0.85;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .toggle {
      align-self: flex-end;
      min-width: 48px;
      min-height: 48px;
      padding: 0 12px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .row:focus-visible,
    .toggle:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
  `,
})
export class TimerTray {
  private readonly timers = inject(TimerService);
  private readonly doc = inject(DOCUMENT);
  private readonly root = viewChild<ElementRef<HTMLElement>>('root');

  protected readonly active = this.timers.active;
  private readonly expanded = signal(false);
  /** The list only shows while there is more than the one timer the collapsed view already has. */
  protected readonly open = computed(() => this.expanded() && this.active().length > 1);
  /** The timer that ends soonest (the service keeps `active` in end-time order). */
  protected readonly soonest = computed(() => this.active()[0] ?? null);
  protected readonly groups = computed((): Group[] => {
    const byRecipe = new Map<string, Group>();
    for (const t of this.active()) {
      const g = byRecipe.get(t.recipeId) ?? { recipeId: t.recipeId, title: t.recipeTitle, timers: [] };
      g.timers.push(t);
      byRecipe.set(t.recipeId, g);
    }
    return [...byRecipe.values()];
  });

  constructor() {
    effect((onCleanup) => {
      const el = this.root()?.nativeElement;
      if (!el) return;
      onCleanup(publishHeight(this.doc, '--timer-tray-h', el));
    });
  }

  protected toggle(): void {
    this.expanded.update((v) => !v);
  }

  protected link(t: Timer): ReturnType<typeof deepLink> {
    return deepLink(t.recipeId, t.stepPath);
  }

  protected icon(t: Timer): string {
    return t.status === 'paused' ? '⏸' : '⏱';
  }

  protected clock(t: Timer): string {
    return formatCountdown(this.timers.remainingMs(t));
  }

  protected label(t: Timer): string {
    return rowLabel(t, this.timers.remainingMs(t));
  }
}
