import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import type { OfferedAction } from './outcome-messages';
import { filterStores } from './store-filter';
import type { Store } from './supermarket-port';

export interface StoreStepError {
  message: string;
  action: OfferedAction;
}

let nextId = 0;

/**
 * Step 2 of S4: pick a store (W3). Locked ("Sign in first") until step 1 is done; then shows one of three different
 * views for the list (loading, empty, error) or the list itself, filtered on the phone (PD3, D9). Presentational.
 */
@Component({
  selector: 'app-store-step',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; }
    fieldset { border: 0; padding: 0; margin: 0 0 16px; min-width: 0; }
    legend { font-weight: 600; margin-bottom: 8px; }
    .store { display: flex; gap: 12px; align-items: flex-start; min-height: 48px; padding: 8px 0; overflow-wrap: anywhere; }
    .store input { width: 24px; height: 24px; flex: none; margin-top: 2px; }
    .search { display: flex; flex-direction: column; gap: 4px; margin: 0 0 16px; }
    .search input { min-height: 48px; box-sizing: border-box; padding: 0 12px; font: inherit; }
    .error { font-weight: 600; }
    button { min-height: 48px; }
  `,
  template: `
    @if (locked()) {
      <p data-testid="store-locked">Sign in first</p>
    } @else if (loading()) {
      <p role="status" data-testid="store-loading">Loading stores</p>
    } @else if (error(); as problem) {
      <p class="error" role="status" data-testid="store-error">{{ problem.message }}</p>
      @if (problem.action === 'try-again') {
        <button mat-stroked-button type="button" data-testid="store-retry" (click)="retry.emit()">Try again</button>
      }
      @if (problem.action === 'sign-in') {
        <button mat-stroked-button type="button" data-testid="store-sign-in" (click)="signIn.emit()">Sign in</button>
      }
    } @else if (stores().length === 0) {
      <p role="status" data-testid="store-empty">No stores found for this account</p>
      <button mat-stroked-button type="button" data-testid="store-retry" (click)="retry.emit()">Try again</button>
    } @else {
      <div class="search">
        <label [for]="searchId">Search stores</label>
        <input [id]="searchId" type="search" autocomplete="off" [value]="filter()" data-testid="store-search" (input)="onFilter($event)" />
      </div>
      <fieldset>
        <legend>Choose your store</legend>
        @for (s of shown(); track s.storeId) {
          <label class="store">
            <input type="radio" [name]="groupName" [value]="s.storeId" [checked]="s.storeId === selectedStoreId()" data-testid="store-option" (change)="choose.emit(s.storeId)" />
            <span>{{ s.storeName }}@if (s.storeId === currentStoreId()) {<span> (current store)</span>}</span>
          </label>
        } @empty {
          <p role="status" data-testid="store-no-match">No stores match</p>
        }
      </fieldset>
      <button mat-flat-button type="button" [disabled]="!selectedStoreId() || busy()" data-testid="store-done" (click)="done.emit()">
        {{ busy() ? 'Saving...' : 'Done' }}
      </button>
    }
  `,
})
export class StoreStep {
  readonly locked = input(false);
  readonly stores = input<readonly Store[]>([]);
  readonly loading = input(false);
  readonly error = input<StoreStepError | null>(null);
  readonly selectedStoreId = input<string | null>(null);
  /** The store the account has now (Change store marks it). */
  readonly currentStoreId = input<string | null>(null);
  readonly busy = input(false);

  readonly choose = output<string>();
  readonly done = output<void>();
  readonly retry = output<void>();
  readonly signIn = output<void>();

  private readonly id = nextId++;
  protected readonly searchId = `store-search-${this.id}`;
  protected readonly groupName = `store-group-${this.id}`;
  protected readonly filter = signal('');
  protected readonly shown = computed(() => filterStores(this.stores(), this.filter()));

  protected onFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }
}
