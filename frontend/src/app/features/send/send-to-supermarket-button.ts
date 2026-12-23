import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';

/**
 * The app's button in the list screen's slot (contract C6). The slot gives all three facts, so all three are
 * declared.
 */
@Component({
  selector: 'app-send-to-supermarket-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  styles: `
    :host { display: block; margin: 8px 0; }
    button { width: 100%; min-height: 48px; }
  `,
  template: `
    <button mat-flat-button type="button" data-testid="send-to-supermarket" [disabled]="itemCount() === 0" (click)="open()">
      Send to supermarket
    </button>
  `,
})
export class SendToSupermarketButton {
  private readonly router = inject(Router);

  readonly listId = input.required<string>();
  readonly itemCount = input.required<number>();
  readonly uncheckedCount = input.required<number>();

  protected open(): void {
    void this.router.navigate(['/lists', this.listId(), 'send']);
  }
}
