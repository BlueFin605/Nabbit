// Price reading (BR2.3): whole New Zealand cents, or null. An unknown price is never 0 and never "free".

/**
 * Read a price as whole cents. `unit` says what the supermarket's field holds: dollars (default) or cents.
 * Anything missing, not a number, negative, zero or not understood gives null.
 */
export function readPriceCents(raw: unknown, unit: 'dollars' | 'cents' = 'dollars'): number | null {
  const value = toNumber(raw);
  if (value === null || value <= 0) return null;
  // toPrecision trims binary noise (4.35 * 100 is 434.99999999999994) before rounding to the cent.
  const cents = unit === 'dollars' ? Number((value * 100).toPrecision(12)) : value;
  const whole = Math.round(cents);
  return whole > 0 ? whole : null;
}

function toNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/[\s$,]/g, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}
