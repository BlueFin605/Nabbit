/**
 * Pure rules for the optional amount and tag fields on a shopping list item (quantity, unit, tags),
 * duplicate matching, the display text and the "Not sent" derivation. Shared by the backend routes
 * (validation) and the web app (display, duplicate ask) so both read one definition.
 */
import { formatQuantity } from './scale';
import { normaliseUnit } from './units';
import type { ListItem, ListUnit } from './lists';

export const MAX_QUANTITY = 100000;
export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 30;
/** The 14 units a list item may carry (every recipe unit except the empty one). */
export const LIST_UNITS: readonly ListUnit[] = [
  'tsp', 'tbsp', 'floz', 'cup', 'pint', 'quart', 'gallon', 'ml', 'l', 'oz', 'lb', 'g', 'kg', 'piece',
];

export type RuleResult<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): RuleResult<T> => ({ ok: true, value });
const fail = <T>(error: string): RuleResult<T> => ({ ok: false, error });

/** The three optional fields of an item. */
export interface ItemFields {
  quantity?: number;
  unit?: ListUnit;
  tags?: string[];
}

/** BR1.1: a number above zero and at most MAX_QUANTITY (decimals allowed). */
export function parseQuantity(v: unknown): RuleResult<number> {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > MAX_QUANTITY) {
    return fail(`quantity must be a number above 0 and at most ${MAX_QUANTITY}`);
  }
  return ok(v);
}

/** BR1.2: read a spelling as one of the 14 standard units; anything else is refused. */
export function parseUnit(v: unknown): RuleResult<ListUnit> {
  if (typeof v !== 'string') return fail('unit must be a string');
  const unit = normaliseUnit(v);
  if (unit === undefined || unit === '' || !LIST_UNITS.includes(unit)) return fail('unit is not a known unit');
  return ok(unit);
}

/** BR4.1: trimmed tags, 1 to 30 characters, first spelling kept, case duplicates folded, at most 5. */
export function parseTags(v: unknown): RuleResult<string[]> {
  if (!Array.isArray(v)) return fail('tags must be an array');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of v as unknown[]) {
    if (typeof raw !== 'string') return fail('each tag must be a string');
    const tag = raw.trim();
    if (tag === '' || tag.length > MAX_TAG_LENGTH) return fail(`each tag must be 1-${MAX_TAG_LENGTH} characters`);
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  if (out.length > MAX_TAGS) return fail(`at most ${MAX_TAGS} tags`);
  return ok(out);
}

/**
 * The keep-or-clear merge (BR3.1, BR3.3, NFR9.7). For each field: absent keeps `stored`; null clears
 * (an empty tag list also clears); a value is validated and set. Clearing the quantity clears the unit
 * with it, and a unit without a quantity is refused. Used for add, item change and whole-list save.
 */
export function resolveItemFields(stored: ItemFields, incoming: { quantity?: unknown; unit?: unknown; tags?: unknown }): RuleResult<ItemFields> {
  let quantity = stored.quantity;
  let unit = stored.unit;
  let tags = stored.tags;
  if (incoming.quantity === null) {
    quantity = undefined;
    unit = undefined;
  } else if (incoming.quantity !== undefined) {
    const q = parseQuantity(incoming.quantity);
    if (!q.ok) return q;
    quantity = q.value;
  }
  if (incoming.unit === null) unit = undefined;
  else if (incoming.unit !== undefined) {
    const u = parseUnit(incoming.unit);
    if (!u.ok) return u;
    unit = u.value;
  }
  if (incoming.tags === null) tags = undefined;
  else if (incoming.tags !== undefined) {
    const t = parseTags(incoming.tags);
    if (!t.ok) return t;
    tags = t.value.length > 0 ? t.value : undefined;
  }
  if (unit !== undefined && quantity === undefined) return fail('unit needs a quantity');
  return ok({
    ...(quantity !== undefined ? { quantity } : {}),
    ...(unit !== undefined ? { unit } : {}),
    ...(tags !== undefined ? { tags } : {}),
  });
}

/** BR1.4: "Flour 480 ml", "Eggs 6", or the name only. Amounts are written as recipes write them. */
export function itemDisplayText(item: Pick<ListItem, 'name' | 'quantity' | 'unit'>): string {
  if (item.quantity === undefined) return item.name;
  const unit = item.unit ?? '';
  const amount =
    unit === 'tsp' && item.quantity < 1 / 8
      ? `${Number(item.quantity.toFixed(2))} tsp`
      : formatQuantity({ id: '', quantity: item.quantity, unit, name: '', scalable: true }, 'original');
  return `${item.name} ${amount}`;
}

/** BR5.1: the name trimmed, runs of spaces collapsed, lower-cased. */
export function itemKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** BR2.1: the first unchecked item whose name matches ignoring case and spacing. */
export function findDuplicate(items: readonly ListItem[], name: string): ListItem | undefined {
  const key = itemKey(name);
  return items.find((i) => !i.checked && itemKey(i.name) === key);
}

/** BR2.2: Add together only when both have a quantity and the same unit (or both have no unit). */
export function canAddTogether(a: ItemFields, b: ItemFields): boolean {
  return a.quantity !== undefined && b.quantity !== undefined && a.unit === b.unit;
}

/** BR2.2: the summed quantity, re-checked against the ceiling; refused for unlike units. */
export function addTogether(a: ItemFields, b: ItemFields): RuleResult<number> {
  if (!canAddTogether(a, b)) return fail('quantities cannot be added together');
  return parseQuantity(Number(((a.quantity as number) + (b.quantity as number)).toFixed(6)));
}

/**
 * BR6.3: the ids of left-off entries whose item is still on the list, still unchecked and still has
 * the name it had when the send was recorded (ignoring case and spacing).
 */
export function notSentItemIds(leftOff: readonly { itemId: string; name: string }[], items: readonly ListItem[]): string[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return leftOff
    .filter((l) => {
      const cur = byId.get(l.itemId);
      return cur !== undefined && !cur.checked && itemKey(cur.name) === itemKey(l.name);
    })
    .map((l) => l.itemId);
}
