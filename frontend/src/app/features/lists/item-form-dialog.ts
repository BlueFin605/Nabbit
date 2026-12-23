import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  CATEGORIES,
  LIST_UNITS,
  MAX_TAGS,
  parseQuantity,
  parseTags,
  parseUnit,
  type ListItem,
  type ListUnit,
} from '@nabbit/recipe-core';

export interface ItemFormData {
  /** Present when editing; absent when adding a new item. */
  item?: ListItem;
  /** Name to start from when adding (what was typed in quick add). */
  name?: string;
}

/** What the person chose. `quantity`, `unit` and `tags` are always the full intended value (null or [] means none). */
export interface ItemFormResult {
  name: string;
  category: string;
  quantity: number | null;
  unit: ListUnit | null;
  tags: string[];
}

export const QUANTITY_MESSAGE = 'Quantity must be a number';
export const UNIT_MESSAGE = 'Unit is not one Nabbit knows';
export const UNIT_NEEDS_QUANTITY_MESSAGE = 'Add a quantity to use a unit';
export const TAG_LIMIT_MESSAGE = `You can add up to ${MAX_TAGS} tags`;

/** Item form: Name, Aisle, Quantity, Unit and Tags. Closes with an {@link ItemFormResult}, or undefined on cancel. */
@Component({
  selector: 'app-item-form-dialog',
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  styles: `
    mat-form-field { width: 100%; }
    .row { display: flex; gap: 12px; }
    .row mat-form-field { flex: 1; }
    .field-error { color: var(--mat-sys-error, #b3261e); margin: 0 0 8px; font-size: 0.85rem; }
    .tags { list-style: none; padding: 0; margin: 0 0 8px; display: flex; flex-wrap: wrap; gap: 8px; }
    .tags li { display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px 2px 12px; border: 1px solid currentColor; border-radius: 16px; }
    .tags button { min-width: 32px; min-height: 32px; }
    .tag-add { display: flex; gap: 8px; align-items: center; }
    .tag-add mat-form-field { flex: 1; }
  `,
  template: `
    <h2 mat-dialog-title>{{ data.item ? 'Edit ' + data.item.name : 'Add item' }}</h2>
    <form (submit)="$event.preventDefault(); save()" novalidate>
      <mat-dialog-content>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Name</mat-label>
          <input matInput name="name" class="f-name" data-testid="item-name" cdkFocusInitial maxlength="100" [ngModel]="name()" (ngModelChange)="name.set($event)" />
        </mat-form-field>
        @if (nameError()) {
          <p class="field-error" role="alert">Name is required</p>
        }

        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Aisle</mat-label>
          <mat-select name="category" class="f-category" data-testid="item-category" [value]="category()" (selectionChange)="category.set($event.value)">
            @for (c of categories; track c) {
              <mat-option [value]="c">{{ c }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <div class="row">
          <div>
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>Quantity</mat-label>
              <input
                matInput
                name="quantity"
                class="f-quantity"
                data-testid="item-quantity"
                inputmode="decimal"
                autocomplete="off"
                [attr.aria-invalid]="quantityError() ? 'true' : null"
                [attr.aria-describedby]="quantityError() ? 'quantity-error' : null"
                [ngModel]="quantityText()"
                (ngModelChange)="quantityText.set($event)"
              />
            </mat-form-field>
            @if (quantityError(); as q) {
              <p id="quantity-error" class="field-error quantity-error" role="status" aria-live="polite">{{ q }}</p>
            }
          </div>
          <div>
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>Unit</mat-label>
              <input
                matInput
                name="unit"
                class="f-unit"
                data-testid="item-unit"
                list="item-units"
                autocomplete="off"
                [attr.aria-invalid]="unitError() ? 'true' : null"
                [attr.aria-describedby]="unitError() ? 'unit-error' : null"
                [ngModel]="unitText()"
                (ngModelChange)="unitText.set($event)"
              />
              <datalist id="item-units">
                @for (u of units; track u) {
                  <option [value]="u"></option>
                }
              </datalist>
            </mat-form-field>
            @if (unitError(); as u) {
              <p id="unit-error" class="field-error unit-error" role="status" aria-live="polite">{{ u }}</p>
            }
          </div>
        </div>

        <fieldset class="tag-field" style="border: 0; padding: 0; margin: 0">
          <legend>Tags</legend>
          @if (tags().length > 0) {
            <ul class="tags" aria-label="Tags on this item">
              @for (t of tags(); track t) {
                <li>
                  <span class="tag-text">{{ t }}</span>
                  <button mat-icon-button type="button" class="remove-tag" data-testid="remove-tag" [attr.aria-label]="'Remove tag ' + t" (click)="removeTag(t)">×</button>
                </li>
              }
            </ul>
          }
          <div class="tag-add">
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>New tag</mat-label>
              <input
                matInput
                name="tag"
                class="f-tag"
                data-testid="item-tag"
                maxlength="30"
                autocomplete="off"
                [ngModel]="tagDraft()"
                (ngModelChange)="tagDraft.set($event)"
                (keydown.enter)="$event.preventDefault(); addTag()"
              />
            </mat-form-field>
            <button mat-stroked-button type="button" class="add-tag" data-testid="add-tag" (click)="addTag()">Add tag</button>
          </div>
          @if (tagMessage(); as m) {
            <p class="field-error tag-error" role="status" aria-live="polite">{{ m }}</p>
          }
        </fieldset>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" class="cancel" data-testid="item-cancel" [mat-dialog-close]="undefined">Cancel</button>
        <button mat-flat-button type="submit" class="save" data-testid="item-save" [disabled]="!canSave()">{{ data.item ? 'Save' : 'Add' }}</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class ItemFormDialog {
  protected readonly data = inject<ItemFormData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ItemFormDialog, ItemFormResult>>(MatDialogRef);

  protected readonly categories = CATEGORIES;
  protected readonly units = LIST_UNITS;

  protected readonly name = signal(this.data.item?.name ?? this.data.name ?? '');
  protected readonly category = signal(this.data.item?.category ?? 'Other');
  protected readonly quantityText = signal(this.data.item?.quantity !== undefined ? String(this.data.item.quantity) : '');
  protected readonly unitText = signal(this.data.item?.unit ?? '');
  protected readonly tags = signal<string[]>([...(this.data.item?.tags ?? [])]);
  protected readonly tagDraft = signal('');
  protected readonly tagMessage = signal<string | null>(null);
  private readonly submitted = signal(false);

  /** Quantity as a number, null when empty, or undefined when what was typed is not valid. */
  private readonly quantity = computed<number | null | undefined>(() => {
    const t = this.quantityText().trim();
    if (t === '') return null;
    const r = parseQuantity(Number(t.replace(',', '.')));
    return r.ok ? r.value : undefined;
  });
  private readonly unit = computed<ListUnit | null | undefined>(() => {
    const t = this.unitText().trim();
    if (t === '') return null;
    const r = parseUnit(t);
    return r.ok ? r.value : undefined;
  });

  protected readonly quantityError = computed(() => (this.quantity() === undefined ? QUANTITY_MESSAGE : null));
  protected readonly unitError = computed(() => {
    if (this.unit() === undefined) return UNIT_MESSAGE;
    if (this.unit() !== null && this.quantity() === null) return UNIT_NEEDS_QUANTITY_MESSAGE;
    return null;
  });
  protected readonly nameError = computed(() => this.submitted() && this.name().trim() === '');
  protected readonly canSave = computed(() => this.quantityError() === null && this.unitError() === null);

  protected addTag(): void {
    const draft = this.tagDraft().trim();
    if (draft === '') return;
    const next = parseTags([...this.tags(), draft]);
    if (!next.ok) {
      this.tagMessage.set(next.error.includes('at most') ? TAG_LIMIT_MESSAGE : next.error);
      return;
    }
    this.tags.set(next.value);
    this.tagDraft.set('');
    this.tagMessage.set(null);
  }

  protected removeTag(tag: string): void {
    this.tags.update((t) => t.filter((x) => x !== tag));
    this.tagMessage.set(null);
  }

  protected save(): void {
    this.submitted.set(true);
    // A tag typed but not yet added still counts, so nothing the person typed is lost.
    if (this.tagDraft().trim() !== '') this.addTag();
    if (!this.canSave() || this.name().trim() === '' || this.tagDraft().trim() !== '') return;
    this.ref.close({
      name: this.name().trim(),
      category: this.category(),
      quantity: this.quantity() ?? null,
      unit: this.unit() ?? null,
      tags: this.tags(),
    });
  }
}
