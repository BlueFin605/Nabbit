import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import type { ConnectionView } from './connection-service';
import { CLEAR_FAILED_MESSAGE } from './outcome-messages';
import { supermarketLabel } from './supermarket-port';

/**
 * One supermarket's block on the Supermarkets screen (S12): its state in words (never by colour alone) and the
 * buttons for that state. Presentational: it holds no secret and calls nothing; the page decides what each event does.
 */
@Component({
  selector: 'app-supermarket-row',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; padding: 12px 0; }
    .name { margin: 0 0 4px; font-size: 1.125rem; }
    .state, .pending, .busy { margin: 0 0 8px; overflow-wrap: anywhere; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { min-height: 48px; }
  `,
  template: `
    <section [attr.aria-labelledby]="headingId()" [attr.data-testid]="'row-' + view().supermarket">
      <h2 class="name" [id]="headingId()">{{ label() }}</h2>
      @if (!view().available) {
        <p class="state" data-testid="row-state">Not available right now</p>
      } @else {
        <p class="state" data-testid="row-state">{{ stateText() }}</p>
        @if (view().clearPending) {
          <p class="pending" data-testid="row-pending">{{ clearFailedMessage }}</p>
        }
        @if (busy()) {
          <p class="busy" data-testid="row-busy">Working...</p>
        }
        <div class="actions">
          @switch (view().state) {
            @case ('not-set-up') {
              <button mat-flat-button type="button" [disabled]="busy()" [attr.aria-label]="'Set up ' + label()" data-testid="row-setup" (click)="setUp.emit()">Set up</button>
            }
            @case ('ready') {
              <button mat-stroked-button type="button" [disabled]="busy()" [attr.aria-label]="'Change store for ' + label()" data-testid="row-change-store" (click)="changeStore.emit()">Change store</button>
              <button mat-stroked-button type="button" [disabled]="busy()" [attr.aria-label]="'Disconnect ' + label()" data-testid="row-disconnect" (click)="disconnect.emit()">Disconnect</button>
            }
            @case ('expired') {
              <button mat-flat-button type="button" [disabled]="busy()" [attr.aria-label]="'Sign in to ' + label() + ' again'" data-testid="row-sign-in" (click)="signIn.emit()">Sign in</button>
              <button mat-stroked-button type="button" [disabled]="busy()" [attr.aria-label]="'Disconnect ' + label()" data-testid="row-disconnect" (click)="disconnect.emit()">Disconnect</button>
            }
          }
          @if (view().clearPending) {
            <button mat-stroked-button type="button" [disabled]="busy()" [attr.aria-label]="'Clear remembered ' + label() + ' choices'" data-testid="row-clear-choices" (click)="clearChoices.emit()">Clear choices</button>
          }
        </div>
      }
    </section>
  `,
})
export class SupermarketRow {
  readonly view = input.required<ConnectionView>();
  readonly busy = input(false);

  readonly setUp = output<void>();
  readonly changeStore = output<void>();
  readonly disconnect = output<void>();
  readonly signIn = output<void>();
  readonly clearChoices = output<void>();

  protected readonly clearFailedMessage = CLEAR_FAILED_MESSAGE;
  protected readonly label = computed(() => supermarketLabel(this.view().supermarket));
  protected readonly headingId = computed(() => `row-heading-${this.view().supermarket}`);
  protected readonly stateText = computed(() => {
    const v = this.view();
    if (v.state === 'ready') return `Signed in - ${v.storeName ?? ''}`;
    if (v.state === 'expired') return `Sign-in expired - ${v.storeName ?? ''}`;
    return 'Not set up';
  });
}
