import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { ConnectionService, type ConnectionAnswer, type SetupMode } from './connection-service';
import { describeUnavailable } from './outcome-messages';
import { SignInAgainDialog, type SignInAgainAnswer, type SignInAgainData } from './sign-in-again-dialog';
import { supermarketLabel, type SupermarketId } from './supermarket-port';

export type SetupResult = 'done' | 'cancelled';

interface SetupRequest {
  mode: SetupMode;
  returnTo: string;
  resolve: (result: SetupResult) => void;
}

/** Where the pages go when no caller asked for something else. */
export const SUPERMARKETS_ROUTE = '/supermarkets';

/**
 * The connection answer the send flow uses (contract C5, as amended by U5): the read side from the connection
 * service, plus the calls that open screens and answer `done`, `cancelled` or `signed-in`. The callers own what
 * comes next; this never navigates to a screen of the send flow, it goes back to the address the caller gave.
 */
@Injectable({ providedIn: 'root' })
export class SupermarketAccess {
  private readonly service = inject(ConnectionService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);
  private readonly requests = new Map<SupermarketId, SetupRequest>();
  private announcement: string | null = null;

  getConnection(supermarket: SupermarketId): Promise<ConnectionAnswer> {
    return this.service.getConnection(supermarket);
  }

  markSignedOut(supermarket: SupermarketId, connectionId: string): Promise<void> {
    return this.service.markSignedOut(supermarket, connectionId);
  }

  /** S9 over whatever is open. Answers `signed-in` or `cancelled`. */
  async signInAgain(supermarket: SupermarketId): Promise<SignInAgainAnswer> {
    const data: SignInAgainData = { supermarket };
    const ref = this.dialog.open<SignInAgainDialog, SignInAgainData, SignInAgainAnswer>(SignInAgainDialog, { data, autoFocus: 'first-tabbable' });
    return new Promise<SignInAgainAnswer>((resolve) => {
      ref.afterClosed().subscribe((answer) => resolve(answer ?? 'cancelled'));
    });
  }

  /** W1: opens the two-step set-up. */
  startSetup(supermarket: SupermarketId, returnTo: string = SUPERMARKETS_ROUTE): Promise<SetupResult> {
    return this.open(supermarket, 'new', returnTo);
  }

  /** W6: checks first (sign in again if it expired), then opens step 2 only. */
  async changeStore(supermarket: SupermarketId, returnTo: string = SUPERMARKETS_ROUTE): Promise<SetupResult> {
    let answer = await this.getConnection(supermarket);
    if (answer.state === 'sign-in-needed') {
      if ((await this.signInAgain(supermarket)) !== 'signed-in') return 'cancelled';
      answer = await this.getConnection(supermarket);
    }
    if (answer.state === 'unavailable') {
      this.snack.open(describeUnavailable(answer.reason).message, 'Close');
      return 'cancelled';
    }
    if (answer.state === 'sign-in-needed') return 'cancelled';
    if (answer.state === 'not-set-up') return this.startSetup(supermarket, returnTo);
    return this.open(supermarket, 'store-only', returnTo);
  }

  private open(supermarket: SupermarketId, mode: SetupMode, returnTo: string): Promise<SetupResult> {
    this.requests.get(supermarket)?.resolve('cancelled');
    return new Promise<SetupResult>((resolve) => {
      this.requests.set(supermarket, { mode, returnTo, resolve });
      void this.router.navigate([SUPERMARKETS_ROUTE, supermarket, 'setup']);
    });
  }

  // ---- used by the pages ------------------------------------------------------------------------------------

  /** What the set-up page was asked to do; a page opened by address alone is a plain set-up. */
  setupRequest(supermarket: SupermarketId): { mode: SetupMode; returnTo: string } {
    const r = this.requests.get(supermarket);
    return { mode: r?.mode ?? 'new', returnTo: r?.returnTo ?? SUPERMARKETS_ROUTE };
  }

  /** The page is done (Done or Back): answer the caller and go back to the address it gave. */
  finishPage(supermarket: SupermarketId, result: SetupResult): void {
    const r = this.requests.get(supermarket);
    this.requests.delete(supermarket);
    if (result === 'done') this.announcement = `${supermarketLabel(supermarket)} set up`;
    r?.resolve(result);
    // Replaced, so the phone's Back does not reopen the set-up page.
    void this.router.navigateByUrl(r?.returnTo ?? SUPERMARKETS_ROUTE, { replaceUrl: true });
  }

  /** Back from a page that has no supermarket to answer for. */
  goBack(): void {
    void this.router.navigateByUrl(SUPERMARKETS_ROUTE);
  }

  /** The page was closed some other way: answer `cancelled` and do not navigate. */
  abandonPage(supermarket: SupermarketId): void {
    const r = this.requests.get(supermarket);
    this.requests.delete(supermarket);
    r?.resolve('cancelled');
  }

  /** The Supermarkets screen announces what just happened once (for example "New World set up"). */
  takeAnnouncement(): string | null {
    const a = this.announcement;
    this.announcement = null;
    return a;
  }
}
