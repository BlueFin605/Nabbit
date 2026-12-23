import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { validateCredentials } from './credentials-form';
import { LOCKOUT_WARNING } from './outcome-messages';
import type { Credentials } from './supermarket-port';

/** What a failed sign-in looks like to the form: the outcome name and the fixed message. Never a reply or detail. */
export interface SignInFailure {
  outcome: string;
  message: string;
}

/** The number of refusals in a row after which the warning replaces the message (SD9). */
export const REFUSALS_BEFORE_WARNING = 3;

let nextId = 0;

/**
 * Step 1 of S4: Email and Password (W2). The password lives only in its input: it is read once on submit, handed
 * out in one event, and the input is emptied before anything else happens (SD1, D1). The refusal counter lives here
 * and holds no password (SD9).
 */
@Component({
  selector: 'app-sign-in-step',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; }
    .field { display: flex; flex-direction: column; gap: 4px; margin: 0 0 16px; }
    label { font-weight: 600; }
    input { min-height: 48px; box-sizing: border-box; padding: 0 12px; font: inherit; width: 100%; }
    .error { margin: 0; color: var(--mat-sys-error, #8c0009); font-weight: 600; }
    button { min-height: 48px; }
  `,
  template: `
    <form (submit)="submit($event, passwordInput)" novalidate>
      <div class="field">
        <label [for]="emailId">Email</label>
        <input
          [id]="emailId"
          name="email"
          type="text"
          inputmode="email"
          autocomplete="username"
          autocapitalize="off"
          [value]="email()"
          [attr.aria-invalid]="emailError() ? 'true' : null"
          [attr.aria-describedby]="emailError() ? emailErrorId : null"
          data-testid="signin-email"
        />
        @if (emailError(); as e) {
          <p class="error" [id]="emailErrorId" data-testid="signin-email-error">{{ e }}</p>
        }
      </div>
      <div class="field">
        <label [for]="passwordId">Password</label>
        <input
          #passwordInput
          [id]="passwordId"
          name="password"
          type="password"
          autocomplete="current-password"
          [attr.aria-invalid]="passwordError() ? 'true' : null"
          [attr.aria-describedby]="passwordError() ? passwordErrorId : null"
          data-testid="signin-password"
        />
        @if (passwordError(); as e) {
          <p class="error" [id]="passwordErrorId" data-testid="signin-password-error">{{ e }}</p>
        }
      </div>
      <div role="status" aria-live="polite" data-testid="signin-message">
        @if (shownMessage(); as m) {
          <p class="error">{{ m }}</p>
        }
      </div>
      <button mat-flat-button type="submit" [disabled]="busy()" data-testid="signin-submit">
        {{ busy() ? 'Signing in...' : 'Sign in' }}
      </button>
    </form>
  `,
})
export class SignInStep {
  /** The email to start with (from the phone for signing in again). */
  readonly email = input('');
  readonly busy = input(false);
  /** The latest failed answer; each new object counts once. Null when there is none to show. */
  readonly failure = input<SignInFailure | null>(null);

  readonly submitted = output<Credentials>();

  private readonly id = nextId++;
  protected readonly emailId = `signin-email-${this.id}`;
  protected readonly passwordId = `signin-password-${this.id}`;
  protected readonly emailErrorId = `signin-email-error-${this.id}`;
  protected readonly passwordErrorId = `signin-password-error-${this.id}`;

  protected readonly emailError = signal<string | null>(null);
  protected readonly passwordError = signal<string | null>(null);
  private readonly refusals = signal(0);

  protected readonly shownMessage = computed(() => {
    const f = this.failure();
    if (!f) return null;
    return f.outcome === 'refused' && this.refusals() >= REFUSALS_BEFORE_WARNING ? LOCKOUT_WARNING : f.message;
  });

  constructor() {
    effect(() => {
      const f = this.failure();
      if (!f) return;
      this.refusals.update((n) => (f.outcome === 'refused' ? n + 1 : 0));
    });
  }

  protected submit(event: Event, passwordInput: HTMLInputElement): void {
    event.preventDefault();
    if (this.busy()) return;
    const form = event.target as HTMLFormElement;
    const emailField = form.elements.namedItem('email') as HTMLInputElement | null;
    const check = validateCredentials(emailField?.value ?? '', passwordInput.value);
    if (!check.ok) {
      this.emailError.set(check.errors.email ?? null);
      this.passwordError.set(check.errors.password ?? null);
      return;
    }
    this.emailError.set(null);
    this.passwordError.set(null);
    const credentials = check.credentials;
    passwordInput.value = '';
    this.submitted.emit(credentials);
  }
}
