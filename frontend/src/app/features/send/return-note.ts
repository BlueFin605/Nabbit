import { Injectable, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import type { SetupResult } from '../supermarkets/supermarket-access';
import type { SupermarketId } from './send-port';

/** What was started from the send page, and its answer when it arrives (W3a). */
export interface Note {
  listId: string;
  supermarket: SupermarketId;
  kind: 'setup' | 'change';
  answer: Promise<SetupResult>;
}

/**
 * Outlives the send page while set-up or Change store is open. Cleared when the user goes anywhere other than that
 * set-up page or the same send page. It only remembers: it never starts anything.
 */
@Injectable({ providedIn: 'root' })
export class ReturnNote {
  private note: Note | null = null;

  constructor() {
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationEnd) this.visited(event.urlAfterRedirects);
    });
  }

  begin(listId: string, supermarket: SupermarketId, kind: Note['kind'], answer: Promise<SetupResult>): void {
    this.note = { listId, supermarket, kind, answer };
  }

  /** The note for this list, once; any note is gone afterwards. */
  take(listId: string): Note | null {
    const note = this.note;
    this.note = null;
    return note?.listId === listId ? note : null;
  }

  clear(): void {
    this.note = null;
  }

  private visited(url: string): void {
    if (!this.note) return;
    const path = url.split(/[?#]/)[0];
    const keep = [`/supermarkets/${this.note.supermarket}/setup`, `/lists/${encodeURIComponent(this.note.listId)}/send`];
    if (!keep.includes(path)) this.note = null;
  }
}
