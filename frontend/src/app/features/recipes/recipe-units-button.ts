import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject, viewChildren } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuItem, MatMenuModule, type MatMenuTrigger } from '@angular/material/menu';
import type { UnitMode } from '@nabbit/recipe-core';
import { UnitsPreference, unitModeLabel } from '../../core/units/units-preference';

/**
 * Quick switch for the units display mode: a button reading `Units: <label>` that opens a menu of the three modes.
 * It reads and sets the shared `UnitsPreference`, so it always agrees with the avatar menu. It is never disabled.
 */
@Component({
  selector: 'app-recipe-units-button',
  imports: [MatButtonModule, MatMenuModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: inline-block; }
    .units-button { min-height: 44px; white-space: normal; }
    .check { display: inline-block; width: 1.25em; flex: none; }
  `,
  template: `
    <button
      mat-stroked-button
      type="button"
      class="units-button"
      [matMenuTriggerFor]="unitsMenu"
      #menuTrigger="matMenuTrigger"
      [attr.aria-label]="'Units, ' + label()"
      (menuOpened)="focusChecked()"
      (keydown.arrowdown)="openFromKey($event, menuTrigger)"
    >
      Units: {{ label() }}
    </button>
    <mat-menu #unitsMenu="matMenu" aria-label="Units">
      @for (choice of choices; track choice.mode) {
        <button
          mat-menu-item
          type="button"
          role="menuitemradio"
          [attr.aria-checked]="mode() === choice.mode"
          (click)="pick(choice.mode)"
        >
          <span class="check" aria-hidden="true">{{ mode() === choice.mode ? '✓' : '' }}</span>
          <span>{{ choice.label }}</span>
        </button>
      }
    </mat-menu>
  `,
})
export class RecipeUnitsButton {
  private readonly units = inject(UnitsPreference);
  private readonly injector = inject(Injector);

  protected readonly mode = this.units.mode;
  protected readonly label = computed(() => unitModeLabel(this.units.mode()));
  protected readonly choices: readonly { mode: UnitMode; label: string }[] = (['metric', 'imperial', 'original'] as const).map(
    (mode) => ({ mode, label: unitModeLabel(mode) }),
  );

  private readonly items = viewChildren(MatMenuItem);

  /** On open, focus the checked item (after Material's own first-item focus has run). */
  protected focusChecked(): void {
    afterNextRender(
      () => {
        const index = this.choices.findIndex((c) => c.mode === this.units.mode());
        this.items()[index]?.focus();
      },
      { injector: this.injector },
    );
  }

  /** Material opens a menu button on Enter and Space only; ArrowDown also opens it (W3). */
  protected openFromKey(event: Event, trigger: MatMenuTrigger): void {
    event.preventDefault();
    if (!trigger.menuOpen) trigger.openMenu();
  }

  /** Sets the mode. Material closes the menu and returns focus to the button. */
  protected pick(mode: UnitMode): void {
    this.units.setMode(mode);
  }
}
