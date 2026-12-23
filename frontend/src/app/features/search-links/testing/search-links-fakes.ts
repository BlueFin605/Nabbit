/** Plain-TypeScript fakes for the search-link specs (no test-runner globals). */
import { HttpErrorResponse } from '@angular/common/http';
import type { ListItem, ShoppingList } from '@nabbit/recipe-core';
import { Observable, type Subscriber } from 'rxjs';
import type { Clock } from '../list-read';

export function anItem(name: string, extras: Partial<ListItem> = {}): ListItem {
  return { id: `i-${name}`, name, category: 'Other', checked: false, ...extras };
}

export function aList(items: ListItem[] = [], extras: Partial<ShoppingList> = {}): ShoppingList {
  return { id: 'L1', name: 'Shopping', items, version: 1, updatedAt: '2026-01-01T00:00:00Z', ...extras };
}

/** `count` unchecked items with distinct ids and names. */
export function manyItems(count: number): ListItem[] {
  return Array.from({ length: count }, (_, n) => anItem(`item ${n}`, { id: `i${n}` }));
}

interface Read {
  listId: string;
  subscriber: Subscriber<ShoppingList>;
  /** True once the reader has unsubscribed (the answer can no longer arrive). */
  dropped: boolean;
}

/** A stand-in for `ApiClient.getList`: each read stays open until the spec answers or fails it. */
export class FakeListApi {
  readonly reads: Read[] = [];
  /** When set, every read answers at once with this list. */
  instant: ShoppingList | null = null;

  readonly getList = (listId: string): Observable<ShoppingList> =>
    new Observable<ShoppingList>((subscriber) => {
      const read: Read = { listId, subscriber, dropped: false };
      this.reads.push(read);
      if (this.instant) {
        subscriber.next(this.instant);
        subscriber.complete();
      }
      return () => {
        read.dropped = true;
      };
    });

  get calls(): string[] {
    return this.reads.map((r) => r.listId);
  }

  private last(index: number): Read {
    const read = this.reads.at(index);
    if (!read) throw new Error('no such read');
    return read;
  }

  answer(list: ShoppingList, index = -1): void {
    const { subscriber } = this.last(index);
    subscriber.next(list);
    subscriber.complete();
  }

  /** Fail a read with an HTTP status (404 is "not found"; 0 is offline). */
  fail(status: number, index = -1): void {
    this.last(index).subscriber.error(new HttpErrorResponse({ status }));
  }
}

/** A clock that only moves when the spec says so. */
export class FakeClock implements Clock {
  private now = 0;
  private next = 1;
  private readonly timers = new Map<number, { at: number; run: () => void }>();

  setTimeout(run: () => void, ms: number): number {
    const handle = this.next++;
    this.timers.set(handle, { at: this.now + ms, run });
    return handle;
  }

  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  get pending(): number {
    return this.timers.size;
  }

  advance(ms: number): void {
    this.now += ms;
    for (const [handle, timer] of [...this.timers]) {
      if (timer.at <= this.now) {
        this.timers.delete(handle);
        timer.run();
      }
    }
  }
}
