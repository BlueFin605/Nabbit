import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { buildSearchLink } from '@nabbit/supermarket-kit/src/link';
import { describeOutcome } from '../supermarkets/outcome-messages';
import { supermarketLabel } from '../supermarkets/supermarket-port';
import { ChangedMessage } from './changed-message';
import { SCREEN_STYLES, focusHeading } from './screen';
import type { SendOutcomeName, SupermarketId } from './send-port';
import type { SendState } from './send-runner';
import { itemCounts, unsavedItems } from './write-result';

export const DUPLICATE_WARNING = 'Sending again may make a second list. Check the supermarket app first.';

const RETRY_REASONS: readonly SendOutcomeName[] = ['ok', 'too-slow', 'unreachable', 'rate-limited', 'signed-out'];

const PART_REASONS: Partial<Record<SendOutcomeName, string>> = {
  'too-slow': 'The supermarket took too long.',
  unreachable: "No connection, or the supermarket can't be reached.",
  'rate-limited': 'The supermarket is busy.',
  'signed-out': 'Your sign-in has expired.',
  refused: 'The supermarket did not accept the rest.',
  'needs-code': "The supermarket asked for an extra code, which Nabbit can't take.",
  'not-supported': "The supermarket isn't available right now.",
};

/** The supermarket's website: the site of its search link, which the phone may hand to its app. */
export function supermarketSite(supermarket: SupermarketId): string {
  return new URL(buildSearchLink(supermarket, 'a')).origin;
}

/** S8: what happened to the send. Success is claimed only when every product was saved (D6). */
@Component({
  selector: 'app-send-result',
  imports: [MatButtonModule, ChangedMessage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [SCREEN_STYLES],
  template: `
    @if (state().kind === 'part-saved' && state().reason === 'changed') {
      <app-changed-message [label]="label()" [writeBegan]="true" (searchLinks)="searchLinks.emit()" (closed)="back.emit()" />
    } @else {
      <h1 tabindex="-1" data-testid="result-title">{{ title() }}</h1>
      @switch (state().kind) {
        @case ('all-saved') {
          <p data-testid="result-count">{{ counts().saved === 1 ? '1 item is' : counts().saved + ' items are' }} on your list</p>
          <p>"{{ state().listName }}" in the {{ label() }} app</p>
          @if (notSent().length > 0) {
            <p>Not sent ({{ notSent().length }}):</p>
            <ul data-testid="result-not-sent">
              @for (item of notSent(); track item.itemId) {
                <li>{{ item.name }}</li>
              }
            </ul>
          }
        }
        @case ('part-saved') {
          <p data-testid="result-count">{{ partCount() }}</p>
          <p data-testid="result-reason">{{ partReason() }}</p>
        }
        @case ('unknown') {
          <p>Some items may have been saved. Check the supermarket app before trying again.</p>
          <p data-testid="result-duplicate">{{ duplicateWarning }}</p>
        }
        @case ('list-gone') {
          <p>Create a new one instead?</p>
        }
        @case ('nothing-begun') {
          <p data-testid="result-reason">{{ nothingReason() }}</p>
        }
      }
    }
    @if (state().recordFailed) {
      <p data-testid="result-record-failed">Nabbit couldn't record this send. {{ duplicateWarning }}</p>
      <button mat-stroked-button type="button" data-testid="result-record-retry" (click)="retryRecord.emit()">
        Try recording again
      </button>
    }
    @if (state().choicesFailed) {
      <p data-testid="result-choices-failed">Nabbit couldn't remember some of your choices.</p>
    }
    <div role="status" aria-live="polite" data-testid="result-message">
      @if (state().message) {
        <p>{{ state().message }}</p>
      }
    </div>
    @if (!(state().kind === 'part-saved' && state().reason === 'changed')) {
      <div class="actions">
        @if (state().kind === 'all-saved') {
          <a mat-flat-button class="button" target="_blank" rel="noopener noreferrer" data-testid="result-open" [href]="site()">
            Open {{ label() }}
          </a>
        }
        @if (state().kind === 'part-saved' && state().signInNeeded) {
          <button mat-flat-button type="button" data-testid="result-sign-in" (click)="signIn.emit()">Sign in</button>
        }
        @if (canRetry()) {
          <button mat-flat-button type="button" data-testid="result-try-again" (click)="tryAgain.emit()">Try again</button>
        }
        @if (state().kind === 'list-gone') {
          <button mat-flat-button type="button" data-testid="result-create-new" (click)="createNew.emit()">Create new list</button>
          <button mat-button type="button" data-testid="result-gone-back" (click)="goneBack.emit()">Back</button>
        } @else {
          @if (state().kind === 'nothing-begun') {
            <button mat-flat-button type="button" data-testid="result-start-again" (click)="startAgain.emit()">Start again</button>
          }
          <button mat-stroked-button type="button" data-testid="result-back" (click)="back.emit()">Back to list</button>
        }
      </div>
    }
  `,
})
export class SendResult {
  readonly state = input.required<SendState>();

  readonly tryAgain = output<void>();
  readonly signIn = output<void>();
  readonly retryRecord = output<void>();
  readonly createNew = output<void>();
  readonly goneBack = output<void>();
  readonly startAgain = output<void>();
  readonly searchLinks = output<void>();
  readonly back = output<void>();

  protected readonly duplicateWarning = DUPLICATE_WARNING;
  protected readonly label = computed(() => supermarketLabel(this.state().supermarket));
  protected readonly site = computed(() => supermarketSite(this.state().supermarket));
  protected readonly counts = computed(() => itemCounts(this.state().entries, this.state().itemsSaved));
  protected readonly notSent = computed(() => [
    ...this.state().leftOff,
    ...unsavedItems(this.state().entries, this.state().itemsSaved),
  ]);
  protected readonly canRetry = computed(() => {
    const s = this.state();
    return s.kind === 'part-saved' && !s.signInNeeded && RETRY_REASONS.includes(s.reason);
  });

  protected readonly title = computed(() => {
    switch (this.state().kind) {
      case 'all-saved':
        return `Sent to ${this.label()}`;
      case 'part-saved':
        return 'Only part of your list was saved';
      case 'unknown':
        return 'Check your list';
      case 'list-gone':
        return `That list no longer exists at ${this.label()}`;
      default:
        return 'Nothing was sent';
    }
  });

  protected readonly partCount = computed(() => {
    const { saved, total } = this.counts();
    if (saved === 0) return 'The list was created but nothing was saved.';
    return `${saved} of ${total} items are on your ${this.label()} list. ${total - saved} were not saved.`;
  });

  protected readonly partReason = computed(() => {
    const s = this.state();
    if (s.signInNeeded) return PART_REASONS['signed-out'];
    return s.reason === 'signed-out' ? '' : (PART_REASONS[s.reason] ?? '');
  });

  protected readonly nothingReason = computed(() => {
    const reason = this.state().reason;
    if (reason === 'refused' || reason === 'needs-code') return "The supermarket didn't accept the list. Nothing was saved.";
    return describeOutcome(reason).message;
  });

  constructor() {
    focusHeading();
    const announcer = inject(LiveAnnouncer);
    afterNextRender(() => void announcer.announce(this.title(), 'polite'));
  }
}
