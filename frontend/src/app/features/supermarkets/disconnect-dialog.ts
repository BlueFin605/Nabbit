import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { supermarketLabel, type SupermarketId } from './supermarket-port';

export interface DisconnectDialogData {
  supermarket: SupermarketId;
  storeName: string | null;
}

/** What the dialog closes with when the person confirms; `undefined` on Cancel. */
export interface DisconnectAnswer {
  clearChoices: boolean;
}

/** S12a: confirm Disconnect. Focus starts on Cancel; the box is unticked by default (AC3.3.1). */
@Component({
  selector: 'app-disconnect-dialog',
  imports: [MatDialogModule, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    label { display: flex; gap: 12px; align-items: flex-start; min-height: 48px; }
    input[type='checkbox'] { width: 24px; height: 24px; flex: none; margin-top: 2px; }
  `,
  template: `
    <h2 mat-dialog-title data-testid="disconnect-title">Disconnect {{ label }}?</h2>
    <mat-dialog-content>
      <p>This removes your sign-in and store from this phone.</p>
      <label>
        <input type="checkbox" data-testid="disconnect-clear" [checked]="clearChoices()" (change)="toggle($event)" />
        <span>Also clear what Nabbit remembers about your {{ label }} choices</span>
      </label>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" cdkFocusInitial data-testid="disconnect-cancel" (click)="cancel()">Cancel</button>
      <button mat-flat-button type="button" data-testid="disconnect-confirm" (click)="confirm()">Disconnect</button>
    </mat-dialog-actions>
  `,
})
export class DisconnectDialog {
  private readonly data = inject<DisconnectDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<DisconnectDialog, DisconnectAnswer>>(MatDialogRef);

  protected readonly label = supermarketLabel(this.data.supermarket);
  protected readonly clearChoices = signal(false);

  protected toggle(event: Event): void {
    this.clearChoices.set((event.target as HTMLInputElement).checked);
  }

  protected cancel(): void {
    this.ref.close(undefined);
  }

  protected confirm(): void {
    this.ref.close({ clearChoices: this.clearChoices() });
  }
}
