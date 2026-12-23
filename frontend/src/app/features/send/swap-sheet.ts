import { ChangeDetectionStrategy, Component, inject, signal, viewChild, type ElementRef } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { priceText } from './screen';
import type { Product } from './send-port';
import type { WordResult } from './send-session';

export interface SwapSheetData {
  /** For example "Swap: Milk 2 L". */
  title: string;
  /** What the search box starts with. */
  word: string;
  alternatives: Product[];
  search: (word: string) => Promise<WordResult | null>;
}

/** S6: pick another product or pack size, or search with another word. Closes with the product, or nothing. */
@Component({
  selector: 'app-swap-sheet',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; max-width: 600px; margin: 0 auto; max-height: 80vh; overflow: auto; }
    h2 { font-size: 1.125rem; overflow-wrap: anywhere; }
    form { display: flex; gap: 8px; }
    input[type='search'] { flex: 1; min-width: 0; min-height: 48px; font: inherit; padding: 0 8px; }
    ul { list-style: none; padding: 0; }
    label { display: flex; gap: 12px; align-items: center; min-height: 48px; }
    .name { flex: 1; overflow-wrap: anywhere; }
    button { min-height: 48px; }
    .actions { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
  `,
  template: `
    <h2>{{ data.title }}</h2>
    <form (submit)="search($event)">
      <input
        #box
        type="search"
        maxlength="100"
        aria-label="Search products"
        placeholder="Search products..."
        data-testid="swap-word"
        [value]="data.word"
      />
      <button mat-stroked-button type="submit" data-testid="swap-search" [disabled]="searching()">Search</button>
    </form>
    <div role="status" aria-live="polite" data-testid="swap-status">
      @if (searching()) {
        <p>Searching...</p>
      } @else if (message()) {
        <p>{{ message() }}</p>
      } @else if (products().length === 0) {
        <p>Nothing found. Try another word.</p>
      }
    </div>
    <ul>
      @for (p of products(); track p.productId) {
        <li>
          <label>
            <input type="radio" name="product" data-testid="swap-option" [value]="p.productId" (change)="chosen.set(p)" />
            <span class="name">{{ p.name }} {{ p.packSize }}</span>
            <span>{{ price(p) }}</span>
          </label>
        </li>
      }
    </ul>
    <div class="actions">
      <button mat-button type="button" data-testid="swap-cancel" (click)="cancel()">Cancel</button>
      <button mat-flat-button type="button" data-testid="swap-use" [disabled]="!chosen()" (click)="use()">Use this</button>
    </div>
  `,
})
export class SwapSheet {
  protected readonly data = inject<SwapSheetData>(MAT_BOTTOM_SHEET_DATA);
  private readonly ref = inject<MatBottomSheetRef<SwapSheet, Product>>(MatBottomSheetRef);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  protected readonly products = signal<readonly Product[]>(this.data.alternatives);
  protected readonly chosen = signal<Product | null>(null);
  protected readonly searching = signal(false);
  protected readonly message = signal('');

  protected price(product: Product): string {
    return priceText(product.priceCents);
  }

  protected async search(event: Event): Promise<void> {
    event.preventDefault();
    const word = this.box().nativeElement.value.trim();
    if (!word || this.searching()) return;
    this.searching.set(true);
    this.message.set('');
    const result = await this.data.search(word);
    this.searching.set(false);
    if (!result) return;
    this.chosen.set(null);
    if ('message' in result) {
      this.message.set(result.message);
      return;
    }
    this.products.set(result.products);
    if (result.products.length === 0) this.box().nativeElement.focus();
  }

  protected use(): void {
    const chosen = this.chosen();
    if (chosen) this.ref.dismiss(chosen);
  }

  protected cancel(): void {
    this.ref.dismiss();
  }
}
