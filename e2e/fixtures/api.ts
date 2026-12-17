import { readFileSync } from 'node:fs';
import { test as base, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { ports } from '../scripts/ports.mjs';

/** Must match MOCK_USER.userId in frontend/src/app/core/auth/auth.ts (the disableAuth dev user). */
export const DEV_SUB = 'local-dev-user-id';

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = `${b64url({ alg: 'none' })}.${b64url({ sub: DEV_SUB })}.dev`;

export const PANCAKES = readFileSync(new URL('./pancakes.txt', import.meta.url), 'utf8');

/** A step is plain text, or a group with a heading holding more steps (mirrors @nabbit/recipe-core StepNode). */
export type StepNode = string | { heading?: string; steps: StepNode[] };

export interface ApiRecipe {
  id: string;
  title: string;
  servings: number;
  version: number;
  imageKey?: string;
  sourceUrl?: string;
  steps: StepNode[];
  ingredients: { id: string; name: string; quantity: number | null; unit: string; scalable?: boolean }[];
  scaleBy?: string;
  originalSize?: { servings: number; ingredients: { id: string; name: string; quantity: number | null; unit: string }[] };
}

/** An ingredient for custom seeds: scalable exactly when it has a quantity. */
export const seedIngredient = (id: string, name: string, quantity: number | null, unit: string) => ({
  id, name, quantity, unit, scalable: quantity !== null,
});

export class Api {
  constructor(private readonly ctx: APIRequestContext) {}

  private async json<T>(res: Awaited<ReturnType<APIRequestContext['get']>>): Promise<T> {
    expect(res.ok(), `${res.url()} -> ${res.status()}`).toBeTruthy();
    return (await res.json()) as T;
  }

  recipes() {
    return this.ctx.get('/recipes').then((r) => this.json<ApiRecipe[]>(r));
  }
  recipe(id: string) {
    return this.ctx.get(`/recipes/${id}`).then((r) => this.json<ApiRecipe>(r));
  }

  /**
   * Save the Fluffy Pancakes recipe straight through POST /recipes (not the importer, so seeding does not
   * burn the 30 imports/hour rate limit). Same shape the importer produces for pancakes.txt.
   */
  async seedRecipe(title = 'Fluffy Pancakes', steps?: StepNode[]): Promise<ApiRecipe> {
    const ing = (id: string, name: string, quantity: number | null, unit: string, extra: object = {}) => ({
      id, name, quantity, unit, scalable: quantity !== null, ...extra,
    });
    const recipe = {
      title,
      servings: 4,
      tags: [],
      steps: steps ?? ['Whisk the flour and milk together.', 'Cook in a hot pan at 176°C until golden.'],
      ingredients: [
        ing('i-flour', 'all-purpose flour', 2, 'cup', { original: '2 cups all-purpose flour', metric: { quantity: 480, unit: 'ml' } }),
        ing('i-milk', 'milk', 1, 'cup', { original: '1 cup milk', metric: { quantity: 240, unit: 'ml' } }),
        ing('i-butter', 'butter', 200, 'g', { original: '200 g butter' }),
        ing('i-eggs', 'eggs', 2, '', { original: '2 eggs' }),
        ing('i-salt', 'salt to taste', null, '', { original: 'salt to taste' }),
      ],
    };
    return this.json<ApiRecipe>(await this.ctx.post('/recipes', { data: recipe }));
  }

  /** POST an arbitrary recipe body (title, servings, tags, steps, ingredients, optional scaleBy). */
  async seedCustom(recipe: object): Promise<ApiRecipe> {
    return this.json<ApiRecipe>(await this.ctx.post('/recipes', { data: recipe }));
  }

  /** Remove everything the dev user owns (recipes soft-delete; lists hard-delete). */
  async reset(): Promise<void> {
    for (const r of await this.recipes()) expect((await this.ctx.delete(`/recipes/${r.id}`)).ok()).toBeTruthy();
    const lists = await this.json<{ id: string }[]>(await this.ctx.get('/lists'));
    for (const l of lists) expect((await this.ctx.delete(`/lists/${l.id}`)).ok()).toBeTruthy();
  }
}

/**
 * Pin the units display to Metric for specs written against metric text. The app default is As written, so this
 * runs before every page load and sets `nabbit.unitMode` to `metric` ONLY when the key is absent: a mode a spec
 * chose through the UI is kept across a reload.
 */
export async function useMetricUnits(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      if (localStorage.getItem('nabbit.unitMode') === null) localStorage.setItem('nabbit.unitMode', 'metric');
    } catch {
      /* storage blocked: the app keeps the mode in memory */
    }
  });
}

export const test = base.extend<{ api: Api }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure their first argument
  api: async ({}, use) => {
    const ctx = await request.newContext({
      baseURL: `http://127.0.0.1:${ports.backend}`,
      extraHTTPHeaders: { authorization: `Bearer ${token}` },
    });
    const api = new Api(ctx);
    await api.reset(); // every test starts from an empty account
    await use(api);
    await ctx.dispose();
  },
});

export { expect };
