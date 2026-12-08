import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MatTabGroup } from '@angular/material/tabs';
import { IngredientsPanel, InstructionsPanel, RecipeTabs } from './recipe-tabs';
import { TAB_MEMORY_KEY, TAB_MEMORY_STORAGE, type RecipeTab } from './tab-memory';

@Component({
  imports: [RecipeTabs, IngredientsPanel, InstructionsPanel],
  template: `
    <app-recipe-tabs [recipeId]="recipeId()" [(selectedTab)]="tab" [runningCount]="count()" [resetKey]="key()">
      <ng-template appIngredientsPanel><p class="ing">Ingredients body</p></ng-template>
      <ng-template appInstructionsPanel><p class="ins">Instructions body</p></ng-template>
    </app-recipe-tabs>
  `,
})
class Host {
  readonly recipeId = signal<string | null>('r1');
  readonly tab = signal<string | null>(null);
  readonly count = signal<number | null>(null);
  readonly key = signal<unknown>(undefined);
}

function fakeStorage(throwing = false) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => {
      if (throwing) throw new Error('blocked');
      return data.get(k) ?? null;
    },
    setItem: jest.fn((k: string, v: string) => {
      if (throwing) throw new Error('quota');
      data.set(k, v);
    }),
    removeItem: (k: string) => void data.delete(k),
  };
  return { data, storage };
}

const rect = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

describe('RecipeTabs', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let store: ReturnType<typeof fakeStorage>;
  let scrollTo: jest.SpyInstance;
  let warn: jest.SpyInstance;
  const el = () => fixture.nativeElement as HTMLElement;
  const tabs = () => Array.from(el().querySelectorAll<HTMLElement>('[role="tab"]'));
  const selected = () => tabs().findIndex((t) => t.getAttribute('aria-selected') === 'true');
  const saved = () => JSON.parse(store.data.get(TAB_MEMORY_KEY) ?? '{}') as Record<string, { tab: string; lastUsedAt: number }>;

  /** Lets Material's asynchronous change event and the next render happen. */
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const tap = async (index: number) => {
    tabs()[index].click();
    await settle();
  };

  function setup(opts: { throwing?: boolean; stored?: unknown; recipeId?: string | null; tab?: RecipeTab | null; key?: unknown } = {}) {
    store = fakeStorage(opts.throwing);
    if (opts.stored !== undefined) store.data.set(TAB_MEMORY_KEY, typeof opts.stored === 'string' ? opts.stored : JSON.stringify(opts.stored));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TAB_MEMORY_STORAGE, useValue: store.storage }] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    if (opts.recipeId !== undefined) host.recipeId.set(opts.recipeId);
    if (opts.tab !== undefined) host.tab.set(opts.tab);
    if (opts.key !== undefined) host.key.set(opts.key);
    fixture.detectChanges();
  }

  beforeEach(() => {
    scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  /** Pretends the tab bar is stuck (bar at the top of the screen) or not (bar further down); the new panel starts at 200. */
  function stubLayout(headerTop: number) {
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('mat-mdc-tab-header')) return rect(headerTop, 48);
      if (this.classList.contains('mat-mdc-tab-body-active')) return rect(200, 400);
      return rect(0, 0);
    });
  }

  it('S-1: opens a recipe with no memory on Ingredients', () => {
    setup();
    expect(selected()).toBe(0);
    expect(el().querySelector('.ing')).not.toBeNull();
  });

  it('S-2: a tap on Instructions is remembered for the next visit', async () => {
    setup();
    await tap(1);
    expect(selected()).toBe(1);
    expect(el().querySelector('.ins')).not.toBeNull();
    expect(saved()['r1'].tab).toBe('instructions');
    expect(host.tab()).toBe('instructions');
    // Reopen the same recipe against the same storage.
    fixture.destroy();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TAB_MEMORY_STORAGE, useValue: store.storage }] });
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect(selected()).toBe(1);
  });

  it('S-3: another recipe opens on Ingredients', () => {
    setup({ stored: { r1: { tab: 'instructions', lastUsedAt: 1 } }, recipeId: 'r2' });
    expect(selected()).toBe(0);
  });

  it('S-4: corrupt stored data opens on Ingredients without an error and clears the key', () => {
    setup({ stored: '{oops' });
    expect(selected()).toBe(0);
    expect(store.data.has(TAB_MEMORY_KEY)).toBe(false);
  });

  it('S-6: the 201st recipe drops the oldest entry, leaving 200', async () => {
    const entries: Record<string, { tab: string; lastUsedAt: number }> = {};
    for (let i = 0; i < 200; i++) entries[`old${i}`] = { tab: 'instructions', lastUsedAt: 1000 + i };
    setup({ stored: entries });
    await tap(1);
    const map = saved();
    expect(Object.keys(map)).toHaveLength(200);
    expect(map['old0']).toBeUndefined();
    expect(map['r1'].tab).toBe('instructions');
  });

  it('S-7: a throwing storage still switches the tab, warns once and shows nothing', async () => {
    setup({ throwing: true });
    await tap(1);
    await tap(0);
    await tap(1);
    expect(selected()).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  it('S-8: a write from outside switches the tab but is not saved and does not scroll, though Material still raises the event', async () => {
    setup({ stored: { r1: { tab: 'ingredients', lastUsedAt: 1 } } });
    stubLayout(0);
    const group = fixture.debugElement.query(By.directive(MatTabGroup)).componentInstance as MatTabGroup;
    const events: number[] = [];
    group.selectedTabChange.subscribe((e: { index: number }) => events.push(e.index));
    host.tab.set('instructions');
    await settle();
    expect(selected()).toBe(1);
    expect(events).toEqual([1]);
    expect(saved()['r1'].tab).toBe('ingredients');
    expect(store.storage.setItem).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('S-8: the recipe still opens on its remembered tab next time', async () => {
    setup({ stored: { r1: { tab: 'ingredients', lastUsedAt: 1 } } });
    host.tab.set('instructions');
    await settle();
    fixture.destroy();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: TAB_MEMORY_STORAGE, useValue: store.storage }] });
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect(selected()).toBe(0);
  });

  it('opens on a tab the consumer supplied up front, without saving it', () => {
    setup({ tab: 'instructions' });
    expect(selected()).toBe(1);
    expect(store.storage.setItem).not.toHaveBeenCalled();
  });

  it('S-9: moving to another recipe drops the override and resolves on that recipe\'s own memory', async () => {
    setup({ stored: { r2: { tab: 'ingredients', lastUsedAt: 1 } } });
    host.tab.set('instructions');
    await settle();
    expect(selected()).toBe(1);
    host.recipeId.set('r2');
    await settle();
    expect(host.tab()).toBeNull();
    expect(selected()).toBe(0);
    expect(store.storage.setItem).not.toHaveBeenCalled();
    host.recipeId.set('r3');
    await settle();
    expect(selected()).toBe(0);
  });

  it('S-9: arriving on a recipe that remembers Instructions shows it, without saving or scrolling', async () => {
    setup({ stored: { r2: { tab: 'instructions', lastUsedAt: 1 } } });
    stubLayout(0);
    host.recipeId.set('r2');
    await settle();
    expect(selected()).toBe(1);
    expect(store.storage.setItem).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('a scale-like change that keeps the key leaves the tab alone', async () => {
    setup();
    await tap(1);
    host.count.set(2);
    await settle();
    expect(selected()).toBe(1);
  });

  it('S-11: a new resetKey with no recipe id resets to Ingredients and saves nothing', async () => {
    setup({ recipeId: null, key: { import: 1 } });
    await tap(1);
    expect(selected()).toBe(1);
    host.key.set({ import: 2 });
    await settle();
    expect(selected()).toBe(0);
    expect(store.storage.setItem).not.toHaveBeenCalled();
  });

  it('with no recipe id nothing is read or written', async () => {
    setup({ recipeId: null });
    await tap(1);
    expect(store.storage.setItem).not.toHaveBeenCalled();
    expect(host.tab()).toBe('instructions');
  });

  it('a write to the tab already shown leaves no marker, so the next tap is still saved', async () => {
    setup();
    host.tab.set('ingredients');
    await settle();
    await tap(1);
    expect(saved()['r1'].tab).toBe('instructions');
  });

  it('two taps in a row on alternating tabs are both saved', async () => {
    setup();
    await tap(1);
    expect(saved()['r1'].tab).toBe('instructions');
    await tap(0);
    expect(saved()['r1'].tab).toBe('ingredients');
    await tap(1);
    expect(saved()['r1'].tab).toBe('instructions');
    expect(selected()).toBe(1);
  });

  it('ignores an unknown value from the consumer', async () => {
    setup();
    host.tab.set('bogus');
    await settle();
    expect(selected()).toBe(0);
    expect(store.storage.setItem).not.toHaveBeenCalled();
  });

  describe('C2 label', () => {
    const label = () => tabs()[1].textContent?.replace(/\s+/g, ' ').trim();
    it.each([
      [null, 'Instructions'],
      [0, 'Instructions'],
      [-1, 'Instructions'],
      [1.5, 'Instructions'],
      [1, 'Instructions · 1 timer'],
      [3, 'Instructions · 3 timers'],
    ])('while Ingredients is selected, %p gives "%s"', async (count, expected) => {
      setup();
      host.count.set(count);
      await settle();
      expect(label()).toBe(expected);
    });

    it.each([null, 0, -1, 1.5, 1, 3])('while Instructions is selected, %p gives plain "Instructions"', async (count) => {
      setup();
      host.count.set(count);
      await tap(1);
      expect(label()).toBe('Instructions');
    });

    it('goes back to the count when Ingredients is selected again', async () => {
      setup();
      host.count.set(2);
      await tap(1);
      await tap(0);
      expect(label()).toBe('Instructions · 2 timers');
    });
  });

  it('can be driven from the keyboard: Right Arrow then Enter selects Instructions', async () => {
    setup();
    const [first, second] = tabs();
    first.focus();
    const key = (target: HTMLElement, name: string, code: number) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key: name, code: name, keyCode: code, bubbles: true, cancelable: true }));
    key(first, 'ArrowRight', 39);
    await settle();
    key(second, 'Enter', 13);
    await settle();
    expect(selected()).toBe(1);
    expect(saved()['r1'].tab).toBe('instructions');
  });

  it('exposes the tablist, tab and tabpanel roles with aria-selected', async () => {
    setup();
    expect(el().querySelector('[role="tablist"]')).not.toBeNull();
    expect(tabs()).toHaveLength(2);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(el().querySelector('[role="tabpanel"]')).not.toBeNull();
    await tap(1);
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true']);
  });

  it('has the test ids on the tab labels', () => {
    setup();
    expect(el().querySelector('[data-testid="tab-ingredients"]')?.textContent).toBe('Ingredients');
    expect(el().querySelector('[data-testid="tab-instructions"]')?.textContent).toContain('Instructions');
  });

  it('has no tab animation and shows the new panel after one change-detection pass (NFR4.2)', () => {
    setup();
    const group = fixture.debugElement.query(By.directive(MatTabGroup)).componentInstance as MatTabGroup;
    expect(group.animationDuration).toBe('0ms');
    expect(group.preserveContent).toBe(true);
    expect(group.dynamicHeight).toBe(true);
    expect(el().querySelector('.ins')).toBeNull();
    tabs()[1].click();
    fixture.detectChanges();
    expect(el().querySelector('.ins')).not.toBeNull();
  });

  it('keeps a panel rendered once shown, so switching back does not rebuild it', async () => {
    setup();
    await tap(1);
    const ins = el().querySelector('.ins');
    await tap(0);
    await tap(1);
    expect(el().querySelector('.ins')).toBe(ins);
  });

  describe('T5 scroll after a person\'s switch', () => {
    it('scrolls once so the new panel sits under the stuck bar', async () => {
      setup();
      stubLayout(0);
      await tap(1);
      expect(scrollTo).toHaveBeenCalledTimes(1);
      // panel top 200 - sticky offset 0 - bar height 48
      expect(scrollTo).toHaveBeenCalledWith({ top: 152 });
    });

    it('does not scroll when the bar is not stuck', async () => {
      setup();
      stubLayout(300);
      await tap(1);
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });
});
