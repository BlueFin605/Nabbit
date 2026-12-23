import { Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatRadioModule } from '@angular/material/radio';
import type { DuplicateChoice } from '../../core/api/api.types';

/** One incoming item that matches an unchecked item already on the list. */
export interface DuplicateMatch {
  /** Identifies the match in the result (the incoming item's position). */
  key: number;
  name: string;
  /** The row already on the list, written as "Flour 480 ml". */
  existing: string;
  /** The item being added, written the same way. */
  incoming: string;
  /** True only when both have a quantity and the same unit (or both have no unit). */
  canAddTogether: boolean;
}

export interface DuplicateAskData {
  matches: DuplicateMatch[];
}

/** One choice per matched item, by `key`. */
export type DuplicateAnswer = Record<number, DuplicateChoice>;

/**
 * Asks what to do about items that are already on the list. One match gets three buttons (Add together
 * only when allowed, Separate row, Cancel); several matches (a batch from a recipe) get one choice each.
 * Closes with the answer, or undefined on Cancel, which changes nothing.
 */
@Component({
  selector: 'app-duplicate-ask-dialog',
  imports: [MatDialogModule, MatButtonModule, MatRadioModule],
  styles: `
    ul { list-style: none; padding: 0; margin: 0; }
    li { padding: 8px 0; }
    fieldset { border: 0; padding: 0; margin: 0; }
    legend { font-weight: 600; }
  `,
  template: `
    <h2 mat-dialog-title>{{ single ? data.matches[0].name + ' is already on the list' : 'Some items are already on the list' }}</h2>
    <mat-dialog-content>
      @if (single) {
        <p class="amounts">On the list: {{ data.matches[0].existing }}. Adding: {{ data.matches[0].incoming }}.</p>
      } @else {
        <ul class="matches">
          @for (m of data.matches; track m.key) {
            <li>
              <fieldset>
                <legend>{{ m.name }}: on the list {{ m.existing }}, adding {{ m.incoming }}</legend>
                <mat-radio-group [attr.aria-label]="'What to do with ' + m.name" [value]="answer()[m.key]" (change)="choose(m.key, $event.value)">
                  @if (m.canAddTogether) {
                    <mat-radio-button value="add-together" class="opt-together" data-testid="ask-add-together-option">Add together</mat-radio-button>
                  }
                  <mat-radio-button value="separate" class="opt-separate" data-testid="ask-separate-option">Separate row</mat-radio-button>
                </mat-radio-group>
              </fieldset>
            </li>
          }
        </ul>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" class="cancel" data-testid="ask-cancel" [mat-dialog-close]="undefined">Cancel</button>
      @if (single) {
        <button mat-stroked-button type="button" class="separate" data-testid="ask-separate" (click)="doneWith('separate')">Separate row</button>
        @if (data.matches[0].canAddTogether) {
          <button mat-flat-button type="button" class="together" data-testid="ask-add-together" (click)="doneWith('add-together')">Add together</button>
        }
      } @else {
        <button mat-flat-button type="button" class="apply" data-testid="ask-apply" (click)="done(answer())">Continue</button>
      }
    </mat-dialog-actions>
  `,
})
export class DuplicateAskDialog {
  protected readonly data = inject<DuplicateAskData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<DuplicateAskDialog, DuplicateAnswer>>(MatDialogRef);

  protected readonly single = this.data.matches.length === 1;
  /** Starts on Add together where it is allowed, else Separate row. */
  protected readonly answer = signal<DuplicateAnswer>(this.startingAnswer());

  private startingAnswer(): DuplicateAnswer {
    const answer: DuplicateAnswer = {};
    for (const m of this.data.matches) answer[m.key] = m.canAddTogether ? 'add-together' : 'separate';
    return answer;
  }

  protected choose(key: number, value: DuplicateChoice): void {
    this.answer.update((a) => ({ ...a, [key]: value }));
  }

  /** The single-match buttons: one choice for the one match. */
  protected doneWith(choice: DuplicateChoice): void {
    this.done({ [this.data.matches[0].key]: choice });
  }

  protected done(answer: DuplicateAnswer): void {
    this.ref.close(answer);
  }
}
