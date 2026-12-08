import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { formatClock, formatCountdown, startName, timerWord } from '../../core/timers/format';
import { TimerService } from '../../core/timers/timer.service';
import { makeTimerKey } from '../../core/timers/timer.model';

/** Shown under the chip when the 101st timer is refused (ST4). */
export const TIMERS_FULL_MESSAGE = 'Too many timers. Dismiss one first';
const FULL_MESSAGE_MS = 5000;

/**
 * One offered timer on a step (W1, W2): an outlined chip `⏱ 20:00` that starts the timer, then a countdown with Pause and
 * Cancel, `⏸` and the frozen time with Resume and Cancel, and `⏱ 0:00 Done` with Dismiss. State lives in `TimerService`;
 * the chip holds none. The countdown is text and not a live region, and each state has its own icon and words (NFR2).
 */
@Component({
  selector: 'app-step-timer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (status()) {
      @case ('running') {
        <span class="timer running" data-testid="step-timer" data-state="running">
          <span class="time">⏱ {{ countdown() }}</span>
          <button type="button" class="icon" data-testid="step-timer-pause" [attr.aria-label]="'Pause ' + word() + ' timer'" (click)="pause()">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" /></svg>
          </button>
          <button type="button" class="icon" data-testid="step-timer-cancel" [attr.aria-label]="'Cancel ' + word() + ' timer'" (click)="cancel()">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4 6.4 5z" /></svg>
          </button>
        </span>
      }
      @case ('paused') {
        <span class="timer paused" data-testid="step-timer" data-state="paused">
          <span class="time">⏸ {{ countdown() }} <span class="word">paused</span></span>
          <button type="button" class="icon" data-testid="step-timer-resume" [attr.aria-label]="'Resume ' + word() + ' timer'" (click)="resume()">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="M8 5v14l11-7L8 5z" /></svg>
          </button>
          <button type="button" class="icon" data-testid="step-timer-cancel" [attr.aria-label]="'Cancel ' + word() + ' timer'" (click)="cancel()">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4 6.4 5z" /></svg>
          </button>
        </span>
      }
      @case ('finished') {
        <span class="timer finished" data-testid="step-timer" data-state="finished">
          <span class="time">⏱ 0:00 <span class="word">Done</span></span>
          <button type="button" class="icon" data-testid="step-timer-dismiss" [attr.aria-label]="'Dismiss ' + word() + ' timer'" (click)="dismiss()">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4 6.4 5z" /></svg>
          </button>
        </span>
      }
      @default {
        <button type="button" class="chip" data-testid="step-timer" data-state="offered" [attr.aria-label]="name()" (click)="start()">
          <span aria-hidden="true">⏱ {{ offeredClock() }}</span>
          @if (duration().rangeLabel; as range) {
            <span class="range" aria-hidden="true">({{ range }})</span>
          }
        </button>
      }
    }
    @if (note(); as text) {
      <span class="note" role="status" data-testid="step-timer-full">{{ text }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-block;
      margin: 4px 8px 4px 0;
      vertical-align: middle;
      font-size: 1rem;
      line-height: 1.2;
    }
    .chip,
    .timer {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 48px;
      box-sizing: border-box;
      border-radius: 24px;
      font: inherit;
    }
    .chip {
      padding: 0 16px;
      cursor: pointer;
      color: var(--mat-sys-primary, #2e7d32);
      background: transparent;
      border: 1px solid var(--mat-sys-outline, #777);
    }
    .chip:hover {
      background: var(--mat-sys-surface-container, #f3f3f3);
    }
    .timer {
      padding: 0 4px 0 16px;
      background: var(--mat-sys-secondary-container, #dcedc8);
      color: var(--mat-sys-on-secondary-container, #1b5e20);
      border: 1px solid transparent;
    }
    .timer.finished {
      background: var(--mat-sys-tertiary-container, #ffe0b2);
      color: var(--mat-sys-on-tertiary-container, #4e2a00);
      font-weight: 600;
    }
    .time {
      font-variant-numeric: tabular-nums;
    }
    .word {
      font-weight: 600;
    }
    .range {
      opacity: 0.8;
      margin-left: 4px;
      font-size: 0.9em;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }
    .icon:hover {
      background: rgba(0, 0, 0, 0.08);
    }
    .chip:focus-visible,
    .icon:focus-visible {
      outline: 2px solid var(--mat-sys-primary, #2e7d32);
      outline-offset: 2px;
    }
    .note {
      display: block;
      margin-top: 4px;
      font-size: 0.9rem;
      color: var(--mat-sys-error, #b3261e);
    }
  `,
})
export class StepTimerChip {
  private readonly timers = inject(TimerService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly recipeId = input.required<string>();
  readonly recipeTitle = input.required<string>();
  readonly stepPath = input.required<readonly number[]>();
  readonly stepText = input.required<string>();
  readonly duration = input.required<{ seconds: number; rangeLabel?: string }>();
  readonly index = input.required<number>();

  private readonly key = computed(() => makeTimerKey(this.recipeId(), this.stepPath(), this.index()));
  private readonly timer = computed(() => this.timers.get(this.key()));
  protected readonly status = computed(() => this.timer()?.status ?? 'offered');
  /** The whole second to show: a computed string that does not change inside a second, so ticks repaint nothing. */
  protected readonly countdown = computed(() => {
    const t = this.timer();
    return t ? formatCountdown(this.timers.remainingMs(t)) : '';
  });
  protected readonly offeredClock = computed(() => formatClock(this.duration().seconds));
  protected readonly word = computed(() => timerWord(this.duration().seconds));
  protected readonly name = computed(() => startName(this.duration().seconds, this.duration().rangeLabel));
  protected readonly note = signal<string | null>(null);
  private noteTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearNote());
  }

  protected start(): void {
    this.clearNote();
    const d = this.duration();
    const result = this.timers.start({
      recipeId: this.recipeId(),
      recipeTitle: this.recipeTitle(),
      stepPath: this.stepPath(),
      stepText: this.stepText(),
      durationIndex: this.index(),
      durationSeconds: d.seconds,
      ...(d.rangeLabel ? { rangeLabel: d.rangeLabel } : {}),
    });
    if (result === 'started') {
      this.focusAfterRender('step-timer-pause');
    } else if (result === 'full') {
      this.note.set(TIMERS_FULL_MESSAGE);
      void this.announcer.announce(TIMERS_FULL_MESSAGE, 'polite');
      this.noteTimer = setTimeout(() => this.note.set(null), FULL_MESSAGE_MS);
    }
  }

  protected pause(): void {
    this.timers.pause(this.key());
    this.focusAfterRender('step-timer-resume');
  }

  protected resume(): void {
    this.timers.resume(this.key());
    this.focusAfterRender('step-timer-pause');
  }

  protected cancel(): void {
    this.timers.cancel(this.key());
    this.focusAfterRender('step-timer');
  }

  protected dismiss(): void {
    this.timers.dismiss(this.key());
    this.focusAfterRender('step-timer');
  }

  private clearNote(): void {
    if (this.noteTimer !== null) clearTimeout(this.noteTimer);
    this.noteTimer = null;
    this.note.set(null);
  }

  /** The control that was pressed disappears, so focus moves to its successor once the new state has rendered. */
  private focusAfterRender(testId: string): void {
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.focus(),
      { injector: this.injector },
    );
  }
}
