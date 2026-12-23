import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';

/**
 * The web version's button in the list screen's slot (contract C6): opens the search-link screen with no
 * supermarket chosen. The slot gives all three facts, so all three are declared.
 */
@Component({
  selector: 'app-shop-this-list-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  styles: `
    :host { display: block; margin: 8px 0; }
    button { width: 100%; min-height: 48px; }
  `,
  template: `
    <button mat-flat-button type="button" data-testid="shop-this-list" [disabled]="itemCount() === 0" (click)="open()">
      Shop this list
    </button>
  `,
})
export class ShopThisListButton {
  private readonly router = inject(Router);

  readonly listId = input.required<string>();
  readonly itemCount = input.required<number>();
  readonly uncheckedCount = input.required<number>();

  protected open(): void {
    void this.router.navigate(['/lists', this.listId(), 'shop']);
  }
}
