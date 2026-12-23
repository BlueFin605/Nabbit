import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiClient } from '../../core/api/api-client';
import type { SupermarketId } from '../../core/api/api.types';
import { PLATFORM } from '../../core/native/native-tokens';
import { ListTarget } from '../lists/list-target';
import { ListReader, type Clock, type LoadState } from './list-read';
import { SearchLinkRow } from './search-link-row';
import { SUPERMARKET_CHOICES, buildRows, itemsToShop, parseSupermarket, screenState } from './search-links';
import { SupermarketPicker } from './supermarket-picker';

/** The public download page (contract C8), written here so this feature imports nothing from that one. */
export const ANDROID_PAGE_PATH = '/android';

/** The timer behind the read's time limit. Specs hand in one they move by hand. */
export const LIST_READ_CLOCK = new InjectionToken<Clock>('LIST_READ_CLOCK', {
  providedIn: 'root',
  factory: () => ({
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }),
});

/** The search-link screen (S10): one Search link for each item still to buy, at the chosen supermarket. */
@Component({
  selector: 'app-search-links-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, RouterLink, SupermarketPicker, SearchLinkRow],
  styles: `
    :host { display: block; padding-bottom: 32px; }
    header { display: flex; gap: 8px; align-items: center; }
    header h1 { margin: 0; min-width: 0; font-size: 1.5rem; overflow-wrap: anywhere; }
    header button { flex: none; min-width: 48px; min-height: 48px; }
    .status { text-align: center; }
    .status p { margin: 16px 0; }
    ul { list-style: none; margin: 16px 0; padding: 0; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin: 16px 0; }
    .actions button { min-height: 48px; }
    .app-note { margin-top: 24px; text-align: center; }
    .app-note a { min-height: 48px; }
  `,
  template: `
    <header>
      <button mat-button type="button" aria-label="Back" data-testid="search-links-back" (click)="back()">
        <span aria-hidden="true">←</span>
      </button>
      <h1>Shop {{ listName() }}</h1>
    </header>

    @if (picking()) {
      <app-supermarket-picker [choices]="choices" [selected]="chosen()" (chosen)="choose($event)" />
    }

    <div class="status" role="status" aria-live="polite" data-testid="search-links-status">
      @switch (screen()) {
        @case ('loading') {
          <p>Loading your list...</p>
        }
        @case ('load-failed') {
          <p>We couldn't load this list</p>
        }
        @case ('not-found') {
          <p>We couldn't find this list</p>
        }
        @case ('empty') {
          <p>This list is empty</p>
        }
        @case ('all-checked') {
          <p>Everything on this list is checked off</p>
        }
        @default {
          @if (checkedCount() === 1) {
            <p>1 checked item is not shown</p>
          } @else if (checkedCount() > 1) {
            <p>{{ checkedCount() }} checked items are not shown</p>
          }
        }
      }
    </div>

    @if (screen() === 'links') {
      <ul data-testid="search-rows">
        @for (row of rows(); track row.itemId) {
          <li>
            <app-search-link-row
              [text]="row.text"
              [link]="row.link"
              [itemName]="row.name"
              [supermarketLabel]="chosenLabel()"
            />
          </li>
        }
      </ul>
    }

    @if (screen() !== 'loading') {
      <div class="actions">
        @if (screen() === 'load-failed') {
          <button mat-flat-button type="button" data-testid="search-links-retry" (click)="retry()">Try again</button>
        }
        @if (screen() === 'load-failed' || screen() === 'not-found') {
          <button mat-stroked-button type="button" data-testid="back-to-lists" (click)="back()">Back to lists</button>
        } @else {
          <button mat-stroked-button type="button" data-testid="back-to-list" (click)="back()">Back to list</button>
        }
      </div>
    }

    @if (picking() && !isApp) {
      <p class="app-note" data-testid="get-the-app-note">
        Want your list sent straight to your supermarket? Use the Nabbit Android app.
        <a mat-button data-testid="get-the-app" [routerLink]="androidPath">Get the app</a>
      </p>
    }
  `,
})
export class SearchLinksPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly target = inject(ListTarget);
  protected readonly isApp = inject(PLATFORM).isNativeApp;
  protected readonly androidPath = ANDROID_PAGE_PATH;
  protected readonly choices = SUPERMARKET_CHOICES;

  /** Bound from the route. */
  readonly listId = input.required<string>();
  /** Bound from the query string; anything but a known id means none chosen. */
  readonly supermarket = input<unknown>();

  private readonly load = signal<LoadState>({ kind: 'loading' });
  private readonly items = computed(() => {
    const load = this.load();
    return load.kind === 'loaded' ? load.list.items : [];
  });
  private readonly shop = computed(() => itemsToShop(this.items()));

  protected readonly chosen = computed(() => parseSupermarket(this.supermarket()));
  protected readonly chosenLabel = computed(() => this.choices.find((c) => c.id === this.chosen())?.label ?? '');
  protected readonly screen = computed(() => screenState(this.load().kind, this.items(), this.chosen()));
  protected readonly picking = computed(() => this.screen() === 'choose' || this.screen() === 'links');
  protected readonly checkedCount = computed(() => this.shop().checkedCount);
  /** Worked out again only when the list or the supermarket changes, not on a redraw. */
  protected readonly rows = computed(() => {
    const supermarket = this.chosen();
    return supermarket ? buildRows(supermarket, this.shop().items) : [];
  });
  protected readonly listName = computed(() => {
    const load = this.load();
    return load.kind === 'loaded' ? load.list.name : '';
  });

  private readonly reader: ListReader;

  constructor() {
    const api = inject(ApiClient);
    this.reader = new ListReader(
      (id) => api.getList(id),
      inject(LIST_READ_CLOCK),
      (state) => this.load.set(state),
    );
    // One read per list id: choosing a supermarket changes only the query string, so it does not read again.
    effect(() => {
      const id = this.listId();
      untracked(() => this.reader.load(id));
    });
    inject(DestroyRef).onDestroy(() => this.reader.stop());
  }

  protected retry(): void {
    this.reader.retry();
  }

  /** The address carries the choice; replacing the history entry keeps Back a single step. */
  protected choose(supermarket: SupermarketId): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { supermarket }, replaceUrl: true });
  }

  /** The list screen opens on the remembered list; a list that was not found is not remembered. */
  protected back(): void {
    if (this.screen() !== 'not-found') this.target.remember(this.listId());
    void this.router.navigate(['/lists']);
  }
}
