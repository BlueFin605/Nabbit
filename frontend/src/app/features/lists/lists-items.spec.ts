import { Component, input, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { ListItem } from '@nabbit/recipe-core';
import { Subject, of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import type { ShoppingList } from '../../core/api/api.types';
import { DuplicateAskDialog, type DuplicateMatch } from './duplicate-ask-dialog';
import { LIST_ENTRY_SLOT } from './entry-slot';
import { ItemFormDialog, type ItemFormResult } from './item-form-dialog';
import { Lists } from './lists';

const mk = (id: string, name: string, over: Partial<ListItem> = {}): ListItem => ({ id, name, category: 'Pantry', checked: false, ...over });
const list = (items: ListItem[], version = 1): ShoppingList => ({ id: 'L1', name: 'Shopping', items, version, updatedAt: '' });
const START = [
  mk('a', 'Flour', { quantity: 480, unit: 'ml', tags: ['Baking', 'party'] }),
  mk('b', 'Eggs', { quantity: 6 }),
  mk('c', 'Salt'),
  mk('d', 'Rice', { checked: true, tags: ['PARTY'] }),
];

@Component({ selector: 'app-test-filler', template: `<button type="button" class="filler">{{ listId() }}:{{ itemCount() }}:{{ uncheckedCount() }}</button>` })
class Filler {
  readonly listId = input('');
  readonly itemCount = input(0);
  readonly uncheckedCount = input(0);
}

describe('Lists: amounts, tags, duplicates, marks, slot', () => {
  let api: Record<string, jest.Mock>;
  let fixture: ComponentFixture<Lists>;
  let snackOpen: jest.Mock;
  let undo$: Subject<void>;
  let results: Map<unknown, unknown>;
  let dialogOpen: jest.Mock;

  async function setup(opts: { items?: ListItem[]; api?: Partial<Record<string, jest.Mock>>; filler?: Type<unknown> } = {}) {
    const items = opts.items ?? START;
    results = new Map();
    undo$ = new Subject<void>();
    snackOpen = jest.fn(() => ({ onAction: () => undo$ }));
    dialogOpen = jest.fn((cmp: unknown) => ({ afterClosed: () => of(results.get(cmp)) }));
    api = {
      listLists: jest.fn(() => of([{ id: 'L1', name: 'Shopping', itemCount: items.length, version: 1, updatedAt: '' }])),
      createList: jest.fn(),
      getList: jest.fn(() => of(list(items))),
      replaceList: jest.fn(),
      deleteList: jest.fn(),
      addItems: jest.fn(() => of(list(items, 2))),
      patchItem: jest.fn(() => of(list(items, 2))),
      deleteItem: jest.fn(() => of(list(items, 2))),
      suggestItems: jest.fn(() => of([])),
      notSent: jest.fn(() => of({})),
      ...opts.api,
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: api },
        { provide: MatSnackBar, useValue: { open: snackOpen } },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        ...(opts.filler ? [{ provide: LIST_ENTRY_SLOT, useValue: opts.filler }] : []),
      ],
    });
    fixture = TestBed.createComponent(Lists);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const labels = () => Array.from(el().querySelectorAll('.item .label')).map((n) => n.textContent?.trim());
  const row = (name: string) => Array.from(el().querySelectorAll<HTMLButtonElement>('.item')).find((b) => b.textContent?.includes(name))!;
  const editButton = (name: string) => el().querySelector<HTMLButtonElement>(`button.edit[aria-label="Edit ${name}"]`)!;
  const type = (value: string) => {
    const input = el().querySelector('input.quick-add') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
  };
  type OpenCall = [unknown, { data: { item?: ListItem; matches: DuplicateMatch[] } }];
  const openCall = (n: number) => dialogOpen.mock.calls[n] as OpenCall;
  const form = (r: Partial<ItemFormResult>): ItemFormResult => ({ name: 'Flour', category: 'Pantry', quantity: 480, unit: 'ml', tags: ['Baking', 'party'], ...r });

  afterEach(() => jest.useRealTimers());

  it('shows amounts on rows as "Flour 480 ml", "Eggs 6" and the name alone, with tags', async () => {
    await setup();
    expect(labels()).toEqual(expect.arrayContaining(['Flour 480 ml', 'Eggs 6', 'Salt']));
    expect(row('Flour').querySelector('.item-tags')?.textContent).toBe('Baking, party');
  });

  it('names each edit button for its item and gives it a test id', async () => {
    await setup();
    expect(editButton('Flour').getAttribute('data-testid')).toBe('edit-item');
    expect(editButton('Salt')).not.toBeNull();
  });

  it('edit sends only the changed fields and shows them at once', async () => {
    await setup();
    results.set(ItemFormDialog, form({ name: 'Flour', quantity: 2, unit: 'kg' }));
    editButton('Flour').click();
    fixture.detectChanges();
    expect(openCall(0)[1].data.item?.id).toBe('a');
    expect(api['patchItem']).toHaveBeenCalledWith('L1', 'a', { quantity: 2, unit: 'kg' });
  });

  it('clearing the quantity sends null, and removing every tag sends null tags', async () => {
    await setup();
    results.set(ItemFormDialog, form({ quantity: null, unit: null, tags: [] }));
    editButton('Flour').click();
    fixture.detectChanges();
    expect(api['patchItem']).toHaveBeenCalledWith('L1', 'a', { quantity: null, unit: null, tags: null });
    expect(labels()).toContain('Flour');
  });

  it('does nothing when the form is cancelled or nothing changed', async () => {
    await setup();
    editButton('Flour').click();
    results.set(ItemFormDialog, form({}));
    editButton('Flour').click();
    expect(api['patchItem']).not.toHaveBeenCalled();
  });

  it('puts the item back and says so when the edit fails', async () => {
    await setup({ api: { patchItem: jest.fn(() => throwError(() => new Error('boom'))) } });
    results.set(ItemFormDialog, form({ quantity: 9 }));
    editButton('Flour').click();
    fixture.detectChanges();
    expect(labels()).toContain('Flour 480 ml');
    expect(snackOpen).toHaveBeenCalledWith("Couldn't save that item", 'OK', expect.anything());
  });

  it('add with details sends the form fields', async () => {
    await setup();
    results.set(ItemFormDialog, form({ name: 'Oats', category: 'Pantry', quantity: 1.5, unit: 'kg', tags: ['breakfast'] }));
    el().querySelector<HTMLButtonElement>('[data-testid="add-details"]')!.click();
    expect(api['addItems']).toHaveBeenCalledWith('L1', [{ name: 'Oats', category: 'Pantry', quantity: 1.5, unit: 'kg', tags: ['breakfast'] }]);
  });

  describe('duplicate ask', () => {
    it('adds without asking when no unchecked item has the name (a checked one is not a match)', async () => {
      await setup();
      type('rice');
      expect(dialogOpen).not.toHaveBeenCalled();
      expect(api['addItems']).toHaveBeenCalledWith('L1', [{ name: 'rice' }]);
    });

    it('asks about a name match ignoring case and spacing and sends the choice as onDuplicate', async () => {
      await setup();
      results.set(DuplicateAskDialog, { 0: 'add-together' });
      type('  flour ');
      const data = openCall(0)[1].data;
      expect(openCall(0)[0]).toBe(DuplicateAskDialog);
      expect(data.matches).toEqual([{ key: 0, name: 'flour', existing: 'Flour 480 ml', incoming: 'flour', canAddTogether: false }]);
      expect(api['addItems']).toHaveBeenCalledWith('L1', [{ name: 'flour', onDuplicate: 'add-together' }]);
    });

    it('allows Add together when both have a quantity and the same unit, and raises the quantity at once', async () => {
      const slow = new Subject<ShoppingList>();
      await setup({ api: { addItems: jest.fn(() => slow) } });
      results.set(ItemFormDialog, form({ name: 'flour', quantity: 20, unit: 'ml', tags: [] }));
      results.set(DuplicateAskDialog, { 0: 'add-together' });
      el().querySelector<HTMLButtonElement>('[data-testid="add-details"]')!.click();
      fixture.detectChanges();
      expect(openCall(1)[1].data.matches[0]).toMatchObject({ existing: 'Flour 480 ml', incoming: 'flour 20 ml', canAddTogether: true });
      expect(labels()).toContain('Flour 500 ml');
      slow.error(new Error('boom'));
      fixture.detectChanges();
      expect(labels()).toContain('Flour 480 ml');
    });

    it('does not offer Add together for unlike units, and Separate row adds a new row', async () => {
      const slow = new Subject<ShoppingList>();
      await setup({ api: { addItems: jest.fn(() => slow) } });
      results.set(ItemFormDialog, form({ name: 'Flour', quantity: 1, unit: 'kg', tags: [] }));
      results.set(DuplicateAskDialog, { 0: 'separate' });
      el().querySelector<HTMLButtonElement>('[data-testid="add-details"]')!.click();
      fixture.detectChanges();
      expect(openCall(1)[1].data.matches[0].canAddTogether).toBe(false);
      expect(api['addItems']).toHaveBeenCalledWith('L1', [
        { name: 'Flour', category: 'Pantry', quantity: 1, unit: 'kg', onDuplicate: 'separate' },
      ]);
      expect(labels().filter((l) => l?.startsWith('Flour'))).toEqual(['Flour 480 ml', 'Flour 1 kg']);
    });

    it('changes nothing on Cancel', async () => {
      await setup();
      results.set(DuplicateAskDialog, undefined);
      type('Eggs');
      expect(api['addItems']).not.toHaveBeenCalled();
      expect(labels().filter((l) => l?.startsWith('Eggs'))).toEqual(['Eggs 6']);
    });
  });

  describe('tag filter', () => {
    const chips = () => Array.from(el().querySelectorAll<HTMLButtonElement>('[data-testid="tag-chip"]'));

    it('offers one chip per tag in use, ignoring case', async () => {
      await setup();
      expect(chips().map((c) => c.textContent?.trim())).toEqual(['Baking', 'party']);
    });

    it('selecting a chip shows only items with that tag (checked or not); selecting again shows all', async () => {
      await setup();
      chips()[1].click();
      fixture.detectChanges();
      expect(labels()).toEqual(['Flour 480 ml', 'Rice']);
      expect(chips()[1].getAttribute('aria-pressed')).toBe('true');
      chips()[1].click();
      fixture.detectChanges();
      expect(labels()).toHaveLength(4);
      expect(chips()[1].getAttribute('aria-pressed')).toBe('false');
    });

    it('resets the filter and shows the whole list when the chosen tag is no longer on any item', async () => {
      await setup({ items: [mk('a', 'Flour', { tags: ['Baking'] }), mk('b', 'Eggs')] });
      chips()[0].click();
      fixture.detectChanges();
      expect(labels()).toEqual(['Flour']);
      results.set(ItemFormDialog, form({ quantity: null, unit: null, tags: [] }));
      editButton('Flour').click();
      fixture.detectChanges();
      expect(chips()).toHaveLength(0);
      expect(labels()).toEqual(expect.arrayContaining(['Flour', 'Eggs']));
      expect(labels()).toHaveLength(2);
    });

    it('does not bring the filter back when the tag is used again later', async () => {
      await setup({ items: [mk('a', 'Flour', { tags: ['Baking'] }), mk('b', 'Eggs')] });
      chips()[0].click();
      fixture.detectChanges();
      results.set(ItemFormDialog, form({ quantity: null, unit: null, tags: [] }));
      editButton('Flour').click();
      fixture.detectChanges();
      results.set(ItemFormDialog, form({ name: 'Eggs', quantity: null, unit: null, tags: ['Baking'] }));
      editButton('Eggs').click();
      fixture.detectChanges();
      expect(chips()[0].getAttribute('aria-pressed')).toBe('false');
      expect(labels()).toHaveLength(2);
    });

    it('keeps the filter while the tag is still in use', async () => {
      await setup();
      chips()[0].click();
      fixture.detectChanges();
      results.set(ItemFormDialog, form({ tags: ['Baking'] })); // drops "party", keeps the chosen "Baking"
      editButton('Flour').click();
      fixture.detectChanges();
      expect(chips().map((c) => c.textContent?.trim())).toEqual(['✓ Baking', 'PARTY']);
      expect(chips()[0].getAttribute('aria-pressed')).toBe('true');
      expect(labels()).toEqual(['Flour 480 ml']);
    });

    it('resets the filter when a new list is created', async () => {
      // A tag of the same name on the new list must not carry the old list's filter over.
      const created: ShoppingList = { id: 'L2', name: 'Party', items: [mk('p', 'Cups', { tags: ['Baking'] }), mk('q', 'Plates')], version: 1, updatedAt: '' };
      await setup({ api: { createList: jest.fn(() => of(created)) } });
      chips()[0].click();
      fixture.detectChanges();
      el().querySelector<HTMLButtonElement>('button.new')!.click();
      fixture.detectChanges();
      const name = el().querySelector<HTMLInputElement>('input.name-input')!;
      name.value = 'Party';
      name.dispatchEvent(new Event('input'));
      el().querySelector<HTMLButtonElement>('button.save-name')!.click();
      fixture.detectChanges();
      expect(api['createList']).toHaveBeenCalledWith('Party');
      expect(labels()).toEqual(expect.arrayContaining(['Cups', 'Plates']));
      expect(chips()[0].getAttribute('aria-pressed')).toBe('false');
    });

    it('resets the filter when another list is opened', async () => {
      const party: ShoppingList = { id: 'L2', name: 'Party', items: [mk('p', 'Cups', { tags: ['Baking'] }), mk('q', 'Plates')], version: 1, updatedAt: '' };
      await setup({
        api: {
          listLists: jest.fn(() =>
            of([
              { id: 'L1', name: 'Shopping', itemCount: 4, version: 1, updatedAt: '' },
              { id: 'L2', name: 'Party', itemCount: 2, version: 1, updatedAt: '' },
            ]),
          ),
          getList: jest.fn((id: string) => of(id === 'L2' ? party : list(START))),
        },
      });
      chips()[0].click();
      fixture.detectChanges();
      el().querySelectorAll<HTMLButtonElement>('button.pick')[1].click();
      fixture.detectChanges();
      expect(labels()).toEqual(expect.arrayContaining(['Cups', 'Plates']));
      expect(chips()[0].getAttribute('aria-pressed')).toBe('false');
    });
  });

  it('Undo brings the whole item back as a separate row', async () => {
    jest.useFakeTimers();
    await setup();
    row('Flour').click();
    jest.advanceTimersByTime(100);
    row('Flour').click();
    undo$.next();
    expect(api['addItems']).toHaveBeenCalledWith('L1', [
      { name: 'Flour', category: 'Pantry', quantity: 480, unit: 'ml', tags: ['Baking', 'party'], onDuplicate: 'separate' },
    ]);
  });

  describe('entry slot', () => {
    it('shows nothing when nothing fills it', async () => {
      await setup();
      expect(el().querySelector('[data-testid="entry-slot"]')).toBeNull();
    });

    it('gives a filler the list id, the item count and the unchecked count', async () => {
      await setup({ filler: Filler });
      expect(el().querySelector('.filler')?.textContent).toBe('L1:4:3');
    });

    it('says "No items yet" and gives the slot an item count of 0 for an empty list', async () => {
      await setup({ items: [], filler: Filler });
      expect(el().querySelector('[data-testid="empty-list"]')?.textContent).toContain('No items yet');
      expect(el().querySelector('.filler')?.textContent).toBe('L1:0:0');
    });
  });

  describe('Not sent marks', () => {
    it('marks unchecked items the server says were left off, and stores nothing on the item', async () => {
      await setup({ api: { notSent: jest.fn(() => of({ 'new-world': ['a', 'd'], paknsave: ['a'] })) } });
      expect(api['notSent']).toHaveBeenCalledWith('L1');
      expect(row('Flour').querySelector('[data-testid="not-sent"]')?.textContent).toBe('Not sent to New World and Pak\'nSave');
      expect(row('Rice').querySelector('[data-testid="not-sent"]')).toBeNull(); // checked
      expect(row('Eggs').querySelector('[data-testid="not-sent"]')).toBeNull();
      expect(Object.keys(START[0])).not.toContain('notSent');
    });

    it('shows no marks when the answer cannot be loaded', async () => {
      await setup({ api: { notSent: jest.fn(() => throwError(() => new Error('boom'))) } });
      expect(el().querySelectorAll('[data-testid="not-sent"]')).toHaveLength(0);
      expect(labels()).toHaveLength(4);
    });
  });
});
