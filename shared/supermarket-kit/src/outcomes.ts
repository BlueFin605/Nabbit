// The outcome table: the only place an outcome is made (BR1.3, BR1.5, S3). No text from a reply,
// a request or a credential can reach an outcome because every constructor takes closed values only.

import type { DetailCode, FailureOutcome, OkOutcome, OutcomeName, Reply, RequestFailure, WriteResult } from './types';

export const OUTCOME_NAMES: readonly OutcomeName[] = Object.freeze([
  'ok',
  'changed',
  'signed-out',
  'too-slow',
  'rate-limited',
  'unreachable',
  'list-gone',
  'not-supported',
  'refused',
  'needs-code',
] as const);

export const DETAIL_CODES: readonly DetailCode[] = Object.freeze(['bad-shape', 'unreadable', 'too-large', 'no-store'] as const);

export function ok<T>(value: T): OkOutcome<T> {
  return { name: 'ok', value };
}

/** Anything outside the closed list becomes `bad-shape`, so no free text can ride along. */
export function changed(detail: DetailCode): FailureOutcome {
  const safe: DetailCode = DETAIL_CODES.includes(detail) ? detail : 'bad-shape';
  return { name: 'changed', detail: safe };
}

export const signedOut = (): FailureOutcome => ({ name: 'signed-out' });
export const tooSlow = (): FailureOutcome => ({ name: 'too-slow' });
export const unreachable = (): FailureOutcome => ({ name: 'unreachable' });
export const listGone = (): FailureOutcome => ({ name: 'list-gone' });
export const notSupported = (): FailureOutcome => ({ name: 'not-supported' });
export const refused = (): FailureOutcome => ({ name: 'refused' });
export const needsCode = (): FailureOutcome => ({ name: 'needs-code' });

export function rateLimited(retryAfter?: number): FailureOutcome {
  if (retryAfter !== undefined && Number.isFinite(retryAfter) && retryAfter >= 0) {
    return { name: 'rate-limited', retryAfter };
  }
  return { name: 'rate-limited' };
}

/** BR1.5: timeout is too-slow; offline, blocked (or anything unknown) is unreachable. */
export function fromRequestFailure(failure: RequestFailure): FailureOutcome {
  return failure.failure === 'timeout' ? tooSlow() : unreachable();
}

/** BR1.5: a 429 reply is rate-limited; retryAfter only when the header is a readable number of seconds. */
export function rateLimitedFromReply(reply: Reply): FailureOutcome {
  return rateLimited(readRetryAfter(reply.headers));
}

function readRetryAfter(headers: Record<string, string> | undefined): number | undefined {
  if (!headers) return undefined;
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== 'retry-after') continue;
    const text = headers[key];
    if (typeof text !== 'string' || !/^\s*\d+(\.\d+)?\s*$/.test(text)) return undefined;
    return Math.ceil(Number(text));
  }
  return undefined;
}

/** BR4.3: attach the write fields to a failure of a write. Name and detail are untouched. */
export function withWriteResult(outcome: FailureOutcome, value: WriteResult): FailureOutcome {
  return { ...outcome, value };
}
