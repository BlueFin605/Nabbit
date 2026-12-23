import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { formatQuantity, listItemName, scaleRecipeIngredients, type Ingredient, type ListItem, type UnitMode } from '@nabbit/recipe-core';
import { ApiClient } from '../../core/api/api-client';
import { DuplicateAskDialog } from '../lists/duplicate-ask-dialog';
import { AddToListDialog, LAST_LIST_KEY, listItemFor, type AddToListData } from './add-to-list-dialog';

const flour: Ingredient = {
  id: 'i1',
  original: '2 cups flour',
  quantity: 2,
  unit: 'cup',
  name: 'flour',
  scalable: true,
  metric: { quantity: 480, unit: 'ml' },
};
const salt: Ingredient = { id: 'i2', original: 'salt to taste', quantity: null, unit: '', name: 'salt', scalable: false };
const eggs: Ingredient = { id: 'i3', original: '2 eggs', quantity: 2, unit: '', name: 'eggs', scalable: true };

const summaries = [
  { id: 'l1', name: 'Shopping', itemCount: 0, version: 1, updatedAt: 'x' },
  { id: 'l2', name: 'Party', itemCount: 0, version: 1, updatedAt: 'x' },
];

describe('listItemName', () => {
  it('suffixes the quantity text and omits it when empty', () => {
    expect(listItemName(flour, 'metric')).toBe('flour (480 ml)');
    expect(listItemName(flour, 'original')).toBe('flour (2 cups)');
    expect(listItemName(salt, 'metric')).toBe('salt');
  });

  it('uses scaled amounts', () => {
    const [six] = scaleRecipeIngredients([flour], 4, 6);
    expect(listItemName(six, 'metric')).toBe('flour (720 ml)');
  });
});

describe('listItemFor (BR1.5)', () => {
  it('names the item for the ingredient alone with quantity and unit in their own fields', () => {
    expect(listItemFor(flour, 'metric')).toEqual({ name: 'flour', quantity: 480, unit: 'ml' });
    expect(listItemFor(flour, 'original')).toEqual({ name: 'flour', quantity: 2, unit: 'cup' });
    expect(listItemFor(eggs, 'metric')).toEqual({ name: 'eggs', quantity: 2 });
    expect(listItemFor(salt, 'metric')).toEqual({ name: 'salt' });
  });

  it('uses scaled amounts', () => {
    const [six] = scaleRecipeIngredients([flour], 4, 6);
    expect(listItemFor(six, 'metric')).toEqual({ name: 'flour', quantity: 720, unit: 'ml' });
  });

  it('keeps the amount in the name when a range or an unknown unit cannot be held in the fields', () => {
    const range: Ingredient = { ...flour, quantityMax: 3, metric: undefined };
    expect(listItemFor(range, 'original')).toEqual({ name: 'flour (2–3 cups)' });
    const odd = { ...eggs, unit: 'furlong' } as unknown as Ingredient;
    expect(listItemFor(odd, 'original')).toEqual({ name: 'eggs (2 furlong)' });
  });

  it('puts the imperial amount in the fields in Imperial mode, and the written amount when it cannot convert', () => {
    expect(listItemFor(flour, 'imperial')).toEqual({ name: 'flour', quantity: 2, unit: 'cup' });
    const grams: Ingredient = { ...flour, quantity: 454, unit: 'g', metric: { quantity: 454, unit: 'g' } };
    expect(listItemFor(grams, 'imperial')).toEqual({ name: 'flour', quantity: 1, unit: 'lb' });
    expect(listItemFor(eggs, 'imperial')).toEqual({ name: 'eggs', quantity: 2 });
  });

  it('keeps the amount in the name when the quantity is outside the list limits', () => {
    expect(listItemFor({ ...eggs, quantity: 200000 }, 'original').quantity).toBeUndefined();
  });
});

describe('AddToListDialog', () => {
  const openCall = () => dialogOpen.mock.calls[0] as [unknown, { data: { matches: unknown[] } }];
  let fixture: ComponentFixture<AddToListDialog>;
  let addItems: jest.Mock;
  let close: jest.Mock;
  let listItems: ListItem[];
  let dialogOpen: jest.Mock;
  let askAnswer: unknown;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const boxes = () => Array.from(el().querySelectorAll<HTMLInputElement>('.row input[type="checkbox"]'));

  async function setup(addImpl: () => unknown = () => of({ id: 'l1', name: 'Shopping', items: [], version: 2 }), mode: UnitMode = 'metric') {
    addItems = jest.fn(addImpl);
    close = jest.fn();
    listItems = [];
    askAnswer = undefined;
    dialogOpen = jest.fn(() => ({ afterClosed: () => of(askAnswer) }));
    const data: AddToListData = { ingredients: scaleRecipeIngredients([flour, salt, eggs], 4, 6), mode };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiClient,
          useValue: {
            listLists: () => of(summaries),
            createList: jest.fn(),
            getList: jest.fn(() => of({ id: 'l1', name: 'Shopping', items: listItems, version: 1, updatedAt: '' })),
            addItems,
          },
        },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    // The component imports MatDialogModule, which provides its own MatDialog; override it at the component.
    TestBed.overrideComponent(AddToListDialog, { add: { providers: [{ provide: MatDialog, useValue: { open: dialogOpen } }] } });
    fixture = TestBed.createComponent(AddToListDialog);
    fixture.detectChanges();
    await settle();
  }

  beforeEach(() => localStorage.clear());

  it('ticks every row except to-taste', async () => {
    await setup();
    expect(boxes().map((b) => b.checked)).toEqual([true, false, true]);
  });

  it('posts scaled names for ticked rows only, and unticking removes a row', async () => {
    await setup();
    boxes()[2].click();
    await settle();
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(addItems).toHaveBeenCalledWith('l1', [{ name: 'flour', quantity: 720, unit: 'ml' }]);
    expect(close).toHaveBeenCalledWith({ listId: 'l1', listName: 'Shopping', count: 1 });
  });

  it('includes a re-ticked to-taste row by bare name', async () => {
    await setup();
    boxes()[1].click();
    await settle();
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(addItems).toHaveBeenCalledWith('l1', [
      { name: 'flour', quantity: 720, unit: 'ml' },
      { name: 'salt' },
      { name: 'eggs', quantity: 3 },
    ]);
  });

  it('defaults to the remembered list and remembers the one used', async () => {
    localStorage.setItem(LAST_LIST_KEY, 'l2');
    await setup();
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(addItems).toHaveBeenCalledWith('l2', expect.any(Array));
    expect(localStorage.getItem(LAST_LIST_KEY)).toBe('l2');
  });

  it('asks once for all matches with unchecked items and sends one choice per item', async () => {
    await setup();
    listItems = [
      { id: 'x', name: 'Flour', category: 'Pantry', checked: false, quantity: 100, unit: 'ml' },
      { id: 'y', name: 'EGGS', category: 'Dairy', checked: false, quantity: 1, unit: 'kg' },
      { id: 'z', name: 'salt', category: 'Pantry', checked: true },
    ];
    askAnswer = { 0: 'add-together', 2: 'separate' };
    boxes()[1].click(); // tick the to-taste salt: it matches only a checked item, so it is not asked about
    await settle();
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(openCall()[0]).toBe(DuplicateAskDialog);
    expect(openCall()[1].data.matches).toEqual([
      { key: 0, name: 'flour', existing: 'Flour 100 ml', incoming: 'flour 720 ml', canAddTogether: true },
      { key: 2, name: 'eggs', existing: 'EGGS 1 kg', incoming: 'eggs 3', canAddTogether: false },
    ]);
    expect(addItems).toHaveBeenCalledWith('l1', [
      { name: 'flour', quantity: 720, unit: 'ml', onDuplicate: 'add-together' },
      { name: 'salt' },
      { name: 'eggs', quantity: 3, onDuplicate: 'separate' },
    ]);
  });

  it('adds nothing and stays open when the ask is cancelled', async () => {
    await setup();
    listItems = [{ id: 'x', name: 'flour', category: 'Pantry', checked: false }];
    askAnswer = undefined;
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(addItems).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(el().querySelector<HTMLButtonElement>('.confirm')?.disabled).toBe(false);
  });

  it('does not ask when nothing matches', async () => {
    await setup();
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(dialogOpen).not.toHaveBeenCalled();
    expect(addItems).toHaveBeenCalledTimes(1);
  });

  it('stays open and shows the error on failure', async () => {
    await setup(() => throwError(() => new Error('boom')));
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(close).not.toHaveBeenCalled();
    expect(el().querySelector('[role="alert"]')?.textContent).toContain("Couldn't add");
    expect(el().querySelector<HTMLButtonElement>('.confirm')?.disabled).toBe(false);
  });

  describe.each<UnitMode>(['metric', 'imperial', 'original'])('in %s mode', (mode) => {
    const scaled = scaleRecipeIngredients([flour, salt, eggs], 4, 6);
    const labels = () => Array.from(el().querySelectorAll('.row')).map((r) => r.textContent?.replace(/\s+/g, ' ').trim());

    it('labels each row with the formatted quantity', async () => {
      await setup(undefined, mode);
      expect(labels()).toEqual(scaled.map((i) => formatQuantity(i, mode)));
    });

    it('posts the bare names with the amount for the mode in its own fields for the ticked rows', async () => {
      await setup(undefined, mode);
      boxes()[1].click();
      await settle();
      el().querySelector<HTMLElement>('.confirm')?.click();
      await settle();
      expect(addItems).toHaveBeenCalledWith('l1', scaled.map((i) => listItemFor(i, mode)));
    });
  });

  it('gives the flour an imperial amount in Imperial rather than the metric one, and only ever adds new items', async () => {
    await setup(undefined, 'imperial');
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    const [, items] = addItems.mock.calls[0] as [string, { name: string; quantity?: number; unit?: string }[]];
    expect(items[0]).toEqual({ name: 'flour', quantity: 3, unit: 'cup' });
    // the dialog only calls addItems: nothing existing is rewritten or deleted
    expect(addItems).toHaveBeenCalledTimes(1);
  });
});
