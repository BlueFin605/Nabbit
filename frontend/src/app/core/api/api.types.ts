import type { ListUnit, Recipe, RecipeDraft, ShoppingList } from '@nabbit/recipe-core';

export type { Recipe, RecipeDraft, ShoppingList };

/** Row in GET /recipes. */
export interface RecipeSummary {
  id: string;
  title: string;
  imageKey?: string;
  tags: string[];
  servings: number;
  updatedAt: string;
}

/** Editable recipe fields for POST /recipes and PUT /recipes/{id} (the server owns id, timestamps, metric). */
export type RecipeInput = Omit<Recipe, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'deletedAt'>;

export interface RecipeQuery {
  q?: string;
  tag?: string;
}

export type ImageContentType = 'image/jpeg' | 'image/png' | 'image/webp';

/** POST /recipes/images: send a multipart POST to `url` with every `fields` entry first, then the `file` part. */
export interface ImageUpload {
  imageKey: string;
  url: string;
  fields: Record<string, string>;
  expiresIn: number;
}

/** POST /recipes/import takes exactly one of url or text. */
export type ImportRequest =
  /** ignoreLinkedRecipe: for a YouTube URL, skip the recipe page linked in the description and use the transcript. */
  | { url: string; text?: never; forceRecipe?: boolean; ignoreLinkedRecipe?: boolean }
  | { text: string; url?: never; forceRecipe?: boolean };

export interface ImportResult {
  draft: RecipeDraft;
  imageUrl?: string;
  /** Ranked photo candidates (best first). */
  candidates?: string[];
  /** YouTube imports only: the draft came from a recipe page linked in the description, or from the video transcript. */
  source?: 'linked-page' | 'transcript';
  /** YouTube imports (both sources): the canonical video URL. On linked-page, draft.recipe.sourceUrl is the recipe page. */
  videoUrl?: string;
}

/** Error codes the importer returns with a 422. */
export type ImportErrorCode =
  | 'bad_url'
  | 'blocked_address'
  | 'too_large'
  | 'timeout'
  | 'bad_status'
  | 'not_html'
  | 'not_image'
  | 'too_many_redirects'
  | 'needs_text'
  | 'not_a_recipe';

export interface ListSummary {
  id: string;
  name: string;
  itemCount: number;
  version: number;
  updatedAt: string;
}

/** What to do when an unchecked item with the same name is already on the list; with none the server skips the match. */
export type DuplicateChoice = 'add-together' | 'separate';

export interface NewListItem {
  quantity?: number;
  unit?: ListUnit;
  tags?: string[];
  onDuplicate?: DuplicateChoice;
  name: string;
  category?: string;
}

/** Absent keeps the stored value; null clears it (clearing the quantity clears the unit). */
export interface ItemPatch {
  quantity?: number | null;
  unit?: ListUnit | null;
  tags?: string[] | null;
  checked?: boolean;
  name?: string;
  category?: string;
}

export interface ItemSuggestion {
  name: string;
  category: string;
}

export type SupermarketId = 'new-world' | 'paknsave';

/** The product the user last confirmed for an item at one supermarket. */
export interface HistoryChoice {
  item: string;
  supermarket: SupermarketId;
  productName: string;
  productId: string;
  packSize?: string;
  confirmedAt?: string;
}

export interface SendRecordInput {
  supermarket: SupermarketId;
  savedListRef?: string | null;
  itemsSent: string[];
  itemsLeftOff: { itemId: string; name: string }[];
}

export interface SendRecord extends SendRecordInput {
  sendId: string;
  sentAt: string;
}

/** Item ids left off the latest send, per supermarket that has had a send. */
export type NotSent = Partial<Record<SupermarketId, string[]>>;
