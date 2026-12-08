import { Injectable, InjectionToken, inject } from '@angular/core';

export type RecipeTab = 'ingredients' | 'instructions';

/** The one localStorage key that holds every remembered tab (a map from recipe id to its choice). */
export const TAB_MEMORY_KEY = 'nabbit.recipeTabs.v1';
/** At most this many recipes are remembered; the least recently used is dropped first. */
export const TAB_MEMORY_MAX = 200;

/** Where choices are kept. Defaults to `localStorage`; null when the browser refuses access to it. Specs pass a fake. */
export const TAB_MEMORY_STORAGE = new InjectionToken<Storage | null>('TAB_MEMORY_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  },
});

interface Choice {
  tab: RecipeTab;
  lastUsedAt: number;
}
type ChoiceMap = Record<string, Choice>;

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isTab(v: unknown): v is RecipeTab {
  return v === 'ingredients' || v === 'instructions';
}

/**
 * Remembers which tab (Ingredients or Instructions) a person last used on each saved recipe. The only place that
 * touches storage for tabs. Stored data is untrusted: it is validated on every read, and a storage failure never
 * reaches the page (it is logged once per page load).
 */
@Injectable({ providedIn: 'root' })
export class TabMemory {
  private readonly storage = inject(TAB_MEMORY_STORAGE);
  private warned = false;

  /** The remembered tab for a recipe, or null (no id, nothing stored, invalid data or storage unavailable). */
  read(recipeId: string | null): RecipeTab | null {
    if (!recipeId || BLOCKED_KEYS.has(recipeId)) return null;
    try {
      return this.load()[recipeId]?.tab ?? null;
    } catch (error) {
      this.warn(error);
      return null;
    }
  }

  /** Remembers the tab for a recipe, stamping the time and dropping the oldest entries beyond the cap. */
  save(recipeId: string | null, tab: RecipeTab): void {
    if (!recipeId || BLOCKED_KEYS.has(recipeId)) return;
    try {
      const map = this.load();
      map[recipeId] = { tab, lastUsedAt: Date.now() };
      const ids = Object.keys(map);
      if (ids.length > TAB_MEMORY_MAX) {
        ids.sort((a, b) => map[a].lastUsedAt - map[b].lastUsedAt);
        for (const id of ids.slice(0, ids.length - TAB_MEMORY_MAX)) delete map[id];
      }
      this.requireStorage().setItem(TAB_MEMORY_KEY, JSON.stringify(map));
    } catch (error) {
      this.warn(error);
    }
  }

  private requireStorage(): Storage {
    if (!this.storage) throw new Error('storage unavailable');
    return this.storage;
  }

  /** Parses the stored map into a fresh prototype-less object holding only valid entries. */
  private load(): ChoiceMap {
    const storage = this.requireStorage();
    const out: ChoiceMap = Object.create(null) as ChoiceMap;
    const raw = storage.getItem(TAB_MEMORY_KEY);
    if (raw === null) return out;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      storage.removeItem(TAB_MEMORY_KEY);
      return out;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      storage.removeItem(TAB_MEMORY_KEY);
      return out;
    }
    const now = Date.now();
    for (const key of Object.keys(parsed)) {
      if (BLOCKED_KEYS.has(key)) continue;
      const entry = (parsed as Record<string, unknown>)[key] as { tab?: unknown; lastUsedAt?: unknown } | null;
      if (!entry || typeof entry !== 'object' || !isTab(entry.tab)) continue;
      if (typeof entry.lastUsedAt !== 'number' || !Number.isFinite(entry.lastUsedAt)) continue;
      // A timestamp in the future would never be the oldest, so it is clamped to now.
      out[key] = { tab: entry.tab, lastUsedAt: Math.min(entry.lastUsedAt, now) };
    }
    return out;
  }

  private warn(error: unknown): void {
    if (this.warned) return;
    this.warned = true;
    console.warn('[tabs] tab memory unavailable', error);
  }
}
