import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

export type SendBarState = 'counting' | 'ready' | 'nothing' | 'offline' | 'sending';

/** The bar under the review: how many go, how many are left off, and Send. */
@Component({
  selector: 'app-send-bar',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; position: sticky; bottom: var(--timer-tray-h, 0px); background: var(--mat-sys-surface, #fff); padding: 8px 0; }
    button { min-height: 48px; }
    .send { width: 100%; }
    p { margin: 4px 0; text-align: center; }
    @media (max-height: 400px) { :host { position: static; } }
  `,
  template: `
    <button mat-flat-button type="button" class="send" data-testid="send-button" [disabled]="state() !== 'ready'" (click)="send.emit()">
      {{ text() }}
    </button>
    @if (state() !== 'counting' && leftOff() > 0) {
      <p data-testid="send-left-off">{{ leftOff() === 1 ? '1 item' : leftOff() + ' items' }} will be left off</p>
    }
    @if (state() === 'nothing') {
      <p>
        <button mat-button type="button" data-testid="send-search-links" (click)="searchLinks.emit()">Open search links instead</button>
      </p>
    }
  `,
})
export class SendBar {
  readonly state = input.required<SendBarState>();
  /** How many items will be sent. */
  readonly count = input.required<number>();
  readonly leftOff = input.required<number>();

  readonly send = output<void>();
  readonly searchLinks = output<void>();

  protected readonly text = computed(() => {
    switch (this.state()) {
      case 'counting':
        return 'Searching...';
      case 'sending':
        return 'Sending...';
      case 'nothing':
        return 'Nothing to send';
      default:
        return this.count() === 1 ? 'Send 1 item' : `Send ${this.count()} items`;
    }
  });
}
