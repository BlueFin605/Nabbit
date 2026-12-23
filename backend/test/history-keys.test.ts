import { describe, expect, it } from 'vitest';
import {
  CHOICE_SK_PREFIX,
  LIST_SK_PREFIX,
  MEM_SK_PREFIX,
  RECIPE_SK_PREFIX,
  SEND_SK_PREFIX,
  choiceSk,
  sendListPrefix,
  sendPrefix,
  sendSk,
} from '../src/db';

describe('history key builders (SC1, NFR5.4)', () => {
  it('builds the choice key from supermarket and item key', () => {
    expect(choiceSk('new-world', 'whole milk')).toBe('CHOICE#new-world#whole milk');
    expect(choiceSk('new-world', 'milk').startsWith(CHOICE_SK_PREFIX)).toBe(true);
  });

  it('builds the send key with list, supermarket, fixed-width time and send id', () => {
    expect(sendSk('l1', 'paknsave', '2026-12-18T03:04:05.006Z', 's9')).toBe('SEND#l1#paknsave#2026-12-18T03:04:05.006Z#s9');
  });

  it('orders send keys oldest first for one list and supermarket', () => {
    const keys = [
      sendSk('l1', 'new-world', '2026-12-18T10:00:00.000Z', 'b'),
      sendSk('l1', 'new-world', '2026-01-02T09:00:00.000Z', 'a'),
      sendSk('l1', 'new-world', '2026-12-18T09:59:59.999Z', 'z'),
    ].sort();
    expect(keys.map((k) => k.split('#')[3])).toEqual([
      '2026-01-02T09:00:00.000Z',
      '2026-12-18T09:59:59.999Z',
      '2026-12-18T10:00:00.000Z',
    ]);
  });

  it('prefixes select one supermarket, or every send, of exactly one list', () => {
    const k = sendSk('ab', 'new-world', '2026-12-18T10:00:00.000Z', 's');
    expect(k.startsWith(sendListPrefix('ab'))).toBe(true);
    expect(k.startsWith(sendPrefix('ab', 'new-world'))).toBe(true);
    expect(k.startsWith(sendPrefix('ab', 'paknsave'))).toBe(false);
    expect(sendSk('abc', 'new-world', '2026-12-18T10:00:00.000Z', 's').startsWith(sendListPrefix('ab'))).toBe(false);
  });

  it('shares no prefix with the existing key kinds', () => {
    const others = [LIST_SK_PREFIX, RECIPE_SK_PREFIX, MEM_SK_PREFIX, 'RATE#'];
    for (const p of [CHOICE_SK_PREFIX, SEND_SK_PREFIX]) {
      for (const o of others) {
        expect(p.startsWith(o)).toBe(false);
        expect(o.startsWith(p)).toBe(false);
      }
    }
  });
});
