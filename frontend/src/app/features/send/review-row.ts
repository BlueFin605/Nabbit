import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { Row, RowState } from './rows';
import { priceText } from './screen';

export type RowAction = 'swap' | 'choose' | 'skip' | 'undo' | 'retry';

/** The button that takes focus once a row has settled into each state. */
const FOCUS: Record<RowState, RowAction | null> = { searching: null, matched: 'swap', none: 'choose', failed: 'retry', skipped: 'undo' };

/** One item on the review (S5): what was found for it and what can be done about it. Every button names the item. */
@Component({
  selector: 'app-review-row',
  imports: [MatButtonModule, MatProgressSpinnerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; padding: 12px 0; border-bottom: 1px solid var(--mat-sys-outline-variant, #ccc); }
    h2 { font-size: 1rem; margin: 0 0 4px; overflow-wrap: anywhere; }
    p { margin: 0 0 4px; overflow-wrap: anywhere; }
    .product { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
    .searching { display: flex; gap: 8px; align-items: center; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { min-height: 48px; }
  `,
  template: `
    <h2>{{ row().label }}</h2>
    @switch (row().state) {
      @case ('searching') {
        <div class="searching" data-testid="row-searching">
          <mat-progress-spinner mode="indeterminate" diameter="20" aria-hidden="true" />
          <span>Searching...</span>
        </div>
      }
      @case ('matched') {
        <p class="product" data-testid="row-product">
          <span>{{ row().product?.name }} {{ row().product?.packSize }}</span>
          <span data-testid="row-price">{{ price() }}</span>
        </p>
        @if (row().usedBefore) {
          <p data-testid="row-used-before">Used before</p>
        }
      }
      @case ('none') {
        <p data-testid="row-state">No product chosen</p>
      }
      @case ('skipped') {
        <p data-testid="row-state">Skipped</p>
      }
      @case ('failed') {
        <p data-testid="row-state">{{ row().timedOut ? 'This is taking too long' : "Couldn't search for this" }}</p>
      }
    }
    <div class="actions">
      @if (row().state === 'matched') {
        <button mat-stroked-button type="button" data-action="swap" data-testid="row-swap" (click)="act('swap')">
          Swap {{ row().name }}
        </button>
        <button mat-button type="button" data-action="skip" data-testid="row-skip" (click)="act('skip')">Skip {{ row().name }}</button>
      }
      @if (row().state === 'failed' || (row().state === 'searching' && row().retrying)) {
        <button
          mat-stroked-button
          type="button"
          data-action="retry"
          data-testid="row-retry"
          [attr.aria-disabled]="row().state === 'searching'"
          (click)="act('retry')"
        >
          Try again for {{ row().name }}
        </button>
      }
      @if (row().state === 'none' || row().state === 'failed') {
        <button mat-stroked-button type="button" data-action="choose" data-testid="row-choose" (click)="act('choose')">
          Choose for {{ row().name }}
        </button>
      }
      @if (row().state === 'skipped') {
        <button mat-stroked-button type="button" data-action="undo" data-testid="row-undo" (click)="act('undo')">
          Undo skip for {{ row().name }}
        </button>
      }
    </div>
  `,
})
export class ReviewRow {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly row = input.required<Row>();
  readonly action = output<RowAction>();

  private moveFocus = false;

  constructor() {
    afterRenderEffect(() => {
      const target = FOCUS[this.row().state];
      if (!this.moveFocus || !target) return;
      this.moveFocus = false;
      this.host.nativeElement.querySelector<HTMLElement>(`[data-action="${target}"]`)?.focus();
    });
  }

  protected price(): string {
    return priceText(this.row().product?.priceCents ?? null);
  }

  protected act(action: RowAction): void {
    if (action === 'retry' && this.row().state !== 'failed') return;
    // Skip, Undo and Try again change this row under the user's focus.
    this.moveFocus = action === 'skip' || action === 'undo' || action === 'retry';
    this.action.emit(action);
  }
}
