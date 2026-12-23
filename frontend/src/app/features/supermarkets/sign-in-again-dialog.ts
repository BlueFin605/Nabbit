import { ChangeDetectionStrategy, Component, inject, signal, type OnDestroy } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { ConnectionService } from './connection-service';
import { describeOutcome, type OfferedAction } from './outcome-messages';
import { SignInStep, type SignInFailure } from './sign-in-step';
import { StoreStep, type StoreStepError } from './store-step';
import { supermarketLabel, type Credentials, type Store, type SupermarketId } from './supermarket-port';

export interface SignInAgainData {
  supermarket: SupermarketId;
}

export type SignInAgainAnswer = 'signed-in' | 'cancelled';

/**
 * S9: "Sign in to <Supermarket> again" (W5). Sign in opens step 1 over the dialog with the email from the phone
 * (Back returns to the question); the same email finishes at once, a different one runs step 2 first (D6). The
 * dialog closes with `signed-in` or `cancelled`. Pages never see the token: the service holds it.
 */
@Component({
  selector: 'app-sign-in-again-dialog',
  imports: [MatDialogModule, MatButtonModule, SignInStep, StoreStep],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title data-testid="again-title">Sign in to {{ label }} again</h2>
    <mat-dialog-content>
      @switch (view()) {
        @case ('ask') {
          <p data-testid="again-message">Your sign-in has expired. Nothing was sent.</p>
        }
        @case ('sign-in') {
          <app-sign-in-step [email]="email()" [busy]="busy()" [failure]="failure()" (submitted)="signIn($event)" />
        }
        @case ('store') {
          <p role="status" data-testid="again-store-intro">This is a different account. Choose your store.</p>
          <app-store-step
            [stores]="stores()"
            [loading]="loadingStores()"
            [error]="storeError()"
            [selectedStoreId]="selectedStoreId()"
            [busy]="busy()"
            (choose)="selectedStoreId.set($event)"
            (done)="finishStore()"
            (retry)="loadStores()"
          />
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (view() === 'ask') {
        <button mat-button type="button" data-testid="again-cancel" (click)="cancel()">Cancel</button>
        <button mat-flat-button type="button" cdkFocusInitial data-testid="again-sign-in" (click)="view.set('sign-in')">Sign in</button>
      } @else {
        <button mat-button type="button" data-testid="again-back" (click)="back()">Back</button>
      }
    </mat-dialog-actions>
  `,
})
export class SignInAgainDialog implements OnDestroy {
  private readonly data = inject<SignInAgainData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<SignInAgainDialog, SignInAgainAnswer>>(MatDialogRef);
  private readonly service = inject(ConnectionService);

  protected readonly label = supermarketLabel(this.data.supermarket);
  protected readonly view = signal<'ask' | 'sign-in' | 'store'>('ask');
  protected readonly email = signal('');
  protected readonly busy = signal(false);
  protected readonly failure = signal<SignInFailure | null>(null);
  protected readonly stores = signal<readonly Store[]>([]);
  protected readonly loadingStores = signal(false);
  protected readonly storeError = signal<StoreStepError | null>(null);
  protected readonly selectedStoreId = signal<string | null>(null);

  constructor() {
    void this.service.storedEmail(this.data.supermarket).then((e) => this.email.set(e ?? ''));
  }

  ngOnDestroy(): void {
    this.service.leave(this.data.supermarket);
  }

  protected cancel(): void {
    this.service.leave(this.data.supermarket);
    this.ref.close('cancelled');
  }

  protected back(): void {
    this.service.leave(this.data.supermarket);
    this.failure.set(null);
    this.view.set('ask');
  }

  protected async signIn(credentials: Credentials): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set(null);
    try {
      const sm = this.data.supermarket;
      const result = await this.service.signIn(sm, credentials.email, credentials.password);
      if (!result.ok) {
        if (!result.stale) this.failure.set({ outcome: result.outcome, message: result.message });
        return;
      }
      const next = await this.service.afterSignInAgain(sm);
      if (!next.ok) {
        if (!next.stale) this.failure.set({ outcome: next.outcome, message: next.message });
        return;
      }
      if (!next.needsStore) {
        this.ref.close('signed-in');
        return;
      }
      this.view.set('store');
      await this.loadStores();
    } finally {
      this.busy.set(false);
    }
  }

  protected async loadStores(): Promise<void> {
    this.loadingStores.set(true);
    this.storeError.set(null);
    const result = await this.service.loadStores(this.data.supermarket, 'session');
    this.loadingStores.set(false);
    if (result.ok) this.stores.set(result.stores);
    else if (!result.stale) this.storeError.set(this.errorOf(result.outcome, result.message, result.action));
  }

  protected async finishStore(): Promise<void> {
    const storeId = this.selectedStoreId();
    if (!storeId || this.busy()) return;
    this.busy.set(true);
    try {
      const result = await this.service.finishSetup(this.data.supermarket, 'new', storeId);
      if (result.ok) this.ref.close('signed-in');
      else if (!result.stale) this.storeError.set(this.errorOf(result.outcome, result.message, result.action));
    } finally {
      this.busy.set(false);
    }
  }

  private errorOf(outcome: string, message: string, action: OfferedAction): StoreStepError {
    return { message: message || describeOutcome(outcome).message, action: action === 'sign-in' ? 'try-again' : action };
  }
}
