import { describe, expect, it } from 'vitest';
import {
  DETAIL_CODES,
  OUTCOME_NAMES,
  changed,
  fromRequestFailure,
  listGone,
  needsCode,
  notSupported,
  ok,
  rateLimited,
  rateLimitedFromReply,
  refused,
  signedOut,
  tooSlow,
  unreachable,
  withWriteResult,
} from '../src/outcomes';

// Names shipped in contract C3 plus the two additive sign-in names (BR3.2). Never removed or renamed.
const SHIPPED = ['ok', 'changed', 'signed-out', 'too-slow', 'rate-limited', 'unreachable', 'list-gone', 'not-supported', 'refused', 'needs-code'];

describe('outcome table', () => {
  it('has a constructor for every outcome name', () => {
    const made = [ok(1), changed('bad-shape'), signedOut(), tooSlow(), rateLimited(), unreachable(), listGone(), notSupported(), refused(), needsCode()];
    expect(made.map((o) => o.name).sort()).toEqual([...SHIPPED].sort());
  });

  it('still returns every shipped outcome name (additive-only)', () => {
    for (const name of SHIPPED) expect(OUTCOME_NAMES).toContain(name);
  });

  it('ok carries the value', () => {
    expect(ok({ a: 1 })).toEqual({ name: 'ok', value: { a: 1 } });
  });

  it('maps a timeout to too-slow', () => {
    expect(fromRequestFailure({ failure: 'timeout' })).toEqual({ name: 'too-slow' });
  });

  it('maps offline and blocked to unreachable', () => {
    expect(fromRequestFailure({ failure: 'offline' }).name).toBe('unreachable');
    expect(fromRequestFailure({ failure: 'blocked' }).name).toBe('unreachable');
  });

  it('maps status 429 to rate-limited with retryAfter only when a readable number is present', () => {
    expect(rateLimitedFromReply({ status: 429, headers: { 'Retry-After': '12' } })).toEqual({ name: 'rate-limited', retryAfter: 12 });
    expect(rateLimitedFromReply({ status: 429, headers: { 'retry-after': '3.2' } })).toEqual({ name: 'rate-limited', retryAfter: 4 });
    expect(rateLimitedFromReply({ status: 429 })).toEqual({ name: 'rate-limited' });
    expect(rateLimitedFromReply({ status: 429, headers: { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' } })).toEqual({ name: 'rate-limited' });
    expect(rateLimitedFromReply({ status: 429, headers: { 'retry-after': '-5' } })).toEqual({ name: 'rate-limited' });
  });

  it('keeps every detail inside the closed list', () => {
    expect([...DETAIL_CODES].sort()).toEqual(['bad-shape', 'no-store', 'too-large', 'unreadable']);
    for (const code of DETAIL_CODES) expect(DETAIL_CODES).toContain(changed(code).detail);
  });

  it('never carries token-like text into a failure, whatever it is handed', () => {
    const token = 'eyJhbGciOi.eyJzdWIiOiIx.SflKxwRJSMeKKF2QT4';
    const fromBadDetail = changed(token as never);
    const fromBadFailure = fromRequestFailure({ failure: token } as never);
    const fromBadReply = rateLimitedFromReply({ status: 429, headers: { 'retry-after': token } });
    for (const outcome of [fromBadDetail, fromBadFailure, fromBadReply]) {
      expect(JSON.stringify(outcome)).not.toContain(token);
    }
    expect(fromBadDetail).toEqual({ name: 'changed', detail: 'bad-shape' });
  });

  it('attaches write fields to a failure without changing its name or detail', () => {
    const failed = withWriteResult(changed('bad-shape'), { itemsSaved: 5, itemsRemaining: 4, writeStarted: true, savedListRef: 'L1' });
    expect(failed).toEqual({
      name: 'changed',
      detail: 'bad-shape',
      value: { itemsSaved: 5, itemsRemaining: 4, writeStarted: true, savedListRef: 'L1' },
    });
  });

  it('exports the closed lists frozen', () => {
    expect(Object.isFrozen(OUTCOME_NAMES)).toBe(true);
    expect(Object.isFrozen(DETAIL_CODES)).toBe(true);
  });
});
