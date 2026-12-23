import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

/**
 * One chip per tag in use on the open list. A chosen chip has `aria-pressed="true"` and also shows a tick and
 * heavier text, so the state is not told by colour alone. Choosing the chosen chip again clears the filter.
 * The filter lives on the screen only; nothing is saved.
 */
@Component({
  selector: 'app-tag-filter',
  imports: [MatButtonModule],
  styles: `
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 8px; }
    .chip { min-height: 40px; border-radius: 20px; }
    .chip.on { font-weight: 700; text-decoration: underline; }
  `,
  template: `
    @if (tags().length > 0) {
      <div class="chips" role="group" aria-label="Filter by tag">
        @for (t of tags(); track t) {
          <button
            mat-stroked-button
            type="button"
            class="chip"
            data-testid="tag-chip"
            [class.on]="selected() === t"
            [attr.aria-pressed]="selected() === t"
            (click)="selectedChange.emit(selected() === t ? null : t)"
          >
            @if (selected() === t) {
              <span aria-hidden="true">✓ </span>
            }{{ t }}
          </button>
        }
      </div>
    }
  `,
})
export class TagFilter {
  /** Each tag in use once, ignoring case, as first typed. */
  readonly tags = input.required<string[]>();
  readonly selected = input<string | null>(null);
  readonly selectedChange = output<string | null>();
}
