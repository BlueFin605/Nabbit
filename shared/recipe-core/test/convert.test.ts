import { describe, expect, it } from 'vitest';
import {
  convertStepTemperatures,
  convertTemperatures,
  fToC,
  isLiquidUnit,
  roundMetric,
  toImperial,
  toMetric,
} from '../src/index';
import type { Ingredient, Unit, UnitMode } from '../src/index';

const ing = (quantity: number | null, unit: Unit, extra: Partial<Ingredient> = {}): Ingredient => ({
  id: 'x',
  quantity,
  unit,
  name: 'thing',
  scalable: true,
  ...extra,
});

describe('toMetric', () => {
  it.each([
    [1, 'cup', 240, 'ml'],
    [0.25, 'cup', 60, 'ml'],
    [2, 'tbsp', 30, 'ml'],
    [1, 'tsp', 5, 'ml'],
    [1, 'lb', 450, 'g'],
    [8, 'oz', 230, 'g'],
    [4, 'cup', 960, 'ml'],
    [6, 'cup', 1.45, 'l'],
    [1, 'gallon', 3.79, 'l'],
    [2.2, 'lb', 1, 'kg'],
    [500, 'g', 500, 'g'],
    [1500, 'ml', 1.5, 'l'],
    [2, 'l', 2, 'l'],
  ] as const)('%s %s -> %s %s', (q, unit, mq, mu) => {
    expect(toMetric(ing(q, unit)).metric).toEqual({ quantity: mq, unit: mu });
  });

  it.each([
    [3, 'piece'],
    [3, ''],
    [null, 'cup'],
  ] as const)('%s %s has no metric', (q, unit) => {
    expect(toMetric(ing(q, unit)).metric).toBeUndefined();
  });

  it('passes through unknown units', () => {
    expect(toMetric(ing(2, 'bunch' as Unit)).metric).toBeUndefined();
  });

  it('does not mutate and returns a copy', () => {
    const src = ing(1, 'cup');
    const out = toMetric(src);
    expect(src.metric).toBeUndefined();
    expect(out).not.toBe(src);
  });

  it('clears stale metric when not convertible', () => {
    expect(toMetric(ing(3, 'piece', { metric: { quantity: 1, unit: 'g' } })).metric).toBeUndefined();
  });

  it('keeps quantityMax in the original unit', () => {
    const out = toMetric(ing(2, 'cup', { quantityMax: 3 }));
    expect(out.metric).toEqual({ quantity: 480, unit: 'ml' });
    expect(out.quantityMax).toBe(3);
  });
});

describe('roundMetric', () => {
  it.each([
    [4.93, 'ml', 5, 'ml'],
    [3.1, 'ml', 3, 'ml'],
    [14.79, 'ml', 15, 'ml'],
    [123, 'ml', 120, 'ml'],
    [1440, 'ml', 1.45, 'l'],
    [1.2345, 'l', 1.23, 'l'],
    [12.4, 'g', 12, 'g'],
    [47, 'g', 45, 'g'],
    [453.6, 'g', 450, 'g'],
    [998, 'g', 1, 'kg'],
    [2268, 'g', 2.27, 'kg'],
    [1.5, 'kg', 1.5, 'kg'],
  ] as const)('%s %s -> %s %s', (q, u, rq, ru) => {
    expect(roundMetric({ quantity: q, unit: u })).toEqual({ quantity: rq, unit: ru });
  });
});

describe('fToC', () => {
  it.each([
    [350, 180],
    [425, 220],
    [40, 4],
    [212, 100],
  ])('%s F -> %s C', (f, c) => {
    expect(fToC(f)).toBe(c);
  });
});

describe('convertTemperatures', () => {
  it.each([
    ['bake at 350°F', 'bake at 180°C'],
    ['425 °F', '220°C'],
    ['chill to 40°F', 'chill to 4°C'],
    ['bake at 350°F then 425°F.', 'bake at 180°C then 220°C.'],
    ['no temperature here', 'no temperature here'],
    ['already 180°C', 'already 180°C'],
  ])('%s', (input, out) => {
    expect(convertTemperatures(input)).toBe(out);
  });
});

describe('unchanged legacy temperature rules (BR4.6)', () => {
  it('the import-time rule stays nearest 10 while the display rule is nearest 1', () => {
    expect(convertTemperatures('350°F')).toBe('180°C');
    expect(convertStepTemperatures('350°F', 'metric')).toBe('177°C');
  });
  it('the four legacy exports are still functions of the same arity', () => {
    expect(toMetric).toHaveLength(1);
    expect(roundMetric).toHaveLength(1);
    expect(fToC).toHaveLength(1);
    expect(convertTemperatures).toHaveLength(1);
  });
});

describe('UnitMode (BR1.1)', () => {
  it('is a three-value type usable as the mode argument', () => {
    const modes: UnitMode[] = ['metric', 'imperial', 'original'];
    expect(modes).toHaveLength(3);
    expect(convertStepTemperatures('350°F', 'original')).toBe('350°F');
  });
  it('treats an unrecognised runtime value as original', () => {
    expect(convertStepTemperatures('350°F', 'bogus' as UnitMode)).toBe('350°F');
    expect(convertStepTemperatures('350°F', undefined as unknown as UnitMode)).toBe('350°F');
  });
});

describe('isLiquidUnit (BR2.2)', () => {
  it.each(['ml', 'l', 'floz', 'pint', 'quart', 'gallon'] as const)('%s is liquid', (u) => {
    expect(isLiquidUnit(u)).toBe(true);
  });
  it.each(['cup', 'tbsp', 'tsp', 'oz', 'lb', 'g', 'kg', 'piece', ''] as const)('%s is not liquid', (u) => {
    expect(isLiquidUnit(u)).toBe(false);
  });
});

type Kind = 'volume' | 'weight';
const worked: [number, Kind, boolean, number, string, string][] = [
  [5, 'volume', false, 1, 'tsp', '1 tsp'],
  [15, 'volume', false, 1, 'tbsp', '1 tbsp'],
  [120, 'volume', false, 0.5, 'cup', '½ cup'],
  [240, 'volume', false, 1, 'cup', '1 cup'],
  [300, 'volume', true, 1.25, 'cup', '1¼ cups'],
  [60, 'volume', true, 2, 'floz', '2 fl oz'],
  [60, 'volume', false, 0.25, 'cup', '¼ cup'],
  [120, 'volume', true, 0.5, 'cup', '½ cup'],
  [450, 'weight', false, 1, 'lb', '1 lb'],
  [58, 'volume', false, 0.25, 'cup', '¼ cup'],
  [1, 'weight', false, 0.5, 'oz', '½ oz'],
  [28, 'weight', false, 1, 'oz', '1 oz'],
  [500, 'weight', false, 1, 'lb', '1 lb'],
  [250, 'weight', false, 9, 'oz', '9 oz'],
  [1000, 'volume', false, 4.25, 'cup', '4¼ cups'],
  [14.9, 'volume', false, 1, 'tbsp', '1 tbsp'],
  [0.2, 'volume', false, 0.125, 'tsp', '⅛ tsp'],
  [22.5, 'volume', true, 1.5, 'tbsp', '1½ tbsp'],
  [10, 'volume', true, 2, 'tsp', '2 tsp'],
  [15, 'volume', true, 1, 'tbsp', '1 tbsp'],
  [18.75, 'volume', true, 1.5, 'tbsp', '1½ tbsp'],
  [21, 'weight', false, 1, 'oz', '1 oz'],
  [504, 'weight', false, 1.25, 'lb', '1¼ lb'],
  [435, 'weight', false, 15.5, 'oz', '15½ oz'],
  [441, 'weight', false, 1, 'lb', '1 lb'],
  [119, 'volume', true, 0.5, 'cup', '½ cup'],
  [30, 'volume', true, 1, 'floz', '1 fl oz'],
  [2000, 'weight', false, 4.5, 'lb', '4½ lb'],
  // band boundaries
  [14.5, 'volume', false, 2.875, 'tsp', '2⅞ tsp'],
  [57.5, 'volume', false, 0.25, 'cup', '¼ cup'],
  [440, 'weight', false, 15.5, 'oz', '15½ oz'],
  [112.5, 'volume', true, 0.5, 'cup', '½ cup'],
  [3.75, 'volume', false, 0.75, 'tsp', '¾ tsp'],
  [5 * 0.375, 'volume', false, 0.375, 'tsp', '⅜ tsp'],
  [5 * 0.625, 'volume', false, 0.625, 'tsp', '⅝ tsp'],
  [5 * 0.875, 'volume', false, 0.875, 'tsp', '⅞ tsp'],
  [4000, 'volume', false, 16.75, 'cup', '16¾ cups'],
];

describe('toImperial worked examples', () => {
  it.each(worked)('%s %s liquid=%s', (amount, kind, liquid, value, unit, text) => {
    expect(toImperial(amount, kind, liquid)).toEqual({ value, unit, text });
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])('%s is not convertible', (n) => {
    expect(toImperial(n, 'volume', false)).toBeNull();
    expect(toImperial(n, 'weight', false)).toBeNull();
  });

  it('is deterministic and does not share state between calls', () => {
    const a = toImperial(300, 'volume', true);
    const b = toImperial(300, 'volume', true);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('never mixes units and never crosses volume and weight', () => {
    const volUnits = new Set(['tsp', 'tbsp', 'floz', 'cup']);
    for (const a of [0.1, 3, 17, 90, 333, 1234, 9999]) {
      expect(volUnits.has(toImperial(a, 'volume', a % 2 === 0)?.unit ?? '')).toBe(true);
      expect(['oz', 'lb']).toContain(toImperial(a, 'weight', false)?.unit);
    }
    expect(toImperial(4000, 'volume', true)?.unit).toBe('cup');
    expect(toImperial(1e6, 'weight', false)?.unit).toBe('lb');
  });

  it('floors only a positive amount that rounds to zero', () => {
    expect(toImperial(0.01, 'weight', false)).toEqual({ value: 0.5, unit: 'oz', text: '½ oz' });
    expect(toImperial(0.01, 'volume', true)).toEqual({ value: 0.125, unit: 'tsp', text: '⅛ tsp' });
  });
});

describe('toImperial round trip (BR6.5)', () => {
  const base: Record<string, number> = { tsp: 5, tbsp: 15, floz: 30, cup: 240, oz: 28, lb: 448 };
  const half: Record<string, number> = { tsp: 0.3125, tbsp: 3.75, floz: 7.5, cup: 30, oz: 7, lb: 56 };
  const amounts = [6, 7, 13, 20, 29, 44, 59, 80, 100, 175, 233, 310, 520, 777, 1500, 2500];
  it.each(amounts)('volume %s ml stays within half a step', (ml) => {
    for (const liquid of [false, true]) {
      const r = toImperial(ml, 'volume', liquid);
      expect(r).not.toBeNull();
      const back = (r?.value ?? 0) * base[r?.unit ?? 'cup'];
      expect(Math.abs(back - ml)).toBeLessThanOrEqual(half[r?.unit ?? 'cup'] + 1e-9);
    }
  });
  it.each([30, 45, 100, 250, 420, 600, 1500, 3000])('weight %s g stays within half a step', (g) => {
    const r = toImperial(g, 'weight', false);
    const back = (r?.value ?? 0) * base[r?.unit ?? 'oz'];
    expect(Math.abs(back - g)).toBeLessThanOrEqual(half[r?.unit ?? 'oz'] + 1e-9);
  });
});

describe('convertStepTemperatures', () => {
  const run = (text: string, mode: UnitMode) => convertStepTemperatures(text, mode);

  it.each([
    ['Bake at 350°F', 'metric', 'Bake at 177°C'],
    ['Bake at 350 degrees F', 'metric', 'Bake at 177°C'],
    ['Bake at 180 C', 'imperial', 'Bake at 355°F'],
    ['Bake at 350-375°F', 'metric', 'Bake at 177-191°C'],
    ['Bake at 350 for 30 min', 'imperial', 'Bake at 350 for 30 min'],
    ['Bake at 350 for 30 min', 'metric', 'Bake at 350 for 30 min'],
    ['Bake at 350°F', 'imperial', 'Bake at 350°F'],
    ['Heat to 350°F (180 C)', 'metric', 'Heat to 177°C (180 C)'],
    ['Heat to 350°F (180 C)', 'imperial', 'Heat to 350°F (355°F)'],
    ['add 2 C sugar and 2 cups of stock', 'imperial', 'add 2 C sugar and 2 cups of stock'],
    ['Freeze at -18°C', 'imperial', 'Freeze at 0°F'],
    ['Bake at 350°F', 'original', 'Bake at 350°F'],
    ['Cool to 40 degrees Celsius', 'imperial', 'Cool to 105°F'],
    ['baked 350 Calories', 'metric', 'baked 350 Calories'],
    ['Bake at 350°F-375°F', 'metric', 'Bake at 177°C-191°C'],
    ['Bake at 350°F - 375°F', 'metric', 'Bake at 177°C - 191°C'],
    ['350°F, -5°C', 'imperial', '350°F, 25°F'],
    ['Freeze at -18 C', 'imperial', 'Freeze at -18 C'],
  ] as const)('%s (%s)', (input, mode, out) => {
    expect(run(input, mode)).toBe(out);
  });

  it.each([
    ['350°F', '177°C'],
    ['350 °F', '177°C'],
    ['350F', '177°C'],
    ['350 F', '177°C'],
    ['350 ° F', '177°C'],
    ['350 degrees F', '177°C'],
    ['350 DEGREES Fahrenheit', '177°C'],
    ['350 degrees fahrenheit', '177°C'],
  ])('recognises the form %s', (input, out) => {
    expect(run(input, 'metric')).toBe(out);
  });

  it.each([
    ['350 to 375°F', '177 to 191°C'],
    ['350 – 375°F', '177 – 191°C'],
    ['350–375°F', '177–191°C'],
  ])('keeps the range separator in %s', (input, out) => {
    expect(run(input, 'metric')).toBe(out);
  });

  it('converts to Fahrenheit rounding to the nearest 5', () => {
    expect(run('180-190 degrees C', 'imperial')).toBe('355-375°F');
    expect(run('200°C', 'imperial')).toBe('390°F');
  });

  it('leaves a range already in the selected scale alone', () => {
    expect(run('Bake at 177-191°C', 'metric')).toBe('Bake at 177-191°C');
  });

  it('gates the bare letter at 100 to 600 F and 40 to 350 C', () => {
    expect(run('99F', 'metric')).toBe('99F');
    expect(run('100F', 'metric')).toBe('38°C');
    expect(run('600F', 'metric')).toBe('316°C');
    expect(run('601F', 'metric')).toBe('601F');
    expect(run('39C', 'imperial')).toBe('39C');
    expect(run('40C', 'imperial')).toBe('105°F');
    expect(run('350C', 'imperial')).toBe('660°F');
    expect(run('351C', 'imperial')).toBe('351C');
  });

  it('does not gate the degree-sign or degrees forms', () => {
    expect(run('2°C', 'imperial')).toBe('35°F');
    expect(run('2 degrees C', 'imperial')).toBe('35°F');
  });

  it('never writes -0', () => {
    expect(run('32°F', 'metric')).toBe('0°C');
    expect(run('-0.5°F', 'metric')).toBe('-18°C');
    expect(run('-17.8°C', 'imperial')).toBe('0°F');
  });

  it('reads a leading minus as a sign only at a word start', () => {
    expect(run('(-18°C)', 'imperial')).toBe('(0°F)');
    expect(run('350-375°F', 'metric')).toBe('177-191°C');
  });

  it('leaves look-alikes and untouched text alone', () => {
    for (const t of ['2 Cups', '350 Calories', '350', '350 degrees', '350 Fahrenheit', '2 cups of stock', '']) {
      expect(run(t, 'metric')).toBe(t);
      expect(run(t, 'imperial')).toBe(t);
    }
    expect(run('   ', 'metric')).toBe('   ');
  });

  it('converts each token independently', () => {
    expect(run('Start at 450°F then 350°F', 'metric')).toBe('Start at 232°C then 177°C');
  });

  it('is deterministic', () => {
    expect(run('Bake at 350°F', 'metric')).toBe(run('Bake at 350°F', 'metric'));
  });

  it('finishes quickly on adversarial input', () => {
    const inputs = [
      '1'.repeat(100_000),
      `1${' '.repeat(100_000)}`,
      '1-'.repeat(50_000),
      '1 to '.repeat(20_000),
      '1.'.repeat(50_000),
      `350${' '.repeat(50_000)}x`,
    ];
    const start = Date.now();
    for (const t of inputs) {
      expect(run(t, 'metric')).toBe(t);
      expect(run(t, 'imperial')).toBe(t);
    }
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
