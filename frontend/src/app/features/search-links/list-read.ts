/**
 * The screen's one read of a list, with its own 10-second limit and one attempt at a time. It only calls the read
 * it is given and the clock; it keeps nothing and writes nothing.
 */
import { HttpErrorResponse } from '@angular/common/http';
import type { ShoppingList } from '@nabbit/recipe-core';
import type { Observable, Subscription } from 'rxjs';

export const READ_LIMIT_MS = 10_000;

export type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'not-found' }
  | { kind: 'loaded'; list: ShoppingList };

export interface Clock {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export class ListReader {
  private listId: string | null = null;
  /** The number of the latest attempt; an answer is applied only for that one. */
  private attempt = 0;
  private running = false;
  private subscription: Subscription | null = null;
  private timer: unknown;

  constructor(
    private readonly read: (listId: string) => Observable<ShoppingList>,
    private readonly clock: Clock,
    private readonly apply: (state: LoadState) => void,
  ) {}

  /** Read this list. Asking for the list already being read does nothing. */
  load(listId: string): void {
    if (this.running && listId === this.listId) return;
    this.stop();
    this.listId = listId;
    this.start(listId);
  }

  /** Try again; ignored while a read runs. */
  retry(): void {
    if (this.listId !== null) this.load(this.listId);
  }

  /** Drop the running read, if any: its answer can no longer arrive. */
  stop(): void {
    this.attempt++;
    this.running = false;
    this.clock.clearTimeout(this.timer);
    this.subscription?.unsubscribe();
    this.subscription = null;
  }

  private start(listId: string): void {
    const attempt = ++this.attempt;
    const settle = (state: LoadState): void => {
      if (attempt !== this.attempt) return;
      this.stop();
      this.apply(state);
    };
    this.running = true;
    this.apply({ kind: 'loading' });
    this.timer = this.clock.setTimeout(() => settle({ kind: 'failed' }), READ_LIMIT_MS);
    const subscription = this.read(listId).subscribe({
      next: (list) => settle({ kind: 'loaded', list }),
      error: (error: unknown) =>
        settle({ kind: error instanceof HttpErrorResponse && error.status === 404 ? 'not-found' : 'failed' }),
    });
    // An answer that arrived at once has already settled this attempt: nothing is left to hold.
    if (attempt === this.attempt) this.subscription = subscription;
  }
}
