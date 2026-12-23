import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ReviewRow, type RowAction } from './review-row';
import { rowCounts, type Row } from './rows';
import { SCREEN_STYLES, focusHeading } from './screen';
import { SendBar, type SendBarState } from './send-bar';

/** S5: the rows to check, then send. Rows keep their order while searches fill them in. */
@Component({
  selector: 'app-review',
  imports: [MatButtonModule, ReviewRow, SendBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [SCREEN_STYLES, 'ul { list-style: none; margin: 0; padding: 0; }'],
  template: `
    <h1 tabindex="-1">Check your {{ label() }} list</h1>
    <p data-testid="review-summary">{{ summary() }}</p>
    <div role="status" aria-live="polite" data-testid="review-status">
      @if (delayed()) {
        <p data-testid="review-delayed">Results are delayed</p>
      }
      @if (!online()) {
        <p data-testid="review-offline">No connection. Your confirmed rows are kept.</p>
      }
      @if (message()) {
        <p data-testid="review-message">{{ message() }}</p>
      }
    </div>
    @if (cannotCheck()) {
      <button mat-stroked-button type="button" data-testid="review-check-again" (click)="send.emit()">Try again</button>
    }
    <ul>
      @for (row of rows(); track row.id) {
        <li [attr.data-row]="row.id">
          <app-review-row [row]="row" (action)="action.emit({ id: row.id, action: $event })" />
        </li>
      }
    </ul>
    <app-send-bar
      [state]="barState()"
      [count]="counts().matched"
      [leftOff]="counts().leftOff"
      (send)="send.emit()"
      (searchLinks)="searchLinks.emit()"
    />
  `,
})
export class Review {
  readonly label = input.required<string>();
  readonly rows = input.required<readonly Row[]>();
  readonly delayed = input(false);
  readonly online = input(true);
  readonly sending = input(false);
  readonly message = input('');
  readonly cannotCheck = input(false);

  readonly action = output<{ id: string; action: RowAction }>();
  readonly send = output<void>();
  readonly searchLinks = output<void>();

  protected readonly counts = computed(() => rowCounts(this.rows()));
  protected readonly summary = computed(() => {
    const c = this.counts();
    return c.searching > 0 ? 'Searching your store...' : `${c.total === 1 ? '1 item' : `${c.total} items`} - ${c.matched} matched`;
  });
  protected readonly barState = computed<SendBarState>(() => {
    const c = this.counts();
    if (this.sending()) return 'sending';
    if (c.searching > 0) return 'counting';
    if (c.matched === 0) return 'nothing';
    return this.online() ? 'ready' : 'offline';
  });

  constructor() {
    focusHeading();
  }
}
