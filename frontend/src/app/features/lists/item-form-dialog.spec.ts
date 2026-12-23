import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import type { ListItem } from '@nabbit/recipe-core';
import {
  ItemFormDialog,
  QUANTITY_MESSAGE,
  TAG_LIMIT_MESSAGE,
  UNIT_MESSAGE,
  UNIT_NEEDS_QUANTITY_MESSAGE,
  type ItemFormData,
} from './item-form-dialog';

describe('ItemFormDialog', () => {
  let fixture: ComponentFixture<ItemFormDialog>;
  let close: jest.Mock;
  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => el().querySelector<T>(sel)!;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const typeInto = async (testid: string, value: string) => {
    const input = q<HTMLInputElement>(`[data-testid="${testid}"]`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const save = async () => {
    q<HTMLButtonElement>('[data-testid="item-save"]').click();
    await settle();
  };

  const flour: ListItem = { id: 'a', name: 'Flour', category: 'Pantry', checked: false, quantity: 480, unit: 'ml', tags: ['Baking'] };

  async function setup(data: ItemFormData) {
    close = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    fixture = TestBed.createComponent(ItemFormDialog);
    await settle();
  }

  it('opens an existing item with its fields filled and an older item with quantity and unit empty', async () => {
    await setup({ item: flour });
    expect(q('h2').textContent).toBe('Edit Flour');
    expect(q<HTMLInputElement>('[data-testid="item-name"]').value).toBe('Flour');
    expect(q<HTMLInputElement>('[data-testid="item-quantity"]').value).toBe('480');
    expect(q<HTMLInputElement>('[data-testid="item-unit"]').value).toBe('ml');
    expect(q('.tag-text').textContent).toBe('Baking');
    TestBed.resetTestingModule();
    await setup({ item: { id: 'b', name: 'Salt', category: 'Pantry', checked: false } });
    expect(q<HTMLInputElement>('[data-testid="item-quantity"]').value).toBe('');
    expect(q<HTMLInputElement>('[data-testid="item-unit"]').value).toBe('');
  });

  it('saves a valid amount, reading a typed unit spelling as the standard unit', async () => {
    await setup({ item: flour });
    await typeInto('item-quantity', '1.5');
    await typeInto('item-unit', 'litre');
    await save();
    expect(close).toHaveBeenCalledWith({ name: 'Flour', category: 'Pantry', quantity: 1.5, unit: 'l', tags: ['Baking'] });
  });

  it('says "Quantity must be a number" under the field, links it with aria-describedby and keeps the typed text', async () => {
    await setup({ item: flour });
    await typeInto('item-quantity', 'lots');
    const field = q<HTMLInputElement>('[data-testid="item-quantity"]');
    const msg = q('#quantity-error');
    expect(msg.textContent).toBe(QUANTITY_MESSAGE);
    expect(field.getAttribute('aria-describedby')).toBe('quantity-error');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.value).toBe('lots');
    expect(q<HTMLButtonElement>('[data-testid="item-save"]').disabled).toBe(true);
    await save();
    expect(close).not.toHaveBeenCalled();
  });

  it.each(['0', '-3', '100001'])('refuses a quantity of %s', async (text) => {
    await setup({ item: flour });
    await typeInto('item-quantity', text);
    expect(q('#quantity-error').textContent).toBe(QUANTITY_MESSAGE);
  });

  it('refuses an unknown unit and a unit with no quantity', async () => {
    await setup({ item: flour });
    await typeInto('item-unit', 'furlong');
    expect(q('#unit-error').textContent).toBe(UNIT_MESSAGE);
    await typeInto('item-unit', 'kg');
    await typeInto('item-quantity', '');
    expect(q('#unit-error').textContent).toBe(UNIT_NEEDS_QUANTITY_MESSAGE);
    expect(q<HTMLButtonElement>('[data-testid="item-save"]').disabled).toBe(true);
  });

  it('clears the amount when both fields are emptied', async () => {
    await setup({ item: flour });
    await typeInto('item-quantity', '');
    await typeInto('item-unit', '');
    await save();
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ quantity: null, unit: null }));
  });

  it('shows the limit of five on a sixth tag and leaves the tags unchanged', async () => {
    await setup({ item: { ...flour, tags: ['a', 'b', 'c', 'd', 'e'] } });
    await typeInto('item-tag', 'f');
    q<HTMLButtonElement>('[data-testid="add-tag"]').click();
    await settle();
    expect(q('.tag-error').textContent).toBe(TAG_LIMIT_MESSAGE);
    expect(el().querySelectorAll('.tag-text')).toHaveLength(5);
  });

  it('adds a tag, folds a case duplicate into the first spelling, and removes a tag', async () => {
    await setup({ item: flour });
    await typeInto('item-tag', 'party');
    q<HTMLButtonElement>('[data-testid="add-tag"]').click();
    await settle();
    await typeInto('item-tag', 'PARTY');
    q<HTMLButtonElement>('[data-testid="add-tag"]').click();
    await settle();
    expect(Array.from(el().querySelectorAll('.tag-text')).map((t) => t.textContent)).toEqual(['Baking', 'party']);
    q<HTMLButtonElement>('button[aria-label="Remove tag Baking"]').click();
    await settle();
    expect(Array.from(el().querySelectorAll('.tag-text')).map((t) => t.textContent)).toEqual(['party']);
  });

  it('counts a tag that was typed but not yet added when saving', async () => {
    await setup({ name: 'Oats' });
    await typeInto('item-tag', 'breakfast');
    await save();
    expect(close).toHaveBeenCalledWith({ name: 'Oats', category: 'Other', quantity: null, unit: null, tags: ['breakfast'] });
  });

  it('does not save without a name', async () => {
    await setup({});
    await save();
    expect(close).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Name is required');
  });
});
