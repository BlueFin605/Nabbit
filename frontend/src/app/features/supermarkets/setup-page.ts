import { ChangeDetectionStrategy, Component, computed, inject, input, signal, type OnDestroy, type OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ConnectionService, type SetupMode } from './connection-service';
import { describeOutcome, type OfferedAction } from './outcome-messages';
import { SignInStep, type SignInFailure } from './sign-in-step';
import { StoreStep, type StoreStepError } from './store-step';
import { SupermarketAccess } from './supermarket-access';
import { SUPERMARKETS, supermarketLabel, type Credentials, type Store, type SupermarketId } from './supermarket-port';

/**
 * S4: the two-step set-up (W1 to W3, W6). Step 1 signs in; step 2 picks the store; Done stores everything in one
 * write. In `store-only` mode (Change store) step 1 is already done and step 2 starts at once with the current
 * store marked. The page holds no token: the connection service does, and drops it when the page is left (D8).
 */
@Component({
  selector: 'app-setup-page',
  imports: [MatButtonModule, SignInStep, StoreStep],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; padding: 16px; max-width: 640px; box-sizing: border-box; }
    h1 { margin: 0 0 16px; font-size: 1.5rem; }
    h2 { margin: 24px 0 8px; font-size: 1.125rem; }
    .back { margin-bottom: 8px; min-height: 48px; }
    .announce { margin: 8px 0; }
  `,
  template: `
    <button mat-button type="button" class="back" data-testid="setup-back" (click)="back()">Back</button>
    <h1 data-testid="setup-title">{{ title() }}</h1>
    <div class="announce" role="status" aria-live="polite" data-testid="setup-status">{{ status() }}</div>
    @if (!known()) {
      <p data-testid="setup-unknown">This supermarket is not available.</p>
    } @else if (!available()) {
      <p data-testid="setup-unavailable">{{ label() }} is not available right now</p>
    } @else {
      <section aria-labelledby="step1-heading">
        <h2 id="step1-heading">Step 1: Sign in</h2>
        @if (signedIn()) {
          <p data-testid="step1-done">Signed in</p>
        } @else {
          <app-sign-in-step [email]="email()" [busy]="busy()" [failure]="failure()" (submitted)="signIn($event)" />
        }
      </section>
      <section aria-labelledby="step2-heading">
        <h2 id="step2-heading">Step 2: Choose your store</h2>
        <app-store-step
          [locked]="!signedIn()"
          [stores]="stores()"
          [loading]="loadingStores()"
          [error]="storeError()"
          [selectedStoreId]="selectedStoreId()"
          [currentStoreId]="currentStoreId()"
          [busy]="busy()"
          (choose)="selectedStoreId.set($event)"
          (done)="done()"
          (retry)="loadStores()"
          (signIn)="signInAgain()"
        />
      </section>
    }
  `,
})
export class SetupPage implements OnInit, OnDestroy {
  /** Bound from the route's `:supermarket` segment. */
  readonly supermarket = input<string | undefined>(undefined);

  private readonly service = inject(ConnectionService);
  private readonly access = inject(SupermarketAccess);

  protected readonly known = computed<SupermarketId | null>(() => {
    const p = this.supermarket();
    return SUPERMARKETS.find((s) => s === p) ?? null;
  });
  protected readonly label = computed(() => {
    const s = this.known();
    return s ? supermarketLabel(s) : 'Supermarket';
  });
  protected readonly title = computed(() => `Set up ${this.label()}`);

  protected readonly available = signal(true);
  protected readonly mode = signal<SetupMode>('new');
  protected readonly email = signal('');
  protected readonly signedIn = signal(false);
  protected readonly busy = signal(false);
  protected readonly status = signal('');
  protected readonly failure = signal<SignInFailure | null>(null);
  protected readonly stores = signal<readonly Store[]>([]);
  protected readonly loadingStores = signal(false);
  protected readonly storeError = signal<StoreStepError | null>(null);
  protected readonly selectedStoreId = signal<string | null>(null);
  protected readonly currentStoreId = signal<string | null>(null);

  private finished = false;

  ngOnInit(): void {
    const sm = this.known();
    if (!sm) return;
    this.available.set(this.service.isAvailable(sm));
    if (!this.available()) return;
    const request = this.access.setupRequest(sm);
    this.mode.set(request.mode);
    if (request.mode === 'store-only') {
      this.signedIn.set(true);
      void this.service.currentStore(sm).then((c) => {
        this.currentStoreId.set(c?.storeId ?? null);
        this.selectedStoreId.set(c?.storeId ?? null);
      });
      void this.loadStores();
    }
  }

  ngOnDestroy(): void {
    const sm = this.known();
    if (!sm) return;
    this.service.leave(sm);
    if (!this.finished) this.access.abandonPage(sm);
  }

  protected back(): void {
    const sm = this.known();
    this.finished = true;
    if (!sm) {
      this.access.goBack();
      return;
    }
    this.service.leave(sm);
    this.access.finishPage(sm, 'cancelled');
  }

  protected async signIn(credentials: Credentials): Promise<void> {
    const sm = this.known();
    if (!sm || this.busy()) return;
    this.busy.set(true);
    this.failure.set(null);
    this.status.set('Signing in...');
    try {
      const result = await this.service.signIn(sm, credentials.email, credentials.password);
      if (!result.ok) {
        if (result.stale) return;
        this.failure.set({ outcome: result.outcome, message: result.message });
        this.status.set(result.message);
        return;
      }
      this.email.set(credentials.email);
      this.signedIn.set(true);
      this.status.set('Signed in. Choose your store.');
    } finally {
      this.busy.set(false);
    }
    await this.loadStores();
  }

  protected async loadStores(): Promise<void> {
    const sm = this.known();
    if (!sm) return;
    this.loadingStores.set(true);
    this.storeError.set(null);
    const result = await this.service.loadStores(sm, this.mode() === 'store-only' ? 'stored' : 'session');
    this.loadingStores.set(false);
    if (result.ok) {
      this.stores.set(result.stores);
      return;
    }
    if (!result.stale) this.storeError.set(this.errorOf(result.outcome, result.message, result.action));
  }

  protected async done(): Promise<void> {
    const sm = this.known();
    const storeId = this.selectedStoreId();
    if (!sm || !storeId || this.busy()) return;
    this.busy.set(true);
    try {
      const result = await this.service.finishSetup(sm, this.mode(), storeId);
      if (!result.ok) {
        if (result.stale) return;
        this.storeError.set(this.errorOf(result.outcome, result.message, result.action));
        this.status.set(result.message);
        return;
      }
      this.status.set(`${this.label()} is set up`);
      this.finished = true;
      this.access.finishPage(sm, 'done');
    } finally {
      this.busy.set(false);
    }
  }

  /** The store step answered "signed out" while changing store: sign in again, then reload the list. */
  protected async signInAgain(): Promise<void> {
    const sm = this.known();
    if (!sm) return;
    if ((await this.access.signInAgain(sm)) === 'signed-in') await this.loadStores();
  }

  private errorOf(outcome: string, message: string, action: OfferedAction): StoreStepError {
    return { message: message || describeOutcome(outcome).message, action };
  }
}
