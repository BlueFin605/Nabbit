import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { BROWSER_NAVIGATE } from '../auth/auth';
import { NATIVE_SHELL } from './native-tokens';

/**
 * S13: the update dialog, shown only inside the Android app. "A new version is ready" (Update now, Later) when a newer
 * web bundle is on the site and the installed app can run it; "Install the new app file" (Get the app, Later)
 * when the bundle needs a newer native app. Later hides it until the next start. Announced on opening: an
 * accessible dialog that takes focus on its first button, keeps it inside, and closes on Escape.
 */
@Component({
  selector: 'app-update-dialog',
  imports: [A11yModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .backdrop { position: fixed; inset: 0; z-index: 2000; display: flex; align-items: flex-end; justify-content: center; padding: 16px; background: rgb(0 0 0 / 0.4); }
    .dialog { box-sizing: border-box; width: 100%; max-width: 420px; padding: 20px; border-radius: 16px; background: var(--mat-sys-surface-container, #fff); color: var(--mat-sys-on-surface, #1b1b1f); box-shadow: 0 4px 16px rgb(0 0 0 / 0.3); }
    h2 { margin: 0 0 8px; font-size: 1.25rem; }
    p { margin: 0 0 16px; }
    .actions { display: flex; justify-content: space-between; gap: 12px; }
    button { min-width: 48px; min-height: 48px; padding: 0 16px; border-radius: 24px; border: 1px solid currentColor; background: none; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
    button.primary { background: #1b1b1f; color: #fff; border-color: #1b1b1f; }
    button:focus-visible { outline: 3px solid #1b1b1f; outline-offset: 2px; box-shadow: 0 0 0 2px #fff; }
  `,
  template: `
    @if (kind(); as k) {
      <div class="backdrop">
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-dialog-title"
          cdkTrapFocus
          [cdkTrapFocusAutoCapture]="true"
          data-testid="update-dialog"
          (keydown.escape)="later()"
        >
          @if (k === 'available') {
            <h2 id="update-dialog-title">A new version is ready</h2>
            <div class="actions">
              <button type="button" class="primary" data-testid="update-now" (click)="updateNow()">Update now</button>
              <button type="button" data-testid="update-later" (click)="later()">Later</button>
            </div>
          } @else {
            <h2 id="update-dialog-title">Install the new app file</h2>
            <p>This update needs a newer install.</p>
            <div class="actions">
              <button type="button" class="primary" data-testid="update-get-app" (click)="getApp()">Get the app</button>
              <button type="button" data-testid="update-later" (click)="later()">Later</button>
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class UpdateDialog {
  private readonly shell = inject(NATIVE_SHELL);
  private readonly open = inject(BROWSER_NAVIGATE);
  private readonly visible = signal(this.shell?.updates.promptVisible() ?? false);
  private readonly offered = signal(this.shell?.updates.decision().kind ?? 'none');

  /** Which dialog to show, or null for none. */
  protected readonly kind = computed<'available' | 'native-required' | null>(() => {
    const k = this.offered();
    return this.visible() && (k === 'available' || k === 'native-required') ? k : null;
  });

  constructor() {
    const updates = this.shell?.updates;
    if (!updates) return;
    const stop = updates.onChange((decision) => {
      this.offered.set(decision.kind);
      this.visible.set(updates.promptVisible());
    });
    inject(DestroyRef).onDestroy(stop);
  }

  protected updateNow(): void {
    void this.shell?.updates.apply();
  }

  protected later(): void {
    this.shell?.updates.dismiss();
  }

  /** Opens the download page in the phone's browser. */
  protected getApp(): void {
    const origin = environment.nativeApp?.siteOrigin;
    if (origin) void Promise.resolve(this.open(`${origin}/android/`)).catch(() => undefined);
  }
}
