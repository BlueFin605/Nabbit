import { describe, expect, it } from 'vitest';
import { readPriceCents } from '../src/price';

describe('price reading (BR2.3)', () => {
  it('turns dollars into whole cents', () => {
    expect(readPriceCents(4.5)).toBe(450);
    expect(readPriceCents(0.99)).toBe(99);
    expect(readPriceCents(12)).toBe(1200);
  });

  it('rounds to the nearest cent without float drift', () => {
    expect(readPriceCents(4.35)).toBe(435);
    expect(readPriceCents(1.005)).toBe(101);
    expect(readPriceCents(19.99)).toBe(1999);
  });

  it('reads dollar text with a symbol or spaces', () => {
    expect(readPriceCents('$4.50')).toBe(450);
    expect(readPriceCents(' 3.2 ')).toBe(320);
    expect(readPriceCents('$1,299.00')).toBe(129900);
  });

  it('can read a value already in cents', () => {
    expect(readPriceCents(450, 'cents')).toBe(450);
    expect(readPriceCents(449.6, 'cents')).toBe(450);
    expect(readPriceCents('450', 'cents')).toBe(450);
  });

  it('gives null, never 0, for a price that cannot be read', () => {
    for (const bad of [undefined, null, '', 'n/a', 'free', NaN, Infinity, -1, '-2.00', {}, [], true, '4.5.6', 0, '$0.00']) {
      expect(readPriceCents(bad)).toBeNull();
    }
  });
});
