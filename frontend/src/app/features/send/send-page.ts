import { Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  untracked,
  type OnInit,
} from '@angular/core';
import { MatBottomSheet, type MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { ChangedMessage } from './changed-message';
import { ChooseSupermarket } from './choose-supermarket';
import { NewOrUpdate } from './new-or-update';
import { Review } from './review';
import type { RowAction } from './review-row';
import type { Product } from './send-port';
import { SendResult } from './send-result';
import { SendRunner } from './send-runner';
import { SendSession } from './send-session';
import { SwapSheet, type SwapSheetData } from './swap-sheet';

/**
 * The send flow's one route (`lists/:listId/send`): it shows the session's step, or the runner's send of this list.
 * Each step forward adds a history entry, so the phone's Back returns one step.
 */
@Component({
  selector: 'app-send-page',
  imports: [MatButtonModule, ChangedMessage, ChooseSupermarket, NewOrUpdate, Review, SendResult],
  providers: [SendSession],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; max-width: 640px; margin: 0 auto; padding: 0 0 32px; }
    button { min-height: 48px; }
    .back { min-width: 48px; }
    .expired { overflow-wrap: anywhere; }
    h1 { font-size: 1.5rem; }
  `,
  template: `
    <button mat-button type="button" class="back" aria-label="Back" data-testid="send-back" (click)="back()">
      <span aria-hidden="true">←</span>
    </button>

    @if (session.expired()) {
      <div class="expired" role="alert" data-testid="send-expired">
        <p>Your Nabbit sign-in has expired. Sign in again to carry on.</p>
        <button mat-flat-button type="button" data-testid="send-nabbit-sign-in" (click)="session.signInToNabbit()">Sign in</button>
      </div>
    }

    @if (session.sent(); as sent) {
      @if (sent.status === 'sending') {
        <h1 data-testid="send-sending" role="status">Sending...</h1>
      } @else {
        <app-send-result
          [state]="sent"
          (tryAgain)="tryAgain()"
          (signIn)="runner.signIn()"
          (retryRecord)="runner.retryRecord()"
          (createNew)="createNew()"
          (goneBack)="goneBack()"
          (startAgain)="session.startAgain()"
          (searchLinks)="session.searchLinks()"
          (back)="session.goToList()"
        />
      }
    } @else if (!session.expired()) {
      @switch (session.phase()) {
        @case ('loading') {
          <p role="status" data-testid="send-loading">Loading your list...</p>
        }
        @case ('load-failed') {
          <p role="status" data-testid="send-load-failed">We couldn't load this list</p>
          <button mat-flat-button type="button" data-testid="send-load-retry" (click)="session.retryRead()">Try again</button>
        }
        @case ('not-found') {
          <p role="status" data-testid="send-not-found">We couldn't find this list</p>
          <button mat-stroked-button type="button" data-testid="send-to-list" (click)="session.goToList()">Back to list</button>
        }
        @case ('nothing') {
          <p role="status" data-testid="send-nothing">
            {{ session.emptyList() ? 'This list is empty' : 'Everything on this list is checked off' }}
          </p>
          <button mat-stroked-button type="button" data-testid="send-to-list" (click)="session.goToList()">Back to list</button>
        }
        @case ('choose') {
          <app-choose-supermarket
            [listName]="session.listName()"
            [choices]="session.views()"
            [selected]="session.selected()"
            [message]="session.chooseMessage()"
            [connecting]="session.connecting()"
            (picked)="session.select($event)"
            (proceed)="session.proceed()"
            (changeStore)="session.changeStore($event)"
            (searchLinks)="session.searchLinks()"
          />
        }
        @case ('review') {
          <app-review
            [label]="session.label()"
            [rows]="session.rows()"
            [delayed]="session.delayed()"
            [online]="session.online()"
            [sending]="session.checking()"
            [message]="session.reviewMessage()"
            [cannotCheck]="session.cannotCheck()"
            (action)="rowAction($event.id, $event.action)"
            (send)="session.send()"
            (searchLinks)="session.searchLinks()"
          />
        }
        @case ('earlier') {
          <app-new-or-update
            [listName]="session.listName()"
            [sentAt]="session.earlier()?.sentAt ?? ''"
            [sending]="session.checking()"
            (chosen)="session.answerEarlier($event)"
            (backed)="back()"
          />
        }
        @case ('changed') {
          <app-changed-message [label]="session.label()" (searchLinks)="session.searchLinks()" (closed)="session.goToList()" />
        }
      }
    }
  `,
})
export class SendPage implements OnInit {
  /** Bound from the route. */
  readonly listId = input.required<string>();

  protected readonly session = inject(SendSession);
  protected readonly runner = inject(SendRunner);
  private readonly location = inject(Location);
  private readonly sheets = inject(MatBottomSheet);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** How many history entries this visit has added. */
  private pushed = 0;
  private sheet: MatBottomSheetRef<SwapSheet, Product> | null = null;

  constructor() {
    effect(() => {
      const depth = this.session.depth();
      untracked(() => {
        while (depth > this.pushed) this.pushEntry(++this.pushed);
      });
    });

    const popped = this.location.subscribe((event) => this.popped(event.state));
    const online = () => this.session.online.set(navigator.onLine);
    window.addEventListener('online', online);
    window.addEventListener('offline', online);
    online();

    inject(DestroyRef).onDestroy(() => {
      popped.unsubscribe();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', online);
      this.sheet?.dismiss();
      this.session.destroy();
    });
  }

  ngOnInit(): void {
    void this.session.enter(this.listId());
  }

  private pushEntry(depth: number): void {
    this.location.go(this.location.path(), '', { sendDepth: depth });
  }

  private popped(state: unknown): void {
    const depth = (state as { sendDepth?: number } | null | undefined)?.sendDepth ?? 0;
    if (depth >= this.pushed || !this.location.path().split('?')[0].endsWith('/send')) return;
    if (this.sheet) {
      // Back closes the sheet only; the step's entry goes back on.
      this.sheet.dismiss();
      this.pushEntry(this.pushed);
      return;
    }
    this.pushed = depth;
    this.session.back();
  }

  protected back(): void {
    if (this.pushed > 0) this.location.back();
    else this.session.back();
  }

  protected rowAction(id: string, action: RowAction): void {
    switch (action) {
      case 'skip':
        this.session.skip(id);
        break;
      case 'undo':
        this.session.undo(id);
        break;
      case 'retry':
        this.session.retry(id);
        break;
      default:
        this.openSheet(id, action);
    }
  }

  private openSheet(id: string, mode: 'swap' | 'choose'): void {
    const row = this.session.rows().find((r) => r.id === id);
    if (!row || this.sheet) return;
    const data: SwapSheetData = {
      title: `${mode === 'swap' ? 'Swap' : 'Choose'}: ${row.label}`,
      word: mode === 'choose' ? row.name : '',
      alternatives: row.alternatives,
      search: (word) => this.session.searchWord(id, word),
    };
    const first = mode === 'swap' && row.alternatives.length > 0 ? '[data-testid="swap-option"]' : '[data-testid="swap-word"]';
    const sheet = this.sheets.open<SwapSheet, SwapSheetData, Product>(SwapSheet, {
      data,
      autoFocus: first,
      restoreFocus: true,
      ariaLabel: data.title,
    });
    this.sheet = sheet;
    sheet.afterDismissed().subscribe((product) => {
      this.sheet = null;
      if (!product) return;
      this.session.choose(id, product);
      this.focusSwap(id);
    });
  }

  private focusSwap(id: string): void {
    afterNextRender(
      () => {
        const rows = [...this.host.nativeElement.querySelectorAll<HTMLElement>('[data-row]')];
        rows.find((r) => r.dataset['row'] === id)?.querySelector<HTMLElement>('[data-action="swap"]')?.focus();
      },
      { injector: this.injector },
    );
  }

  protected async tryAgain(): Promise<void> {
    this.session.afterWrite(await this.runner.tryAgain());
  }

  protected async createNew(): Promise<void> {
    this.session.afterWrite(await this.runner.createNew());
  }

  /** "That list no longer exists": back to the review if it is still there, else to the list. */
  protected goneBack(): void {
    if (this.session.rows().length === 0) this.session.goToList();
    else this.runner.dismiss(this.listId());
  }
}
