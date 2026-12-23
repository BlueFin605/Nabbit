/** Volume units (US customary plus metric). */
export type VolumeUnit = 'tsp' | 'tbsp' | 'floz' | 'cup' | 'pint' | 'quart' | 'gallon' | 'ml' | 'l';
/** Weight units (US customary plus metric). */
export type WeightUnit = 'oz' | 'lb' | 'g' | 'kg';
/** Any ingredient unit; '' means unitless and 'piece' is a counted item. */
export type Unit = VolumeUnit | WeightUnit | 'piece' | '';

/** A metric rendering of an ingredient amount. */
export interface MetricAmount {
  quantity: number;
  unit: 'ml' | 'l' | 'g' | 'kg';
}

/** How amounts and temperatures are shown: converted to metric, converted to imperial, or as written. */
export type UnitMode = 'metric' | 'imperial' | 'original';

/** One imperial amount: a single unit and value, never mixed units. `text` has no ingredient name. */
export interface ConvertedAmount {
  value: number;
  unit: 'tsp' | 'tbsp' | 'floz' | 'cup' | 'oz' | 'lb';
  text: string;
}

export interface Ingredient {
  id: string;
  /** The raw line as originally written. */
  original?: string;
  /** null when no numeric quantity (e.g. "salt to taste"). */
  quantity: number | null;
  /** Upper bound for ranges such as "2-3 cups". */
  quantityMax?: number;
  unit: Unit;
  name: string;
  note?: string;
  metric?: MetricAmount;
  /** Whether the quantity scales with servings. */
  scalable: boolean;
}

export interface StepGroup {
  heading?: string;
  steps: StepNode[];
}
/** A method step: plain text, or a (nestable) group of steps. */
export type StepNode = string | StepGroup;

/** The recipe's size as first saved, kept so scaling can always be reset or recomputed from it. */
export interface OriginalSize {
  servings: number;
  ingredients: Ingredient[];
}

export interface Recipe {
  id: string;
  title: string;
  sourceUrl?: string;
  imageKey?: string;
  servings: number;
  ingredients: Ingredient[];
  steps: StepNode[];
  /** Ingredient.id of the default anchor ingredient for scale-by-ingredient. */
  scaleBy?: string;
  originalSize?: OriginalSize;
  tags: string[];
  version: number;
  /** ISO-8601 timestamps. */
  createdAt: string;
  updatedAt: string;
  /** Set when soft-deleted. */
  deletedAt?: string;
}

/** A parsed-but-unsaved recipe, as produced by the importer. */
export type DraftConfidence = 'structured' | 'heuristic' | 'ai';

export interface RecipeDraft {
  recipe: Omit<Recipe, 'id' | 'version' | 'createdAt' | 'updatedAt'>;
  confidence: DraftConfidence;
}
