import { describe, expect, it } from 'vitest';
import { MAX_BODY_CHARS, checkReply, isArrayOf, isFiniteNumber, isNonEmptyString, isRecord } from '../src/guard';

interface Thing {
  id: string;
  n: number;
}
const isThing = (x: unknown): x is Thing => isRecord(x) && isNonEmptyString(x.id) && isFiniteNumber(x.n);

describe('reply guard', () => {
  it('reads a good reply given as text', () => {
    const result = checkReply({ status: 200, body: '{"id":"a","n":1}' }, isThing);
    expect(result).toEqual({ ok: true, value: { id: 'a', n: 1 } });
  });

  it('reads a good reply given as already-parsed data', () => {
    const result = checkReply({ status: 200, body: { id: 'a', n: 1 } }, isThing);
    expect(result).toEqual({ ok: true, value: { id: 'a', n: 1 } });
  });

  it('answers changed/too-large for text over 1,000,000 characters, before parsing', () => {
    expect(MAX_BODY_CHARS).toBe(1_000_000);
    // Not valid JSON on purpose: if it were parsed first the code would be "unreadable".
    const huge = 'x'.repeat(MAX_BODY_CHARS + 1);
    expect(checkReply({ status: 200, body: huge }, isThing)).toEqual({ ok: false, outcome: { name: 'changed', detail: 'too-large' } });
  });

  it('accepts text of exactly 1,000,000 characters (then fails to read it, not on size)', () => {
    const exactly = 'x'.repeat(MAX_BODY_CHARS);
    expect(checkReply({ status: 200, body: exactly }, isThing)).toEqual({ ok: false, outcome: { name: 'changed', detail: 'unreadable' } });
  });

  it('answers changed/unreadable for data that cannot be read', () => {
    expect(checkReply({ status: 200, body: '<html>not json' }, isThing)).toEqual({ ok: false, outcome: { name: 'changed', detail: 'unreadable' } });
    expect(checkReply({ status: 200 }, isThing)).toEqual({ ok: false, outcome: { name: 'changed', detail: 'unreadable' } });
  });

  it('answers changed/bad-shape for the wrong shape, and checks nested shapes', () => {
    expect(checkReply({ status: 200, body: '{"id":"a"}' }, isThing)).toEqual({ ok: false, outcome: { name: 'changed', detail: 'bad-shape' } });
    expect(isArrayOf(isThing)([{ id: 'a', n: 1 }, { id: 'b' }])).toBe(false);
    expect(isArrayOf(isThing)([{ id: 'a', n: 1 }])).toBe(true);
  });

  it('answers signed-out for a signed-out status and for a signed-out marker', () => {
    expect(checkReply({ status: 401, body: '{}' }, isThing)).toEqual({ ok: false, outcome: { name: 'signed-out' } });
    const marker = checkReply({ status: 200, body: '{"loggedOut":true}' }, isThing, { isSignedOut: (d) => isRecord(d) && d.loggedOut === true });
    expect(marker).toEqual({ ok: false, outcome: { name: 'signed-out' } });
  });

  it('maps request failures and 429 through the outcome table', () => {
    expect(checkReply({ failure: 'timeout' }, isThing)).toEqual({ ok: false, outcome: { name: 'too-slow' } });
    expect(checkReply({ failure: 'offline' }, isThing)).toEqual({ ok: false, outcome: { name: 'unreachable' } });
    expect(checkReply({ status: 429, headers: { 'retry-after': '7' } }, isThing)).toEqual({ ok: false, outcome: { name: 'rate-limited', retryAfter: 7 } });
  });

  it('treats an unexpected status as changed/bad-shape', () => {
    expect(checkReply({ status: 500, body: '{"id":"a","n":1}' }, isThing)).toEqual({ ok: false, outcome: { name: 'changed', detail: 'bad-shape' } });
  });

  it('adds writeStarted to any failure when a write had begun', () => {
    const shape = checkReply({ status: 200, body: '{}' }, isThing, { writeStarted: true });
    expect(shape).toEqual({ ok: false, outcome: { name: 'changed', detail: 'bad-shape', value: { itemsSaved: 0, writeStarted: true } } });
    const slow = checkReply({ failure: 'timeout' }, isThing, { writeStarted: true });
    expect(slow).toEqual({ ok: false, outcome: { name: 'too-slow', value: { itemsSaved: 0, writeStarted: true } } });
  });

  it('does not add write fields when no write had begun', () => {
    const result = checkReply({ status: 200, body: '{}' }, isThing);
    expect(result).toEqual({ ok: false, outcome: { name: 'changed', detail: 'bad-shape' } });
  });

  it('never copies reply text into an outcome', () => {
    const secret = 'Bearer abc.def.ghi';
    const result = checkReply({ status: 200, body: JSON.stringify({ id: secret, n: 'x' }) }, isThing);
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});
