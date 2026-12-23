import { Component, computed, inject, signal, type OnInit } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  addTogether,
  canAddTogether,
  findDuplicate,
  formatQuantity,
  G_PER,
  isLiquidUnit,
  itemDisplayText,
  itemKey,
  listItemName,
  ML_PER,
  parseQuantity,
  parseUnit,
  toImperial,
  type Ingredient,
  type UnitMode,
} from '@nabbit/recipe-core';
import { ApiClient } from '../../core/api/api-client';
import type { ListSummary, NewListItem } from '../../core/api/api.types';
import { DuplicateAskDialog, type DuplicateAnswer, type DuplicateMatch } from '../lists/duplicate-ask-dialog';
import { DEFAULT_LIST_NAME, LAST_LIST_KEY, ListTarget } from '../lists/list-target';

export { LAST_LIST_KEY, DEFAULT_LIST_NAME };

export interface AddToListData {
  /** Already scaled to the servings shown in the recipe view. */
  ingredients: Ingredient[];
  mode: UnitMode;
}

export interface AddToListResult {
  listId: string;
  listName: string;
  count: number;
}

/**
 * The amount an ingredient is shown with in a unit mode, as a number and a unit ('' for unitless). It follows
 * formatQuantity: Metric uses the derived metric amount, Imperial converts the stored amount to one imperial
 * unit when formatQuantity would, and anything else (and every fallback) is the amount as written.
 */
function amountFor(i: Ingredient & { quantity: number }, mode: UnitMode): { quantity: number; unit: string } {
  if (mode === 'metric' && i.metric !== undefined) return { quantity: i.metric.quantity, unit: i.metric.unit };
  if (mode === 'imperial' && i.scalable && i.quantity && i.quantityMax === undefined && i.metric && i.metric.quantity !== 0) {
    const volume = Object.hasOwn(ML_PER, i.unit);
    if (volume || Object.hasOwn(G_PER, i.unit)) {
      const base = i.quantity * (volume ? ML_PER[i.unit as keyof typeof ML_PER] : G_PER[i.unit as keyof typeof G_PER]);
      const converted = toImperial(base, volume ? 'volume' : 'weight', isLiquidUnit(i.unit));
      if (converted) return { quantity: converted.value, unit: converted.unit };
    }
  }
  return { quantity: i.quantity, unit: i.unit };
}

/**
 * The list item for an ingredient: named for the ingredient alone, with the (scaled) quantity and unit for the
 * unit mode in force in their own fields. When the amount cannot be held that way (a range, a unit the list does
 * not know, a quantity outside the list's limits) no quantity or unit is set and recipe-core's listItemName keeps
 * the amount in the name, so nothing is lost. Category is left to the server's item memory.
 */
export function listItemFor(i: Ingredient, mode: UnitMode): NewListItem {
  if (i.quantity === null) return { name: i.name };
  const amount = amountFor({ ...i, quantity: i.quantity }, mode);
  const quantity = parseQuantity(Number(amount.quantity.toFixed(3)));
  const unit = amount.unit === '' ? undefined : parseUnit(amount.unit);
  if (i.quantityMax !== undefined || !quantity.ok || (unit !== undefined && !unit.ok)) return { name: listItemName(i, mode) };
  return { name: i.name, quantity: quantity.value, ...(unit?.ok ? { unit: unit.value } : {}) };
}

/**
 * Folds items that share a name (ignoring case and spacing) so none is lost: the server adds nothing for a
 * name already on the list unless the item says what to do, and that includes an item added earlier in the
 * same batch. A repeat with the same unit (or a repeat with no amount of a bare name) is added into the first
 * one; any other repeat stays its own row, marked `separate` so the server keeps it.
 */
export function combineSameNames(items: readonly NewListItem[]): NewListItem[] {
  const out: NewListItem[] = [];
  const firstByKey = new Map<string, number>();
  for (const item of items) {
    const key = itemKey(item.name);
    const at = firstByKey.get(key);
    if (at === undefined) {
      firstByKey.set(key, out.length);
      out.push({ ...item });
      continue;
    }
    const first = out[at];
    if (first.quantity === undefined && item.quantity === undefined) continue; // same bare name: nothing to lose
    const sum = addTogether(first, item);
    if (sum.ok) {
      out[at] = { ...first, quantity: sum.value };
      continue;
    }
    out.push({ ...item, onDuplicate: 'separate' });
  }
  return out;
}

/** Pick a list and tick the (scaled) ingredients to add; one batch POST on confirm. */
@Component({
  selector: 'app-add-to-list-dialog',
  imports: [MatDialogModule, MatButtonModule, MatCheckboxModule, MatFormFieldModule, MatSelectModule],
  styles: `
    mat-form-field { width: 100%; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { min-height: 44px; display: flex; align-items: center; }
    .error { color: var(--mat-sys-error, #b3261e); }
  `,
  template: `
    <h2 mat-dialog-title>Add to list</h2>
    <mat-dialog-content>
      @if (status() === 'loading') {
        <p aria-busy="true">Loading…</p>
      } @else if (status() === 'error') {
        <p class="error" role="alert">Couldn't load your lists.</p>
      } @else {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>List</mat-label>
          <mat-select class="list-pick" [value]="listId()" (selectionChange)="listId.set($event.value)">
            @for (l of lists(); track l.id) {
              <mat-option [value]="l.id">{{ l.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <ul class="rows">
          @for (r of rows(); track r.id) {
            <li>
              <mat-checkbox class="row" [checked]="r.ticked" (change)="toggle(r.id, $event.checked)">{{ r.label }}</mat-checkbox>
            </li>
          }
        </ul>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" class="cancel" [mat-dialog-close]="undefined">Cancel</button>
      <button mat-flat-button type="button" class="confirm" [disabled]="!canConfirm()" (click)="confirm()">
        Add {{ tickedCount() }} {{ tickedCount() === 1 ? 'item' : 'items' }}
      </button>
    </mat-dialog-actions>
  `,
})
export class AddToListDialog implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly target = inject(ListTarget);
  private readonly ref = inject<MatDialogRef<AddToListDialog, AddToListResult>>(MatDialogRef);
  private readonly data = inject<AddToListData>(MAT_DIALOG_DATA);
  private readonly dialog = inject(MatDialog);

  protected readonly status = signal<'loading' | 'error' | 'ok'>('loading');
  protected readonly lists = signal<ListSummary[]>([]);
  protected readonly listId = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Ingredient ids the user has unticked; to-taste (no quantity) rows start unticked. */
  private readonly off = signal<Set<string>>(
    new Set(this.data.ingredients.filter((i) => !i.scalable && i.quantity === null).map((i) => i.id)),
  );

  protected readonly rows = computed(() =>
    this.data.ingredients.map((i) => ({
      id: i.id,
      item: listItemFor(i, this.data.mode),
      label: formatQuantity(i, this.data.mode),
      ticked: !this.off().has(i.id),
    })),
  );
  protected readonly tickedCount = computed(() => this.rows().filter((r) => r.ticked).length);
  protected readonly canConfirm = computed(
    () => this.status() === 'ok' && !!this.listId() && this.tickedCount() > 0 && !this.saving(),
  );

  ngOnInit(): void {
    this.api.listLists().subscribe({
      next: (rows) => {
        if (rows.length === 0) {
          this.api.createList(DEFAULT_LIST_NAME).subscribe({
            next: (l) => this.ready([{ id: l.id, name: l.name, itemCount: 0, version: l.version, updatedAt: l.updatedAt }]),
            error: () => this.status.set('error'),
          });
          return;
        }
        this.ready(rows);
      },
      error: () => this.status.set('error'),
    });
  }

  private ready(rows: ListSummary[]): void {
    this.lists.set(rows);
    const last = this.target.readLast();
    this.listId.set((rows.find((r) => r.id === last) ?? rows.find((r) => r.name === DEFAULT_LIST_NAME) ?? rows[0]).id);
    this.status.set('ok');
  }

  protected toggle(id: string, on: boolean): void {
    this.off.update((s) => {
      const next = new Set(s);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected confirm(): void {
    const listId = this.listId();
    if (!listId || !this.canConfirm()) return;
    const items: NewListItem[] = combineSameNames(
      this.rows()
        .filter((r) => r.ticked)
        .map((r) => r.item),
    );
    this.saving.set(true);
    this.error.set(null);
    const fail = () => {
      this.saving.set(false);
      this.error.set("Couldn't add these to the list. Try again.");
    };
    // Look at the list first: items that match an unchecked item are asked about once, together.
    this.api.getList(listId).subscribe({
      next: (current) => {
        const matches: DuplicateMatch[] = [];
        items.forEach((item, key) => {
          const dup = findDuplicate(current.items, item.name);
          if (dup) matches.push({ key, name: item.name, existing: itemDisplayText(dup), incoming: itemDisplayText(item), canAddTogether: canAddTogether(dup, item) });
        });
        if (matches.length === 0) {
          this.send(listId, items);
          return;
        }
        this.dialog
          .open<DuplicateAskDialog, { matches: DuplicateMatch[] }, DuplicateAnswer>(DuplicateAskDialog, { data: { matches } })
          .afterClosed()
          .subscribe((answer) => {
            if (!answer) {
              this.saving.set(false); // Cancel changes nothing; stay here
              return;
            }
            this.send(
              listId,
              items.map((item, key) => (answer[key] ? { ...item, onDuplicate: answer[key] } : item)),
            );
          });
      },
      error: fail,
    });
  }

  private send(listId: string, items: NewListItem[]): void {
    this.api.addItems(listId, items).subscribe({
      next: (list) => {
        this.target.remember(listId);
        this.ref.close({ listId, listName: list.name, count: items.length });
      },
      error: () => {
        this.saving.set(false);
        this.error.set("Couldn't add these to the list. Try again.");
      },
    });
  }
}
