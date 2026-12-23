import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { SCREEN_STYLES, focusHeading } from './screen';

/** S9: the supermarket's replies can no longer be read. There is no retry. */
@Component({
  selector: 'app-changed-message',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [SCREEN_STYLES],
  template: `
    <h1 tabindex="-1">{{ label() }} has changed</h1>
    @if (writeBegan()) {
      <p data-testid="changed-message">
        We couldn't read its reply. Something was sent, so check the {{ label() }} app. Nabbit needs an update.
      </p>
    } @else {
      <p data-testid="changed-message">We couldn't read its reply, so nothing was sent. Nabbit needs an update.</p>
    }
    <div class="actions">
      <button mat-flat-button type="button" data-testid="changed-search-links" (click)="searchLinks.emit()">Open search links</button>
      <button mat-button type="button" data-testid="changed-close" (click)="closed.emit()">Close</button>
    </div>
  `,
})
export class ChangedMessage {
  readonly label = input.required<string>();
  readonly writeBegan = input(false);

  readonly searchLinks = output<void>();
  readonly closed = output<void>();

  constructor() {
    focusHeading();
  }
}
