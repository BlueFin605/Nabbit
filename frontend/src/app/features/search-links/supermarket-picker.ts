import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import type { SupermarketId } from '../../core/api/api.types';
import type { SupermarketChoice } from './search-links';

/** The supermarket choice: one toggle button each, the pressed one marked in words. Both are always enabled. */
@Component({
  selector: 'app-supermarket-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  styles: `
    :host { display: block; }
    p { margin: 0 0 8px; font-weight: 600; }
    .choices { display: flex; flex-wrap: wrap; gap: 8px; }
    button { flex: 1 1 10rem; min-height: 48px; height: auto; }
    button[aria-pressed='true'] { font-weight: 600; outline: 2px solid currentColor; }
  `,
  template: `
    <div role="group" aria-labelledby="supermarket-picker-label">
      <p id="supermarket-picker-label">Choose a supermarket</p>
      <div class="choices">
        @for (c of choices(); track c.id) {
          <button
            mat-stroked-button
            type="button"
            [attr.data-testid]="'supermarket-' + c.id"
            [attr.aria-pressed]="selected() === c.id"
            (click)="chosen.emit(c.id)"
          >
            {{ c.label }}
            @if (selected() === c.id) {
              <span class="mark"><span aria-hidden="true">✓ </span>chosen</span>
            }
          </button>
        }
      </div>
    </div>
  `,
})
export class SupermarketPicker {
  readonly choices = input.required<readonly SupermarketChoice[]>();
  readonly selected = input.required<SupermarketId | null>();
  readonly chosen = output<SupermarketId>();
}
