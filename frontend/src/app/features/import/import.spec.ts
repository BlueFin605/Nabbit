import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, provideRouter } from '@angular/router';
import { NEVER, Subject, of, throwError } from 'rxjs';
import type { Ingredient, StepNode } from '@nabbit/recipe-core';
import { ApiClient } from '../../core/api/api-client';
import type { ImportErrorCode, ImportResult, Recipe, RecipeInput } from '../../core/api/api.types';
import { TAB_MEMORY_STORAGE } from '../recipes/tab-memory';
import { UNITS_KEY, UnitsPreference } from '../../core/units/units-preference';
import { IMPORT_ERROR_MESSAGES, Import, NEEDS_TEXT_GENERIC_MESSAGE, NEEDS_TEXT_YOUTUBE_MESSAGE, RERUN_NOT_RECIPE_MESSAGE, RERUN_NO_TRANSCRIPT_MESSAGE, STALE_RESULT_MESSAGE, canonicalInstagramUrl, canonicalYoutubeUrl, firstUrl, isInstagramUrl, isYoutubeUrl, mergeDrafts, toImportRequest } from './import';

const ing = (): Ingredient => ({
  id: 'i1',
  original: '1 cup flour',
  quantity: 1,
  unit: 'cup',
  name: 'flour',
  scalable: true,
  metric: { quantity: 240, unit: 'ml' },
});
const result = (over: Partial<ImportResult['draft']> = {}, imageUrl?: string, candidates?: string[]): ImportResult => ({
  draft: {
    confidence: 'structured',
    recipe: { title: 'Pancakes', servings: 4, ingredients: [ing()], steps: ['Mix', 'Fry'], tags: [] },
    ...over,
  },
  ...(imageUrl ? { imageUrl } : {}),
  ...(candidates ? { candidates } : {}),
});
const httpErr = (status: number, error?: unknown) => throwError(() => new HttpErrorResponse({ status, error }));

/** jsdom has no ResizeObserver: a minimal one that the spec can trigger by hand. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observe = jest.fn();
  readonly unobserve = jest.fn();
  readonly disconnect = jest.fn();
  constructor(private readonly callback: () => void) {
    FakeResizeObserver.instances.push(this);
  }
  trigger(): void {
    this.callback();
  }
}

describe('Import', () => {
  let tabStorage: { getItem: jest.Mock; setItem: jest.Mock; removeItem: jest.Mock };
  beforeEach(() => {
    FakeResizeObserver.instances = [];
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver;
    tabStorage = { getItem: jest.fn(() => null), setItem: jest.fn(), removeItem: jest.fn() };
  });
  afterEach(() => {
    delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
  });
  const showInstructions = (root: HTMLElement) => {
    root.querySelectorAll<HTMLElement>('app-recipe-view [role="tab"]')[1].click();
  };
  let importRecipe: jest.Mock;
  let createRecipe: jest.Mock;
  let importImage: jest.Mock;
  let snack: jest.SpyInstance;
  let fixture: ComponentFixture<Import>;

  async function setup(inputs: Record<string, string> = {}, impl: (r: unknown) => unknown = () => of(result())) {
    TestBed.resetTestingModule();
    importRecipe = jest.fn(impl);
    createRecipe = jest.fn(() => of({ id: 'new1' } as Recipe));
    importImage = jest.fn(() => of({ imageKey: 'o/img.jpg' }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiClient, useValue: { importRecipe, createRecipe, importImage } },
        { provide: TAB_MEMORY_STORAGE, useValue: tabStorage },
      ],
    });
    snack = jest.spyOn(TestBed.inject(MatSnackBar), 'open').mockReturnValue(undefined as never);
    fixture = TestBed.createComponent(Import);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(s: string) => el().querySelector<T>(s);
  function type(value: string) {
    const box = q<HTMLTextAreaElement>('textarea') as HTMLTextAreaElement;
    box.value = value;
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  async function tapImport() {
    q('.import-btn')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('makes no network call before the user taps Import', async () => {
    await setup();
    type('https://example.com/r');
    expect(importRecipe).not.toHaveBeenCalled();
  });

  it('routes https values as url and anything else as text', async () => {
    expect(toImportRequest(' https://x.com/a ')).toEqual({ url: 'https://x.com/a' });
    expect(toImportRequest('2 eggs\nwhisk')).toEqual({ text: '2 eggs\nwhisk' });
    expect(toImportRequest('http://x.com')).toEqual({ text: 'http://x.com' });
    await setup();
    type('2 eggs');
    await tapImport();
    expect(importRecipe).toHaveBeenCalledWith({ text: '2 eggs' });
  });

  it('sends a pasted https link as url', async () => {
    await setup();
    type('https://example.com/r');
    await tapImport();
    expect(importRecipe).toHaveBeenCalledWith({ url: 'https://example.com/r' });
  });

  it('share target prefills from url and imports automatically', async () => {
    await setup({ url: 'https://example.com/r', text: 'ignored', title: 'T' });
    expect(importRecipe).toHaveBeenCalledWith({ url: 'https://example.com/r' });
  });

  it('share target finds a URL embedded in text', async () => {
    expect(firstUrl('Look at this: https://example.com/r?a=1, yum')).toBe('https://example.com/r?a=1');
    await setup({ text: 'Great pancakes https://example.com/p.' });
    expect(importRecipe).toHaveBeenCalledWith({ url: 'https://example.com/p' });
  });

  it('shows a loading state', async () => {
    await setup({ url: 'https://example.com/r' }, () => NEVER);
    expect(q('[role="status"]')).not.toBeNull();
  });

  it('shows the rate-limit message on 429', async () => {
    await setup({}, () => httpErr(429, { error: 'rate_limited' }));
    type('hello');
    await tapImport();
    expect(q('[role="alert"]')?.textContent).toContain("You've imported a lot — try again in a while");
  });

  it('maps 422 codes to friendly messages with the paste-text fallback, focusing the box', async () => {
    jest.useFakeTimers();
    try {
      await setup({}, () => httpErr(422, { error: 'timeout' }));
      document.body.appendChild(el());
      type('https://example.com/r');
      q('.import-btn')?.click();
      fixture.detectChanges();
      jest.runAllTimers();
      fixture.detectChanges();
      const msg = q('[role="alert"]')?.textContent ?? '';
      expect(msg).toContain('took too long');
      expect(msg).toContain('Paste the recipe text instead');
      expect(document.activeElement).toBe(q('textarea'));
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows the preview and the original photo on expand', async () => {
    await setup({}, () => of(result({}, 'https://example.com/p.jpg')));
    type('x');
    await tapImport();
    expect(q('app-recipe-view h1')?.textContent).toContain('Pancakes');
    expect(q('app-recipe-view .ingredients')?.textContent).toContain('flour');
    // third-party photo is not loaded automatically and is labelled as unsaved
    expect(q('img.photo')).toBeNull();
    expect(q('.photo-note')?.textContent).toContain('Photo found, will be saved');
    q('.show-options')?.click();
    fixture.detectChanges();
    expect(q('img.photo')?.getAttribute('src')).toBe('https://example.com/p.jpg');
    expect(q('.photo-note')?.textContent).toContain('Photo found, will be saved');
    expect(q('.show-options')).toBeNull();
    expect(q('.banner')).toBeNull();
  });

  it('shows the source units in the preview whatever the shared units mode is', async () => {
    const view = () => q('app-recipe-view .ingredients')?.textContent?.replace(/\s+/g, ' ') ?? '';
    await setup({}, () => of(result({ recipe: { title: 'Pancakes', servings: 4, ingredients: [ing()], steps: ['Heat to 350°F'], tags: [] } })));
    try {
      const units = TestBed.inject(UnitsPreference);
      type('x');
      await tapImport();
      expect(view()).toContain('1 cup flour');
      for (const mode of ['metric', 'imperial'] as const) {
        units.setMode(mode);
        fixture.detectChanges();
        expect(view()).toContain('1 cup flour');
        expect(view()).not.toContain('240 ml');
      }
      q<HTMLElement>('app-recipe-view [role="tab"]:nth-child(2)')?.click();
      fixture.detectChanges();
      expect(q('app-recipe-view ol.steps')?.textContent).toContain('350°F');
      expect(q('app-recipe-view ol.steps')?.textContent).not.toContain('°C');
    } finally {
      localStorage.removeItem(UNITS_KEY);
    }
  });

  it('shows the heuristic banner', async () => {
    await setup({}, () => of(result({ confidence: 'heuristic' })));
    type('x');
    await tapImport();
    expect(q('.banner')?.textContent).toContain('Check this one carefully');
  });

  it('an empty Instagram draft points at the comment appender; other empty drafts do not', async () => {
    const empty = () => of(result({ confidence: 'heuristic', recipe: { title: 'T', servings: 4, ingredients: [], steps: [], tags: [] } }));
    await setup({}, empty);
    type('https://www.instagram.com/p/abc/');
    await tapImport();
    expect(q('.empty-banner')?.textContent).toContain('Recipe in a comment?');
    await setup({}, empty);
    type('https://example.com/r');
    await tapImport();
    expect(q('.empty-banner')?.textContent).toContain("We couldn't find a recipe there");
    expect(q('.empty-banner')?.textContent).not.toContain('comment');
  });

  it('empty extraction opens a blank preview; Edit gives a blank editor with the source link kept', async () => {
    await setup({}, () =>
      of(result({ confidence: 'heuristic', recipe: { title: '', servings: 4, ingredients: [], steps: [], tags: [] } })),
    );
    jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    type('https://example.com/r');
    await tapImport();
    q('.toggle-edit')?.click();
    fixture.detectChanges();
    expect(q('input.title')).not.toBeNull();
    q('.save')?.click();
    expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: 'https://example.com/r' }));
  });

  it('empty banner shows for a draft whose only step is an empty group', async () => {
    await setup({}, () =>
      of(result({ confidence: 'heuristic', recipe: { title: '', servings: 4, ingredients: [], steps: [{ heading: 'Empty', steps: [] }], tags: [] } })),
    );
    type('x');
    await tapImport();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain("couldn't find a recipe");
  });

  it('empty banner is absent when a group holds a leaf step', async () => {
    await setup({}, () =>
      of(result({ confidence: 'structured', recipe: { title: 'T', servings: 4, ingredients: [], steps: [{ heading: 'G', steps: ['Mix'] }], tags: [] } })),
    );
    type('x');
    await tapImport();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain("couldn't find a recipe");
  });

  it('save posts the (edited) recipe and navigates to it', async () => {
    await setup({}, () => of(result()));
    const nav = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    type('https://example.com/r');
    await tapImport();
    q('.toggle-edit')?.click();
    fixture.detectChanges();
    const title = q<HTMLInputElement>('input.title') as HTMLInputElement;
    title.value = 'Better pancakes';
    title.dispatchEvent(new Event('input'));
    q('.save')?.click();
    const body = (createRecipe.mock.calls[0] as [RecipeInput])[0];
    expect(body.title).toBe('Better pancakes');
    expect(body.imageKey).toBeUndefined();
    expect(body.sourceUrl).toBe('https://example.com/r');
    expect(nav).toHaveBeenCalledWith(['/recipes', 'new1']);
  });

  describe('photo fetch on save', () => {
    const cands = ['https://a.example/1.jpg', 'https://a.example/2.jpg'];
    async function ready(res: ImportResult) {
      await setup({}, () => of(res));
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      type('https://example.com/r');
      await tapImport();
    }
    const savedBody = () => (createRecipe.mock.calls[0] as [RecipeInput])[0];

    it('imports the first candidate then creates the recipe with the returned key', async () => {
      await ready(result({}, 'https://example.com/p.jpg', cands));
      q('.save')?.click();
      expect(importImage).toHaveBeenCalledWith(cands[0]);
      expect(savedBody().imageKey).toBe('o/img.jpg');
    });

    it('imports the candidate the user chose', async () => {
      await ready(result({}, undefined, cands));
      q('.show-options')?.click();
      fixture.detectChanges();
      q<HTMLButtonElement>('.candidate:nth-child(2)')?.click();
      fixture.detectChanges();
      q('.save')?.click();
      expect(importImage).toHaveBeenCalledWith(cands[1]);
    });

    it('falls back to imageUrl when there are no candidates', async () => {
      await ready(result({}, 'https://example.com/p.jpg'));
      q('.save')?.click();
      expect(importImage).toHaveBeenCalledWith('https://example.com/p.jpg');
    });

    it('still creates the recipe and shows a snackbar when the image import fails', async () => {
      await ready(result({}, undefined, cands));
      importImage.mockReturnValue(httpErr(422, { error: 'not_image' }));
      q('.save')?.click();
      expect(createRecipe).toHaveBeenCalledTimes(1);
      expect(savedBody().imageKey).toBeUndefined();
      expect(snack).toHaveBeenCalledWith(expect.stringContaining('Saved without a photo - add one in the editor.'), 'OK', expect.anything());
    });

    it('makes no importImage call without candidates or imageUrl', async () => {
      await ready(result());
      q('.save')?.click();
      expect(importImage).not.toHaveBeenCalled();
      expect(createRecipe).toHaveBeenCalled();
    });

    it('declining the found photo saves with no photo and no importImage call', async () => {
      await ready(result({}, undefined, cands));
      q('.decline-photo')?.click();
      fixture.detectChanges();
      expect(q('.photo-note')).toBeNull();
      q('.save')?.click();
      expect(importImage).not.toHaveBeenCalled();
      expect(savedBody().imageKey).toBeUndefined();
    });

    it('after declining, a found photo can be picked again', async () => {
      await ready(result({}, undefined, cands));
      q('.decline-photo')?.click();
      fixture.detectChanges();
      q('.show-options')?.click();
      fixture.detectChanges();
      q<HTMLButtonElement>('.candidate:nth-child(2)')?.click();
      fixture.detectChanges();
      q('.save')?.click();
      expect(importImage).toHaveBeenCalledWith(cands[1]);
    });

    it('a retry after createRecipe fails reuses the fetched key', async () => {
      await ready(result({}, undefined, cands));
      createRecipe.mockReturnValueOnce(httpErr(500));
      q('.save')?.click();
      fixture.detectChanges();
      q('.save')?.click();
      expect(importImage).toHaveBeenCalledTimes(1);
      expect(createRecipe).toHaveBeenCalledTimes(2);
      expect((createRecipe.mock.calls[1] as [RecipeInput])[0].imageKey).toBe('o/img.jpg');
    });

    it('changing candidate after a fetch discards the cached key', async () => {
      await ready(result({}, undefined, cands));
      createRecipe.mockReturnValueOnce(httpErr(500));
      q('.save')?.click();
      fixture.detectChanges();
      q('.show-options')?.click();
      fixture.detectChanges();
      q<HTMLButtonElement>('.candidate:nth-child(2)')?.click();
      fixture.detectChanges();
      importImage.mockReturnValue(of({ imageKey: 'o/img2.jpg' }));
      q('.save')?.click();
      expect(importImage).toHaveBeenCalledTimes(2);
      expect(importImage).toHaveBeenLastCalledWith(cands[1]);
      expect((createRecipe.mock.calls[1] as [RecipeInput])[0].imageKey).toBe('o/img2.jpg');
    });
  });

  describe('not_a_recipe', () => {
    const notRecipe = () => httpErr(422, { error: 'not_a_recipe', reason: 'It is a cooking-show trailer' });

    it('shows the reason with Import anyway and Paste text instead buttons', async () => {
      await setup({}, notRecipe);
      type('https://example.com/r');
      await tapImport();
      expect(q('.not-recipe')?.textContent).toContain("That doesn't look like a recipe");
      expect(q('.not-recipe')?.textContent).toContain('It is a cooking-show trailer');
      expect(q('.import-anyway')?.textContent).toContain('Import anyway');
      expect(q('.paste-instead')?.textContent).toContain('Paste text instead');
    });

    it('Import anyway re-sends the same request with forceRecipe: true', async () => {
      let n = 0;
      await setup({}, () => (n++ === 0 ? notRecipe() : of(result())));
      type('https://example.com/r');
      await tapImport();
      q('.import-anyway')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(importRecipe).toHaveBeenLastCalledWith({ url: 'https://example.com/r', forceRecipe: true });
      expect(q('.not-recipe')).toBeNull();
    });

    it('Import anyway also works for a text request', async () => {
      let n = 0;
      await setup({}, () => (n++ === 0 ? notRecipe() : of(result())));
      type('some text');
      await tapImport();
      q('.import-anyway')?.click();
      expect(importRecipe).toHaveBeenLastCalledWith({ text: 'some text', forceRecipe: true });
    });

    it('Paste text instead keeps the url in the box, focuses it and hides the panel', async () => {
      jest.useFakeTimers();
      try {
        await setup({}, notRecipe);
        document.body.appendChild(el());
        type('https://example.com/r');
        q('.import-btn')?.click();
        fixture.detectChanges();
        jest.runAllTimers();
        fixture.detectChanges();
        q('.paste-instead')?.click();
        fixture.detectChanges();
        jest.runAllTimers();
        fixture.detectChanges();
        expect(q('.not-recipe')).toBeNull();
        expect(q<HTMLTextAreaElement>('textarea')?.value).toBe('https://example.com/r');
        expect(document.activeElement).toBe(q('textarea'));
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('AI import', () => {
    const IG = 'https://www.instagram.com/reel/abc/';
    const needsText = () => httpErr(422, { error: 'needs_text' });
    const onlyOnce = (first: () => unknown, then: () => unknown) => {
      let n = 0;
      return () => (n++ === 0 ? first() : then());
    };
    const withIng = (original: string, name: string): Ingredient => ({ ...ing(), id: name, original, name });

    it('needs_text shows an info panel (not the alert), keeps the URL and focuses a "Paste the caption" textarea', async () => {
      jest.useFakeTimers();
      try {
        await setup({}, needsText);
        document.body.appendChild(el());
        type(IG);
        q('.import-btn')?.click();
        fixture.detectChanges();
        jest.runAllTimers();
        fixture.detectChanges();
        expect(q('[role="alert"]')).toBeNull();
        expect(q('.info')?.textContent).toContain(IMPORT_ERROR_MESSAGES.needs_text);
        expect(q('mat-label')?.textContent).toContain('Paste the caption');
        expect(q<HTMLTextAreaElement>('textarea')?.value).toBe('');
        expect(document.activeElement).toBe(q('textarea'));
      } finally {
        jest.useRealTimers();
      }
    });

    describe('needs_text for a non-Instagram page', () => {
      const SITE = 'https://example.com/js-recipe';

      it('shows the generic JavaScript message and a "Paste the recipe text" label', async () => {
        await setup({}, needsText);
        type(SITE);
        await tapImport();
        expect(q('[role="alert"]')).toBeNull();
        expect(q('.info')?.textContent).toContain(NEEDS_TEXT_GENERIC_MESSAGE);
        expect(q('.info')?.textContent).not.toContain('Instagram');
        expect(q('mat-label')?.textContent).toContain('Paste the recipe text');
      });

      it('strips tracking params from the remembered URL used as sourceUrl', async () => {
        await setup({}, onlyOnce(needsText, () => of(result())));
        type(`${SITE}?id=2&utm_source=x&gclid=abc`);
        await tapImport();
        type('Pancakes\n2 eggs');
        await tapImport();
        jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        q('.save')?.click();
        expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: `${SITE}?id=2` }));
      });

      it('a lone Instagram URL pasted in generic mode imports as a URL', async () => {
        await setup({}, onlyOnce(needsText, () => of(result())));
        type(SITE);
        await tapImport();
        type(IG);
        await tapImport();
        expect(importRecipe).toHaveBeenLastCalledWith({ url: IG });
      });

      it('Instagram URLs keep the Instagram message', async () => {
        await setup({}, needsText);
        type(IG);
        await tapImport();
        expect(q('.info')?.textContent).toContain(IMPORT_ERROR_MESSAGES.needs_text);
      });

      it('pasted text re-imports as {text}, keeps the URL as sourceUrl and does not offer the comment appender', async () => {
        await setup({}, onlyOnce(needsText, () => of(result())));
        type(SITE);
        await tapImport();
        type('Pancakes\n2 eggs');
        await tapImport();
        expect(importRecipe).toHaveBeenLastCalledWith({ text: 'Pancakes\n2 eggs' });
        expect(q('.comment-appender')).toBeNull();
        jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        q('.save')?.click();
        expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: SITE }));
      });
    });

    it('pasting the caption sends {text} with forceRecipe (an Instagram caption never gets the not-a-recipe panel) and sets sourceUrl', async () => {
      await setup({}, onlyOnce(needsText, () => of(result())));
      type(IG);
      await tapImport();
      type('Pancakes\n2 eggs');
      await tapImport();
      expect(importRecipe).toHaveBeenLastCalledWith({ text: 'Pancakes\n2 eggs', forceRecipe: true });
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: IG }));
    });

    it('share params are stripped from the request and from the saved sourceUrl', async () => {
      await setup({}, onlyOnce(needsText, () => of(result())));
      type('https://www.instagram.com/reel/XyZ/?igsh=abc&utm_source=ig_web_copy_link&rpxt=1#f');
      await tapImport();
      expect(importRecipe).toHaveBeenLastCalledWith({ url: 'https://www.instagram.com/reel/XyZ/' });
      type('Pancakes\n2 eggs');
      await tapImport();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: 'https://www.instagram.com/reel/XyZ/' }));
    });

    it('canonicalInstagramUrl reduces posts and drops query/fragment elsewhere', () => {
      expect(canonicalInstagramUrl('https://instagram.com/someone/p/AbC/?igshid=1')).toBe('https://www.instagram.com/p/AbC/');
      expect(canonicalInstagramUrl('https://www.instagram.com/tv/Q9?srtk=1')).toBe('https://www.instagram.com/tv/Q9/');
      expect(canonicalInstagramUrl('https://www.instagram.com/someone/?hl=en#x')).toBe('https://www.instagram.com/someone/');
    });

    it('other 422 codes still show the red alert', async () => {
      await setup({}, () => httpErr(422, { error: 'bad_status' }));
      type(IG);
      await tapImport();
      expect(q('[role="alert"]')?.textContent).toContain("wouldn't let us read the page");
      expect(q('.info')).toBeNull();
    });

    it('shows the AI banner only for confidence ai', async () => {
      await setup({}, () => of(result({ confidence: 'ai' })));
      type('x');
      await tapImport();
      expect(q('.banner')?.textContent).toContain('AI-assisted - check the ingredients');
      await setup({}, () => of(result({ confidence: 'structured' })));
      type('x');
      await tapImport();
      expect(q('.banner')).toBeNull();
    });

    it('offers the comment appender for Instagram URLs and needs_text only', async () => {
      await setup({}, () => of(result()));
      type('https://example.com/r');
      await tapImport();
      expect(q('.comment-appender')).toBeNull();

      for (const host of ['instagram.com', 'www.instagram.com', 'instagr.am']) {
        await setup({}, () => of(result()));
        type(`https://${host}/p/x/`);
        await tapImport();
        expect(q('.comment-appender')).not.toBeNull();
      }

      await setup({}, onlyOnce(needsText, () => of(result())));
      type(IG);
      await tapImport();
      type('caption');
      await tapImport();
      expect(q('.comment-appender')).not.toBeNull();
    });

    it('does not treat lookalike hosts as Instagram', async () => {
      await setup({}, () => of(result()));
      type('https://notinstagram.com/p/x');
      await tapImport();
      expect(q('.comment-appender')).toBeNull();
    });

    async function toAppender(impl: () => unknown, caption = 'the caption') {
      await setup({}, onlyOnce(needsText, impl));
      type(IG);
      await tapImport();
      type(caption);
      await tapImport();
    }
    function writeComment(text: string) {
      const area = q<HTMLTextAreaElement>('.comment-appender textarea') as HTMLTextAreaElement;
      area.value = text;
      area.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }
    function editTitle(text: string) {
      if (!q('input.title')) {
        q('.toggle-edit')?.click();
        fixture.detectChanges();
      }
      const title = q<HTMLInputElement>('input.title') as HTMLInputElement;
      title.value = text;
      title.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('with a known caption, re-imports caption + comment and REPLACES the draft', async () => {
      const comment = result({
        recipe: {
          title: 'Other',
          servings: 2,
          ingredients: [withIng('1 cup flour', 'flour'), withIng('2 eggs', 'eggs')],
          steps: ['Mix', 'Bake'],
          tags: [],
        },
      });
      await toAppender(onlyOnce(() => of(result({}, undefined, ['https://a.example/1.jpg'])), () => of(comment)));
      writeComment('the comment');
      q('.add-comment')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      // the user already said the comment holds the recipe, so no not-a-recipe exit
      expect(importRecipe).toHaveBeenLastCalledWith({ text: 'the caption\n\nthe comment', forceRecipe: true });
      expect(q('app-recipe-view h1')?.textContent).toContain('Other');
      expect(el().querySelectorAll('app-recipe-view .ingredients li')).toHaveLength(2);
      expect(q('.photo-note')).not.toBeNull(); // photo choice kept
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      const body = (createRecipe.mock.calls[0] as [RecipeInput])[0];
      expect(body.ingredients.map((i) => i.name)).toEqual(['flour', 'eggs']);
      expect(body.steps).toEqual(['Mix', 'Bake']);
    });

    it('a second import opens on Ingredients even when the first was left on Instructions', async () => {
      await toAppender(onlyOnce(() => of(result()), () => of(result({ recipe: { title: 'Other', servings: 2, ingredients: [ing()], steps: ['A'], tags: [] } }))));
      showInstructions(el());
      await fixture.whenStable();
      fixture.detectChanges();
      const selected = () => Array.from(el().querySelectorAll('app-recipe-view [role="tab"]')).findIndex((t) => t.getAttribute('aria-selected') === 'true');
      expect(selected()).toBe(1);
      writeComment('the comment');
      q('.add-comment')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(q('app-recipe-view h1')?.textContent).toContain('Other');
      expect(selected()).toBe(0);
      expect(tabStorage.setItem).not.toHaveBeenCalled();
    });

    it('with an unknown caption, sends just the comment and MERGES, skipping duplicates', async () => {
      const comment = result({
        confidence: 'ai',
        recipe: {
          title: 'Other',
          servings: 2,
          ingredients: [withIng('1 CUP flour', 'flour'), withIng('2 eggs', 'eggs')],
          steps: ['mix', 'Bake'],
          tags: [],
        },
      });
      await setup({}, onlyOnce(() => of(result()), () => of(comment)));
      type(IG);
      await tapImport();
      writeComment('the comment');
      q('.add-comment')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(importRecipe).toHaveBeenLastCalledWith({ text: 'the comment', forceRecipe: true });
      expect(q('app-recipe-view h1')?.textContent).toContain('Pancakes');
      expect(q('.banner')?.textContent).toContain('AI-assisted');
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      const body = (createRecipe.mock.calls[0] as [RecipeInput])[0];
      expect(body.ingredients.map((i) => i.name)).toEqual(['flour', 'eggs']);
      expect(body.steps).toEqual(['Mix', 'Fry', 'Bake']);
    });

    it('mergeDrafts is ai when either side is ai', () => {
      const d = (confidence: 'ai' | 'heuristic' | 'structured') => result({ confidence }).draft;
      expect(mergeDrafts(d('heuristic'), d('ai')).confidence).toBe('ai');
      expect(mergeDrafts(d('ai'), d('heuristic')).confidence).toBe('ai');
      expect(mergeDrafts(d('heuristic'), d('structured')).confidence).toBe('heuristic');
    });

    describe('mergeDrafts steps', () => {
      const draft = (steps: StepNode[]) => result({ recipe: { title: 'T', servings: 4, ingredients: [], steps, tags: [] } }).draft;

      it('merges flat into flat, skipping case-insensitive duplicates', () => {
        const out = mergeDrafts(draft(['Mix', 'Fry']), draft(['mix', 'Bake']));
        expect(out.recipe.steps).toEqual(['Mix', 'Fry', 'Bake']);
      });

      it('does not re-add an extra step already inside a base group', () => {
        const base = draft([{ heading: 'Batter', steps: ['Mix', 'Rest'] }, 'Fry']);
        const out = mergeDrafts(base, draft(['MIX', 'Serve']));
        expect(out.recipe.steps).toEqual([{ heading: 'Batter', steps: ['Mix', 'Rest'] }, 'Fry', 'Serve']);
      });

      it('appends an extra group at the top level with its structure', () => {
        const g: StepNode = { heading: 'Sauce', steps: ['Whisk', { heading: 'Finish', steps: ['Pour'] }] };
        expect(mergeDrafts(draft(['Mix']), draft([g])).recipe.steps).toEqual(['Mix', g]);
      });

      it('drops inner duplicates from an extra group and groups left empty', () => {
        const base = draft(['Mix', 'Fry']);
        const extra = draft([
          { heading: 'Dupes', steps: ['mix', { heading: 'Deep', steps: ['FRY'] }] },
          { heading: 'Part', steps: ['Mix', 'Bake'] },
        ]);
        expect(mergeDrafts(base, extra).recipe.steps).toEqual(['Mix', 'Fry', { heading: 'Part', steps: ['Bake'] }]);
      });

      it('dedupes within the extra draft itself', () => {
        const out = mergeDrafts(draft([]), draft(['Mix', { heading: 'G', steps: ['mix', 'Fry'] }]));
        expect(out.recipe.steps).toEqual(['Mix', { heading: 'G', steps: ['Fry'] }]);
      });
    });

    it('an appender result arriving after the user edited the draft keeps the edits and shows a notice', async () => {
      const pending = new Subject<ImportResult>();
      await setup({}, onlyOnce(() => of(result()), () => pending));
      type(IG);
      await tapImport();
      q('.toggle-edit')?.click();
      fixture.detectChanges();
      writeComment('the comment');
      q('.add-comment')?.click();
      fixture.detectChanges();
      const title = q<HTMLInputElement>('input.title') as HTMLInputElement;
      title.value = 'Typed meanwhile';
      title.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      pending.next(result({ recipe: { title: 'From comment', servings: 2, ingredients: [ing()], steps: ['x'], tags: [] } }));
      pending.complete();
      fixture.detectChanges();
      expect(q<HTMLInputElement>('input.title')?.value).toBe('Typed meanwhile');
      // shown outside the (possibly collapsed) appender, next to the re-import status
      expect(q('.reimport-notice')?.textContent).toContain(STALE_RESULT_MESSAGE);
      expect(q('.comment-appender .reimport-notice')).toBeNull();
      expect(q<HTMLButtonElement>('.toggle-edit')?.disabled).toBe(false);
    });

    it('disables the appender once the editor is dirty so edits are never wiped', async () => {
      await toAppender(() => of(result()));
      writeComment('the comment');
      expect(q<HTMLButtonElement>('.add-comment')?.disabled).toBe(false);
      editTitle('My edited title');
      expect(q<HTMLButtonElement>('.add-comment')?.disabled).toBe(true);
      expect(q('.comment-appender .hint')).not.toBeNull();
      q('.add-comment')?.click();
      expect(importRecipe).toHaveBeenCalledTimes(2); // IG needs_text + caption only
      expect(q<HTMLInputElement>('input.title')?.value).toBe('My edited title');
    });

    it('a caption starting with https:// plus more text is still sent as {text} after needs_text', async () => {
      await setup({}, onlyOnce(needsText, () => of(result())));
      type(IG);
      await tapImport();
      type('https://example.com/r great pancakes\n2 eggs');
      await tapImport();
      expect(importRecipe).toHaveBeenLastCalledWith({ text: 'https://example.com/r great pancakes\n2 eggs', forceRecipe: true });
    });

    it('a single non-Instagram https URL after needs_text is a normal URL import', async () => {
      await setup({}, onlyOnce(needsText, () => of(result())));
      type(IG);
      await tapImport();
      type('https://example.com/r');
      await tapImport();
      expect(importRecipe).toHaveBeenLastCalledWith({ url: 'https://example.com/r' });
      expect(q('.comment-appender')).toBeNull();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: 'https://example.com/r' }));
    });

    it('trailing-dot and m. hosts count as Instagram', () => {
      expect(isInstagramUrl('https://instagram.com./p/x')).toBe(true);
      expect(isInstagramUrl('https://m.instagram.com/p/x')).toBe(true);
      expect(isInstagramUrl('https://instagram.com.evil.com/p/x')).toBe(false);
      expect(isInstagramUrl('https://instagram.com@evil.com/p/x')).toBe(false);
    });

    it('appender failure shows the alert, keeps the draft, and does not set needsText or move focus', async () => {
      await toAppender(onlyOnce(() => of(result()), needsText));
      document.body.appendChild(el());
      writeComment('the comment');
      (document.activeElement as HTMLElement | null)?.blur();
      jest.useFakeTimers();
      try {
        q('.add-comment')?.click();
        fixture.detectChanges();
        jest.runAllTimers();
        fixture.detectChanges();
        expect(q('.comment-appender [role="alert"]')?.textContent).toContain("Instagram wouldn't let us read this post");
        expect(q('.info')).toBeNull();
        expect(q('app-recipe-view h1')?.textContent).toContain('Pancakes');
        expect(q('mat-label')?.textContent ?? '').not.toContain('Paste the caption');
        expect(document.activeElement).not.toBe(q('textarea'));
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('preview and edit modes', () => {
    const all = (s: string) => el().querySelectorAll<HTMLButtonElement>(s);
    async function imported(impl: (r: unknown) => unknown = () => of(result())) {
      await setup({}, impl);
      type('https://example.com/r');
      await tapImport();
    }
    function toggle() {
      q('.toggle-edit')?.click();
      fixture.detectChanges();
    }
    function editTitle(text: string) {
      const title = q<HTMLInputElement>('input.title') as HTMLInputElement;
      title.value = text;
      title.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('opens in read-only preview after an import', async () => {
      await imported();
      expect(q('app-recipe-view')).not.toBeNull();
      expect(q('app-recipe-editor')).toBeNull();
      expect(q('app-recipe-view h1')?.textContent).toContain('Pancakes');
    });

    it('offers no step timers in the preview, even for a step with a time in it', async () => {
      await imported(() => of(result({ recipe: { title: 'Pancakes', servings: 4, ingredients: [ing()], steps: ['Simmer for 20 minutes'], tags: [] } })));
      showInstructions(el());
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el().querySelectorAll('app-recipe-view [data-testid="step"]')).toHaveLength(1);
      expect(el().querySelector('app-step-timer')).toBeNull();
    });

    it('renders the action bar twice, top (sticky) and bottom', async () => {
      await imported();
      expect(el().querySelectorAll('app-import-action-bar')).toHaveLength(2);
      expect(q('app-import-action-bar.top')).not.toBeNull();
    });

    it('the two bars are toolbars with distinct labels', async () => {
      await imported();
      const labels = [...el().querySelectorAll('[role="toolbar"]')].map((t) => t.getAttribute('aria-label'));
      expect(labels).toEqual(['Import actions (top)', 'Import actions (bottom)']);
    });

    it('the preview shows quantities and temperatures as written in the source (not unit-converted)', async () => {
      await imported(() => of(result({ recipe: { title: 'Pancakes', servings: 4, ingredients: [ing()], steps: ['Bake at 350°F'], tags: [] } })));
      expect(q('app-recipe-view')?.textContent).toContain('1 cup');
      showInstructions(el());
      fixture.detectChanges();
      const view = q('app-recipe-view')?.textContent ?? '';
      expect(view).toContain('1 cup');
      expect(view).not.toContain('240');
      expect(view).toContain('350°F');
    });

    it('shows the Ingredients / Instructions tabs, opens on Ingredients and remembers nothing', async () => {
      await imported();
      const tabs = Array.from(el().querySelectorAll<HTMLElement>('app-recipe-view [role="tab"]'));
      expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Ingredients', 'Instructions']);
      expect(tabs[0].getAttribute('aria-selected')).toBe('true');
      showInstructions(el());
      await fixture.whenStable();
      fixture.detectChanges();
      expect(q('app-recipe-view ol.steps')).not.toBeNull();
      expect(tabStorage.getItem).not.toHaveBeenCalled();
      expect(tabStorage.setItem).not.toHaveBeenCalled();
      // The actions stay available on both tabs.
      expect(all('app-import-action-bar .save')).toHaveLength(2);
    });

    it('pins the tab bar under the action bar, whatever height that has, and stops watching when destroyed', async () => {
      await imported();
      fixture.detectChanges();
      const bar = q('app-import-action-bar.top') as HTMLElement;
      const observer = FakeResizeObserver.instances.find((o) => o.observe.mock.calls.some(([t]) => t === bar));
      expect(observer).toBeDefined();
      jest.spyOn(bar, 'getBoundingClientRect').mockReturnValue({ height: 96 } as DOMRect);
      observer?.trigger();
      expect(el().style.getPropertyValue('--recipe-tabs-top')).toBe('calc(var(--top-bar-h) + var(--timer-banner-h, 0px) + 96px)');
      jest.spyOn(bar, 'getBoundingClientRect').mockReturnValue({ height: 52 } as DOMRect);
      observer?.trigger();
      expect(el().style.getPropertyValue('--recipe-tabs-top')).toBe('calc(var(--top-bar-h) + var(--timer-banner-h, 0px) + 52px)');
      fixture.destroy();
      expect(observer?.disconnect).toHaveBeenCalled();
    });

    it('Save from the top and from the bottom bar each save once', async () => {
      await imported();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      all('app-import-action-bar .save')[0].click();
      expect(createRecipe).toHaveBeenCalledTimes(1);
      TestBed.resetTestingModule();
      await imported();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      all('app-import-action-bar .save')[1].click();
      expect(createRecipe).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a blank title', { title: '  ', servings: 4, ingredients: [ing()], steps: ['Mix'], tags: [] }],
      ['an empty draft', { title: 'T', servings: 4, ingredients: [], steps: [], tags: [] }],
    ])('Save in preview with %s goes through the editor (edit mode, its save path) instead of posting the raw draft', async (_, recipe) => {
      await imported(() => of(result({ confidence: 'heuristic', recipe })));
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      all('app-import-action-bar .save')[0].click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(q('app-recipe-editor')).not.toBeNull();
      expect(createRecipe).toHaveBeenCalledTimes(1);
      expect((createRecipe.mock.calls[0] as [RecipeInput])[0].title).toBe(recipe.title.trim() || 'Untitled recipe');
    });

    it('Edit switches to the editor and the toggle reads Back to preview on both bars', async () => {
      await imported();
      expect(all('.toggle-edit')[0].textContent?.trim()).toBe('Edit');
      toggle();
      expect(q('app-recipe-editor')).not.toBeNull();
      expect(q('app-recipe-view')).toBeNull();
      expect(all('.toggle-edit')[0].textContent?.trim()).toBe('Back to preview');
      expect(all('.toggle-edit')[1].textContent?.trim()).toBe('Back to preview');
      expect(q('app-recipe-editor .save')).toBeNull(); // editor's own buttons hidden
    });

    it('editor edits appear in the preview', async () => {
      await imported();
      toggle();
      editTitle('Better pancakes');
      toggle();
      expect(q('app-recipe-view h1')?.textContent).toContain('Better pancakes');
    });

    it('Save from the bottom bar in edit mode saves the edited recipe through the editor', async () => {
      await imported();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      toggle();
      editTitle('Edited');
      all('app-import-action-bar .save')[1].click();
      expect(createRecipe).toHaveBeenCalledTimes(1);
      expect((createRecipe.mock.calls[0] as [RecipeInput])[0].title).toBe('Edited');
    });

    it('Discard goes straight back when the draft was not edited', async () => {
      await imported();
      const nav = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const open = jest.spyOn(TestBed.inject(MatDialog), 'open');
      all('.discard')[1].click();
      expect(open).not.toHaveBeenCalled();
      expect(nav).toHaveBeenCalledWith(['/recipes']);
    });

    it.each(['in edit mode', 'back in preview'])('Discard confirms when the draft was edited (%s)', async (where) => {
      await imported();
      const nav = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const open = jest
        .spyOn(TestBed.inject(MatDialog), 'open')
        .mockReturnValue({ afterClosed: () => of(false) } as never);
      toggle();
      editTitle('Edited');
      if (where === 'back in preview') toggle();
      q('.discard')?.click();
      expect(open).toHaveBeenCalledTimes(1);
      expect(nav).not.toHaveBeenCalled();
      open.mockReturnValue({ afterClosed: () => of(true) } as never);
      q('.discard')?.click();
      expect(nav).toHaveBeenCalledWith(['/recipes']);
    });
  });

  it('discard returns to /recipes without saving', async () => {
    await setup();
    const nav = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    type('x');
    await tapImport();
    q('.discard')?.click();
    expect(nav).toHaveBeenCalledWith(['/recipes']);
    expect(createRecipe).not.toHaveBeenCalled();
  });

  describe('YouTube import', () => {
    const YT = 'https://www.youtube.com/watch?v=abc123';
    const needsText = () => httpErr(422, { error: 'needs_text' });
    const yt = (source: 'linked-page' | 'transcript', title = 'Pancakes'): ImportResult => ({
      ...result({ confidence: source === 'transcript' ? 'ai' : 'structured', recipe: { title, servings: 4, ingredients: [ing()], steps: ['Mix'], tags: [] } }),
      source,
      videoUrl: YT,
    });
    const onlyOnceYt = (first: () => unknown, then: () => unknown) => {
      let n = 0;
      return () => (n++ === 0 ? first() : then());
    };

    it('isYoutubeUrl matches youtube hosts over https only', () => {
      expect(isYoutubeUrl(YT)).toBe(true);
      expect(isYoutubeUrl('https://m.youtube.com/watch?v=1')).toBe(true);
      expect(isYoutubeUrl('https://youtube.com/watch?v=1')).toBe(true);
      expect(isYoutubeUrl('https://youtu.be/abc')).toBe(true);
      expect(isYoutubeUrl('http://youtu.be/abc')).toBe(false);
      expect(isYoutubeUrl('https://notyoutube.com/x')).toBe(false);
      expect(isYoutubeUrl('https://youtube.com.evil.test/x')).toBe(false);
      expect(isYoutubeUrl(undefined)).toBe(false);
    });

    it('needs_text shows the transcript message and paste box; pasted text imports as text with the video URL as source', async () => {
      await setup({}, (() => {
        let n = 0;
        return () => (n++ === 0 ? needsText() : of(result()));
      })());
      type(YT);
      await tapImport();
      expect(q('[role="alert"]')).toBeNull();
      expect(q('.info')?.textContent).toContain(NEEDS_TEXT_YOUTUBE_MESSAGE);
      expect(NEEDS_TEXT_YOUTUBE_MESSAGE).toBe(
        "Couldn't turn this video into a recipe automatically. On YouTube open the description and tap Show transcript, then paste the transcript (or the recipe text) here.",
      );
      expect(q('mat-label')?.textContent).toContain('Paste the transcript');
      type('Pancakes\n2 eggs');
      await tapImport();
      expect(importRecipe).toHaveBeenLastCalledWith({ text: 'Pancakes\n2 eggs' });
      expect(q('.comment-appender')).toBeNull();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: YT }));
    });

    it('a shared youtu.be link arriving via the url input starts a URL import', async () => {
      await setup({ url: 'https://youtu.be/abc123' });
      expect(importRecipe).toHaveBeenCalledWith({ url: 'https://youtu.be/abc123' });
    });

    it('linked-page drafts show the banner and a Watch the video link', async () => {
      await setup({}, () => of(yt('linked-page')));
      type(YT);
      await tapImport();
      expect(q('.source-banner')?.textContent).toContain('Imported from the recipe page linked in the video');
      expect(q('.use-transcript')?.textContent).toContain('Use the video transcript instead');
      const a = q<HTMLAnchorElement>('a.watch-video');
      expect(a?.getAttribute('href')).toBe(YT);
      expect(a?.getAttribute('target')).toBe('_blank');
      expect(a?.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('the rerun re-sends the same URL with ignoreLinkedRecipe, replaces the draft and swaps the banner', async () => {
      await setup({}, (r) => ((r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe ? of(yt('transcript', 'From Video')) : of(yt('linked-page'))));
      type(YT);
      await tapImport();
      q('.use-transcript')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(importRecipe).toHaveBeenLastCalledWith({ url: YT, ignoreLinkedRecipe: true });
      expect(q('h1:not(:first-child), app-recipe-view h1')?.textContent).toContain('From Video');
      expect(q('.use-transcript')).toBeNull();
      expect(q('.source-banner')?.textContent).toContain('From the video transcript - check quantities');
      expect(el().textContent).toContain('AI-assisted - check the ingredients');
    });

    it('shows a loading state during the rerun and disables the button', async () => {
      await setup({}, (r) => ((r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe ? NEVER : of(yt('linked-page'))));
      type(YT);
      await tapImport();
      q('.use-transcript')?.click();
      fixture.detectChanges();
      expect(q<HTMLButtonElement>('.use-transcript')?.disabled).toBe(true);
    });

    it('a failed rerun keeps the current draft and shows the error beside the banner', async () => {
      await setup({}, (r) => ((r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe ? needsText() : of(yt('linked-page'))));
      type(YT);
      await tapImport();
      q('.use-transcript')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(q('.source-banner')?.textContent).toContain('Imported from the recipe page linked in the video');
      expect(q('.rerun-error')?.textContent).toContain(RERUN_NO_TRANSCRIPT_MESSAGE);
      expect(q('.rerun-error')?.textContent).not.toContain('paste');
      expect(q('app-recipe-view')?.textContent).toContain('Pancakes');
    });

    it('a rerun answered not_a_recipe keeps the linked-page draft with an honest message (no paste prompt)', async () => {
      await setup({}, (r) =>
        (r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe ? httpErr(422, { error: 'not_a_recipe', reason: 'A vlog' }) : of(yt('linked-page')),
      );
      type(YT);
      await tapImport();
      q('.use-transcript')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(q('.rerun-error')?.textContent?.trim()).toBe(RERUN_NOT_RECIPE_MESSAGE);
      expect(RERUN_NOT_RECIPE_MESSAGE).toBe("The video transcript doesn't look like a recipe, so the recipe page version is kept.");
      expect(q('.source-banner')?.textContent).toContain('Imported from the recipe page linked in the video');
      expect(q('app-recipe-view')?.textContent).toContain('Pancakes');
    });

    it.each(['javascript:alert(1)', 'https://evil.example/watch?v=1', 'http://www.youtube.com/watch?v=1'])('never renders %s as a link', async (bad) => {
      await setup({}, () => of({ ...yt('linked-page'), videoUrl: bad } as ImportResult));
      type(YT);
      await tapImport();
      expect(q('a.watch-video')).toBeNull();
      expect(q('.source-banner')).not.toBeNull();
    });

    it('a videoUrl without a source renders no banner', async () => {
      await setup({}, () => of({ ...result(), videoUrl: YT } as ImportResult));
      type(YT);
      await tapImport();
      expect(q('.source-banner')).toBeNull();
    });

    it('explains the disabled rerun button when editor edits are unsaved', async () => {
      await setup({}, () => of(yt('linked-page')));
      type(YT);
      await tapImport();
      expect(q('.rerun-hint')).toBeNull();
      q('.toggle-edit')?.click();
      fixture.detectChanges();
      const t = q<HTMLInputElement>('input.title') as HTMLInputElement;
      t.value = 'Edited';
      t.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      q('.toggle-edit')?.click();
      fixture.detectChanges();
      expect(q<HTMLButtonElement>('.use-transcript')?.disabled).toBe(true);
      expect(q('.rerun-hint')?.textContent).toContain("You've edited the recipe, so it can't be switched to the transcript");
      expect(q('.rerun-hint')?.textContent).not.toContain('discard your edits');
    });

    it('a share link with si= is sent and saved in the canonical watch form', async () => {
      const ID = 'dQw4w9WgXcQ';
      const want = `https://www.youtube.com/watch?v=${ID}`;
      expect(canonicalYoutubeUrl(`https://youtu.be/${ID}?si=abc&t=3`)).toBe(want);
      expect(canonicalYoutubeUrl(`https://m.youtube.com/shorts/${ID}?feature=share`)).toBe(want);
      expect(canonicalYoutubeUrl(`https://www.youtube.com/live/${ID}?si=x`)).toBe(want);
      expect(canonicalYoutubeUrl('https://www.youtube.com/@channel')).toBeUndefined();
      expect(canonicalYoutubeUrl('https://www.youtube.com/embed/videoseries?list=PL123')).toBeUndefined();
      await setup({}, onlyOnceYt(needsText, () => of(result())));
      type(`https://youtu.be/${ID}?si=TRACKME`);
      await tapImport();
      expect(importRecipe).toHaveBeenLastCalledWith({ url: want });
      type('Pancakes\n2 eggs');
      await tapImport();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      expect(createRecipe).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: want }));
    });

    it('a rerun generic error does not ask to paste (there is no paste box while a draft shows)', async () => {
      await setup({}, (r) => ((r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe ? httpErr(422, { error: 'timeout' }) : of(yt('linked-page'))));
      type(YT);
      await tapImport();
      q('.use-transcript')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(q('.rerun-error')?.textContent).toContain('took too long');
      expect(q('.rerun-error')?.textContent).not.toContain('Paste');
    });

    it('while a rerun is in flight: both bars are disabled and a re-importing indicator shows', async () => {
      await setup({}, (r) => ((r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe ? NEVER : of(yt('linked-page'))));
      type(YT);
      await tapImport();
      expect(q('.reimporting')).toBeNull();
      q('.use-transcript')?.click();
      fixture.detectChanges();
      const bars = el().querySelectorAll<HTMLButtonElement>('app-import-action-bar button');
      expect(bars).toHaveLength(6);
      expect([...bars].every((b) => b.disabled)).toBe(true);
      const busy = q('.reimporting');
      expect(busy?.getAttribute('aria-busy')).toBe('true');
      expect(busy?.textContent).toContain('Re-importing');
    });

    it('a rerun result arriving after the user edited the draft keeps the edits and shows a notice', async () => {
      const pending = new Subject<ImportResult>();
      await setup({}, (r) => ((r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe ? pending : of(yt('linked-page'))));
      type(YT);
      await tapImport();
      q('.toggle-edit')?.click();
      fixture.detectChanges();
      q('.use-transcript')?.click();
      fixture.detectChanges();
      const t = q<HTMLInputElement>('input.title') as HTMLInputElement;
      t.value = 'Typed meanwhile';
      t.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      pending.next(yt('transcript', 'From Video'));
      pending.complete();
      fixture.detectChanges();
      expect(q<HTMLInputElement>('input.title')?.value).toBe('Typed meanwhile');
      expect(q('.reimport-notice')?.textContent).toContain(STALE_RESULT_MESSAGE);
      expect(q('.source-banner')?.textContent).toContain('Imported from the recipe page linked in the video');
    });

    it('a transcript rerun drops the linked page photo (nothing is saved with the transcript recipe)', async () => {
      await setup({}, (r) =>
        (r as { ignoreLinkedRecipe?: boolean }).ignoreLinkedRecipe
          ? of(yt('transcript', 'From Video'))
          : of({ ...yt('linked-page'), imageUrl: 'https://img.example/p.jpg', candidates: ['https://img.example/p.jpg'] }),
      );
      type(YT);
      await tapImport();
      expect(q('.photo-note')).not.toBeNull();
      q('.use-transcript')?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(q('.photo-note')).toBeNull();
      expect(q('.show-options')).toBeNull();
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      q('.save')?.click();
      expect(importImage).not.toHaveBeenCalled();
      expect((createRecipe.mock.calls[0] as [RecipeInput])[0].imageKey).toBeUndefined();
    });

    it('a transcript draft shows the AI banner and the transcript note but no rerun button', async () => {
      await setup({}, () => of(yt('transcript')));
      type(YT);
      await tapImport();
      expect(q('.source-banner')?.textContent).toContain('From the video transcript - check quantities');
      expect(el().textContent).toContain('AI-assisted - check the ingredients');
      expect(q('.use-transcript')).toBeNull();
      expect(q('a.watch-video')).not.toBeNull();
    });

    it('non-YouTube drafts show none of the video banners', async () => {
      await setup();
      type('https://example.com/r');
      await tapImport();
      expect(q('.source-banner')).toBeNull();
      expect(q('a.watch-video')).toBeNull();
    });
  });
});

describe('IMPORT_ERROR_MESSAGES', () => {
  const codes: ImportErrorCode[] = [
    'bad_url',
    'blocked_address',
    'too_large',
    'timeout',
    'bad_status',
    'not_html',
    'not_image',
    'too_many_redirects',
    'needs_text',
    'not_a_recipe',
  ];

  it.each(codes)('has a message for %s', (code) => {
    expect(IMPORT_ERROR_MESSAGES[code]).toBeTruthy();
  });

  it('asks the user to paste the recipe text for non-Instagram needs_text', () => {
    expect(NEEDS_TEXT_GENERIC_MESSAGE).toBe(
      "That site builds its recipes with JavaScript, so we can't read it. Copy the recipe text from the page and paste it here.",
    );
  });

  it('asks the user to paste the caption for needs_text', () => {
    expect(IMPORT_ERROR_MESSAGES.needs_text).toBe(
      "Instagram wouldn't let us read this post. Paste the caption (and the recipe comment if it's in the comments).",
    );
  });
});
