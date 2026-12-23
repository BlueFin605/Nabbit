import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

/** One item to buy: its text, and a link that opens the supermarket's search for its name in a new tab. */
@Component({
  selector: 'app-search-link-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  styles: `
    :host {
      display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-height: 56px; padding: 8px 0;
      border-bottom: 1px solid rgba(128, 128, 128, 0.25);
    }
    .text {
      flex: 1 1 12rem; min-width: 0; overflow-wrap: anywhere; overflow: hidden;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
    }
    .search, .none { margin-left: auto; }
    .search { min-height: 48px; min-width: 48px; }
    .none { font-size: 0.875rem; opacity: 0.8; }
  `,
  template: `
    <span class="text" data-testid="search-row-text">{{ text() }}</span>
    @if (link(); as href) {
      <a
        mat-stroked-button
        class="search"
        data-testid="search-link"
        target="_blank"
        rel="noopener noreferrer"
        [href]="href"
        [attr.aria-label]="'Search ' + supermarketLabel() + ' for ' + itemName() + ' (opens in a new tab)'"
        >Search</a
      >
    } @else {
      <span class="none" data-testid="search-row-unavailable">Can't search for this name</span>
    }
  `,
})
export class SearchLinkRow {
  readonly text = input.required<string>();
  readonly link = input.required<string | null>();
  readonly supermarketLabel = input.required<string>();
  readonly itemName = input.required<string>();
}
