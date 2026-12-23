import type { Unit } from './types';

/** A unit a list item may carry: any recipe unit except the empty one. */
export type ListUnit = Exclude<Unit, ''>;
export interface ListItem {
  id: string;
  name: string;
  category: string;
  checked: boolean;
  /** Optional amount (above zero, at most 100000). Absent on items saved before amounts existed. */
  quantity?: number;
  /** Optional unit; only with a quantity. */
  unit?: ListUnit;
  /** Optional free-form labels (up to 5). Never sent to a supermarket. */
  tags?: string[];
}
export interface ShoppingList {
  id: string;
  name: string;
  items: ListItem[];
  version: number;
  updatedAt: string;
}
export const CATEGORIES = ['Produce', 'Dairy', 'Meat & Fish', 'Bakery', 'Pantry', 'Frozen', 'Drinks', 'Household', 'Other'] as const;
