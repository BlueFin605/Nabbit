import { HttpErrorResponse } from '@angular/common/http';
import { NEVER, of, throwError, type Observable } from 'rxjs';
import type { ShoppingList } from '@nabbit/recipe-core';
import type { HistoryChoice, SendRecord, SendRecordInput } from '../../../core/api/api.types';
import type { NativeReply, NativeRequestShape } from '../../../core/native/native-request';
import type { Product, RequestFunction, SearchAnswer, SendPort, SupermarketId, WriteAnswer, WriteMode } from '../send-port';

/** Plain TypeScript on purpose (no test-runner globals): the app compile includes this folder. Fake values only. */

/** A clock that moves only when a spec moves it. */
export class FakeClock {
  private time = 0;
  private next = 1;
  private readonly timers = new Map<number, { at: number; run: () => void }>();

  readonly now = (): number => this.time;
  readonly setTimeout = (run: () => void, ms: number): unknown => {
    const id = this.next++;
    this.timers.set(id, { at: this.time + ms, run });
    return id;
  };
  readonly clearTimeout = (handle: unknown): void => {
    this.timers.delete(handle as number);
  };

  get waiting(): number {
    return this.timers.size;
  }

  /** Moves time on, firing due timers in order and letting promise chains run between them. */
  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    await flush();
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.time = due[1].at;
      due[1].run();
      await flush();
    }
    this.time = end;
    await flush();
  }
}

/** Lets settled promises run their callbacks. */
export async function flush(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

/** A promise the spec settles later. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const product = (id: string, priceCents: number | null = 420, name = `Product ${id}`): Product => ({
  productId: id,
  name,
  packSize: '1kg',
  priceCents,
});

export const found = (...alternatives: Product[]): SearchAnswer => ({
  outcome: 'ok',
  value: { suggested: alternatives[0] ?? null, alternatives },
});

export const fakeRequest: RequestFunction = (_req: NativeRequestShape): Promise<NativeReply> =>
  Promise.reject(new Error('the stand-in request function must not be called'));

export interface SearchCall {
  supermarket: SupermarketId;
  term: string;
  quantity?: number;
  unit?: string;
  request: RequestFunction;
}

export interface WriteCall {
  supermarket: SupermarketId;
  listName: string;
  productIds: string[];
  mode: WriteMode;
  request: RequestFunction;
}

/** Stand-in for the shared package: scripted answers per search term, and per write. */
export class FakeSendPort implements SendPort {
  available = true;
  readonly searches: SearchCall[] = [];
  readonly writes: WriteCall[] = [];
  /** Answers for one term, used in order; the last one repeats. */
  readonly answers = new Map<string, (SearchAnswer | Promise<SearchAnswer>)[]>();
  readonly writeAnswers: (WriteAnswer | Promise<WriteAnswer>)[] = [];

  isAvailable(_supermarket: SupermarketId): boolean {
    return this.available;
  }

  script(term: string, ...answers: (SearchAnswer | Promise<SearchAnswer>)[]): void {
    this.answers.set(term, answers);
  }

  searchProduct(supermarket: SupermarketId, request: RequestFunction, term: string, quantity?: number, unit?: string): Promise<SearchAnswer> {
    this.searches.push({ supermarket, term, quantity, unit, request });
    const queue = this.answers.get(term);
    const answer = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    return Promise.resolve(answer ?? found(product(`p-${term}`)));
  }

  writeSavedList(supermarket: SupermarketId, request: RequestFunction, listName: string, products: Product[], mode: WriteMode): Promise<WriteAnswer> {
    this.writes.push({ supermarket, listName, productIds: products.map((p) => p.productId), mode, request });
    const answer = this.writeAnswers.shift();
    return Promise.resolve(answer ?? { outcome: 'ok', savedListRef: 'list-ref-1', itemsSaved: products.length, writeStarted: true });
  }
}

const gone = (status: number): Observable<never> => throwError(() => new HttpErrorResponse({ status }));

/** Stand-in for the Nabbit calls the flow makes. It has no call that writes a list. */
export class FakeSendApi {
  list: ShoppingList = { id: 'l1', name: 'Weekly shop', items: [], version: 1, updatedAt: '2026-01-01T00:00:00Z' };
  listStatus = 200;
  readonly choices = new Map<string, HistoryChoice>();
  choiceFails = false;
  choiceHangs = false;
  saveFails = false;
  saveHangs = false;
  latest: SendRecord | null = null;
  latestFails = false;
  recordFails = false;
  recordHangs = false;
  readonly calls: string[] = [];
  readonly savedChoices: Omit<HistoryChoice, 'confirmedAt'>[] = [];
  readonly records: { listId: string; send: SendRecordInput }[] = [];

  getList(id: string): Observable<ShoppingList> {
    this.calls.push(`getList ${id}`);
    return this.listStatus === 200 ? of(this.list) : gone(this.listStatus);
  }

  getSuggestion(supermarket: SupermarketId, item: string): Observable<{ choice: HistoryChoice | null }> {
    this.calls.push(`getSuggestion ${supermarket} ${item}`);
    if (this.choiceHangs) return NEVER;
    return this.choiceFails ? gone(500) : of({ choice: this.choices.get(item) ?? null });
  }

  saveChoice(choice: Omit<HistoryChoice, 'confirmedAt'>): Observable<HistoryChoice> {
    this.calls.push(`saveChoice ${choice.item}`);
    if (this.saveHangs) return NEVER;
    if (this.saveFails) return gone(500);
    this.savedChoices.push(choice);
    return of(choice);
  }

  latestSend(listId: string, supermarket: SupermarketId): Observable<SendRecord> {
    this.calls.push(`latestSend ${listId} ${supermarket}`);
    if (this.latestFails) return gone(500);
    return this.latest ? of(this.latest) : gone(404);
  }

  recordSend(listId: string, send: SendRecordInput): Observable<SendRecord> {
    this.calls.push(`recordSend ${listId}`);
    if (this.recordHangs) return NEVER;
    if (this.recordFails) return gone(500);
    this.records.push({ listId, send });
    return of({ ...send, sendId: 's1', sentAt: '2026-01-01T00:00:00Z' });
  }
}
