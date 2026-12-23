import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { ListItem } from '@nabbit/recipe-core';
import { ApiClient } from '../../core/api/api-client';
import type { HistoryChoice, SendRecord } from '../../core/api/api.types';
import { Auth } from '../../core/auth/auth';
import { ListTarget } from '../lists/list-target';
import { ConnectionService, type ConnectionAnswer } from '../supermarkets/connection-service';
import { describeOutcome, describeUnavailable } from '../supermarkets/outcome-messages';
import { SupermarketAccess } from '../supermarkets/supermarket-access';
import { SUPERMARKETS, supermarketLabel } from '../supermarkets/supermarket-port';
import { withOneRetry } from '../supermarkets/with-one-retry';
import { SEARCH_REQUEST_LIMIT_MS, limitedRequest } from './limited-request';
import { ReturnNote } from './return-note';
import { applyFailed, applyFound, buildRows, chooseProduct, distinctEntries, findProduct, leftOffItems, pickSuggestion, retryRow, rowCounts, skipRow, undoSkip, type Row } from './rows';
import { SearchQueue, type JobContext, type JobStep } from './search-queue';
import { SEND_PORT, type Product, type SearchAnswer, type SendOutcomeName, type SupermarketId, type WriteMode } from './send-port';
import { SendRunner, type SendConnection, type SendState } from './send-runner';
import { SEND_CLOCK, nabbitCall, withTimeLimit } from './time-limit';

/** The remembered choice is read first, with its own limit, before a row's timer starts. */
export const HISTORY_LIMIT_MS = 2_000;

export const BUSY_MESSAGE = 'A send is still running. Try again when it has finished.';
export const CHECK_FAILED_MESSAGE = "We couldn't check for an earlier list. Nothing was sent.";
export const SEARCH_FAILED_MESSAGE = "Couldn't search. Try again.";
const REFUSED_WRITE_MESSAGE = "The supermarket didn't accept the list. Nothing was saved.";

export type Phase = 'loading' | 'load-failed' | 'not-found' | 'nothing' | 'choose' | 'review' | 'earlier' | 'changed';

export interface Choice {
  supermarket: SupermarketId;
  label: string;
  available: boolean;
  state: 'not-set-up' | 'ready' | 'expired';
  storeName: string | null;
}

export type WordResult = { products: Product[] } | { message: string };

/**
 * One visit to the send page: the steps, the rows and their searches (rules D1 to D4 and D9). It never writes the
 * Nabbit list and only ever passes on the request function it is given.
 */
@Injectable()
export class SendSession {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(Auth);
  private readonly port = inject(SEND_PORT);
  private readonly access = inject(SupermarketAccess);
  private readonly connections = inject(ConnectionService);
  private readonly runner = inject(SendRunner);
  private readonly note = inject(ReturnNote);
  private readonly clock = inject(SEND_CLOCK);
  private readonly router = inject(Router);
  private readonly target = inject(ListTarget);
  private readonly announcer = inject(LiveAnnouncer);

  private readonly listIdSignal = signal('');
  readonly listId = this.listIdSignal.asReadonly();
  readonly phase = signal<Phase>('loading');
  readonly listName = signal('');
  /** True when the list has no items at all (rather than all checked). */
  readonly emptyList = signal(false);
  readonly views = signal<Choice[]>([]);
  readonly selected = signal<SupermarketId | null>(null);
  readonly supermarket = signal<SupermarketId | null>(null);
  readonly connecting = signal(false);
  readonly chooseMessage = signal('');
  readonly rows = signal<readonly Row[]>([]);
  readonly delayed = signal(false);
  readonly online = signal(true);
  readonly checking = signal(false);
  readonly reviewMessage = signal('');
  readonly cannotCheck = signal(false);
  readonly earlier = signal<{ savedListRef: string; sentAt: string } | null>(null);

  readonly label = computed(() => {
    const s = this.supermarket();
    return s ? supermarketLabel(s) : '';
  });
  readonly counts = computed(() => rowCounts(this.rows()));
  readonly sent = computed<SendState | null>(() => this.runner.stateFor(this.listId()));
  /** The Nabbit sign-in has gone. */
  readonly expired = computed(() => this.auth.user() === null);
  /** How many steps forward the user is; each has a history entry, so Back returns one step. */
  readonly depth = computed(() => {
    const phase = this.phase();
    if (phase === 'earlier') return 2;
    return phase === 'review' || phase === 'changed' ? 1 : 0;
  });

  private items: readonly ListItem[] = [];
  private connection: SendConnection | null = null;
  private rowsFor: SupermarketId | null = null;
  private queue: SearchQueue | null = null;
  private signingIn = false;
  private destroyed = false;
  private announcedSearching = false;
  private announcedMatched = false;
  private wordSearches = 0;
  /** The send in progress; it stops after any wait once this has moved on. */
  private sendAttempt = 0;
  private readonly waiting = new Set<(result: WordResult) => void>();

  constructor() {
    effect(() => {
      if (this.auth.user() === null) this.stopForExpiry();
    });
  }

  // ---- entering (W1, W3a) ---------------------------------------------------------------------------------------

  async enter(listId: string): Promise<void> {
    this.listIdSignal.set(listId);
    // A send of this list that is running or finished is shown instead.
    if (this.sent()) {
      this.listName.set(this.sent()?.listName ?? '');
      this.phase.set('choose');
      this.note.clear();
      return;
    }
    await this.retryRead();
  }

  async retryRead(): Promise<void> {
    this.phase.set('loading');
    try {
      const list = await nabbitCall(this.api.getList(this.listId()), this.clock);
      if (this.destroyed) return;
      this.items = list.items;
      this.listName.set(list.name);
      this.emptyList.set(list.items.length === 0);
    } catch (error) {
      if (this.destroyed) return;
      this.phase.set(error instanceof HttpErrorResponse && error.status === 404 ? 'not-found' : 'load-failed');
      return;
    }
    if (!this.items.some((i) => !i.checked)) {
      this.phase.set('nothing');
      return;
    }
    await this.loadViews();
    if (this.destroyed) return;
    const note = this.note.take(this.listId());
    this.phase.set('choose');
    if (!note) return;
    const answer = await note.answer;
    if (this.destroyed) return;
    this.selected.set(note.supermarket);
    if (note.kind === 'setup' && answer === 'done') await this.proceed();
  }

  private async loadViews(): Promise<void> {
    let views: Awaited<ReturnType<ConnectionService['views']>> = [];
    try {
      views = await this.connections.views();
    } catch {
      /* the phone's storage could not be read: both show as not set up */
    }
    this.views.set(
      SUPERMARKETS.map((supermarket) => {
        const found = views.find((v) => v.supermarket === supermarket);
        return {
          supermarket,
          label: supermarketLabel(supermarket),
          available: (found?.available ?? false) && this.port.isAvailable(supermarket),
          state: found?.state ?? 'not-set-up',
          storeName: found?.storeName ?? null,
        };
      }),
    );
  }

  // ---- choosing and connecting (W2, W3) -------------------------------------------------------------------------

  select(supermarket: SupermarketId): void {
    this.selected.set(supermarket);
    this.chooseMessage.set('');
  }

  private isAvailable(supermarket: SupermarketId): boolean {
    return this.views().some((v) => v.supermarket === supermarket && v.available);
  }

  async proceed(): Promise<void> {
    const supermarket = this.selected();
    if (!supermarket || this.connecting() || !this.isAvailable(supermarket) || this.expired()) return;
    this.connecting.set(true);
    this.chooseMessage.set('');
    try {
      await this.connect(supermarket);
    } finally {
      this.connecting.set(false);
    }
  }

  private async askConnection(supermarket: SupermarketId): Promise<ConnectionAnswer> {
    try {
      return await this.access.getConnection(supermarket);
    } catch {
      return { state: 'unavailable', reason: 'changed' };
    }
  }

  private async connect(supermarket: SupermarketId): Promise<void> {
    let answer = await this.askConnection(supermarket);
    if (this.destroyed) return;
    if (answer.state === 'sign-in-needed') {
      if ((await this.access.signInAgain(supermarket)) !== 'signed-in') {
        if (!this.destroyed) this.goToList();
        return;
      }
      answer = await this.askConnection(supermarket);
      if (this.destroyed) return;
    }
    switch (answer.state) {
      case 'ready':
        this.connection = answer;
        this.showReview(supermarket);
        return;
      case 'not-set-up':
        this.note.begin(this.listId(), supermarket, 'setup', this.access.startSetup(supermarket, this.returnAddress()));
        return;
      case 'unavailable':
        this.chooseMessage.set(describeUnavailable(answer.reason).message);
    }
  }

  private returnAddress(): string {
    return `/lists/${encodeURIComponent(this.listId())}/send`;
  }

  async changeStore(supermarket: SupermarketId): Promise<void> {
    // Kept rows belong to the old store.
    this.dropRows();
    const answer = this.access.changeStore(supermarket, this.returnAddress());
    this.note.begin(this.listId(), supermarket, 'change', answer);
    await answer;
    // Still here: the store page never opened.
    if (this.destroyed) return;
    this.note.clear();
    this.selected.set(supermarket);
    await this.loadViews();
  }

  // ---- searching (W4) -------------------------------------------------------------------------------------------

  private showReview(supermarket: SupermarketId): void {
    if (this.rowsFor !== supermarket) {
      this.dropRows();
      this.rowsFor = supermarket;
      this.rows.set(buildRows(this.items));
    }
    this.supermarket.set(supermarket);
    this.reviewMessage.set('');
    this.cannotCheck.set(false);
    this.phase.set('review');
    this.searchUnfinished();
  }

  /** A send not yet writing is given up; a write that has started belongs to the runner and carries on. */
  private abandonSend(): void {
    this.sendAttempt++;
    this.checking.set(false);
  }

  private dropRows(): void {
    this.abandonSend();
    this.stopSearching();
    this.queue = null;
    this.rowsFor = null;
    this.rows.set([]);
    this.announcedSearching = false;
    this.announcedMatched = false;
  }

  private searchUnfinished(): void {
    const unfinished = this.rows().filter((r) => r.state === 'searching');
    if (unfinished.length > 0 && !this.announcedSearching) {
      this.announcedSearching = true;
      this.say('Searching your store');
    }
    for (const row of unfinished) this.queueRow(row.id, false);
  }

  private searchQueue(): SearchQueue {
    this.queue ??= new SearchQueue(this.clock, (delayed) => this.delayed.set(delayed));
    return this.queue;
  }

  private queueRow(id: string, front: boolean): void {
    this.searchQueue().add(
      {
        key: id,
        run: (context) => this.searchRow(id, context),
        timedOut: () => this.rowFailed(id, true),
        gaveUp: () => this.rowFailed(id, false),
      },
      front,
    );
  }

  private row(id: string): Row | undefined {
    return this.rows().find((r) => r.id === id);
  }

  private update(id: string, change: (row: Row) => Row): void {
    this.rows.update((rows) => rows.map((r) => (r.id === id ? change(r) : r)));
  }

  private say(message: string): void {
    void this.announcer.announce(message, 'polite');
  }

  private rowFailed(id: string, timedOut: boolean): void {
    const before = this.row(id);
    if (before?.state !== 'searching') return;
    this.update(id, (r) => applyFailed(r, before.attempt, timedOut));
    this.say(timedOut ? `${before.name}: this is taking too long. Try again is available.` : `Couldn't search for ${before.name}`);
    this.sayWhenAllDone();
  }

  private sayWhenAllDone(): void {
    const counts = this.counts();
    if (this.announcedMatched || counts.total === 0 || counts.searching > 0) return;
    this.announcedMatched = true;
    this.say(`${counts.matched} items matched`);
  }

  /** No connection to search with: each waiting row offers Try again instead. */
  private failUnfinished(): void {
    for (const row of this.rows()) this.rowFailed(row.id, false);
  }

  /** The remembered choice, or none when history cannot be read. */
  private async remembered(supermarket: SupermarketId, name: string): Promise<HistoryChoice | null> {
    try {
      return (await nabbitCall(this.api.getSuggestion(supermarket, name), this.clock, HISTORY_LIMIT_MS)).choice;
    } catch {
      return null;
    }
  }

  private async search(term: string, quantity?: number, unit?: string, limitMs = SEARCH_REQUEST_LIMIT_MS): Promise<SearchAnswer> {
    const supermarket = this.supermarket();
    const connection = this.connection;
    if (!supermarket || !connection) return { outcome: 'unreachable' };
    try {
      return await this.port.searchProduct(supermarket, limitedRequest(connection.request, limitMs), term, quantity, unit);
    } catch {
      return { outcome: 'changed' };
    }
  }

  private async searchRow(id: string, context: JobContext): Promise<JobStep> {
    const ignored: JobStep = { kind: 'done', success: false };
    const row = this.row(id);
    const supermarket = this.supermarket();
    if (row?.state !== 'searching' || !supermarket) return ignored;
    const remembered = await this.remembered(supermarket, row.name);
    if (!context.isLive()) return ignored;
    context.startTimer();
    const first = await withOneRetry(
      () => this.search(row.name, row.quantity, row.unit),
      () => context.isLive(),
    );
    if (!context.isLive()) return ignored;
    if (first.outcome !== 'ok') return this.searchFailure(first, () => this.rowFailed(id, first.outcome === 'too-slow'));
    const picked = pickSuggestion(first.value, remembered?.productId ?? null);
    let { product, usedBefore } = picked;
    // Looks once for the remembered product by its name, using only what is left of the row's time.
    const left = context.remainingMs() - 100;
    if (picked.searchRemembered && remembered && left > 0) {
      const second = await withTimeLimit(
        this.search(remembered.productName, row.quantity, row.unit, Math.min(left, SEARCH_REQUEST_LIMIT_MS)),
        left,
        this.clock,
      ).catch(() => null);
      if (!context.isLive()) return ignored;
      if (second?.outcome === 'ok') {
        const again = findProduct(second.value, remembered.productId);
        if (again) [product, usedBefore] = [again, true];
      } else if (second && ['signed-out', 'changed', 'rate-limited', 'not-supported'].includes(second.outcome)) {
        return this.searchFailure(second, () => undefined);
      }
    }
    const wasRetry = row.retrying;
    this.update(id, (r) => applyFound(r, row.attempt, product, usedBefore, first.value.alternatives));
    if (wasRetry) this.say(`${row.name}: ${product?.name ?? 'No product chosen'}`);
    this.sayWhenAllDone();
    return { kind: 'done', success: true };
  }

  /** What a failed search means for the whole review; `failed` handles what concerns only this search. */
  private searchFailure(answer: Exclude<SearchAnswer, { outcome: 'ok' }>, failed: () => void): JobStep {
    switch (answer.outcome) {
      case 'rate-limited':
        return { kind: 'rate-limited', retryAfter: answer.retryAfter };
      case 'signed-out':
        void this.signedOut();
        break;
      case 'changed':
        this.supermarketChanged();
        break;
      case 'not-supported':
        this.notAvailable();
        break;
      default:
        failed();
    }
    return { kind: 'done', success: false };
  }

  private stopSearching(): void {
    this.queue?.stop();
    for (const resolve of [...this.waiting]) resolve({ message: SEARCH_FAILED_MESSAGE });
  }

  /** One dialog, however many searches answered signed out; the user's rows are kept. */
  private async signedOut(): Promise<void> {
    const supermarket = this.supermarket();
    if (this.signingIn || !supermarket) return;
    this.signingIn = true;
    this.stopSearching();
    const connectionId = this.connection?.connectionId;
    this.connection = null;
    try {
      if (connectionId) await this.access.markSignedOut(supermarket, connectionId);
      if (this.destroyed) return;
      if ((await this.access.signInAgain(supermarket)) !== 'signed-in') {
        if (!this.destroyed) this.goToList();
        return;
      }
      if (await this.ensureConnection()) this.searchUnfinished();
      else this.failUnfinished();
    } finally {
      this.signingIn = false;
    }
  }

  private async ensureConnection(wanted: () => boolean = () => true): Promise<boolean> {
    const supermarket = this.supermarket();
    if (!supermarket || this.destroyed) return false;
    if (this.connection) return true;
    let answer = await this.askConnection(supermarket);
    if (!wanted()) return false;
    if (answer.state === 'sign-in-needed') {
      if ((await this.access.signInAgain(supermarket)) !== 'signed-in' || !wanted()) return false;
      answer = await this.askConnection(supermarket);
    }
    if (this.destroyed || !wanted()) return false;
    if (answer.state === 'ready') {
      this.connection = answer;
      return true;
    }
    if (answer.state === 'not-set-up') {
      this.phase.set('choose');
    } else if (answer.state === 'unavailable') {
      this.reviewMessage.set(describeUnavailable(answer.reason).message);
    }
    return false;
  }

  private supermarketChanged(): void {
    this.abandonSend();
    this.stopSearching();
    this.connection = null;
    this.phase.set('changed');
  }

  private notAvailable(): void {
    const supermarket = this.supermarket();
    this.dropRows();
    this.connection = null;
    this.views.update((views) => views.map((v) => (v.supermarket === supermarket ? { ...v, available: false } : v)));
    this.selected.set(null);
    this.chooseMessage.set(describeOutcome('not-supported').message);
    this.phase.set('choose');
  }

  private stopForExpiry(): void {
    this.stopSearching();
    this.connection = null;
    this.checking.set(false);
  }

  // ---- reviewing (W5) -------------------------------------------------------------------------------------------

  skip(id: string): void {
    this.update(id, skipRow);
    const row = this.row(id);
    if (row) this.say(`${row.name} skipped. ${this.counts().leftOff} items will be left off.`);
  }

  undo(id: string): void {
    this.update(id, undoSkip);
    const row = this.row(id);
    if (row) this.say(`${row.name} restored.`);
  }

  retry(id: string): void {
    const row = this.row(id);
    if (row?.state !== 'failed' || this.expired()) return;
    this.update(id, retryRow);
    this.say(`Searching for ${row.name}`);
    void this.ensureConnection().then((ok) => {
      if (ok) this.queueRow(id, true);
      else this.rowFailed(id, false);
    });
  }

  choose(id: string, product: Product): void {
    const row = this.row(id);
    if (!row) return;
    this.queue?.cancel(id);
    this.update(id, (r) => chooseProduct(r, product));
    this.say(`${row.name}: ${product.name}`);
    this.sayWhenAllDone();
  }

  /** The swap sheet's search box: trimmed, 1 to 100 characters; a blank word does not search. */
  async searchWord(id: string, word: string): Promise<WordResult | null> {
    const term = word.trim().slice(0, 100);
    const row = this.row(id);
    if (!term || !row) return null;
    if (this.expired() || !(await this.ensureConnection())) return { message: SEARCH_FAILED_MESSAGE };
    return new Promise<WordResult>((resolve) => {
      const done = (result: WordResult): void => {
        this.waiting.delete(done);
        resolve(result);
      };
      this.waiting.add(done);
      const failed = () => done({ message: SEARCH_FAILED_MESSAGE });
      this.searchQueue().add(
        {
          key: `word:${id}:${++this.wordSearches}`,
          run: async (context) => {
            context.startTimer();
            const answer = await withOneRetry(
              () => this.search(term, row.quantity, row.unit),
              () => context.isLive(),
            );
            if (!context.isLive()) return { kind: 'done', success: false };
            if (answer.outcome !== 'ok') return this.searchFailure(answer, failed);
            done({ products: answer.value.alternatives });
            return { kind: 'done', success: true };
          },
          timedOut: failed,
          gaveUp: failed,
        },
        true,
      );
    });
  }

  // ---- sending (W6) ---------------------------------------------------------------------------------------------

  async send(): Promise<void> {
    const supermarket = this.supermarket();
    const counts = this.counts();
    if (!supermarket || this.checking() || this.phase() !== 'review') return;
    if (this.expired() || !this.online() || counts.searching > 0 || counts.matched === 0) return;
    this.reviewMessage.set('');
    this.cannotCheck.set(false);
    if (this.runner.running()) {
      this.reviewMessage.set(BUSY_MESSAGE);
      return;
    }
    this.checking.set(true);
    const attempt = ++this.sendAttempt;
    let latest: SendRecord | null;
    try {
      latest = await nabbitCall(this.api.latestSend(this.listId(), supermarket), this.clock);
    } catch (error) {
      if (attempt !== this.sendAttempt) return;
      if (!(error instanceof HttpErrorResponse && error.status === 404)) {
        this.checking.set(false);
        if (!this.expired()) {
          this.cannotCheck.set(true);
          this.reviewMessage.set(CHECK_FAILED_MESSAGE);
        }
        return;
      }
      latest = null;
    }
    if (attempt !== this.sendAttempt || this.destroyed || this.expired()) return;
    if (latest?.savedListRef) {
      this.earlier.set({ savedListRef: latest.savedListRef, sentAt: latest.sentAt });
      this.checking.set(false);
      this.phase.set('earlier');
      return;
    }
    await this.write('new', attempt);
  }

  async answerEarlier(choice: 'new' | 'update'): Promise<void> {
    const earlier = this.earlier();
    if (!earlier || this.checking() || this.phase() !== 'earlier' || this.expired() || !this.online()) return;
    this.checking.set(true);
    await this.write(choice === 'new' ? 'new' : { update: earlier.savedListRef }, ++this.sendAttempt);
  }

  private async write(mode: WriteMode, attempt: number): Promise<void> {
    const supermarket = this.supermarket();
    const wanted = () => attempt === this.sendAttempt;
    const connected = await this.ensureConnection(wanted);
    if (!wanted()) return;
    const connection = this.connection;
    if (this.destroyed || !supermarket || !connected || !connection) {
      this.checking.set(false);
      if (this.phase() === 'earlier') this.phase.set('review');
      return;
    }
    const running = this.runner.start(
      {
        listId: this.listId(),
        listName: this.listName(),
        supermarket,
        entries: distinctEntries(this.rows()),
        leftOff: leftOffItems(this.rows()),
      },
      connection,
      mode,
    );
    this.phase.set('review');
    if (!running) {
      this.checking.set(false);
      this.reviewMessage.set(BUSY_MESSAGE);
      return;
    }
    const result = await running;
    if (!wanted()) return;
    this.checking.set(false);
    this.afterWrite(result);
  }

  /** When nothing was begun and the page was never left, it is back to the review with the rows kept. */
  afterWrite(result: SendState | null): void {
    if (this.destroyed || result?.kind !== 'nothing-begun' || this.rows().length === 0) return;
    this.runner.dismiss(this.listId());
    const reason: SendOutcomeName = result.reason;
    if (reason === 'signed-out') {
      this.phase.set('review');
      // The runner has already removed the old sign-in.
      this.connection = null;
      if (!this.expired()) void this.signedOut();
      return;
    }
    this.connection = null;
    if (reason === 'changed') {
      this.phase.set('changed');
    } else if (reason === 'not-supported') {
      this.notAvailable();
    } else {
      this.phase.set('review');
      this.reviewMessage.set(reason === 'refused' || reason === 'needs-code' ? REFUSED_WRITE_MESSAGE : describeOutcome(reason).message);
    }
  }

  // ---- leaving --------------------------------------------------------------------------------------------------

  /** One step back. */
  back(): void {
    const phase = this.phase();
    this.abandonSend();
    if (!this.sent() && phase === 'earlier') {
      this.phase.set('review');
    } else if (!this.sent() && phase === 'review') {
      this.stopSearching();
      this.reviewMessage.set('');
      this.cannotCheck.set(false);
      this.selected.set(this.supermarket());
      this.phase.set('choose');
      void this.loadViews();
    } else {
      this.goToList();
    }
  }

  /** From a reopened page whose send began nothing: the rows are gone, so start over. */
  async startAgain(): Promise<void> {
    this.runner.dismiss(this.listId());
    this.dropRows();
    this.selected.set(null);
    await this.retryRead();
  }

  goToList(): void {
    this.target.remember(this.listId());
    void this.router.navigate(['/lists']);
  }

  searchLinks(): void {
    const supermarket = this.phase() === 'choose' ? this.selected() : (this.supermarket() ?? this.sent()?.supermarket ?? null);
    void this.router.navigate(['/lists', this.listId(), 'shop'], supermarket ? { queryParams: { supermarket } } : {});
  }

  signInToNabbit(): void {
    this.auth.rememberReturnUrl(this.returnAddress());
    void this.router.navigate(['/signin']);
  }

  /** The page is left: nothing held for this visit is kept, and a finished result is dropped. */
  destroy(): void {
    this.destroyed = true;
    this.stopSearching();
    this.connection = null;
    if (this.sent()?.status === 'done') this.runner.dismiss(this.listId());
  }
}
