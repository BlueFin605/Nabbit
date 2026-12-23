import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { SCREEN_STYLES, focusHeading } from './screen';
import type { SupermarketId } from './send-port';
import type { Choice } from './send-session';

/** S3: which supermarket to send to. Nothing is selected unless the caller says so (D2). */
@Component({
  selector: 'app-choose-supermarket',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    SCREEN_STYLES,
    `
      fieldset { border: 0; margin: 0; padding: 0; }
      .choice { padding: 8px 0; }
      label { display: flex; gap: 12px; align-items: center; min-height: 48px; }
      input { width: 20px; height: 20px; }
      .state { margin: 0 0 4px 32px; }
      .change { margin-left: 32px; }
    `,
  ],
  template: `
    <h1 tabindex="-1">Send "{{ listName() }}" to</h1>
    <fieldset>
      <legend class="cdk-visually-hidden">Supermarket</legend>
      @for (c of choices(); track c.supermarket) {
        <div class="choice" [attr.data-testid]="'choice-' + c.supermarket">
          <label>
            <input
              type="radio"
              name="supermarket"
              [attr.data-testid]="'choose-' + c.supermarket"
              [attr.aria-describedby]="'state-' + c.supermarket"
              [value]="c.supermarket"
              [checked]="selected() === c.supermarket"
              [disabled]="!c.available"
              (change)="picked.emit(c.supermarket)"
            />
            {{ c.label }}
          </label>
          <p class="state" [id]="'state-' + c.supermarket">{{ stateText(c) }}</p>
          @if (c.available && c.state !== 'not-set-up') {
            <button
              mat-button
              type="button"
              class="change"
              [attr.data-testid]="'change-store-' + c.supermarket"
              [attr.aria-label]="'Change store for ' + c.label"
              (click)="changeStore.emit(c.supermarket)"
            >
              Change store
            </button>
          }
        </div>
      }
    </fieldset>
    <div role="status" aria-live="polite" data-testid="choose-message">
      @if (message()) {
        <p>{{ message() }}</p>
      }
    </div>
    <p>
      Not sending?
      <button mat-button type="button" data-testid="choose-search-links" (click)="searchLinks.emit()">Open search links</button>
    </p>
    <div class="actions">
      <button mat-flat-button type="button" data-testid="choose-continue" [disabled]="!canContinue()" (click)="proceed.emit()">
        Continue
      </button>
    </div>
  `,
})
export class ChooseSupermarket {
  readonly listName = input.required<string>();
  readonly choices = input.required<readonly Choice[]>();
  readonly selected = input<SupermarketId | null>(null);
  readonly message = input('');
  readonly connecting = input(false);

  readonly picked = output<SupermarketId>();
  readonly proceed = output<void>();
  readonly changeStore = output<SupermarketId>();
  readonly searchLinks = output<void>();

  protected readonly canContinue = computed(
    () => !this.connecting() && this.choices().some((c) => c.available && c.supermarket === this.selected()),
  );

  constructor() {
    focusHeading();
  }

  protected stateText(c: Choice): string {
    if (!c.available) return 'Not available right now';
    if (c.state === 'ready') return `Signed in - ${c.storeName ?? ''}`;
    if (c.state === 'expired') return `Sign-in expired - ${c.storeName ?? ''}`;
    return 'Not set up';
  }
}
