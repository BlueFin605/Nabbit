import { describe, expect, it } from 'vitest';
import { askedAmount, comparePacks, packDistance, parsePackSize } from '../src/packsize';

describe('pack size reading (BR2.4)', () => {
  it('reads volume units into mL', () => {
    for (const [text, ml] of [
      ['500 ml', 500],
      ['500ml', 500],
      ['600 mL', 600],
      ['2 L', 2000],
      ['2l', 2000],
      ['1.5 litre', 1500],
      ['3 litres', 3000],
    ] as const) {
      expect(parsePackSize(text)).toEqual({ family: 'volume', amount: ml });
    }
  });

  it('reads weight units into g', () => {
    expect(parsePackSize('750 g')).toEqual({ family: 'weight', amount: 750 });
    expect(parsePackSize('2kg')).toEqual({ family: 'weight', amount: 2000 });
    expect(parsePackSize('1.5 kg')).toEqual({ family: 'weight', amount: 1500 });
  });

  it('reads a multipack as the total', () => {
    expect(parsePackSize('6 x 375 mL')).toEqual({ family: 'volume', amount: 2250 });
    expect(parsePackSize('4x2L')).toEqual({ family: 'volume', amount: 8000 });
    expect(parsePackSize('2 × 100 g')).toEqual({ family: 'weight', amount: 200 });
  });

  it('is not comparable for counts, per-unit strings, or text with no number', () => {
    for (const text of ['each', '12 pack', 'ea', '6 ea', '$2.50 per kg', 'per L', '4.50/kg', '', 'large', undefined]) {
      expect(parsePackSize(text)).toBeNull();
    }
  });

  it('reads what was asked for, and nothing for a count or an unknown unit', () => {
    expect(askedAmount(2, 'L')).toEqual({ family: 'volume', amount: 2000 });
    expect(askedAmount(500, 'g')).toEqual({ family: 'weight', amount: 500 });
    expect(askedAmount(2, 'each')).toBeNull();
    expect(askedAmount(2, 'to taste')).toBeNull();
    expect(askedAmount(undefined, 'L')).toBeNull();
    expect(askedAmount(2, undefined)).toBeNull();
    expect(askedAmount(0, 'L')).toBeNull();
  });

  it('measures distance only inside one family', () => {
    const asked = { family: 'volume' as const, amount: 2000 };
    expect(packDistance(asked, { family: 'volume', amount: 1000 })).toBe(1000);
    expect(packDistance(asked, { family: 'weight', amount: 500 })).toBeNull();
    expect(packDistance(asked, null)).toBeNull();
  });

  it('prefers the closer pack: 600 mL asked of 500 mL and 1 L picks 500 mL', () => {
    const asked = askedAmount(600, 'mL')!;
    const a = parsePackSize('500 mL');
    const b = parsePackSize('1 L');
    expect(comparePacks(asked, a, b)).toBeLessThan(0);
  });

  it('2 kg of flour asked of 1.5 kg and 3 kg picks 1.5 kg', () => {
    const asked = askedAmount(2, 'kg')!;
    expect(comparePacks(asked, parsePackSize('1.5 kg'), parsePackSize('3 kg'))).toBeLessThan(0);
  });

  it('an exact tie goes to the smaller pack that covers: 2 L of 1.5 L and 2.5 L picks 2.5 L', () => {
    const asked = askedAmount(2, 'L')!;
    expect(comparePacks(asked, parsePackSize('2.5 L'), parsePackSize('1.5 L'))).toBeLessThan(0);
    expect(comparePacks(asked, parsePackSize('1.5 L'), parsePackSize('2.5 L'))).toBeGreaterThan(0);
  });

  it('puts a comparable pack before one that cannot be compared', () => {
    const asked = askedAmount(2, 'L')!;
    expect(comparePacks(asked, parsePackSize('3 L'), parsePackSize('each'))).toBeLessThan(0);
    expect(comparePacks(asked, null, parsePackSize('3 L'))).toBeGreaterThan(0);
  });

  it('gives a tie for two packs that cannot be compared, and for equal packs', () => {
    const asked = askedAmount(2, 'L')!;
    expect(comparePacks(asked, null, null)).toBe(0);
    expect(comparePacks(asked, parsePackSize('2 L'), parsePackSize('2000 mL'))).toBe(0);
  });
});
