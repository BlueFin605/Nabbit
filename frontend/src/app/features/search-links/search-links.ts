/** Pure rules of the search-link screen: what is shown, and the rows with their links. */
import { itemDisplayText, type ListItem } from '@nabbit/recipe-core';
import { buildSearchLink } from '@nabbit/supermarket-kit/src/link';
import type { SupermarketId } from '../../core/api/api.types';
import type { LoadState } from './list-read';

export interface SupermarketChoice {
  id: SupermarketId;
  label: string;
}

/** Screen order; a third supermarket is one more entry. */
export const SUPERMARKET_CHOICES: readonly SupermarketChoice[] = [
  { id: 'new-world', label: 'New World' },
  { id: 'paknsave', label: "Pak'nSave" },
];

export type ScreenState = 'loading' | 'load-failed' | 'not-found' | 'empty' | 'all-checked' | 'choose' | 'links';

export interface SearchRow {
  itemId: string;
  /** The item's own name, for the link's accessible name. */
  name: string;
  /** The item as the list screen shows it. */
  text: string;
  /** Null when the name cannot be searched. */
  link: string | null;
}

/** Only the two known ids; anything else is "none chosen" and is never used again. */
export function parseSupermarket(value: unknown): SupermarketId | null {
  return SUPERMARKET_CHOICES.find((c) => c.id === value)?.id ?? null;
}

export function itemsToShop(items: readonly ListItem[]): { items: ListItem[]; checkedCount: number } {
  const unchecked = items.filter((i) => !i.checked);
  return { items: unchecked, checkedCount: items.length - unchecked.length };
}

export function screenState(load: LoadState['kind'], items: readonly ListItem[], supermarket: SupermarketId | null): ScreenState {
  if (load === 'loading') return 'loading';
  if (load === 'failed') return 'load-failed';
  if (load === 'not-found') return 'not-found';
  if (items.length === 0) return 'empty';
  if (items.every((i) => i.checked)) return 'all-checked';
  return supermarket ? 'links' : 'choose';
}

/** The builder gets the supermarket and the name only; a name it refuses costs that row its link, nothing else. */
function linkFor(supermarket: SupermarketId, name: string): string | null {
  try {
    return buildSearchLink(supermarket, name);
  } catch {
    return null;
  }
}

export function buildRows(supermarket: SupermarketId, items: readonly ListItem[]): SearchRow[] {
  return items.map((item) => ({
    itemId: item.id,
    name: item.name,
    text: itemDisplayText(item),
    link: linkFor(supermarket, item.name),
  }));
}
