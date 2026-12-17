import { describe, expect, it } from 'vitest';
import { formatQuantity, listItemName, sameStoredQuantity, scaleIngredient, toMetric } from '../src/index';
import type { Ingredient, Unit, UnitMode } from '../src/index';

const ing = (quantity: number | null, unit: Unit, name: string, extra: Partial<Ingredient> = {}): Ingredient =>
  toMetric({ id: 'x', quantity, unit, name, scalable: true, ...extra });

describe('formatQuantity in three modes', () => {
  const milk = ing(1, 'cup', 'milk');
  it('shows the same ingredient in each mode', () => {
    expect(formatQuantity(milk, 'original')).toBe('1 cup milk');
    expect(formatQuantity(milk, 'metric')).toBe('240 ml milk');
    expect(formatQuantity(milk, 'imperial')).toBe('1 cup milk');
  });

  it('converts a metric-written line to imperial using the written unit', () => {
    expect(formatQuantity(ing(240, 'ml', 'milk'), 'imperial')).toBe('1 cup milk');
    expect(formatQuantity(ing(300, 'ml', 'stock'), 'imperial')).toBe('1¼ cups stock');
    expect(formatQuantity(ing(60, 'ml', 'water'), 'imperial')).toBe('2 fl oz water');
    expect(formatQuantity(ing(60, 'ml', 'flour'), 'imperial')).toBe('2 fl oz flour'); // ml is liquid by unit, name ignored
    expect(formatQuantity(ing(500, 'g', 'butter'), 'imperial')).toBe('1 lb butter');
    expect(formatQuantity(ing(1.5, 'kg', 'potatoes'), 'imperial')).toBe('3¼ lb potatoes');
  });

  it('computes imperial exactly from the stored quantity and unit (14 oz stays 14 oz)', () => {
    expect(formatQuantity(ing(14, 'oz', 'chocolate'), 'imperial')).toBe('14 oz chocolate');
    expect(formatQuantity(ing(15, 'oz', 'chocolate'), 'imperial')).toBe('15 oz chocolate');
    expect(formatQuantity(ing(1 / 3, 'cup', 'sugar'), 'imperial')).toBe('¼ cup sugar');
  });

  it('treats a cup of flour as non-liquid', () => {
    expect(formatQuantity(ing(0.25, 'cup', 'flour'), 'imperial')).toBe('¼ cup flour');
    expect(formatQuantity(ing(4, 'tbsp', 'flour'), 'imperial')).toBe('¼ cup flour');
    expect(formatQuantity(ing(2, 'tbsp', 'flour'), 'imperial')).toBe('2 tbsp flour');
  });

  it('keeps the metric output exactly as before', () => {
    expect(formatQuantity(ing(1 / 3, 'cup', 'sugar'), 'metric')).toBe('80 ml sugar');
    expect(formatQuantity(ing(1500, 'ml', 'water'), 'metric')).toBe('1.5 l water');
    expect(formatQuantity(ing(2, 'cup', 'stock', { quantityMax: 3 }), 'metric')).toBe('480–720 ml stock');
  });

  it('shows the amount as written in original', () => {
    expect(formatQuantity(ing(2, 'cup', 'stock', { quantityMax: 3 }), 'original')).toBe('2–3 cups stock');
  });

  it('treats an unrecognised mode as original', () => {
    expect(formatQuantity(milk, 'bogus' as UnitMode)).toBe('1 cup milk');
    expect(formatQuantity(milk, undefined as unknown as UnitMode)).toBe('1 cup milk');
  });

  it('shows the amount as written whenever imperial cannot convert', () => {
    expect(formatQuantity(ing(2, 'cup', 'stock', { quantityMax: 3 }), 'imperial')).toBe('2–3 cups stock');
    expect(formatQuantity(ing(null, '', 'salt'), 'imperial')).toBe('salt');
    expect(formatQuantity(ing(0, 'cup', 'water'), 'imperial')).toBe('0 cup water');
    expect(formatQuantity(ing(3, '', 'eggs'), 'imperial')).toBe('3 eggs');
    expect(formatQuantity(ing(2, 'piece', 'onions'), 'imperial')).toBe('2 pieces onions');
    expect(formatQuantity(ing(2, 'bunch' as Unit, 'kale'), 'imperial')).toBe('2 bunch kale');
    const noMetric: Ingredient = { ...ing(1, 'cup', 'milk'), metric: undefined };
    expect(formatQuantity(noMetric, 'imperial')).toBe('1 cup milk');
  });

  it('keeps a non-scalable line as written, including its original text', () => {
    const salt = ing(1, 'tsp', 'salt', { scalable: false, original: 'salt, to taste' });
    expect(formatQuantity(salt, 'imperial')).toBe('salt, to taste');
    expect(formatQuantity(salt, 'metric')).toBe('salt, to taste');
    const noText = ing(240, 'ml', 'milk', { scalable: false });
    expect(formatQuantity(noText, 'imperial')).toBe('240 ml milk');
  });

  it('shows a positive amount whose derived metric rounded to zero as written', () => {
    const pinch = { ...ing(1, 'tsp', 'salt'), metric: { quantity: 0, unit: 'ml' as const } };
    expect(formatQuantity(pinch, 'imperial')).toBe('1 tsp salt');
  });

  it('formats a scaled ingredient and does not mutate', () => {
    const base = ing(1, 'cup', 'milk');
    const copy = JSON.stringify(base);
    const scaled = scaleIngredient(base, 1.25);
    expect(formatQuantity(scaled, 'imperial')).toBe('1¼ cups milk');
    expect(JSON.stringify(base)).toBe(copy);
  });

  it('is deterministic', () => {
    expect(formatQuantity(ing(300, 'ml', 'stock'), 'imperial')).toBe(formatQuantity(ing(300, 'ml', 'stock'), 'imperial'));
  });
});

describe('listItemName in three modes', () => {
  const flour = ing(2, 'cup', 'flour');
  const salt = ing(null, '', 'salt');
  it('suffixes the quantity text and omits it when empty', () => {
    expect(listItemName(flour, 'metric')).toBe('flour (480 ml)');
    expect(listItemName(flour, 'original')).toBe('flour (2 cups)');
    expect(listItemName(flour, 'imperial')).toBe('flour (2 cups)');
    expect(listItemName(salt, 'metric')).toBe('salt');
    expect(listItemName(salt, 'imperial')).toBe('salt');
  });
  it('shortens a pinch', () => {
    expect(listItemName(ing(0.0625, 'tsp', 'salt'), 'original')).toBe('salt (a pinch)');
  });
  it('converts imperial amounts', () => {
    expect(listItemName(ing(300, 'ml', 'milk'), 'imperial')).toBe('milk (1¼ cups)');
    expect(listItemName(ing(500, 'g', 'butter'), 'imperial')).toBe('butter (1 lb)');
  });
  it('shows a non-scalable ingredient as written in imperial', () => {
    expect(listItemName(ing(1, 'tsp', 'salt', { scalable: false, original: 'salt, to taste' }), 'imperial')).toBe(
      'salt (salt, to taste)',
    );
    expect(listItemName(ing(240, 'ml', 'milk', { scalable: false }), 'imperial')).toBe('milk (240 ml)');
  });
  it('treats an unrecognised mode as original', () => {
    expect(listItemName(flour, 'bogus' as UnitMode)).toBe('flour (2 cups)');
  });
});

describe('sameStoredQuantity (BR5.1)', () => {
  const a = ing(1, 'cup', 'milk');
  it('is true for equal quantities and units', () => {
    expect(sameStoredQuantity(a, { ...a })).toBe(true);
  });
  it('flags rows that read the same in imperial but differ in stored quantity', () => {
    const x = ing(0.98, 'cup', 'milk');
    const y = ing(1.02, 'cup', 'milk');
    expect(formatQuantity(x, 'imperial')).toBe(formatQuantity(y, 'imperial'));
    expect(sameStoredQuantity(x, y)).toBe(false);
  });
  it('absorbs floating-point noise from scaling there and back', () => {
    const noisy = ing(1 + 1e-12, 'cup', 'milk');
    expect(noisy.quantity).not.toBe(1);
    expect(sameStoredQuantity(noisy, a)).toBe(true);
    const there = scaleIngredient(scaleIngredient(ing(0.7, 'cup', 'milk'), 3), 1 / 3);
    expect(sameStoredQuantity(there, ing(0.7, 'cup', 'milk'))).toBe(true);
  });
  it('compares quantityMax and treats null versus present as different', () => {
    expect(sameStoredQuantity(ing(2, 'cup', 'x', { quantityMax: 3 }), ing(2, 'cup', 'x', { quantityMax: 3 }))).toBe(true);
    expect(sameStoredQuantity(ing(2, 'cup', 'x', { quantityMax: 3 }), ing(2, 'cup', 'x'))).toBe(false);
    expect(sameStoredQuantity(ing(2, 'cup', 'x'), ing(2, 'cup', 'x', { quantityMax: 3 }))).toBe(false);
    expect(sameStoredQuantity(ing(null, '', 'x'), ing(null, '', 'x'))).toBe(true);
    expect(sameStoredQuantity(ing(null, '', 'x'), ing(1, '', 'x'))).toBe(false);
  });
  it('differs when the unit differs', () => {
    expect(sameStoredQuantity(ing(1, 'cup', 'x'), ing(1, 'tbsp', 'x'))).toBe(false);
  });
});
