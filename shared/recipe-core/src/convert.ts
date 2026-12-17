import { G_PER, ML_PER } from './units';
import type { ConvertedAmount, Ingredient, MetricAmount, Unit, UnitMode, VolumeUnit, WeightUnit } from './types';

const roundTo = (value: number, step: number): number => Math.round(value / step) * step;
const trim = (value: number, decimals: number): number => Number(value.toFixed(decimals));

/** Round a millilitre value into cooking-friendly steps. */
function roundMl(ml: number): number {
  if (ml < 10) return roundTo(ml, 0.5);
  if (ml < 100) return roundTo(ml, 5);
  if (ml < 1000) return roundTo(ml, 10);
  if (ml < 2000) return roundTo(ml, 25);
  return ml;
}

/** Round a gram value into cooking-friendly steps. */
function roundG(g: number): number {
  if (g < 20) return Math.round(g);
  if (g < 200) return roundTo(g, 5);
  return roundTo(g, 10);
}

/** Cooking-friendly rounding plus stepping up to l / kg at 1000. */
export function roundMetric(m: MetricAmount): MetricAmount {
  if (m.unit === 'ml' || m.unit === 'l') {
    const ml = roundMl(m.unit === 'l' ? m.quantity * 1000 : m.quantity);
    return ml >= 1000 ? { quantity: trim(ml / 1000, 2), unit: 'l' } : { quantity: trim(ml, 1), unit: 'ml' };
  }
  const g = roundG(m.unit === 'kg' ? m.quantity * 1000 : m.quantity);
  return g >= 1000 ? { quantity: trim(g / 1000, 2), unit: 'kg' } : { quantity: g, unit: 'g' };
}

function convert(quantity: number, unit: string): MetricAmount | undefined {
  if (Object.hasOwn(ML_PER, unit)) {
    return roundMetric({ quantity: quantity * ML_PER[unit as VolumeUnit], unit: 'ml' });
  }
  if (Object.hasOwn(G_PER, unit)) {
    return roundMetric({ quantity: quantity * G_PER[unit as WeightUnit], unit: 'g' });
  }
  return undefined;
}

/** Returns a copy with `metric` set (undefined when not convertible). Never mutates. */
export function toMetric(i: Ingredient): Ingredient {
  const { metric: _stale, ...rest } = i;
  void _stale;
  const metric = i.quantity === null ? undefined : convert(i.quantity, i.unit);
  return metric ? { ...rest, metric } : { ...rest };
}

/** Fahrenheit to Celsius: nearest 10 for oven temps (>= 100 F), else nearest integer. */
export function fToC(f: number): number {
  const c = ((f - 32) * 5) / 9;
  return f >= 100 ? Math.round(c / 10) * 10 : Math.round(c);
}

/** Replace "350°F" style temperatures inside free text with Celsius. */
export function convertTemperatures(text: string): string {
  return text.replace(/(\d+(?:\.\d+)?)\s*°\s*F\b/g, (_m, n: string) => `${fToC(Number(n))}°C`);
}

// ---------------------------------------------------------------------------
// Imperial display conversion (display only; nothing here is ever stored).
// ---------------------------------------------------------------------------

type ImperialUnit = ConvertedAmount['unit'];

/** One row of the step table: the row is chosen while its ROUNDED value is below `ceiling`. */
interface StepRow {
  unit: ImperialUnit;
  /** Millilitres or grams in one of the unit. */
  base: number;
  /** Fraction of the unit to round to; always a multiple of 1/8. */
  step: number;
  ceiling?: number;
}

const VOLUME_ROWS: readonly StepRow[] = [
  { unit: 'tsp', base: 5, step: 1 / 8, ceiling: 3 },
  { unit: 'tbsp', base: 15, step: 1 / 2, ceiling: 4 },
  { unit: 'cup', base: 240, step: 1 / 4 },
];

const LIQUID_ROWS: readonly StepRow[] = [
  { unit: 'tsp', base: 5, step: 1 / 8, ceiling: 3 },
  { unit: 'tbsp', base: 15, step: 1 / 2, ceiling: 2 },
  { unit: 'floz', base: 30, step: 1 / 2, ceiling: 4 },
  { unit: 'cup', base: 240, step: 1 / 4 },
];

const WEIGHT_ROWS: readonly StepRow[] = [
  { unit: 'oz', base: 28, step: 1 / 2, ceiling: 16 },
  { unit: 'lb', base: 448, step: 1 / 4 },
];

const LIQUID_UNITS: readonly Unit[] = ['ml', 'l', 'floz', 'pint', 'quart', 'gallon'];

/** True when the written unit marks a liquid (the ingredient name is never inspected). */
export function isLiquidUnit(unit: Unit): boolean {
  return LIQUID_UNITS.includes(unit);
}

/** Nearest multiple of `step`, ties up; the epsilon makes an exact half-step tie round up despite binary floats. */
const stepCount = (q: number, step: number): number => Math.floor(q / step + 0.5 + 1e-9);

const GLYPH_EIGHTHS = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'] as const;
const UNIT_LABEL: Record<ImperialUnit, string> = { tsp: 'tsp', tbsp: 'tbsp', floz: 'fl oz', cup: 'cup', oz: 'oz', lb: 'lb' };

/** "1¼ cups": whole digit, eighth glyph, unit label; built from integer eighths so there is no float drift. */
function imperialText(eighths: number, unit: ImperialUnit): string {
  const whole = Math.floor(eighths / 8);
  const glyph = GLYPH_EIGHTHS[eighths % 8];
  const amount = whole > 0 ? `${whole}${glyph}` : glyph;
  const label = unit === 'cup' && eighths > 8 ? 'cups' : UNIT_LABEL[unit];
  return `${amount} ${label}`;
}

/**
 * Convert an amount in millilitres (kind volume) or grams (kind weight) to one imperial unit.
 * Returns null unless the amount is a finite number above zero.
 */
export function toImperial(amount: number, kind: 'volume' | 'weight', liquid: boolean): ConvertedAmount | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const rows = kind === 'weight' ? WEIGHT_ROWS : liquid ? LIQUID_ROWS : VOLUME_ROWS;
  for (const [index, row] of rows.entries()) {
    let n = stepCount(amount / row.base, row.step);
    if (index === 0 && n === 0) n = 1;
    const value = n * row.step;
    if (row.ceiling === undefined || value < row.ceiling) {
      return { value, unit: row.unit, text: imperialText(n * row.step * 8, row.unit) };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Temperatures in step text.
// ---------------------------------------------------------------------------

const NUMBER = String.raw`\d+(?:\.\d+)?`;
// A hyphen or minus is a sign only when attached to the digits and at the start, after a space, or after an opening bracket or quote.
const SIGNED_NUMBER = String.raw`(?:(?<![^\s(\[{"'“‘])[-−])?${NUMBER}`;
const RANGE_SEPARATOR = String.raw`\s*(?:[-–—−]|to)\s*`;
const WORD_END = String.raw`(?![\p{L}\p{N}])`;
// Single pass, no nested repeating groups; a number cannot start inside a digit run, so scanning stays linear.
const TEMPERATURE = new RegExp(
  String.raw`(?<![\p{L}\p{N}.])(${SIGNED_NUMBER})(?:(${RANGE_SEPARATOR})(${NUMBER}))?\s*` +
    String.raw`(?:°\s*([FC])|[Dd][Ee][Gg][Rr][Ee][Ee][Ss]\s*(?:([Ff])ahrenheit|([Cc])elsius|([FC]))|([FC]))${WORD_END}`,
  'gu',
);

const roundHalfUp = (value: number, step: number): number => {
  const out = Math.floor(value / step + 0.5 + 1e-9) * step;
  return out === 0 ? 0 : out;
};

const bareInRange = (scale: string, n: number): boolean => (scale === 'F' ? n >= 100 && n <= 600 : n >= 40 && n <= 350);

/**
 * Show the temperatures in step text in the selected scale: metric gives °C (nearest 1), imperial gives °F
 * (nearest 5). Original, and any unrecognised mode, returns the text untouched. Never throws.
 */
export function convertStepTemperatures(text: string, mode: UnitMode): string {
  if (mode !== 'metric' && mode !== 'imperial') return text;
  const target = mode === 'metric' ? 'C' : 'F';
  return text.replace(
    TEMPERATURE,
    (
      match: string,
      first: string,
      separator: string | undefined,
      second: string | undefined,
      degreeLetter: string | undefined,
      fahrenheitWord: string | undefined,
      _celsiusWord: string | undefined,
      wordLetter: string | undefined,
      bareLetter: string | undefined,
    ) => {
      const scale = degreeLetter ?? wordLetter ?? bareLetter ?? (fahrenheitWord === undefined ? 'C' : 'F');
      if (scale === target) return match;
      const parse = (s: string): number => Number(s.replace('−', '-'));
      const numbers = [parse(first), ...(second === undefined ? [] : [parse(second)])];
      if (bareLetter !== undefined && !numbers.every((n) => bareInRange(scale, n))) return match;
      const convert = (n: number): number =>
        target === 'C' ? roundHalfUp(((n - 32) * 5) / 9, 1) : roundHalfUp((n * 9) / 5 + 32, 5);
      const [a, b] = numbers.map(convert);
      return `${a}${separator ?? ''}${b ?? ''}°${target}`;
    },
  );
}
