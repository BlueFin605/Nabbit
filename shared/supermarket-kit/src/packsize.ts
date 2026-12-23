// Pack size reading and closeness (BR2.4). One unit table; amounts are held in mL or g.

export type PackFamily = 'volume' | 'weight';

export interface Pack {
  family: PackFamily;
  /** mL for volume, g for weight. */
  amount: number;
}

const UNIT_TABLE: Readonly<Record<string, { family: PackFamily; factor: number }>> = Object.freeze({
  ml: { family: 'volume', factor: 1 },
  l: { family: 'volume', factor: 1000 },
  litre: { family: 'volume', factor: 1000 },
  litres: { family: 'volume', factor: 1000 },
  liter: { family: 'volume', factor: 1000 },
  liters: { family: 'volume', factor: 1000 },
  g: { family: 'weight', factor: 1 },
  kg: { family: 'weight', factor: 1000 },
});

const NUMBER = '(\\d+(?:\\.\\d+)?)';
const UNIT = '(ml|litres?|liters?|kg|g|l)(?![a-z])';
const MULTI = new RegExp(`${NUMBER}\\s*[x×]\\s*${NUMBER}\\s*${UNIT}`, 'i');
const SINGLE = new RegExp(`${NUMBER}\\s*${UNIT}`, 'i');
const PER_UNIT = /\bper\b|\/\s*(?:kg|g|l|ml|litre|liter)\b/i;

function convert(amount: number, unitText: string): Pack | null {
  const entry = UNIT_TABLE[unitText.toLowerCase()];
  if (!entry || !Number.isFinite(amount) || amount <= 0) return null;
  return { family: entry.family, amount: amount * entry.factor };
}

/** Read a pack size string such as "2 L" or "6 x 375 mL". Counts, per-unit strings and no number give null. */
export function parsePackSize(text: string | undefined): Pack | null {
  if (typeof text !== 'string' || text.trim() === '' || PER_UNIT.test(text)) return null;
  const multi = MULTI.exec(text);
  if (multi) {
    const each = convert(Number(multi[2]), multi[3]);
    return each ? { family: each.family, amount: each.amount * Number(multi[1]) } : null;
  }
  const single = SINGLE.exec(text);
  return single ? convert(Number(single[1]), single[2]) : null;
}

/** What the item asked for, when it is a volume or weight; a count, an unknown unit or no quantity gives null. */
export function askedAmount(quantity: number | undefined, unit: string | undefined): Pack | null {
  if (typeof quantity !== 'number' || !(quantity > 0) || typeof unit !== 'string') return null;
  return convert(quantity, unit.trim());
}

/** Absolute difference after conversion, or null when the pack cannot be compared with what was asked. */
export function packDistance(asked: Pack, pack: Pack | null): number | null {
  if (!pack || pack.family !== asked.family) return null;
  return Math.abs(pack.amount - asked.amount);
}

/**
 * Order two packs for one asked amount (negative: a first). A comparable pack comes before one that is not.
 * Closer first; a tie goes to the pack that covers the amount, then to the smaller pack.
 */
export function comparePacks(asked: Pack, a: Pack | null, b: Pack | null): number {
  const da = packDistance(asked, a);
  const db = packDistance(asked, b);
  if (da === null && db === null) return 0;
  if (da === null) return 1;
  if (db === null) return -1;
  if (da !== db) return da - db;
  const coversA = a!.amount >= asked.amount;
  const coversB = b!.amount >= asked.amount;
  if (coversA !== coversB) return coversA ? -1 : 1;
  return a!.amount - b!.amount;
}
