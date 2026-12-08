import { DOCUMENT } from '@angular/common';
import type { ElementRef} from '@angular/core';
import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, effect, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { deepLink, finishedRowText } from './format';
import { publishHeight } from './layout-var';
import type { Timer } from './timer.model';
import { TimerService } from './timer.service';

/** How many finished rows show at once; the rest are a count (W5). */
export const BANNER_ROWS = 3;

/**
 * The finished-timers banner (US4.1, US4.3, W5): under the top bar on every page, up to three rows, newest at the
 * bottom, then "+N more". Each row links to its recipe at the step and has its own Dismiss; Escape dismisses the row
 * that has focus. Focus is not moved when a row appears, and the banner announces through the shared live region (the
 * service), not `role="alert"`. It publishes its height as `--timer-banner-h`.
 */
@Component({
  selector: 'app-timer-banner',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown().length) {
      <section #root class="banner" aria-label="Finished timers" data-testid="timer-banner">
        @for (t of shown(); track t.timerKey) {
          <div class="row" data-testid="timer-banner-row" tabindex="-1" (keydown.escape)="dismiss(t)">
            <a class="text" [routerLink]="link(t).commands" [queryParams]="link(t).queryParams">{{ text(t) }}</a>
            <button type="button" class="dismiss" data-testid="timer-banner-dismiss" [attr.aria-label]="'Dismiss ' + t.stepText + ' timer'" (click)="dismiss(t)">
              Dismiss
            </button>
          </div>
        }
        @if (more() > 0) {
          <p class="more" data-testid="timer-banner-more">+{{ more() }} more</p>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .banner {
      position: fixed;
      top: var(--top-bar-h);
      left: 0;
      right: 0;
      z-index: 9;
      box-sizing: border-box;
      background: var(--mat-sys-tertiary-container, #ffe0b2);
      color: var(--mat-sys-on-tertiary-container, #4e2a00);
      border-bottom: 1px solid var(--mat-sys-outline-variant, #ddd);
      padding: 0 max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left));
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 48px;
    }
    .row + .row {
      border-top: 1px solid var(--mat-sys-outline-variant, #ddd);
    }
    .text {
      flex: 1;
      min-width: 0;
      padding: 8px 0;
      color: inherit;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .dismiss {
      flex: none;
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
    .more {
      margin: 0;
      padding: 8px 0;
      font-size: 0.9rem;
    }
    .text:focus-visible,
    .dismiss:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
  `,
})
export class TimerBanner {
  private readonly timers = inject(TimerService);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly root = viewChild<ElementRef<HTMLElement>>('root');

  /** The newest rows, oldest of them first, so the newest is at the bottom. */
  protected readonly shown = computed(() => this.timers.finished().slice(-BANNER_ROWS));
  protected readonly more = computed(() => Math.max(0, this.timers.finished().length - BANNER_ROWS));

  constructor() {
    effect((onCleanup) => {
      const el = this.root()?.nativeElement;
      if (!el) return;
      onCleanup(publishHeight(this.doc, '--timer-banner-h', el));
    });
  }

  protected link(t: Timer): ReturnType<typeof deepLink> {
    return deepLink(t.recipeId, t.stepPath);
  }

  /** "<recipe>: <step> — done", or "— finished <ago>" for a late one. Plain text, never HTML. */
  protected text(t: Timer): string {
    return finishedRowText(t, this.timers.now());
  }

  protected dismiss(t: Timer): void {
    const rows = this.shown();
    const at = rows.findIndex((r) => r.timerKey === t.timerKey);
    this.timers.dismiss(t.timerKey);
    // The row's controls are gone: focus the row that took its place, or the page when none is left.
    afterNextRender(
      () => {
        const links = this.doc.querySelectorAll<HTMLElement>('[data-testid="timer-banner-row"] a');
        const next = links[Math.min(Math.max(at, 0), links.length - 1)];
        (next ?? this.doc.querySelector<HTMLElement>('main'))?.focus();
      },
      { injector: this.injector },
    );
  }
}
