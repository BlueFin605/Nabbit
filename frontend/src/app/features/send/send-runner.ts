import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { ApiClient } from '../../core/api/api-client';
import { Auth } from '../../core/auth/auth';
import { describeUnavailable } from '../supermarkets/outcome-messages';
import { SupermarketAccess } from '../supermarkets/supermarket-access';
import { supermarketLabel } from '../supermarkets/supermarket-port';
import { SEND_PORT, type RequestFunction, type SendOutcomeName, type SupermarketId, type WriteAnswer, type WriteMode } from './send-port';
import { SEND_CLOCK, nabbitCall } from './time-limit';
import { recordInput, resultKind, type ResultKind, type SendEntry, type SendItem } from './write-result';

/** Choice saves run beside the write and share this limit, so they cannot hold it up. */
export const CHOICE_SAVE_LIMIT_MS = 5_000;

export interface SendRequest {
  listId: string;
  listName: string;
  supermarket: SupermarketId;
  entries: SendEntry[];
  leftOff: SendItem[];
}

export interface SendConnection {
  request: RequestFunction;
  connectionId: string;
}

/** The running send or its result. */
export interface SendState extends SendRequest {
  ownerId: string;
  status: 'sending' | 'done';
  /** Null only while the first write runs. */
  kind: ResultKind | null;
  /** The write answer's outcome name; says why not all was saved. */
  reason: SendOutcomeName;
  signInNeeded: boolean;
  savedListRef: string | null;
  itemsSaved: number;
  choicesFailed: boolean;
  recordFailed: boolean;
  /** Why a retry could not start. */
  message: string;
}

/**
 * Saves choices, writes and records. It outlives the send page: a write that has started finishes and is recorded
 * even when the page is left. One send at a time (D7); no write is ever repeated on its own.
 */
@Injectable({ providedIn: 'root' })
export class SendRunner {
  private readonly port = inject(SEND_PORT);
  private readonly api = inject(ApiClient);
  private readonly auth = inject(Auth);
  private readonly access = inject(SupermarketAccess);
  private readonly clock = inject(SEND_CLOCK);

  private readonly state = signal<SendState | null>(null);
  private readonly busy = signal(false);
  readonly running = computed(() => this.busy());

  constructor() {
    // What is held belongs to one Nabbit user: another one never sees it.
    effect(() => {
      const userId = this.auth.user()?.userId;
      const held = this.state();
      if (userId && held && held.ownerId !== userId) this.state.set(null);
    });
  }

  /** The send of this list, for the signed-in user (or the one whose sign-in has just expired). */
  stateFor(listId: string): SendState | null {
    const held = this.state();
    const userId = this.auth.user()?.userId;
    if (!held || held.listId !== listId) return null;
    return userId && userId !== held.ownerId ? null : held;
  }

  dismiss(listId: string): void {
    if (!this.busy() && this.state()?.listId === listId) this.state.set(null);
  }

  /** Null when another send is still running. */
  start(request: SendRequest, connection: SendConnection, mode: WriteMode): Promise<SendState> | null {
    if (this.busy()) return null;
    this.busy.set(true);
    const first: SendState = {
      ...request,
      ownerId: this.auth.user()?.userId ?? '',
      status: 'sending',
      kind: null,
      reason: 'ok',
      signInNeeded: false,
      savedListRef: typeof mode === 'string' ? null : mode.update,
      itemsSaved: 0,
      choicesFailed: false,
      recordFailed: false,
      message: '',
    };
    this.state.set(first);
    return this.run(first, connection, mode, true);
  }

  /** Part saved: the same list again, in update mode, with all the products. */
  tryAgain(): Promise<SendState | null> {
    const held = this.state();
    if (held?.kind !== 'part-saved') return Promise.resolve(null);
    return this.again(held, held.savedListRef ? { update: held.savedListRef } : 'new');
  }

  /** List gone: a new list instead. */
  createNew(): Promise<SendState | null> {
    const held = this.state();
    if (held?.kind !== 'list-gone') return Promise.resolve(null);
    return this.again({ ...held, savedListRef: null, itemsSaved: 0, recordFailed: false }, 'new');
  }

  /** Signed out after a part save: sign in; the retry is then offered. Cancelling keeps the result. */
  async signIn(): Promise<void> {
    const held = this.state();
    if (!held?.signInNeeded) return;
    if ((await this.access.signInAgain(held.supermarket)) !== 'signed-in') return;
    const now = this.state();
    if (now) this.state.set({ ...now, signInNeeded: false });
  }

  /** The record only; nothing is written again. */
  async retryRecord(): Promise<void> {
    const held = this.state();
    if (!held?.recordFailed || this.busy()) return;
    this.busy.set(true);
    try {
      const recordFailed = !(await this.record(held));
      if (this.state() === held) this.state.set({ ...held, recordFailed });
    } finally {
      this.busy.set(false);
    }
  }

  /** A retry always asks for a fresh connection. */
  private async again(held: SendState, mode: WriteMode): Promise<SendState | null> {
    if (this.busy()) return null;
    this.busy.set(true);
    this.state.set({ ...held, status: 'sending', message: '' });
    let connection: SendConnection | null = null;
    let message: string;
    try {
      ({ connection, message } = await this.connect(held.supermarket));
    } catch {
      message = describeUnavailable('changed').message;
    }
    if (!connection) {
      const kept: SendState = { ...held, status: 'done', message };
      this.state.set(kept);
      this.busy.set(false);
      return kept;
    }
    return this.run({ ...held, status: 'sending', message: '' }, connection, mode, false);
  }

  private async connect(supermarket: SupermarketId): Promise<{ connection: SendConnection | null; message: string }> {
    let answer = await this.access.getConnection(supermarket);
    if (answer.state === 'sign-in-needed') {
      if ((await this.access.signInAgain(supermarket)) !== 'signed-in') return { connection: null, message: '' };
      answer = await this.access.getConnection(supermarket);
    }
    if (answer.state === 'ready') return { connection: answer, message: '' };
    if (answer.state === 'unavailable') return { connection: null, message: describeUnavailable(answer.reason).message };
    return { connection: null, message: `Sign in to ${supermarketLabel(supermarket)} and try again.` };
  }

  private async run(held: SendState, connection: SendConnection, mode: WriteMode, saveChoices: boolean): Promise<SendState> {
    let next: SendState = held;
    try {
      // Nothing new is written without the Nabbit sign-in that asked for it (D4).
      if (this.auth.user()?.userId !== held.ownerId) {
        next = { ...held, status: 'done', kind: held.kind ?? 'nothing-begun', reason: 'signed-out' };
      } else {
        const choices = saveChoices ? this.saveChoices(held) : Promise.resolve(held.choicesFailed);
        const answer = await this.write(held, connection, mode);
        if (answer.outcome === 'signed-out') {
          await this.access.markSignedOut(held.supermarket, connection.connectionId).catch(() => undefined);
        }
        next = { ...this.resultOf(held, answer), choicesFailed: await choices };
        if (next.kind === 'all-saved' || next.kind === 'part-saved') {
          next = { ...next, recordFailed: !(await this.record(next)) };
        }
      }
    } catch {
      next = { ...held, status: 'done', kind: 'unknown', reason: 'changed', itemsSaved: 0, recordFailed: false };
    } finally {
      // Another user may have signed in meanwhile: what was held for the first is then already gone.
      if (this.state()?.ownerId === held.ownerId) this.state.set(next);
      this.busy.set(false);
    }
    return next;
  }

  /** The write gets the request function unchanged: no flow timer and no retry. A writer that throws is unknown. */
  private async write(held: SendState, connection: SendConnection, mode: WriteMode): Promise<WriteAnswer> {
    try {
      return await this.port.writeSavedList(
        held.supermarket,
        connection.request,
        held.listName,
        held.entries.map((e) => e.product),
        mode,
      );
    } catch {
      return { outcome: 'changed', itemsSaved: 0, listUnknown: true };
    }
  }

  private resultOf(held: SendState, answer: WriteAnswer): SendState {
    let kind = resultKind(answer, held.entries.length);
    // A retry that fails before writing does not undo the part that was saved before.
    if (kind === 'nothing-begun' && held.kind === 'part-saved') kind = 'part-saved';
    // The earlier count and record failure belong to a part save that still stands.
    const sameList = kind === 'part-saved';
    const earlierSaved = sameList ? held.itemsSaved : 0;
    return {
      ...held,
      status: 'done',
      kind,
      reason: answer.outcome,
      signInNeeded: kind === 'part-saved' && answer.outcome === 'signed-out',
      savedListRef: answer.savedListRef ?? held.savedListRef,
      itemsSaved: kind === 'all-saved' ? held.entries.length : Math.max(answer.itemsSaved, earlierSaved),
      recordFailed: sameList && held.recordFailed,
      message: '',
    };
  }

  /** True when any choice could not be saved. */
  private async saveChoices(held: SendState): Promise<boolean> {
    const saves = held.entries.flatMap((entry) =>
      entry.items.map((item) =>
        nabbitCall(
          this.api.saveChoice({
            item: item.name,
            supermarket: held.supermarket,
            productName: entry.product.name,
            productId: entry.product.productId,
            ...(entry.product.packSize !== undefined ? { packSize: entry.product.packSize } : {}),
          }),
          this.clock,
          CHOICE_SAVE_LIMIT_MS,
        ),
      ),
    );
    const outcomes = await Promise.allSettled(saves);
    return outcomes.some((o) => o.status === 'rejected');
  }

  /** False when the send could not be recorded. */
  private async record(held: SendState): Promise<boolean> {
    if (this.auth.user()?.userId !== held.ownerId) return false;
    const send = recordInput(held.supermarket, held.savedListRef, held.entries, held.leftOff, held.itemsSaved);
    try {
      await nabbitCall(this.api.recordSend(held.listId, send), this.clock);
      return true;
    } catch {
      return false;
    }
  }
}
