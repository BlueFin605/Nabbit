import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { SCREEN_STYLES, focusHeading } from './screen';

export type EarlierChoice = 'new' | 'update';

/** S7: this list was sent before. Neither is selected. */
@Component({
  selector: 'app-new-or-update',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    SCREEN_STYLES,
    `
      fieldset { border: 0; margin: 0; padding: 0; }
      label { display: flex; gap: 12px; align-items: center; min-height: 48px; overflow-wrap: anywhere; }
      input { width: 20px; height: 20px; flex: none; }
    `,
  ],
  template: `
    <h1 tabindex="-1">You sent this list before</h1>
    <fieldset>
      <legend class="cdk-visually-hidden">New list or update</legend>
      <label>
        <input type="radio" name="earlier" data-testid="earlier-new" (change)="choice.set('new')" />
        Create a new list
      </label>
      <label>
        <input type="radio" name="earlier" data-testid="earlier-update" (change)="choice.set('update')" />
        Update "{{ listName() }}" from {{ date() }}
      </label>
    </fieldset>
    <div class="actions">
      <button mat-flat-button type="button" data-testid="earlier-send" [disabled]="!choice() || sending()" (click)="confirm()">
        {{ sending() ? 'Sending...' : 'Send' }}
      </button>
      <button mat-button type="button" data-testid="earlier-back" [disabled]="sending()" (click)="backed.emit()">Back</button>
    </div>
  `,
})
export class NewOrUpdate {
  readonly listName = input.required<string>();
  readonly sentAt = input.required<string>();
  readonly sending = input(false);

  readonly chosen = output<EarlierChoice>();
  readonly backed = output<void>();

  protected readonly choice = signal<EarlierChoice | null>(null);
  protected readonly date = computed(() => new Date(this.sentAt()).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' }));

  constructor() {
    focusHeading();
  }

  protected confirm(): void {
    const choice = this.choice();
    if (choice) this.chosen.emit(choice);
  }
}
