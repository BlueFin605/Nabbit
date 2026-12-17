import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { formatQuantity, listItemName, scaleRecipeIngredients, type Ingredient, type UnitMode } from '@nabbit/recipe-core';
import { ApiClient } from '../../core/api/api-client';
import { AddToListDialog, LAST_LIST_KEY, type AddToListData } from './add-to-list-dialog';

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

describe('AddToListDialog', () => {
  let fixture: ComponentFixture<AddToListDialog>;
  let addItems: jest.Mock;
  let close: jest.Mock;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const boxes = () => Array.from(el().querySelectorAll<HTMLInputElement>('.row input[type="checkbox"]'));

  async function setup(addImpl: () => unknown = () => of({ id: 'l1', name: 'Shopping', items: [], version: 2 }), mode: UnitMode = 'metric') {
    addItems = jest.fn(addImpl);
    close = jest.fn();
    const data: AddToListData = { ingredients: scaleRecipeIngredients([flour, salt, eggs], 4, 6), mode };
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { listLists: () => of(summaries), createList: jest.fn(), addItems } },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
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
    expect(addItems).toHaveBeenCalledWith('l1', [{ name: 'flour (720 ml)' }]);
    expect(close).toHaveBeenCalledWith({ listId: 'l1', listName: 'Shopping', count: 1 });
  });

  it('includes a re-ticked to-taste row by bare name', async () => {
    await setup();
    boxes()[1].click();
    await settle();
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(addItems).toHaveBeenCalledWith('l1', [{ name: 'flour (720 ml)' }, { name: 'salt' }, { name: 'eggs (3)' }]);
  });

  it('defaults to the remembered list and remembers the one used', async () => {
    localStorage.setItem(LAST_LIST_KEY, 'l2');
    await setup();
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    expect(addItems).toHaveBeenCalledWith('l2', expect.any(Array));
    expect(localStorage.getItem(LAST_LIST_KEY)).toBe('l2');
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

    it('posts the recipe-core item names for the ticked rows', async () => {
      await setup(undefined, mode);
      boxes()[1].click();
      await settle();
      el().querySelector<HTMLElement>('.confirm')?.click();
      await settle();
      expect(addItems).toHaveBeenCalledWith('l1', scaled.map((i) => ({ name: listItemName(i, mode) })));
    });
  });

  it('names the flour differently in Imperial than in Metric, and only ever adds new items', async () => {
    await setup(undefined, 'imperial');
    el().querySelector<HTMLElement>('.confirm')?.click();
    await settle();
    const [, items] = addItems.mock.calls[0] as [string, { name: string }[]];
    expect(items[0].name).not.toBe('flour (720 ml)');
    expect(items[0].name.startsWith('flour (')).toBe(true);
    // the dialog only calls addItems: nothing existing is rewritten or deleted
    expect(addItems).toHaveBeenCalledTimes(1);
  });
});
