import { isLiquidUnit, toImperial, toMetric } from './convert';
import { G_PER, ML_PER } from './units';
import type { Ingredient, MetricAmount, Unit, UnitMode } from './types';

/** Returns a scaled copy. Non-scalable ingredients are returned unchanged. Metric is recomputed from the scaled quantity. */
export function scaleIngredient(i: Ingredient, factor: number): Ingredient {
  if (!i.scalable || i.quantity === null) return i;
  const scaled: Ingredient = { ...i, quantity: i.quantity * factor };
  if (i.quantityMax !== undefined) scaled.quantityMax = i.quantityMax * factor;
  return toMetric(scaled);
}

export function scaleRecipeIngredients(ings: Ingredient[], from: number, to: number): Ingredient[] {
  if (!(from > 0) || !(to > 0)) throw new RangeError('servings must be greater than zero');
  const factor = to / from;
  return ings.map((i) => scaleIngredient(i, factor));
}

export type AnchorTarget = { quantity: number; unit: Unit };

/** True when the ingredient can anchor scaling: scalable with a quantity above zero (a 0 g anchor has no factor). */
export function isScaleAnchor(i: Ingredient): boolean {
  return i.scalable && i.quantity !== null && i.quantity > 0;
}

/** Family and base amount per unit. Count units ('piece', '') are each their own family. */
function baseOf(unit: Unit): [string, number] {
  if (Object.hasOwn(ML_PER, unit)) return ['volume', ML_PER[unit as keyof typeof ML_PER]];
  if (Object.hasOwn(G_PER, unit)) return ['weight', G_PER[unit as keyof typeof G_PER]];
  return [`count:${unit}`, 1];
}

/**
 * Factor that makes ingredient `i` equal `target`. Throws RangeError if target.quantity <= 0.
 * Returns null when the units are in different families (volume, weight, or the same count unit)
 * or `i` is not an anchor. Ranges anchor on `quantity`. No density: volume vs weight is null.
 */
export function factorFromTarget(i: Ingredient, target: AnchorTarget): number | null {
  if (!(target.quantity > 0)) throw new RangeError('target quantity must be greater than zero');
  if (!isScaleAnchor(i)) return null;
  const [fi, bi] = baseOf(i.unit);
  const [ft, bt] = baseOf(target.unit);
  if (fi !== ft) return null;
  return (target.quantity * bt) / ((i.quantity as number) * bi);
}

/** Current anchor amount of `i` in `i.unit`, for presetting the amount box. Callers must check `isScaleAnchor(i)` first (quantity is null otherwise). */
export function anchorAmount(i: Ingredient): AnchorTarget {
  return { quantity: i.quantity as number, unit: i.unit };
}

const FRACTIONS: [number, string][] = [
  [0, ''],
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [1, ''],
];

const PLURAL_UNITS: Partial<Record<Unit, [string, string]>> = {
  cup: ['cup', 'cups'],
  pint: ['pint', 'pints'],
  quart: ['quart', 'quarts'],
  gallon: ['gallon', 'gallons'],
  piece: ['piece', 'pieces'],
  floz: ['fl oz', 'fl oz'],
};

function unitLabel(unit: Unit, quantity: number): string {
  if (unit === '') return '';
  const forms = PLURAL_UNITS[unit];
  return forms ? (quantity > 1 ? forms[1] : forms[0]) : unit;
}

/** Cooking-fraction text for a quantity ("1½", "⅓", "2"); decimal below ⅛. */
function formatNumber(q: number): string {
  if (q < 1 / 8) return String(Number(q.toFixed(2)));
  let whole = Math.floor(q);
  const frac = q - whole;
  const [value, glyph] = FRACTIONS.reduce((best, f) => (Math.abs(f[0] - frac) < Math.abs(best[0] - frac) ? f : best));
  if (value === 1) whole += 1;
  if (!glyph) return String(whole);
  return whole > 0 ? `${whole}${glyph}` : glyph;
}

const join = (...parts: string[]): string => parts.filter((p) => p !== '').join(' ');

function formatOriginal(i: Ingredient): string {
  if (i.quantity === null) return i.name;
  const top = i.quantityMax ?? i.quantity;
  if (i.unit === 'tsp' && top < 1 / 8) return `a pinch of ${i.name}`;
  const amount =
    i.quantityMax !== undefined ? `${formatNumber(i.quantity)}–${formatNumber(i.quantityMax)}` : formatNumber(i.quantity);
  return join(amount, unitLabel(i.unit, top), i.name);
}

function formatMetric(i: Ingredient): string | undefined {
  const m = i.metric;
  if (!m) return undefined;
  const fmt = (a: MetricAmount): string => `${a.quantity}`;
  let amount = `${fmt(m)} ${m.unit}`;
  if (i.quantityMax !== undefined) {
    const max = toMetric({ ...i, quantity: i.quantityMax }).metric;
    if (max) {
      amount = max.unit === m.unit ? `${fmt(m)}–${fmt(max)} ${m.unit}` : `${fmt(m)} ${m.unit}–${fmt(max)} ${max.unit}`;
    }
  }
  return join(amount, i.name);
}

/**
 * Imperial text for an ingredient, or undefined when the line is shown as written instead: not scalable,
 * no or zero quantity, a range, a unit with no volume or weight factor, no derived metric amount, or a
 * derived metric amount of zero. The amount is computed exactly from the stored quantity and written unit
 * (no intermediate metric rounding), so 14 oz reads 14 oz.
 */
function formatImperial(i: Ingredient): string | undefined {
  if (!i.scalable || !i.quantity || i.quantityMax !== undefined || !i.metric || i.metric.quantity === 0) return undefined;
  const volume = Object.hasOwn(ML_PER, i.unit);
  if (!volume && !Object.hasOwn(G_PER, i.unit)) return undefined;
  const amount = i.quantity * (volume ? ML_PER[i.unit as keyof typeof ML_PER] : G_PER[i.unit as keyof typeof G_PER]);
  const converted = toImperial(amount, volume ? 'volume' : 'weight', isLiquidUnit(i.unit));
  return converted ? join(converted.text, i.name) : undefined;
}

/** Display text for an ingredient line in the chosen measurement mode (an unrecognised mode acts as original). */
export function formatQuantity(i: Ingredient, mode: UnitMode): string {
  if (!i.scalable && i.original) return i.original;
  if (mode === 'metric') {
    const text = formatMetric(i);
    if (text !== undefined) return text;
  } else if (mode === 'imperial') {
    const text = formatImperial(i);
    if (text !== undefined) return text;
  }
  return formatOriginal(i);
}

/**
 * The list item name for an ingredient: the bare name, plus the quantity text in a suffix only when there
 * is one, e.g. "flour (480 ml)". Metric and original treat the ingredient as scalable; imperial shows a
 * non-scalable ingredient as written.
 */
export function listItemName(i: Ingredient, mode: UnitMode): string {
  const raw =
    i.quantity === null
      ? ''
      : formatQuantity({ ...i, name: '', scalable: mode === 'imperial' ? i.scalable : true }, mode).trim();
  const qty = raw === 'a pinch of' ? 'a pinch' : raw;
  return qty ? `${i.name} (${qty})` : i.name;
}

const SAME_TOLERANCE = 1e-9;
const sameNumber = (a: number | undefined, b: number | undefined): boolean => {
  if (a === undefined || b === undefined) return a === b;
  return Math.abs(a - b) <= SAME_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
};

/**
 * True when two ingredients hold the same stored amount: equal unit, and quantity and quantityMax both
 * absent or equal within float noise. Compares stored values, never displayed text.
 */
export function sameStoredQuantity(a: Ingredient, b: Ingredient): boolean {
  return (
    a.unit === b.unit &&
    sameNumber(a.quantity ?? undefined, b.quantity ?? undefined) &&
    sameNumber(a.quantityMax, b.quantityMax)
  );
}

