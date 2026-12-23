// The reply guard: every reply is checked before any value is read (BR1.4, S4).
// Order: request failure, 429, signed-out, status, size (before parsing), readability, shape, signed-out marker.

import { changed, fromRequestFailure, rateLimitedFromReply, signedOut, withWriteResult } from './outcomes';
import type { FailureOutcome, Reply, RequestFailure } from './types';

/** Reply text longer than this is refused before it is parsed (NFR8.2). */
export const MAX_BODY_CHARS = 1_000_000;

export type Checked<T> = { ok: true; value: T } | { ok: false; outcome: FailureOutcome };

export interface GuardOptions {
  /** True when a write request had already gone out; every failure then carries writeStarted (BR1.4, BR4.3). */
  writeStarted?: boolean;
  /** Statuses that mean the stored sign-in is no longer good. Default: 401. */
  signedOutStatuses?: readonly number[];
  /** A marker in readable data that means the stored sign-in is no longer good. */
  isSignedOut?: (data: unknown) => boolean;
}

export type Shape<T> = (data: unknown) => data is T;

export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isNonEmptyString = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
export const isFiniteNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
export const isArrayOf =
  <T>(item: Shape<T>) =>
  (x: unknown): x is T[] =>
    Array.isArray(x) && x.every(item);

function fail<T>(outcome: FailureOutcome, options: GuardOptions): Checked<T> {
  return { ok: false, outcome: options.writeStarted ? withWriteResult(outcome, { itemsSaved: 0, writeStarted: true }) : outcome };
}

type Parsed = { ok: true; data: unknown } | { ok: false; detail: 'too-large' | 'unreadable' };

function parseBody(body: unknown): Parsed {
  let text: string;
  if (typeof body === 'string') {
    text = body;
  } else {
    if (body === undefined || body === null) return { ok: false, detail: 'unreadable' };
    try {
      const encoded = JSON.stringify(body);
      if (typeof encoded !== 'string') return { ok: false, detail: 'unreadable' };
      text = encoded;
    } catch {
      return { ok: false, detail: 'unreadable' };
    }
  }
  if (text.length > MAX_BODY_CHARS) return { ok: false, detail: 'too-large' };
  if (typeof body !== 'string') return { ok: true, data: body };
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, detail: 'unreadable' };
  }
}

/** Check one reply and return its value, or the outcome to answer. Never throws for an expected problem. */
export function checkReply<T>(reply: Reply | RequestFailure, shape: Shape<T>, options: GuardOptions = {}): Checked<T> {
  if ('failure' in reply) return fail(fromRequestFailure(reply), options);
  if (reply.status === 429) return fail(rateLimitedFromReply(reply), options);
  if ((options.signedOutStatuses ?? [401]).includes(reply.status)) return fail(signedOut(), options);
  if (reply.status < 200 || reply.status > 299) return fail(changed('bad-shape'), options);

  const parsed = parseBody(reply.body);
  if (!parsed.ok) return fail(changed(parsed.detail), options);
  if (options.isSignedOut?.(parsed.data)) return fail(signedOut(), options);
  if (!shape(parsed.data)) return fail(changed('bad-shape'), options);
  return { ok: true, value: parsed.data };
}
