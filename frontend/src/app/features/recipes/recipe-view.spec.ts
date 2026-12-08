import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { convertTemperatures, type Ingredient } from '@nabbit/recipe-core';
import { RecipeView, type RecipeViewModel } from './recipe-view';
import { TAB_MEMORY_STORAGE } from './tab-memory';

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
// A draft-shaped recipe: no id, version or timestamps.
const draft = (steps: RecipeViewModel['steps'] = ['Mix', 'Bake'], extra: Partial<RecipeViewModel> = {}): RecipeViewModel => ({
  title: 'Pancakes',
  ingredients: [flour],
  steps,
  ...extra,
});

/** Top-level steps 0 and 1, then a group at 2 holding steps 2-0, 2-1 and 2-3, and a nested group 2-2 holding 2-2-0. */
const nested = (): RecipeViewModel['steps'] => [
  'Prep',
  'Heat oven to 350°F',
  { heading: 'For the sauce', steps: ['Chop', 'Whisk', { heading: 'Inner', steps: ['Stir'] }] },
];

@Component({
  imports: [RecipeView],
  template: `
    <app-recipe-view [recipe]="recipe" [recipeId]="recipeId" [mode]="mode()" [stepEnd]="showEnd() ? tpl : null" />
    <ng-template #tpl let-path let-text="stepText" let-rid="recipeId">
      <b class="end" [attr.data-id]="path.join('-')" [attr.data-recipe]="rid">{{ text }}</b>
    </ng-template>
  `,
})
class StepEndHost {
  recipe: RecipeViewModel = draft(nested());
  recipeId: string | null = 'r9';
  readonly mode = signal<'metric' | 'original'>('metric');
  readonly showEnd = signal(true);
}

describe('RecipeView', () => {
  let fixture: ComponentFixture<RecipeView>;
  const el = () => fixture.nativeElement as HTMLElement;

  const noMemory = { provide: TAB_MEMORY_STORAGE, useValue: null };
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [noMemory] });
  });
  afterEach(() => jest.restoreAllMocks());

  const tabsOf = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('[role="tab"]'));
  /** Shows the Instructions panel (the Ingredients panel is the default). */
  function showInstructions(root: HTMLElement = el(), fx: ComponentFixture<unknown> = fixture): void {
    tabsOf(root)[1].click();
    fx.detectChanges();
  }

  function setup(recipe: RecipeViewModel, inputs: Record<string, unknown> = {}) {
    fixture = TestBed.createComponent(RecipeView);
    fixture.componentRef.setInput('recipe', recipe);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
  }

  it('renders the title and flat steps in order', () => {
    setup(draft());
    showInstructions();
    expect(el().querySelector('h1')?.textContent).toBe('Pancakes');
    expect(Array.from(el().querySelectorAll('ol.steps > li')).map((l) => l.textContent?.trim())).toEqual(['Mix', 'Bake']);
  });

  it('renders a grouped step as a heading with nested steps', () => {
    setup(draft(['Prep', { heading: 'For the sauce', steps: ['Chop', { heading: 'Inner', steps: ['Stir'] }] }]));
    showInstructions();
    const group = el().querySelector('ol.steps > li.group') as HTMLElement;
    expect(group.querySelector('h3')?.textContent).toBe('For the sauce');
    expect(group.querySelector(':scope > ol > li')?.textContent?.trim()).toBe('Chop');
    expect(group.querySelector(':scope li.group h3')?.textContent).toBe('Inner');
    expect(group.querySelector(':scope li.group li')?.textContent?.trim()).toBe('Stir');
  });

  it('shows ingredients with metric amounts by default and original amounts on request', () => {
    setup(draft());
    expect(el().querySelector('.ingredients li')?.textContent).toContain('480 ml flour');
    expect(el().querySelector('.ingredients .note')?.textContent).toContain('sifted');
    fixture.componentRef.setInput('mode', 'original');
    fixture.detectChanges();
    expect(el().querySelector('.ingredients li')?.textContent).toContain('2 cup');
  });

  it('shows the photo only when imageUrl is set', () => {
    setup(draft());
    expect(el().querySelector('img.photo')).toBeNull();
    fixture.componentRef.setInput('imageUrl', 'https://example.com/p.jpg');
    fixture.detectChanges();
    expect(el().querySelector('img.photo')?.getAttribute('src')).toBe('https://example.com/p.jpg');
  });

  it('is read-only by default: no shopping-list buttons; shows tags and source', () => {
    setup(draft(['Mix'], { tags: ['breakfast'], sourceUrl: 'https://example.com/p' }));
    expect(el().querySelector('.add-one')).toBeNull();
    expect(el().querySelector('.tags')?.textContent).toContain('breakfast');
    expect(el().querySelector('.source a')?.getAttribute('href')).toBe('https://example.com/p');
  });

  it('offers add-to-list buttons when not read-only and emits the ingredient id', () => {
    setup(draft(), { readOnly: false });
    const emitted: string[] = [];
    fixture.componentInstance.addOne.subscribe((id) => emitted.push(id));
    el().querySelector<HTMLElement>('.add-one')?.click();
    expect(emitted).toEqual(['i1']);
  });

  it('opens on Ingredients with the Instructions panel not built yet', () => {
    setup(draft());
    expect(tabsOf(el())[0].getAttribute('aria-selected')).toBe('true');
    expect(el().querySelector('ol.steps')).toBeNull();
    expect(el().querySelector('.ingredients')).not.toBeNull();
  });

  it('puts the ingredient list in the Ingredients panel and the step list in the Instructions panel', () => {
    setup(draft());
    showInstructions();
    const panels = Array.from(el().querySelectorAll<HTMLElement>('[role="tabpanel"]'));
    expect(panels.find((p) => p.querySelector('ul.ingredients'))).toBeDefined();
    expect(panels.find((p) => p.querySelector('ol.steps'))).toBeDefined();
    expect(panels.find((p) => p.querySelector('ul.ingredients'))).not.toBe(panels.find((p) => p.querySelector('ol.steps')));
  });

  describe('empty parts (W6)', () => {
    it('says so when there are no ingredients', () => {
      setup(draft(['Mix'], { ingredients: [] }));
      expect(tabsOf(el())).toHaveLength(2);
      expect(el().querySelector('.empty')?.textContent).toBe('No ingredients listed');
      expect(el().querySelector('ul.ingredients')).toBeNull();
    });

    it('says so when there are no steps', () => {
      setup(draft([]));
      showInstructions();
      expect(el().textContent).toContain('No steps listed');
      expect(el().querySelector('ol.steps')).toBeNull();
    });
  });

  it('keeps the heading outline from skipping a level (NFR2.5)', () => {
    setup(draft(nested()));
    showInstructions();
    const levels = Array.from(el().querySelectorAll('h1, h2, h3')).map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    levels.forEach((l, i) => {
      if (i > 0) expect(l).toBeLessThanOrEqual(levels[i - 1] + 1);
    });
    expect(Array.from(el().querySelectorAll('h2')).map((h) => h.textContent)).toEqual(['Ingredients', 'Instructions']);
    expect(el().querySelectorAll('h3')).toHaveLength(2);
  });

  describe('step anchors and the stepEnd slot (C3)', () => {
    let hostFx: ComponentFixture<StepEndHost>;
    const hostEl = () => hostFx.nativeElement as HTMLElement;

    function setupHost(configure: (h: StepEndHost) => void = () => undefined) {
      hostFx = TestBed.createComponent(StepEndHost);
      configure(hostFx.componentInstance);
      hostFx.detectChanges();
      showInstructions(hostEl(), hostFx);
    }

    it('gives every step, and only steps, an id from its path and tabindex -1', () => {
      setupHost();
      const steps = Array.from(hostEl().querySelectorAll<HTMLElement>('[data-testid="step"]'));
      expect(steps.map((s) => s.id)).toEqual(['step-0', 'step-1', 'step-2-0', 'step-2-1', 'step-2-2-0']);
      expect(steps.every((s) => s.getAttribute('tabindex') === '-1')).toBe(true);
      const groups = Array.from(hostEl().querySelectorAll<HTMLElement>('li.group'));
      expect(groups).toHaveLength(2);
      expect(groups.every((g) => !g.id && !g.hasAttribute('tabindex') && g.getAttribute('data-testid') === null)).toBe(true);
    });

    it('renders the template once per step, with the path, the text and the recipe id', () => {
      setupHost();
      const ends = Array.from(hostEl().querySelectorAll<HTMLElement>('.end'));
      expect(ends.map((e) => e.getAttribute('data-id'))).toEqual(['0', '1', '2-0', '2-1', '2-2-0']);
      expect(ends.every((e) => e.getAttribute('data-recipe') === 'r9')).toBe(true);
      expect(ends.map((e) => e.textContent)).toEqual(['Prep', convertTemperatures('Heat oven to 350°F'), 'Chop', 'Whisk', 'Stir']);
      // Never inside a group heading item's own text line.
      expect(hostEl().querySelectorAll('li.group > .end, li.group > h3 .end')).toHaveLength(0);
    });

    it('gives the displayed text, so Metric temperatures are converted', () => {
      setupHost();
      const second = hostEl().querySelectorAll<HTMLElement>('.end')[1].textContent ?? '';
      expect(second).toContain('°C');
      expect(second).not.toContain('°F');
    });

    it('gives the original text in Original mode', () => {
      setupHost((h) => h.mode.set('original'));
      expect(hostEl().querySelectorAll<HTMLElement>('.end')[1].textContent).toBe('Heat oven to 350°F');
    });

    it('passes a null recipe id through', () => {
      setupHost((h) => (h.recipeId = null));
      expect(hostEl().querySelector('.end')?.getAttribute('data-recipe')).toBeNull();
    });

    it('renders nothing extra when there is no stepEnd', () => {
      setupHost((h) => h.showEnd.set(false));
      expect(hostEl().querySelectorAll('.end')).toHaveLength(0);
      expect(hostEl().querySelectorAll('[data-testid="step"]')).toHaveLength(5);
    });
  });

  describe('no timer code (C1 to C3)', () => {
    it.each(['recipe-view.ts', 'recipe-tabs.ts'])('%s imports nothing from core/timers', (file) => {
      const source = readFileSync(join(__dirname, file), 'utf8');
      expect(source).not.toContain('core/timers');
      expect(source).not.toMatch(/TimerService|findDurations/);
    });
  });
});
