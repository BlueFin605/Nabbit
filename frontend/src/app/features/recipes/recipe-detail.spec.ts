import type * as RecipeCore from '@nabbit/recipe-core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject, of, throwError } from 'rxjs';
import { MatSnackBar } from '@angular/material/snack-bar';
import { formatQuantity, type Ingredient, type UnitMode } from '@nabbit/recipe-core';
import { ApiClient } from '../../core/api/api-client';
import type { Recipe } from '../../core/api/api.types';
import { DuplicateAskDialog } from '../lists/duplicate-ask-dialog';
import { ListTarget } from '../lists/list-target';
import { listItemFor } from './add-to-list-dialog';
import { RecipeDetail } from './recipe-detail';
import { TAB_MEMORY_KEY, TAB_MEMORY_STORAGE } from './tab-memory';
import { TimerService, TIMER_ALERTS } from '../../core/timers/timer.service';
import { TIMER_STORAGE } from '../../core/timers/timer-store';
import { TIMER_NOW, TIMER_TICKER } from '../../core/timers/timer.model';
import { UNITS_KEY, UNITS_STORAGE, UnitsPreference } from '../../core/units/units-preference';

// The module's exports cannot be spied on directly (they are getters on a frozen namespace), so the module is replaced by
// itself with `formatQuantity` wrapped in a counting mock that still runs the real function. Nothing else changes.
jest.mock('@nabbit/recipe-core', () => {
  const actual = jest.requireActual<typeof RecipeCore>('@nabbit/recipe-core');
  return { ...actual, formatQuantity: jest.fn(actual.formatQuantity) };
});

const flour: Ingredient = {
  id: 'i1',
  original: '2 cups flour',
  quantity: 2,
  unit: 'cup',
  name: 'flour',
  note: 'sifted',
  scalable: true,
  metric: { quantity: 480, unit: 'ml' },
};
const salt: Ingredient = { id: 'i2', original: 'salt to taste', quantity: null, unit: '', name: 'salt', scalable: false };
const recipe = (steps: Recipe['steps'] = ['Heat oven to 350°F', 'Mix']): Recipe => ({
  id: 'r1',
  title: 'Pancakes',
  sourceUrl: 'https://example.com/p',
  imageKey: 'o/img1',
  servings: 4,
  ingredients: [flour, salt],
  steps,
  tags: [],
  version: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});

describe('RecipeDetail', () => {
  let getRecipe: jest.Mock;
  let updateRecipe: jest.Mock;
  let deleteRecipe: jest.Mock;
  let addItems: jest.Mock;
  let deleteItem: jest.Mock;
  let getList: jest.Mock;
  let resolve: jest.Mock;
  let remember: jest.Mock;
  let fixture: ComponentFixture<RecipeDetail>;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const click = async (selector: string) => {
    el().querySelector<HTMLElement>(selector)?.click();
    await settle();
  };
  const ingredients = () =>
    Array.from(el().querySelectorAll('.ingredients li')).map((l) => l.textContent?.replace(/\s+/g, ' ').trim() ?? '');

  const tabButtons = () => Array.from(el().querySelectorAll<HTMLElement>('[role="tab"]'));
  const showInstructions = async () => {
    tabButtons()[1].click();
    await settle();
  };
  /** In-memory stand-in for the tab memory's storage, so the spec never touches the real one. */
  let tabStore = new Map<string, string>();
  /** One fake clock and in-memory storage for the timers, so a spec never waits or touches the real ones. */
  const timerClock = {
    time: 1_800_000_000_000,
    fn: null as null | (() => void),
    advance(ms: number) {
      for (let left = ms; left > 0; left -= 250) {
        timerClock.time += Math.min(250, left);
        timerClock.fn?.();
      }
    },
  };
  let timerStore = new Map<string, string>();
  /** The units preference's storage. Seeded with metric, the mode these specs were written against; null starts as written. */
  let unitsStore = new Map<string, string>();
  const unitsSeed = { value: 'metric' as string | null };
  /** Chooses a units mode the way the avatar menu does (the shared service), then lets the screen settle. */
  const chooseMode = async (mode: UnitMode) => {
    TestBed.inject(UnitsPreference).setMode(mode);
    await settle();
  };

  /** Set by a link setup: the routed harness the deep-link specs navigate with. */
  let harness: RouterTestingHarness | null = null;
  async function setup(impl: (id?: string) => unknown = () => of(recipe()), link?: string) {
    unitsStore = new Map(unitsSeed.value === null ? [] : [[UNITS_KEY, unitsSeed.value]]);
    getRecipe = jest.fn((id?: string) => impl(id));
    deleteRecipe = jest.fn(() => of(undefined));
    updateRecipe = jest.fn((_id: string, input: { servings: number }) => of({ ...recipe(), servings: input.servings, version: 2 }));
    addItems = jest.fn((_l: string, items: { name: string }[]) =>
      of({ id: 'L1', name: 'Shopping', items: [{ id: 'old', name: 'milk' }, { id: 'new1', name: items[0].name }], version: 2, updatedAt: '' }),
    );
    deleteItem = jest.fn(() => of(undefined));
    getList = jest.fn(() => of({ id: 'L1', name: 'Shopping', items: [{ id: 'old', name: 'milk' }], version: 1, updatedAt: '' }));
    resolve = jest.fn(() => of({ id: 'L1', name: 'Shopping' }));
    remember = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        link ? provideRouter([{ path: 'recipes/:id', component: RecipeDetail }], withComponentInputBinding()) : provideRouter([]),
        { provide: ApiClient, useValue: { getRecipe, updateRecipe, deleteRecipe, restoreRecipe: jest.fn(), addItems, deleteItem, getList } },
        { provide: ListTarget, useValue: { resolve, remember } },
        {
          provide: TAB_MEMORY_STORAGE,
          useValue: {
            getItem: (k: string) => tabStore.get(k) ?? null,
            setItem: (k: string, v: string) => void tabStore.set(k, v),
            removeItem: (k: string) => void tabStore.delete(k),
          } as unknown as Storage,
        },
        {
          provide: TIMER_STORAGE,
          useValue: {
            getItem: (k: string) => timerStore.get(k) ?? null,
            setItem: (k: string, v: string) => void timerStore.set(k, v),
            removeItem: (k: string) => void timerStore.delete(k),
          } as unknown as Storage,
        },
        {
          provide: UNITS_STORAGE,
          useValue: {
            getItem: (k: string) => unitsStore.get(k) ?? null,
            setItem: (k: string, v: string) => void unitsStore.set(k, v),
            removeItem: (k: string) => void unitsStore.delete(k),
          } as unknown as Storage,
        },
        { provide: TIMER_NOW, useValue: () => timerClock.time },
        {
          provide: TIMER_TICKER,
          useValue: {
            start: (fn: () => void) => {
              timerClock.fn = fn;
              return () => {
                timerClock.fn = null;
              };
            },
          },
        },
        {
          provide: TIMER_ALERTS,
          useValue: { announceFinish: jest.fn(), requestPermissionOnce: jest.fn(), armAudioUnlock: jest.fn(), tick: jest.fn(), stopSound: jest.fn() },
        },
      ],
    });
    if (link) {
      harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(link);
      fixture = harness.fixture as unknown as ComponentFixture<RecipeDetail>;
      await settle();
      return;
    }
    fixture = TestBed.createComponent(RecipeDetail);
    fixture.componentRef.setInput('id', 'r1');
    fixture.detectChanges();
    await settle();
  }

  beforeEach(() => {
    localStorage.clear();
    tabStore = new Map();
    timerStore = new Map();
    unitsSeed.value = 'metric';
    unitsStore = new Map();
    timerClock.time = 1_800_000_000_000;
    timerClock.fn = null;
  });
  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>)['wakeLock'];
  });

  it('shows title, photo, steps, source and edit link', async () => {
    await setup();
    expect(el().querySelector('h1')?.textContent).toBe('Pancakes');
    expect(el().querySelector('img.photo')).not.toBeNull();
    await showInstructions();
    expect(el().querySelectorAll('.steps li')).toHaveLength(2);
    expect(el().querySelector('.source a')?.getAttribute('href')).toBe('https://example.com/p');
    expect(el().querySelector('a[href="/recipes/r1/edit"]')).not.toBeNull();
  });

  describe('tabs', () => {
    it('passes the recipe id on, so the chosen tab is remembered under it', async () => {
      await setup();
      await showInstructions();
      const stored = JSON.parse(tabStore.get(TAB_MEMORY_KEY) ?? '{}') as Record<string, { tab: string }>;
      expect(stored['r1']?.tab).toBe('instructions');
    });

    it('opens on the remembered tab', async () => {
      tabStore.set(TAB_MEMORY_KEY, JSON.stringify({ r1: { tab: 'instructions', lastUsedAt: 1 } }));
      await setup();
      expect(tabButtons()[1].getAttribute('aria-selected')).toBe('true');
      expect(el().querySelectorAll('ol.steps > li')).toHaveLength(2);
    });

    it('renders the controls above the tab bar and the tab bar above the actions', async () => {
      await setup();
      const controls = el().querySelector('.controls') as Element;
      const tablist = el().querySelector('[role="tablist"]') as Element;
      const actions = el().querySelector('.actions') as Element;
      expect(controls.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(tablist.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('opens on Ingredients, keeping the Instructions panel unbuilt until it is chosen', async () => {
      await setup();
      expect(tabButtons()[0].getAttribute('aria-selected')).toBe('true');
      expect(el().querySelector('ol.steps')).toBeNull();
    });

    it('keeps Instructions selected when the scale changes', async () => {
      await setup();
      await showInstructions();
      await click('button[aria-label="More servings"]');
      expect(el().querySelector('output')?.textContent).toBe('5');
      expect(tabButtons()[1].getAttribute('aria-selected')).toBe('true');
      expect(el().querySelectorAll('ol.steps > li')).toHaveLength(2);
    });
  });

  describe('step groups', () => {
    it('flat steps render one top-level list with no headings or nested lists', async () => {
      await setup();
      await showInstructions();
      expect(el().querySelectorAll('ol.steps')).toHaveLength(1);
      expect(el().querySelectorAll('.steps h3, .steps ol')).toHaveLength(0);
    });

    it('a group with a heading shows an h3 above its own ol', async () => {
      await setup(() => of(recipe(['Prep', { heading: 'Sauce', steps: ['Chop', 'Simmer'] }])));
      await showInstructions();
      const h = el().querySelector('.steps h3');
      expect(h?.textContent?.trim()).toBe('Sauce');
      const inner = h?.parentElement?.querySelector('ol');
      expect(inner?.querySelectorAll(':scope > li')).toHaveLength(2);
      expect((h as Element).compareDocumentPosition(inner as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('nests two deep with headings visible and native nested lists for numbering', async () => {
      await setup(() => of(recipe([{ heading: 'Outer', steps: ['A', { heading: 'Inner', steps: ['B', 'C'] }] }, 'Last'])));
      await showInstructions();
      const top = el().querySelector('ol.steps') as Element;
      expect(top.querySelectorAll(':scope > li')).toHaveLength(2);
      const headings = Array.from(el().querySelectorAll('.steps h3')).map((h) => h.textContent?.trim());
      expect(headings).toEqual(['Outer', 'Inner']);
      expect(el().querySelectorAll('.steps ol ol')).toHaveLength(1);
    });

    it('a headingless group is an indented ol without an h3', async () => {
      await setup(() => of(recipe(['A', { steps: ['B', 'C'] }])));
      await showInstructions();
      expect(el().querySelectorAll('.steps h3')).toHaveLength(0);
      expect(el().querySelectorAll('.steps ol')).toHaveLength(1);
      expect(el().querySelectorAll('.steps ol > li')).toHaveLength(2);
    });

    it('group li is not a list-item, so it does not consume a number in the parent ol', async () => {
      await setup(() => of(recipe(['Prep', { heading: 'Sauce', steps: ['Chop'] }, 'Last'])));
      await showInstructions();
      const group = el().querySelector('.steps li.group') as HTMLElement;
      const computed = getComputedStyle(group).display;
      if (computed === 'block') {
        // jsdom applied the component stylesheet
        expect(computed).not.toBe('list-item');
      } else {
        // jest does not compile the component .scss, so guard the rule in source
        const scss = readFileSync(join(__dirname, 'recipe-view.scss'), 'utf8');
        const rule = /\.steps li\.group\s*\{([^}]*)\}/.exec(scss)?.[1] ?? '';
        expect(rule).toMatch(/display:\s*block/);
      }
      // the numbered siblings are the only list-item children of the top-level ol
      expect(el().querySelectorAll('ol.steps > li:not(.group)')).toHaveLength(2);
    });

    it('converts temperatures inside nested steps in metric mode only', async () => {
      await setup(() => of(recipe([{ heading: 'Bake', steps: [{ steps: ['Heat oven to 350°F'] }] }])));
      await showInstructions();
      expect(el().querySelector('.steps')?.textContent).toContain('177°C');
      await chooseMode('original');
      expect(el().querySelector('.steps')?.textContent).toContain('350°F');
    });
  });

  it('renders metric (the seeded mode) with the note separately and marks to-taste', async () => {
    await setup();
    expect(ingredients()[0]).toContain('480 ml flour');
    expect(ingredients()[0]).toContain('sifted');
    expect(ingredients()[1]).toContain('salt to taste');
    expect(el().querySelectorAll('.ingredients li.fixed')).toHaveLength(1);
    await showInstructions();
    expect(el().textContent).toContain('177°C');
  });

  it('scales 4 -> 6 servings without changing the stored recipe or making a request', async () => {
    await setup();
    const stored = JSON.stringify(recipe());
    await chooseMode('original');
    await click('[aria-label="More servings"]');
    await click('[aria-label="More servings"]');
    expect(el().querySelector('output')?.textContent).toBe('6');
    expect(ingredients()[0]).toContain('3 cups flour');
    expect(ingredients()[1]).toContain('salt to taste');
    const c = fixture.componentInstance as unknown as { recipe(): Recipe };
    expect(JSON.stringify(c.recipe())).toBe(stored);
    expect(getRecipe).toHaveBeenCalledTimes(1);

    await chooseMode('metric');
    expect(ingredients()[0]).toContain('720 ml flour');
  });

  it('clamps servings at 1', async () => {
    await setup();
    for (let n = 0; n < 5; n++) await click('[aria-label="Fewer servings"]');
    expect(el().querySelector('output')?.textContent).toBe('1');
    expect(el().querySelector<HTMLButtonElement>('[aria-label="Fewer servings"]')?.disabled).toBe(true);
  });

  describe('units mode (shared preference)', () => {
    const unitsButton = () => el().querySelector<HTMLButtonElement>('app-recipe-units-button button.units-button');
    const clickAdd = (n: number) => click(`.ingredients li:nth-child(${n}) .add-one`);
    const addBtn = (n: number) => el().querySelectorAll('.add-one')[n] as HTMLElement;
    const stubSnack = () =>
      jest.spyOn(TestBed.inject(MatSnackBar), 'open').mockReturnValue({ onAction: () => new Subject<void>() } as never);

    it('starts As written when nothing is remembered', async () => {
      unitsSeed.value = null;
      await setup();
      expect(ingredients()[0]).toContain('2 cups flour');
      await showInstructions();
      expect(el().textContent).toContain('350°F');
      expect(unitsButton()?.textContent?.trim()).toBe('Units: As written');
    });

    it('starts in the remembered mode', async () => {
      unitsSeed.value = 'imperial';
      await setup();
      expect(unitsButton()?.getAttribute('aria-label')).toBe('Units, Imperial');
      expect(unitsStore.get(UNITS_KEY)).toBe('imperial');
    });

    it('shows the three modes: ingredients and step temperatures', async () => {
      await setup();
      await showInstructions();
      expect(el().textContent).toContain('177°C');
      await chooseMode('original');
      expect(ingredients()[0]).toContain('2 cups flour');
      expect(el().textContent).toContain('350°F');
      await chooseMode('imperial');
      expect(ingredients()[0]).not.toContain('480 ml');
      expect(ingredients()[0]).toContain('flour');
      expect(el().textContent).toContain('350°F');
      await chooseMode('metric');
      expect(ingredients()[0]).toContain('480 ml flour');
    });

    it('persists a choice made through the shared preference, display only', async () => {
      await setup();
      await chooseMode('original');
      expect(unitsStore.get(UNITS_KEY)).toBe('original');
      expect(updateRecipe).not.toHaveBeenCalled();
      expect(getRecipe).toHaveBeenCalledTimes(1);
    });

    it('no longer shows the old toggle', async () => {
      await setup();
      await chooseMode('original');
      expect(el().querySelector('mat-button-toggle-group, mat-button-toggle')).toBeNull();
    });

    it('hosts the Units button in the controls row after the stepper and Reset, before keep-awake', async () => {
      Object.defineProperty(navigator, 'wakeLock', { value: { request: jest.fn() }, configurable: true });
      await setup();
      await click('[aria-label="More servings"]');
      const row = el().querySelector('.controls') as HTMLElement;
      const order = ['.stepper', 'button.reset-scale', 'app-recipe-units-button', '.wake'].map((s) => row.querySelector(s));
      expect(order.every((n) => n !== null)).toBe(true);
      for (let i = 0; i < order.length - 1; i++) {
        expect((order[i] as Node).compareDocumentPosition(order[i + 1] as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    });

    it('also hosts it after the amount box when scaling by an ingredient', async () => {
      await setup(() => of({ ...recipe(), scaleBy: 'i1' }));
      const row = el().querySelector('.controls') as HTMLElement;
      const box = row.querySelector('.anchor-box') as Node;
      const button = row.querySelector('app-recipe-units-button') as Node;
      expect(box.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows the button while the recipe is loading, above the Loading text', async () => {
      const pending = new Subject<Recipe>();
      await setup(() => pending);
      const button = el().querySelector('app-recipe-units-button') as Node;
      const loading = el().querySelector('[aria-busy="true"]') as Node;
      expect(button).not.toBeNull();
      expect(button.compareDocumentPosition(loading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      pending.next(recipe());
      await settle();
      expect(el().querySelectorAll('app-recipe-units-button')).toHaveLength(1);
    });

    it('shows the button for a recipe with no ingredients', async () => {
      await setup(() => of({ ...recipe(), ingredients: [] }));
      expect(el().querySelector('.empty')?.textContent).toBe('No ingredients listed');
      expect(unitsButton()).not.toBeNull();
    });

    it('does not show the button for a missing recipe', async () => {
      await setup(() => throwError(() => ({ status: 404 })));
      expect(el().querySelector('app-recipe-units-button')).toBeNull();
    });

    it('the button and the shared preference agree, whichever changes the mode', async () => {
      await setup();
      expect(unitsButton()?.textContent?.trim()).toBe('Units: Metric');
      await chooseMode('imperial');
      expect(unitsButton()?.textContent?.trim()).toBe('Units: Imperial');
      unitsButton()?.click();
      await settle();
      const items = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
      expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
      items[2].click();
      await settle();
      expect(TestBed.inject(UnitsPreference).mode()).toBe('original');
      expect(ingredients()[0]).toContain('2 cups flour');
    });

    it('one-tap add names the item in the mode in force at the tap', async () => {
      await setup();
      stubSnack();
      await chooseMode('imperial');
      await clickAdd(1);
      expect(addItems).toHaveBeenLastCalledWith('L1', [listItemFor(flour, 'imperial')]);
      expect(listItemFor(flour, 'imperial')).toEqual({ name: 'flour', quantity: 2, unit: 'cup' });
    });

    it('marks clear on a mode change from either control, and a round trip never brings them back', async () => {
      await setup();
      stubSnack();
      await clickAdd(1);
      expect(addBtn(0).textContent).toContain('✓');
      await chooseMode('imperial');
      expect(addBtn(0).textContent).not.toContain('✓');
      await chooseMode('metric');
      expect(addBtn(0).textContent).not.toContain('✓');
      await clickAdd(1);
      expect(addBtn(0).textContent).toContain('✓');
      unitsButton()?.click();
      await settle();
      document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[2].click();
      await settle();
      expect(addBtn(0).textContent).not.toContain('✓');
    });

    it('passes the shared mode to the add-to-list dialog', async () => {
      await setup();
      await chooseMode('imperial');
      const open = jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(undefined) } as never);
      await click('.actions button');
      expect((open.mock.calls[0][1]?.data as { mode: string }).mode).toBe('imperial');
    });

    it('keeps the text a started timer captured when the mode changes', async () => {
      await setup(() => of(recipe(['Bake at 350 F for 20 min'])));
      await showInstructions();
      const service = TestBed.inject(TimerService);
      (el().querySelector('app-step-timer button') as HTMLElement).click();
      await settle();
      const captured = service.timers()[0].stepText;
      expect(captured).toContain('°C');
      await chooseMode('imperial');
      expect(el().querySelector('#step-0')?.textContent).not.toContain('°C');
      expect(service.timers()[0].stepText).toBe(captured);
    });
  });

  describe('units display: performance, safety and fallbacks (U3 NFR)', () => {
    const modes: UnitMode[] = ['original', 'metric', 'imperial'];
    const formatCalls = jest.mocked(formatQuantity);
    const stepTexts = () =>
      Array.from(el().querySelectorAll('.steps [data-testid="step"]')).map((s) => s.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    const quantities = () => Array.from(el().querySelectorAll('.ingredients .qty')).map((q) => q.textContent ?? '');

    it('NFR1.3: a second pass with no change formats nothing, and one mode change formats each line once', async () => {
      await setup();
      formatCalls.mockClear();
      await settle();
      fixture.detectChanges();
      expect(formatCalls).not.toHaveBeenCalled();
      TestBed.inject(UnitsPreference).setMode('imperial');
      await settle();
      expect(formatCalls.mock.calls.filter(([i]) => i.id === 'i1')).toHaveLength(1);
      expect(formatCalls.mock.calls.filter(([i]) => i.id === 'i2')).toHaveLength(1);
    });

    it('NFR1.4: a 40-ingredient, 30-step recipe updates in the same change cycle on a mode change', async () => {
      const many: Ingredient[] = Array.from({ length: 40 }, (_, n) => ({
        id: `m${n}`,
        original: `${n + 1} cups item${n}`,
        quantity: n + 1,
        unit: 'cup',
        name: `item${n}`,
        scalable: true,
        metric: { quantity: (n + 1) * 240, unit: 'ml' },
      }));
      const steps = Array.from({ length: 30 }, (_, n) => `Step ${n} bake at ${150 + n} C`);
      await setup(() => of({ ...recipe(steps), ingredients: many }));
      await showInstructions();
      expect(quantities()).toHaveLength(40);
      expect(stepTexts()).toHaveLength(30);
      const before = { qty: quantities(), steps: stepTexts() };
      TestBed.inject(UnitsPreference).setMode('imperial');
      fixture.detectChanges(); // one cycle, no whenStable
      expect(quantities()).toEqual(many.map((i) => formatQuantity(i, 'imperial')));
      expect(quantities()).not.toEqual(before.qty);
      expect(stepTexts()[0]).toContain('°F');
      expect(stepTexts()).not.toEqual(before.steps);
    });

    it.each(modes)('NFR7.3: markup in a name and a step is literal text in %s mode', async (mode) => {
      const hostile: Ingredient = { ...flour, name: '<b>x</b> flour' };
      await setup(() => of({ ...recipe(['Stir <b>x</b> in', 'Bake at 180 C']), ingredients: [hostile] }));
      await showInstructions();
      await chooseMode(mode);
      expect(ingredients()[0]).toContain('<b>x</b> flour');
      expect(stepTexts()[0]).toBe('Stir <b>x</b> in');
      expect(el().querySelectorAll('.ingredients b, ol.steps b')).toHaveLength(0);
      expect(el().querySelector('.add-one')?.getAttribute('aria-label')).toBe('Add <b>x</b> flour to shopping list');
    });

    it('NFR7.5: changing the mode, from the service or the button, never reads or writes the list or the recipe', async () => {
      await setup();
      const resolved = resolve.mock.calls.length;
      for (const mode of [...modes, 'metric' as UnitMode]) await chooseMode(mode);
      el().querySelector<HTMLElement>('app-recipe-units-button button.units-button')?.click();
      await settle();
      document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[1].click(); // Imperial (the menu lists Metric, Imperial, As written)
      await settle();
      expect(TestBed.inject(UnitsPreference).mode()).toBe('imperial');
      expect(getList).not.toHaveBeenCalled();
      expect(addItems).not.toHaveBeenCalled();
      expect(deleteItem).not.toHaveBeenCalled();
      expect(updateRecipe).not.toHaveBeenCalled();
      expect(remember).not.toHaveBeenCalled();
      expect(resolve.mock.calls).toHaveLength(resolved);
      expect(getRecipe).toHaveBeenCalledTimes(1);
    });

    it.each(modes)('NFR2.1: a range, a to-taste line, an unknown unit and a missing metric show as written in %s mode', async (mode) => {
      const range: Ingredient = { id: 'a', original: '2-3 cups flour', quantity: 2, quantityMax: 3, unit: 'cup', name: 'flour', scalable: true };
      const unknown: Ingredient = { id: 'c', original: '1 bunch parsley', quantity: 1, unit: 'bunch' as Ingredient['unit'], name: 'parsley', scalable: true };
      const noMetric: Ingredient = { id: 'd', original: '2 cups rice', quantity: 2, unit: 'cup', name: 'rice', scalable: true };
      await setup(() => of({ ...recipe(), ingredients: [range, salt, unknown, noMetric] }));
      await chooseMode(mode);
      // Metric derives amounts for the two convertible lines even with no stored metric; the other lines stay as written.
      const expected = mode === 'metric' ? ['480–720 ml flour', 'salt to taste', '1 bunch parsley', '480 ml rice'] : ['2–3 cups flour', 'salt to taste', '1 bunch parsley', '2 cups rice'];
      expect(quantities()).toEqual(expected);
      expect(el().textContent).not.toMatch(/NaN|undefined|Infinity/);
    });

    it('NFR2.2: the same recipe in the same mode shows the same text again, and a step with no temperature is unchanged', async () => {
      await setup(() => of(recipe(['Stir well and rest', 'Heat oven to 350°F'])));
      await showInstructions();
      const seen = new Map<UnitMode, { qty: string[]; steps: string[] }>();
      let repeats = 0;
      for (const mode of [...modes, 'metric' as UnitMode, 'imperial' as UnitMode, 'original' as UnitMode]) {
        await chooseMode(mode);
        const now = { qty: quantities(), steps: stepTexts() };
        const earlier = seen.get(mode);
        if (earlier) {
          expect(now).toEqual(earlier);
          repeats++;
        }
        seen.set(mode, now);
        expect(now.steps[0]).toBe('Stir well and rest');
      }
      expect(repeats).toBe(3);
    });
  });

  it('hides the wake lock toggle when unsupported', async () => {
    await setup();
    expect(el().querySelector('.wake')).toBeNull();
  });

  it('shows the wake lock toggle and releases on destroy when supported', async () => {
    const release = jest.fn().mockResolvedValue(undefined);
    const request = jest.fn().mockResolvedValue({ release });
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    await setup();
    expect(el().querySelector('.wake')).not.toBeNull();
    await click('.wake button');
    expect(request).toHaveBeenCalledWith('screen');
    fixture.destroy();
    await Promise.resolve();
    expect(release).toHaveBeenCalled();
  });

  it('shows "Recipe not found" on 404', async () => {
    await setup(() => throwError(() => new HttpErrorResponse({ status: 404 })));
    expect(el().textContent).toContain('Recipe not found');
    expect(el().querySelector('a[href="/recipes"]')).not.toBeNull();
  });

  it('shows "Recipe not found" for a soft-deleted recipe', async () => {
    await setup(() => of({ ...recipe(), deletedAt: '2026-02-01T00:00:00Z' }));
    expect(el().textContent).toContain('Recipe not found');
  });

  describe('save as new size', () => {
    const stubDialog = (ok: boolean) =>
      jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(ok) } as never);

    it('only offers the button when the stepper differs from stored', async () => {
      await setup();
      expect(el().querySelector('.save-size')).toBeNull();
      await click('button[aria-label="More servings"]');
      expect(el().querySelector('.save-size')?.textContent).toContain('Save as new size (5 servings)');
      await click('button[aria-label="Fewer servings"]');
      expect(el().querySelector('.save-size')).toBeNull();
    });

    it('confirm dialog lists before and after; PUT carries scaled quantities, new servings and stored version', async () => {
      await setup();
      await click('button[aria-label="More servings"]');
      await click('button[aria-label="More servings"]');
      await click('button[aria-label="More servings"]');
      await click('button[aria-label="More servings"]'); // 4 -> 8: doubles
      const open = stubDialog(true);
      await click('.save-size');
      const data = open.mock.calls[0][1]?.data as { lines: string[]; confirmLabel: string };
      expect(data.lines).toEqual(['480 ml flour → 960 ml flour', 'salt to taste → salt to taste']);
      expect(updateRecipe).toHaveBeenCalledTimes(1);
      const [id, body, version] = updateRecipe.mock.calls[0] as [string, { servings: number; ingredients: Ingredient[]; title: string }, number];
      expect(id).toBe('r1');
      expect(version).toBe(1);
      expect(body.servings).toBe(8);
      expect(body.title).toBe('Pancakes');
      expect(body.ingredients[0]).toMatchObject({ id: 'i1', quantity: 4, metric: { quantity: 960, unit: 'ml' } });
      expect(body.ingredients[0].original).toBeUndefined();
      expect(body.ingredients[1]).toEqual(salt);
      expect(body).not.toHaveProperty('version');
      expect(body).not.toHaveProperty('id');
      // the view now treats 8 as the stored size
      expect(el().querySelector('.save-size')).toBeNull();
    });

    it('save as new size sends the nested step tree unchanged', async () => {
      const steps: Recipe['steps'] = ['Prep', { heading: 'Sauce', steps: ['Chop', { steps: ['Simmer 350°F'] }] }, 'Last'];
      await setup(() => of(recipe(steps)));
      await click('button[aria-label="More servings"]');
      stubDialog(true);
      await click('.save-size');
      const [, body] = updateRecipe.mock.calls[0] as [string, { steps: unknown }];
      expect(body.steps).toEqual(steps);
    });

    it('does not save when the dialog is cancelled', async () => {
      await setup();
      await click('button[aria-label="More servings"]');
      stubDialog(false);
      await click('.save-size');
      expect(updateRecipe).not.toHaveBeenCalled();
    });

    it('409 shows the reload prompt and Reload refetches', async () => {
      await setup();
      updateRecipe.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { error: 'version_conflict' } })));
      await click('button[aria-label="More servings"]');
      stubDialog(true);
      await click('.save-size');
      expect(el().querySelector('.conflict')?.textContent).toContain('This recipe changed on another device — reload');
      getRecipe.mockReturnValue(of({ ...recipe(), servings: 6, version: 3 }));
      await click('.reload');
      expect(getRecipe).toHaveBeenCalledTimes(2);
      expect(el().querySelector('.conflict')).toBeNull();
      expect(el().querySelector('output')?.textContent).toBe('6');
    });
  });

  it('has a Delete button that confirms, deletes and goes back to the list', async () => {
    await setup();
    const nav = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    jest.spyOn(TestBed.inject(MatSnackBar), 'open').mockReturnValue({ onAction: () => new Subject<void>() } as never);
    const dialog = jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(true) } as never);
    expect(el().querySelector('.actions .delete')).not.toBeNull();
    await click('.actions .delete');
    expect(dialog).toHaveBeenCalled();
    expect(deleteRecipe).toHaveBeenCalledWith('r1');
    expect(nav).toHaveBeenCalledWith(['/recipes']);
  });

  it('opens the add-to-list dialog with the scaled ingredients and unit mode', async () => {
    await setup();
    await click('[aria-label="More servings"]');
    await click('[aria-label="More servings"]');
    const open = jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(undefined) } as never);
    await click('.actions button');
    const data = open.mock.calls[0][1]?.data as { ingredients: Ingredient[]; mode: string };
    expect(data.mode).toBe('metric');
    expect(data.ingredients[0].quantity).toBe(3);
  });

  describe('add one ingredient to the list', () => {
    const action = new Subject<void>();
    let snackOpen: jest.SpyInstance;
    const stubSnack = () => {
      snackOpen = jest.spyOn(TestBed.inject(MatSnackBar), 'open').mockReturnValue({ onAction: () => action } as never);
    };
    const addBtn = (n: number) => el().querySelectorAll<HTMLButtonElement>('.ingredients li .add-one')[n];

    it('has a labelled button on every ingredient row, including to-taste', async () => {
      await setup();
      expect(addBtn(0).getAttribute('aria-label')).toBe('Add flour to shopping list');
      expect(addBtn(1).getAttribute('aria-label')).toBe('Add salt to shopping list');
    });

    it('posts exactly one item named for the ingredient with its metric quantity and unit, remembers the list, shows a check and snackbar', async () => {
      await setup();
      stubSnack();
      await click('.ingredients li:nth-child(1) .add-one');
      expect(addItems).toHaveBeenCalledTimes(1);
      expect(addItems).toHaveBeenCalledWith('L1', [{ name: 'flour', quantity: 480, unit: 'ml' }]);
      expect(remember).toHaveBeenCalledWith('L1');
      expect(snackOpen).toHaveBeenCalledWith('Added to Shopping', 'Undo', { duration: 5000 });
      expect(addBtn(0).textContent).toContain('✓');
      expect(addBtn(1).textContent).not.toContain('✓');
    });

    it('posts the original-mode text', async () => {
      await setup();
      stubSnack();
      await chooseMode('original');
      await click('.ingredients li:nth-child(1) .add-one');
      expect(addItems).toHaveBeenCalledWith('L1', [{ name: 'flour', quantity: 2, unit: 'cup' }]);
    });

    it('adds a to-taste ingredient by name only', async () => {
      await setup();
      stubSnack();
      await click('.ingredients li:nth-child(2) .add-one');
      expect(addItems).toHaveBeenCalledWith('L1', [{ name: 'salt' }]);
    });

    it('Undo deletes the created item and clears the check', async () => {
      await setup();
      stubSnack();
      await click('.ingredients li:nth-child(1) .add-one');
      action.next();
      await settle();
      expect(deleteItem).toHaveBeenCalledWith('L1', 'new1');
      expect(addBtn(0).textContent).not.toContain('✓');
    });

    describe('when the name is already on the list', () => {
      const onList = { id: 'L1', name: 'Shopping', items: [{ id: 'old', name: 'Flour', category: 'Pantry', checked: false, quantity: 100, unit: 'ml' }], version: 1, updatedAt: '' };
      const askWith = (answer: unknown) =>
        jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(answer) } as never);

      it('asks the same duplicate question as the list, once, before adding anything', async () => {
        await setup();
        stubSnack();
        getList.mockReturnValue(of(onList));
        const open = askWith(undefined);
        await click('.ingredients li:nth-child(1) .add-one');
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][0]).toBe(DuplicateAskDialog);
        expect((open.mock.calls[0][1] as { data: unknown }).data).toEqual({
          matches: [{ key: 0, name: 'flour', existing: 'Flour 100 ml', incoming: 'flour 480 ml', canAddTogether: true }],
        });
      });

      it('Cancel adds nothing and leaves the row unmarked', async () => {
        await setup();
        stubSnack();
        getList.mockReturnValue(of(onList));
        askWith(undefined);
        await click('.ingredients li:nth-child(1) .add-one');
        expect(addItems).not.toHaveBeenCalled();
        expect(addBtn(0).textContent).not.toContain('✓');
      });

      it('Add together sends the amount with that choice, marks the row and offers no Undo', async () => {
        await setup();
        stubSnack();
        getList.mockReturnValue(of(onList));
        addItems.mockReturnValue(of({ ...onList, items: [{ ...onList.items[0], quantity: 580 }], version: 2 }));
        askWith({ 0: 'add-together' });
        await click('.ingredients li:nth-child(1) .add-one');
        expect(addItems).toHaveBeenCalledWith('L1', [{ name: 'flour', quantity: 480, unit: 'ml', onDuplicate: 'add-together' }]);
        expect(snackOpen).toHaveBeenCalledWith('Added to the flour on Shopping', 'OK', { duration: 5000 });
        expect(snackOpen).not.toHaveBeenCalledWith(expect.anything(), 'Undo', expect.anything());
        expect(addBtn(0).textContent).toContain('✓');
      });

      it('Separate row sends the amount as its own row, with Undo', async () => {
        await setup();
        stubSnack();
        getList.mockReturnValue(of(onList));
        askWith({ 0: 'separate' });
        await click('.ingredients li:nth-child(1) .add-one');
        expect(addItems).toHaveBeenCalledWith('L1', [{ name: 'flour', quantity: 480, unit: 'ml', onDuplicate: 'separate' }]);
        expect(snackOpen).toHaveBeenCalledWith('Added to Shopping', 'Undo', { duration: 5000 });
      });

      it('if the server added nothing (the name arrived after the list was read), says so and leaves the row unmarked', async () => {
        await setup();
        stubSnack();
        const same = { id: 'L1', name: 'Shopping', items: [{ id: 'old', name: 'milk' }], version: 1, updatedAt: '' };
        addItems.mockReturnValue(of(same));
        await click('.ingredients li:nth-child(1) .add-one');
        expect(snackOpen).toHaveBeenCalledWith('flour is already on Shopping. Tap again to choose what to do.', 'OK', { duration: 5000 });
        expect(snackOpen).not.toHaveBeenCalledWith(expect.anything(), 'Undo', expect.anything());
        expect(addBtn(0).textContent).not.toContain('✓');
      });

      it('a checked item of that name is not a duplicate: adds without asking', async () => {
        await setup();
        stubSnack();
        getList.mockReturnValue(of({ ...onList, items: [{ ...onList.items[0], checked: true }] }));
        const open = askWith(undefined);
        await click('.ingredients li:nth-child(1) .add-one');
        expect(open).not.toHaveBeenCalled();
        expect(addItems).toHaveBeenCalledWith('L1', [{ name: 'flour', quantity: 480, unit: 'ml' }]);
      });
    });

    it('check resets on servings change and on unit mode change', async () => {
      await setup();
      stubSnack();
      await click('.ingredients li:nth-child(1) .add-one');
      expect(addBtn(0).textContent).toContain('✓');
      await click('[aria-label="More servings"]');
      expect(addBtn(0).textContent).not.toContain('✓');
      await click('.ingredients li:nth-child(1) .add-one');
      expect(addBtn(0).textContent).toContain('✓');
      await chooseMode('original');
      expect(addBtn(0).textContent).not.toContain('✓');
    });

    it('ignores taps while a request is in flight', async () => {
      await setup();
      stubSnack();
      addItems.mockReturnValue(new Subject<unknown>());
      await click('.ingredients li:nth-child(1) .add-one');
      await click('.ingredients li:nth-child(1) .add-one');
      expect(addItems).toHaveBeenCalledTimes(1);
    });

    it('shows an error snackbar and no check when the add fails', async () => {
      await setup();
      stubSnack();
      addItems.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      await click('.ingredients li:nth-child(1) .add-one');
      expect(snackOpen).toHaveBeenCalledWith("Couldn't add that ingredient", 'OK', { duration: 5000 });
      expect(addBtn(0).textContent).not.toContain('✓');
      expect(remember).not.toHaveBeenCalled();
    });
  });

  describe('scale by ingredient', () => {
    const milk: Ingredient = { id: 'milk', original: '4 l milk', quantity: 4, unit: 'l', name: 'milk', scalable: true, metric: { quantity: 4000, unit: 'ml' } };
    const rennet: Ingredient = { id: 'ren', original: '1 tsp rennet', quantity: 1, unit: 'tsp', name: 'rennet', scalable: true };
    const cheese = (scaleBy?: string): Recipe => ({ ...recipe(), ingredients: [milk, rennet, salt], ...(scaleBy ? { scaleBy } : {}) });
    const scaleSelect = () => el().querySelector<HTMLSelectElement>('select.scale-by');
    const amountBox = () => el().querySelector<HTMLInputElement>('input.anchor-amount');
    const unitSelect = () => el().querySelector<HTMLSelectElement>('select.anchor-unit');
    const reset = () => el().querySelector<HTMLButtonElement>('button.reset-scale');
    const factorText = () => el().querySelector('.factor')?.textContent ?? '';
    const choose = async (sel: HTMLSelectElement | null, value: string) => {
      (sel as HTMLSelectElement).value = value;
      sel?.dispatchEvent(new Event('change'));
      await settle();
    };
    const type = async (value: string) => {
      (amountBox() as HTMLInputElement).value = value;
      amountBox()?.dispatchEvent(new Event('input'));
      await settle();
    };

    it('lists Servings plus only scalable ingredients with a quantity, with a label', async () => {
      await setup(() => of(cheese()));
      const labels = Array.from(scaleSelect()?.options ?? []).map((o) => o.textContent?.trim());
      expect(labels).toEqual(['Servings', 'milk', 'rennet']);
      expect(el().querySelector('label[for="scale-by"]')?.textContent).toContain('Scale by');
    });

    it('opens in Servings mode (stepper, no Reset) when the recipe has no scaleBy', async () => {
      await setup(() => of(cheese()));
      expect(el().querySelector('.stepper')).not.toBeNull();
      expect(amountBox()).toBeNull();
      expect(reset()).toBeNull();
    });

    it('opens in ingredient mode on scaleBy, preset to the stored amount', async () => {
      await setup(() => of(cheese('milk')));
      expect(scaleSelect()?.value).toBe('milk');
      expect(el().querySelector('.stepper')).toBeNull();
      expect(amountBox()?.value).toBe('4');
      expect(unitSelect()?.value).toBe('l');
      expect(reset()).toBeNull();
    });

    it('presets the metric amount, not the stored gallons, in Metric mode', async () => {
      const gal: Ingredient = { ...milk, original: '1.057 gallon milk', quantity: 1.0568, unit: 'gallon', metric: { quantity: 4, unit: 'l' } };
      await setup(() => of({ ...cheese('milk'), ingredients: [gal, rennet, salt] }));
      expect(amountBox()?.value).toBe('4');
      expect(unitSelect()?.value).toBe('l');
      expect(reset()).toBeNull();
    });

    it('ignores a scaleBy that is not an anchor', async () => {
      await setup(() => of(cheese('salt')));
      expect(el().querySelector('.stepper')).not.toBeNull();
    });

    it('milk 4 l -> 6 l gives x1.5, derived servings and scaled ingredients', async () => {
      await setup(() => of(cheese('milk')));
      await chooseMode('original');
      await type('6');
      expect(factorText()).toContain('×1.5');
      expect(el().querySelector('.derived-servings')?.textContent).toContain('6');
      expect(ingredients()[0]).toContain('6 l milk');
      expect(ingredients()[1]).toContain('1½ tsp rennet');
    });

    it('rounds derived servings to the nearest 0.5', async () => {
      await setup(() => of(cheese('milk')));
      await type('4.3');
      expect(el().querySelector('.derived-servings')?.textContent).toContain('4.5');
    });

    it('switching the unit ml -> l keeps the same target', async () => {
      await setup(() => of(cheese('milk')));
      await choose(unitSelect(), 'ml');
      await type('6000');
      expect(factorText()).toContain('×1.5');
      await choose(unitSelect(), 'l');
      await type('6');
      expect(factorText()).toContain('×1.5');
    });

    it('a comma decimal is accepted', async () => {
      await setup(() => of(cheese('milk')));
      await type('6,0');
      expect(factorText()).toContain('×1.5');
    });

    it('a wrong-family unit is not offered, but a bad programmatic unit shows an alert and keeps the factor', async () => {
      await setup(() => of(cheese('milk')));
      await type('6');
      const sel = unitSelect() as HTMLSelectElement;
      const opt = document.createElement('option');
      opt.value = 'g';
      sel.appendChild(opt);
      await choose(sel, 'g');
      const err = el().querySelector('.scale-error');
      expect(err?.getAttribute('role')).toBe('alert');
      expect(err?.textContent).toMatch(/can't convert/i);
      expect(factorText()).toContain('×1.5');
    });

    it('invalid amount shows an error and keeps the previous factor', async () => {
      await setup(() => of(cheese('milk')));
      await type('6');
      await type('abc');
      expect(el().querySelector('.scale-error')?.textContent).toMatch(/greater than zero/);
      expect(factorText()).toContain('×1.5');
      await type('0');
      expect(factorText()).toContain('×1.5');
      await type('8');
      expect(el().querySelector('.scale-error')).toBeNull();
      expect(factorText()).toContain('×2');
    });

    it('the unit select only offers the same family', async () => {
      await setup(() => of(cheese('milk')));
      const opts = Array.from(unitSelect()?.options ?? []).map((o) => o.value);
      expect(opts).toContain('ml');
      expect(opts).not.toContain('g');
    });

    it('Reset appears once scaled and restores the stored amount', async () => {
      await setup(() => of(cheese('milk')));
      await type('6');
      expect(reset()).not.toBeNull();
      await click('button.reset-scale');
      expect(reset()).toBeNull();
      expect(amountBox()?.value).toBe('4');
      expect(ingredients()[0]).toContain('4 l milk');
      expect(el().querySelector('.scale-error')).toBeNull();
    });

    it('Reset also works in Servings mode', async () => {
      await setup();
      await click('[aria-label="More servings"]');
      expect(reset()).not.toBeNull();
      await click('button.reset-scale');
      expect(el().querySelector('.stepper output')?.textContent).toBe('4');
      expect(reset()).toBeNull();
    });

    it('switching back to Servings shows the stepper at the stored servings', async () => {
      await setup(() => of(cheese('milk')));
      await type('6');
      await choose(scaleSelect(), 'servings');
      expect(el().querySelector('.stepper output')?.textContent).toBe('4');
      expect(reset()).toBeNull();
    });

    it('add-to-list receives the ingredient-scaled ingredients', async () => {
      await setup(() => of(cheese('milk')));
      await type('6');
      const open = jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(undefined) } as never);
      await click('.actions button');
      const data = open.mock.calls[0][1]?.data as { ingredients: Ingredient[] };
      expect(data.ingredients[0].quantity).toBe(6);
    });

    describe('derived servings bounds', () => {
      const save = () => el().querySelector<HTMLButtonElement>('button.save-size');
      const derived = () => el().querySelector('.derived-servings')?.textContent ?? '';

      it('a normal 4 l -> 6 l keeps Save enabled with 6 servings and no explanation', async () => {
        await setup(() => of(cheese('milk')));
        await type('6');
        expect(derived()).toContain('≈ 6 servings');
        expect(save()?.disabled).toBe(false);
        expect(save()?.textContent).toContain('6 servings');
        expect(el().querySelector('.size-bounds')).toBeNull();
      });

      it('a tiny target shows "< 1", disables Save with an aria-describedby explanation, and still scales', async () => {
        await setup(() => of(cheese('milk')));
        await type('0.1');
        expect(derived()).toContain('under 1 serving');
        expect(derived()).not.toContain('servings');
        expect(derived()).not.toMatch(/≈ 0/);
        expect(save()?.disabled).toBe(true);
        expect(save()?.textContent).not.toContain('(0 servings)');
        expect(save()?.textContent).toContain('(under 1 serving)');
        const note = el().querySelector('.size-bounds');
        expect(note?.textContent).toContain('between 1 and 99');
        expect(save()?.getAttribute('aria-describedby')).toBe(note?.id);
        expect(ingredients()[0]).toContain('milk');
        expect(factorText()).toContain('×0.03');
      });

      it('a huge target shows "> 99" and disables Save', async () => {
        await setup(() => of(cheese('milk')));
        await type('1000');
        expect(derived()).toContain('over 99 servings');
        expect(save()?.textContent).toContain('(over 99 servings)');
        expect(save()?.disabled).toBe(true);
        expect(el().querySelector('.size-bounds')).not.toBeNull();
      });

      it('add-to-list still works out of bounds', async () => {
        await setup(() => of(cheese('milk')));
        await type('0.1');
        const open = jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(undefined) } as never);
        await click('.actions button');
        const data = open.mock.calls[0][1]?.data as { ingredients: Ingredient[] };
        expect(data.ingredients[0].quantity).toBeCloseTo(0.1);
      });

      it('links the amount input to its error', async () => {
        await setup(() => of(cheese('milk')));
        await type('abc');
        const err = el().querySelector('.scale-error');
        expect(err?.id).toBeTruthy();
        expect(amountBox()?.getAttribute('aria-describedby')).toBe(err?.id);
      });

      it('Servings mode stepper is unchanged', async () => {
        await setup(() => of(cheese()));
        await click('button[aria-label="More servings"]');
        expect(el().querySelector('.stepper output')?.textContent).toContain('5');
        expect(el().querySelector('.size-bounds')).toBeNull();
        expect(save()?.disabled).toBe(false);
      });
    });

    it('announces the factor and servings politely', async () => {
      await setup(() => of(cheese('milk')));
      expect(el().querySelector('.scale-summary')?.getAttribute('aria-live')).toBe('polite');
    });
  });

  describe('first-size backup and restore original size', () => {
    const milk: Ingredient = { id: 'milk', original: '4 l milk', quantity: 4, unit: 'l', name: 'milk', scalable: true, metric: { quantity: 4000, unit: 'ml' } };
    const cheese = (extra: Partial<Recipe> = {}): Recipe => ({ ...recipe(), ingredients: [milk, salt], scaleBy: 'milk', ...extra });
    const backup = { servings: 3, ingredients: [{ ...milk, quantity: 3, original: '3 l milk', metric: { quantity: 3000, unit: 'ml' as const } }, salt] };
    const stubDialog = (ok: boolean) =>
      jest.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(ok) } as never);
    const typeAmount = async (v: string) => {
      const box = el().querySelector<HTMLInputElement>('input.anchor-amount') as HTMLInputElement;
      box.value = v;
      box.dispatchEvent(new Event('input'));
      await settle();
    };
    const restoreBtn = () => el().querySelector<HTMLButtonElement>('button.restore-original');
    const body = () => (updateRecipe.mock.calls[0] as [string, { servings: number; ingredients: Ingredient[]; scaleBy?: string; originalSize?: unknown }])[1];

    it('ingredient mode: milk 4 l -> 6 l with 4 servings saves 6 servings, keeps scaleBy', async () => {
      await setup(() => of(cheese()));
      await typeAmount('6');
      stubDialog(true);
      await click('.save-size');
      expect(body().servings).toBe(6);
      expect(body().scaleBy).toBe('milk');
      expect(body().ingredients[0]).toMatchObject({ id: 'milk', quantity: 6 });
    });

    it('saving while scaling by an ingredient remembers it as scaleBy even if the recipe had none', async () => {
      const { scaleBy: _s, ...noDefault } = cheese();
      void _s;
      await setup(() => of(noDefault as Recipe));
      const select = el().querySelector<HTMLSelectElement>('select.scale-by') as HTMLSelectElement;
      select.value = 'milk';
      select.dispatchEvent(new Event('change'));
      await settle();
      await typeAmount('6');
      stubDialog(true);
      await click('.save-size');
      expect(body().scaleBy).toBe('milk');
    });

    it('first save writes originalSize with the pre-save stored values', async () => {
      const r = cheese();
      await setup(() => of(r));
      await typeAmount('6');
      stubDialog(true);
      await click('.save-size');
      expect(body().originalSize).toEqual({ servings: 4, ingredients: [milk, salt] });
    });

    it('the stepper path also writes the first backup', async () => {
      await setup(() => of(recipe()));
      await click('button[aria-label="More servings"]');
      stubDialog(true);
      await click('.save-size');
      expect(body().originalSize).toEqual({ servings: 4, ingredients: [flour, salt] });
    });

    it('a later save sends the existing originalSize unchanged', async () => {
      await setup(() => of(cheese({ servings: 6, originalSize: backup })));
      await typeAmount('8');
      stubDialog(true);
      await click('.save-size');
      expect(body().originalSize).toEqual(backup);
      expect(body().servings).toBe(12); // stored 6 servings at 4 l; 8 l is x2
    });

    it('hides Restore without a backup', async () => {
      await setup(() => of(cheese()));
      expect(restoreBtn()).toBeNull();
    });

    it('shows Restore with a backup', async () => {
      await setup(() => of(cheese({ originalSize: backup })));
      expect(restoreBtn()?.textContent).toContain('Restore original size');
    });

    it('opens the compare dialog with current and original, then PUTs the original without originalSize', async () => {
      const r = cheese({ servings: 6, originalSize: backup });
      await setup(() => of(r));
      const open = stubDialog(true);
      await click('button.restore-original');
      const data = open.mock.calls[0][1]?.data as { currentServings: number; originalServings: number; mode: string };
      expect(data.currentServings).toBe(6);
      expect(data.originalServings).toBe(3);
      expect(data.mode).toBe('metric');
      expect(updateRecipe).toHaveBeenCalledTimes(1);
      const [id, b, version] = updateRecipe.mock.calls[0] as [string, Record<string, unknown>, number];
      expect(id).toBe('r1');
      expect(version).toBe(1);
      expect(b['servings']).toBe(3);
      expect(b['ingredients']).toEqual(backup.ingredients);
      expect(b).not.toHaveProperty('originalSize');
      expect(b['scaleBy']).toBe('milk');
      expect(b['title']).toBe('Pancakes');
      expect(b).not.toHaveProperty('version');
    });

    it('restore keeps scaleBy when it exists in the original ingredients', async () => {
      await setup(() => of(cheese({ servings: 6, originalSize: backup })));
      stubDialog(true);
      await click('button.restore-original');
      expect((updateRecipe.mock.calls[0] as [string, Record<string, unknown>])[1]['scaleBy']).toBe('milk');
    });

    it('restore omits scaleBy when it is not in the original ingredients, and succeeds', async () => {
      const added: Ingredient = { ...salt, id: 'added', name: 'added' };
      const r = cheese({ servings: 6, ingredients: [milk, added], scaleBy: 'added', originalSize: backup });
      await setup(() => of(r));
      updateRecipe.mockImplementation((_i: string, input: { servings: number }) => of({ ...cheese(), servings: input.servings, version: 2 }));
      const open = stubDialog(true);
      await click('button.restore-original');
      expect((updateRecipe.mock.calls[0] as [string, object])[1]).not.toHaveProperty('scaleBy');
      expect((open.mock.calls[0][1]?.data as { clearsScaleBy: boolean }).clearsScaleBy).toBe(true);
      expect(restoreBtn()).toBeNull();
    });

    it('a too_large 400 on restore shows a specific message', async () => {
      await setup(() => of(cheese({ originalSize: backup })));
      updateRecipe.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 400, error: { error: 'too_large' } })));
      stubDialog(true);
      await click('button.restore-original');
      expect(el().querySelector('.size-error')?.textContent).toContain('too large to keep a backup');
    });

    it('a too_large 400 on Save as new size shows a specific message', async () => {
      await setup(() => of(cheese()));
      await typeAmount('6');
      updateRecipe.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 400, error: { error: 'too_large' } })));
      stubDialog(true);
      await click('.save-size');
      expect(el().querySelector('.size-error')?.textContent).toContain('too large to keep a backup');
    });

    it('cancelled restore sends nothing', async () => {
      await setup(() => of(cheese({ originalSize: backup })));
      stubDialog(false);
      await click('button.restore-original');
      expect(updateRecipe).not.toHaveBeenCalled();
    });

    it('a 409 on restore shows the reload offer', async () => {
      await setup(() => of(cheese({ originalSize: backup })));
      updateRecipe.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { error: 'version_conflict' } })));
      stubDialog(true);
      await click('button.restore-original');
      expect(el().querySelector('.conflict')?.textContent).toContain('reload');
      getRecipe.mockReturnValue(of(cheese({ version: 3 })));
      await click('.reload');
      expect(getRecipe).toHaveBeenCalledTimes(2);
      expect(el().querySelector('.conflict')).toBeNull();
    });

    it('a non-conflict restore failure shows an error', async () => {
      await setup(() => of(cheese({ originalSize: backup })));
      updateRecipe.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      stubDialog(true);
      await click('button.restore-original');
      expect(el().querySelector('.size-error')?.textContent).toContain("Couldn't restore");
    });

    it('after a successful restore the view shows the restored recipe and hides Restore', async () => {
      await setup(() => of(cheese({ servings: 6, originalSize: backup })));
      updateRecipe.mockImplementation((_i: string, input: { servings: number }) => of({ ...cheese(), servings: input.servings, version: 2 }));
      stubDialog(true);
      await click('button.restore-original');
      expect(restoreBtn()).toBeNull();
    });
  });

  describe('step timers', () => {
    const chips = () => Array.from(el().querySelectorAll<HTMLElement>('[data-testid="step-timer"]'));
    const timerRecipe = () =>
      recipe([
        'Heat oven to 350°F',
        'Simmer for 20 minutes, then rest 5 minutes',
        { heading: 'Sauce', steps: ['Whisk for 30 seconds', { heading: 'Finish', steps: ['Cook 1 hr 15 min until thick'] }] },
        'Serve',
      ]);

    it('AC2.1.1: offers a chip on each duration, at any depth, and none on a temperature or a heading', async () => {
      await setup(() => of(timerRecipe()));
      await showInstructions();
      expect(chips().map((c) => c.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['⏱ 20:00', '⏱ 5:00', '⏱ 0:30', '⏱ 1:15:00']);
      expect(el().querySelectorAll('h3 [data-testid="step-timer"], h3 app-step-timer')).toHaveLength(0);
      const first = el().querySelector('#step-0');
      expect(first?.querySelector('app-step-timer')).toBeNull();
      expect(el().querySelector('#step-2-1-0 app-step-timer')).not.toBeNull();
    });

    it('AC2.1.2: a step with two durations gets two independent chips', async () => {
      await setup(() => of(timerRecipe()));
      await showInstructions();
      const items = el().querySelectorAll('#step-1 app-step-timer');
      expect(items).toHaveLength(2);
      (items[0].querySelector('button') as HTMLElement).click();
      await settle();
      expect(el().querySelectorAll('#step-1 [data-state="running"]')).toHaveLength(1);
      expect(el().querySelectorAll('#step-1 [data-state="offered"]')).toHaveLength(1);
    });

    it('AC2.1.3: finds durations on the displayed text, so a converted temperature is not a time', async () => {
      await setup(() => of(recipe(['Bake at 350 F for 20 min'])));
      await showInstructions();
      expect(chips().map((c) => c.textContent?.trim())).toEqual(['⏱ 20:00']);
    });

    it('starting a chip uses the recipe title and the displayed step text, and the timer survives the page', async () => {
      await setup(() => of(timerRecipe()));
      await showInstructions();
      (chips()[0].closest('app-step-timer')!.querySelector('button') as HTMLElement).click();
      await settle();
      const service = TestBed.inject(TimerService);
      expect(service.timers()).toHaveLength(1);
      expect(service.timers()[0]).toMatchObject({
        recipeId: 'r1',
        recipeTitle: 'Pancakes',
        stepPath: [1],
        stepText: 'Simmer for 20 minutes, then rest 5 minutes',
        durationIndex: 0,
        durationSeconds: 1200,
      });
    });

    it('AC2.1.6: starting a timer saves nothing to the recipe', async () => {
      await setup(() => of(timerRecipe()));
      await showInstructions();
      (chips()[0].closest('app-step-timer')!.querySelector('button') as HTMLElement).click();
      await settle();
      expect(updateRecipe).not.toHaveBeenCalled();
      expect(getRecipe).toHaveBeenCalledTimes(1);
    });

    it('shows a chip already running from an earlier visit', async () => {
      const service = () => TestBed.inject(TimerService);
      await setup(() => of(timerRecipe()));
      service().start({ recipeId: 'r1', recipeTitle: 'Pancakes', stepPath: [1], stepText: 'x', durationIndex: 0, durationSeconds: 1200 });
      await showInstructions();
      expect(el().querySelector('#step-1 [data-state="running"]')).not.toBeNull();
    });

    it('AC3.4.1 to AC3.4.3: the running count reaches the Instructions label while Ingredients is selected', async () => {
      await setup(() => of(timerRecipe()));
      const label = () => el().querySelector('[data-testid="tab-instructions"]')?.textContent?.trim();
      expect(label()).toBe('Instructions');
      const service = TestBed.inject(TimerService);
      service.start({ recipeId: 'r1', recipeTitle: 'Pancakes', stepPath: [1], stepText: 'x', durationIndex: 0, durationSeconds: 60 });
      await settle();
      expect(label()).toBe('Instructions · 1 timer');
      service.start({ recipeId: 'r1', recipeTitle: 'Pancakes', stepPath: [1], stepText: 'x', durationIndex: 1, durationSeconds: 300 });
      service.start({ recipeId: 'other', recipeTitle: 'Soup', stepPath: [0], stepText: 'x', durationIndex: 0, durationSeconds: 300 });
      await settle();
      expect(label()).toBe('Instructions · 2 timers');
      service.pause('r1|1|1');
      await settle();
      expect(label()).toBe('Instructions · 2 timers');
      service.cancel('r1|1|0');
      service.cancel('r1|1|1');
      await settle();
      expect(label()).toBe('Instructions');
    });

    it('a finished timer no longer counts', async () => {
      await setup(() => of(timerRecipe()));
      const service = TestBed.inject(TimerService);
      service.start({ recipeId: 'r1', recipeTitle: 'Pancakes', stepPath: [1], stepText: 'x', durationIndex: 0, durationSeconds: 5 });
      timerClock.advance(5000);
      await settle();
      expect(el().querySelector('[data-testid="tab-instructions"]')?.textContent?.trim()).toBe('Instructions');
    });

    it('the label stays plain while Instructions is selected', async () => {
      await setup(() => of(timerRecipe()));
      const service = TestBed.inject(TimerService);
      service.start({ recipeId: 'r1', recipeTitle: 'Pancakes', stepPath: [1], stepText: 'x', durationIndex: 0, durationSeconds: 60 });
      await showInstructions();
      expect(el().querySelector('[data-testid="tab-instructions"]')?.textContent?.trim()).toBe('Instructions');
    });

    it('offers no chips in the unselected tab text and never stores timers on the tab memory', async () => {
      await setup(() => of(timerRecipe()));
      await showInstructions();
      (chips()[0].closest('app-step-timer')!.querySelector('button') as HTMLElement).click();
      await settle();
      const stored = JSON.parse(tabStore.get(TAB_MEMORY_KEY) ?? '{}') as Record<string, { tab: string }>;
      expect(Object.keys(stored)).toEqual(['r1']);
    });
  });


  describe('step deep link (C4)', () => {
    let frames: Map<number, FrameRequestCallback>;
    let frameId: number;
    let frameClock: number;
    let cancelFrame: jest.SpyInstance;
    let scrollIntoView: jest.Mock;
    /** Runs the animation frames queued so far, `ms` after the last run. */
    const runFrame = (ms = 16) => {
      frameClock += ms;
      const due = [...frames.values()];
      frames.clear();
      due.forEach((cb) => cb(frameClock));
    };
    /** A recipe with a group at index 2, so '2' is a heading and '2-0' a step inside it. */
    const linkRecipe = () => recipe(['Prep', 'Simmer for 20 minutes', { heading: 'Sauce', steps: ['Whisk', 'Season'] }, 'Serve']);
    const router = () => TestBed.inject(Router);
    const selectedTab = () => tabButtons().findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const scrolledTo = () => scrollIntoView.mock.contexts.map((el) => (el as HTMLElement).id);

    beforeEach(() => {
      frames = new Map();
      frameId = 0;
      frameClock = 1000;
      scrollIntoView = jest.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        frames.set(++frameId, cb);
        return frameId;
      });
      cancelFrame = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void frames.delete(id));
    });
    afterEach(() => {
      // jsdom has no scrollIntoView: removing the stub puts things back as they were.
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      jest.restoreAllMocks();
      harness = null;
    });

    it('cold load: opens Instructions, scrolls to the step and focuses it, then clears the parameters', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions&step=1');
      expect(selectedTab()).toBe(1);
      runFrame();
      expect(scrolledTo()).toEqual(['step-1']);
      expect(document.activeElement?.id).toBe('step-1');
      expect(router().url).toBe('/recipes/r1');
    });

    it('a step inside a group is found by its path', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions&step=2-1');
      runFrame();
      expect(scrolledTo()).toEqual(['step-2-1']);
    });

    it('the recipe already open: a second tap on the same link is handled again (S-16)', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions&step=1');
      runFrame();
      expect(router().url).toBe('/recipes/r1');
      await harness!.navigateByUrl('/recipes/r1?tab=instructions&step=1');
      await settle();
      runFrame();
      expect(scrolledTo()).toEqual(['step-1', 'step-1']);
      expect(getRecipe).toHaveBeenCalledTimes(1);
      expect(router().url).toBe('/recipes/r1');
    });

    it('a link to another step while the recipe is open scrolls to that step', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions&step=1');
      runFrame();
      await harness!.navigateByUrl('/recipes/r1?tab=instructions&step=3');
      await settle();
      runFrame();
      expect(scrolledTo()).toEqual(['step-1', 'step-3']);
    });

    it('waits for a slow recipe load, then handles the link', async () => {
      const pending = new Subject<Recipe>();
      await setup(() => pending, '/recipes/r1?tab=instructions&step=1');
      expect(selectedTab()).toBe(-1);
      expect(frames.size).toBe(0);
      pending.next(linkRecipe());
      pending.complete();
      await settle();
      expect(selectedTab()).toBe(1);
      runFrame();
      expect(scrolledTo()).toEqual(['step-1']);
    });

    it('drops the link when the recipe does not load', async () => {
      await setup(() => throwError(() => ({ status: 404 })), '/recipes/r1?tab=instructions&step=1');
      expect(el().textContent).toContain('Recipe not found');
      expect(frames.size).toBe(0);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('a step with no tab opens Instructions', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?step=1');
      expect(selectedTab()).toBe(1);
      runFrame();
      expect(scrolledTo()).toEqual(['step-1']);
    });

    it('a tab with no step just opens that tab', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions');
      expect(selectedTab()).toBe(1);
      expect(frames.size).toBe(0);
      expect(router().url).toBe('/recipes/r1');
    });

    it('a missing step opens Instructions at the top, with no message and no waiting', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions&step=9');
      expect(selectedTab()).toBe(1);
      expect(frames.size).toBe(0);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(el().querySelector('[role="alert"]')).toBeNull();
    });

    it('a path that names a group heading is a missing step', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?step=2');
      expect(selectedTab()).toBe(1);
      expect(frames.size).toBe(0);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('a path through a step as if it were a group is a missing step', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?step=1-0');
      expect(selectedTab()).toBe(1);
      expect(frames.size).toBe(0);
    });

    it.each([
      ['an unknown tab', 'tab=bogus'],
      ['a tab in the wrong case', 'tab=Instructions'],
      ['a step that is not digits', 'step=abc'],
      ['a step with a trailing dash', 'step=1-'],
      ['a negative step', 'step=-1'],
      ['a decimal step', 'step=1.5'],
      ['a step of 41 characters', `step=${'1-'.repeat(20)}1`],
      ['a script in the step', 'step=%3Cscript%3E'],
    ])('SEC-3: %s is ignored', async (_name, query) => {
      await setup(() => of(linkRecipe()), `/recipes/r1?${query}`);
      expect(selectedTab()).toBe(0);
      expect(frames.size).toBe(0);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(router().url).toBe('/recipes/r1');
    });

    it('keeps a good value when the other one is invalid', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=bogus&step=1');
      expect(selectedTab()).toBe(1);
      runFrame();
      expect(scrolledTo()).toEqual(['step-1']);
    });

    it('clears only tab and step, leaving any other parameter', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions&step=1&keep=1');
      expect(router().url).toBe('/recipes/r1?keep=1');
    });

    it('polls the anchor for at most 2 s counted from the first frame, then leaves things at the top', async () => {
      // On the Ingredients tab the step is not rendered, so its anchor never appears.
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=ingredients&step=1');
      expect(selectedTab()).toBe(0);
      runFrame(5000); // a hidden tab: the first frame comes late, and the 2 s start here
      expect(frames.size).toBe(1);
      runFrame(1900);
      expect(frames.size).toBe(1);
      runFrame(100);
      expect(frames.size).toBe(0);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('stops polling when the page is destroyed', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=ingredients&step=1');
      expect(frames.size).toBe(1);
      fixture.destroy();
      TestBed.resetTestingModule();
      expect(cancelFrame).toHaveBeenCalled();
      runFrame();
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('a newer link cancels the one still being waited for', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=ingredients&step=1');
      expect(frames.size).toBe(1);
      await harness!.navigateByUrl('/recipes/r1?tab=instructions&step=3');
      await settle();
      runFrame();
      runFrame();
      expect(scrolledTo()).toEqual(['step-3']);
    });

    it('C1: the remembered tab is unchanged afterwards', async () => {
      tabStore.set(TAB_MEMORY_KEY, JSON.stringify({ r1: { tab: 'ingredients', lastUsedAt: 1 } }));
      const before = tabStore.get(TAB_MEMORY_KEY);
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions&step=1');
      runFrame();
      expect(selectedTab()).toBe(1);
      expect(tabStore.get(TAB_MEMORY_KEY)).toBe(before);
    });

    it('a link for another recipe loads that recipe and is handled against it, not the old one', async () => {
      const other = (): Recipe => ({ ...recipe(['One', 'Two', 'Three', 'Four', 'Five']), id: 'r2', title: 'Other' });
      await setup((id) => of(id === 'r2' ? other() : linkRecipe()), '/recipes/r1');
      expect(el().querySelector('h1')?.textContent).toBe('Pancakes');
      await harness!.navigateByUrl('/recipes/r2?tab=instructions&step=4');
      await settle();
      await settle();
      expect(getRecipe).toHaveBeenCalledTimes(2);
      expect(el().querySelector('h1')?.textContent).toBe('Other');
      expect(selectedTab()).toBe(1);
      runFrame();
      expect(scrolledTo()).toEqual(['step-4']);
    });

    it('ignores an emission with neither parameter', async () => {
      await setup(() => of(linkRecipe()), '/recipes/r1?tab=instructions');
      const calls = jest.spyOn(router(), 'navigate');
      await harness!.navigateByUrl('/recipes/r1');
      await settle();
      expect(calls).not.toHaveBeenCalled();
    });
  });

});
