import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, inject, signal, type OnInit } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ConnectionService, type ConnectionView } from './connection-service';
import { DisconnectDialog, type DisconnectAnswer, type DisconnectDialogData } from './disconnect-dialog';
import { DISCONNECTED_CLEAR_FAILED_MESSAGE } from './outcome-messages';
import { SupermarketAccess } from './supermarket-access';
import { SupermarketRow } from './supermarket-row';
import { supermarketLabel, type SupermarketId } from './supermarket-port';

/**
 * S12: the Supermarkets screen (W7, W8). One block per supermarket, built from the phone's storage with no network
 * call. After any action the row is refreshed, focus goes to a sensible button of that row, and the change is
 * announced politely.
 */
@Component({
  selector: 'app-supermarkets-page',
  imports: [SupermarketRow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; padding: 16px; max-width: 640px; box-sizing: border-box; }
    h1 { margin: 0 0 16px; font-size: 1.5rem; }
    .announce { min-height: 1.5em; margin: 0 0 8px; }
  `,
  template: `
    <h1 data-testid="supermarkets-title">Supermarkets</h1>
    <div class="announce" role="status" aria-live="polite" data-testid="supermarkets-message">{{ message() }}</div>
    @for (v of views(); track v.supermarket) {
      <app-supermarket-row
        [view]="v"
        [busy]="!!busy()[v.supermarket]"
        (setUp)="setUp(v.supermarket)"
        (changeStore)="changeStore(v.supermarket)"
        (signIn)="signIn(v.supermarket)"
        (disconnect)="disconnect(v)"
        (clearChoices)="clearChoices(v.supermarket)"
      />
    }
  `,
})
export class SupermarketsPage implements OnInit {
  private readonly service = inject(ConnectionService);
  private readonly access = inject(SupermarketAccess);
  private readonly dialog = inject(MatDialog);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly views = signal<ConnectionView[]>([]);
  protected readonly busy = signal<Partial<Record<SupermarketId, boolean>>>({});
  protected readonly message = signal('');

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    this.views.set(await this.service.views());
    const announced = this.access.takeAnnouncement();
    if (announced) this.message.set(announced);
  }

  private setBusy(supermarket: SupermarketId, value: boolean): void {
    this.busy.update((b) => ({ ...b, [supermarket]: value }));
  }

  /** Runs one action with the row busy; a second tap while it runs does nothing (D7). */
  private async run(supermarket: SupermarketId, action: () => Promise<string | null>): Promise<void> {
    if (this.busy()[supermarket]) return;
    this.setBusy(supermarket, true);
    try {
      const announce = await action();
      this.views.set(await this.service.views());
      if (announce) this.message.set(announce);
    } finally {
      this.setBusy(supermarket, false);
    }
    this.focusRow(supermarket);
  }

  private focusRow(supermarket: SupermarketId): void {
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`[data-testid="row-${supermarket}"] button:not([disabled])`)?.focus(),
      { injector: this.injector },
    );
  }

  protected setUp(supermarket: SupermarketId): Promise<void> {
    return this.run(supermarket, async () => ((await this.access.startSetup(supermarket)) === 'done' ? `${supermarketLabel(supermarket)} set up` : null));
  }

  protected changeStore(supermarket: SupermarketId): Promise<void> {
    return this.run(supermarket, async () => ((await this.access.changeStore(supermarket)) === 'done' ? `${supermarketLabel(supermarket)} store changed` : null));
  }

  protected signIn(supermarket: SupermarketId): Promise<void> {
    return this.run(supermarket, async () => ((await this.access.signInAgain(supermarket)) === 'signed-in' ? `${supermarketLabel(supermarket)} signed in` : null));
  }

  protected async disconnect(view: ConnectionView): Promise<void> {
    const supermarket = view.supermarket;
    if (this.busy()[supermarket]) return;
    const data: DisconnectDialogData = { supermarket, storeName: view.storeName };
    const ref = this.dialog.open<DisconnectDialog, DisconnectDialogData, DisconnectAnswer>(DisconnectDialog, { data, autoFocus: 'first-tabbable' });
    const answer = await new Promise<DisconnectAnswer | undefined>((resolve) => ref.afterClosed().subscribe(resolve));
    if (!answer) {
      this.focusRow(supermarket);
      return;
    }
    await this.run(supermarket, async () => {
      const result = await this.service.disconnect(supermarket, answer.clearChoices);
      if (!result.disconnected) return result.ignored ? null : result.message;
      return result.clearFailed ? DISCONNECTED_CLEAR_FAILED_MESSAGE : `${supermarketLabel(supermarket)} disconnected`;
    });
  }

  protected clearChoices(supermarket: SupermarketId): Promise<void> {
    return this.run(supermarket, async () => {
      const result = await this.service.clearChoices(supermarket);
      return result.ok ? 'Remembered choices cleared' : result.stale ? null : result.message;
    });
  }
}
