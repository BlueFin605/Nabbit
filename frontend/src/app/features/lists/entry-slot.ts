import { NgComponentOutlet } from '@angular/common';
import { Component, InjectionToken, computed, inject, input, type Type } from '@angular/core';

/** The facts the slot gives whatever fills it. A filler component declares these as `input()`s. */
export type EntrySlotFacts = {
  listId: string;
  itemCount: number;
  uncheckedCount: number;
};

/**
 * The seam on the list screen where another feature puts one button (contract C6). A feature provides a
 * component class here; it receives {@link EntrySlotFacts} as inputs and renders its own button. With nothing
 * provided the slot is empty and shows nothing. The lists feature never names what fills it.
 */
export const LIST_ENTRY_SLOT = new InjectionToken<Type<unknown> | null>('LIST_ENTRY_SLOT', {
  providedIn: 'root',
  factory: () => null,
});

@Component({
  selector: 'app-entry-slot',
  imports: [NgComponentOutlet],
  template: `
    @if (filler) {
      <div class="entry-slot" data-testid="entry-slot">
        <ng-container *ngComponentOutlet="filler; inputs: facts()" />
      </div>
    }
  `,
})
export class EntrySlot {
  protected readonly filler = inject(LIST_ENTRY_SLOT);

  readonly listId = input.required<string>();
  readonly itemCount = input.required<number>();
  readonly uncheckedCount = input.required<number>();

  protected readonly facts = computed<EntrySlotFacts>(() => ({
    listId: this.listId(),
    itemCount: this.itemCount(),
    uncheckedCount: this.uncheckedCount(),
  }));
}
