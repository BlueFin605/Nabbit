import { LiveAnnouncer } from '@angular/cdk/a11y';
import { signal, type Provider } from '@angular/core';
import type { ListItem } from '@nabbit/recipe-core';
import { ApiClient } from '../../../core/api/api-client';
import { Auth, type AuthUser } from '../../../core/auth/auth';
import { ConnectionService, type ConnectionAnswer, type ConnectionView } from '../../supermarkets/connection-service';
import { SupermarketAccess, type SetupResult } from '../../supermarkets/supermarket-access';
import type { SignInAgainAnswer } from '../../supermarkets/sign-in-again-dialog';
import { SEND_PORT, type SupermarketId } from '../send-port';
import { SEND_CLOCK } from '../time-limit';
import { FakeClock, FakeSendApi, FakeSendPort, deferred, fakeRequest } from './send-fakes';

/** Plain TypeScript on purpose (no test-runner globals): the app compile includes this folder. */

export const ready = (connectionId = 'connection-1'): Extract<ConnectionAnswer, { state: 'ready' }> => ({
  state: 'ready',
  storeId: 'store-a',
  storeName: 'Store A',
  connectionId,
  request: fakeRequest,
});

export const view = (supermarket: SupermarketId, state: ConnectionView['state'] = 'ready'): ConnectionView => ({
  supermarket,
  available: true,
  state,
  storeName: state === 'not-set-up' ? null : 'Store A',
  clearPending: false,
});

export class FakeAccess {
  /** Used in order; with none left every ask answers ready. */
  readonly connections: ConnectionAnswer[] = [];
  signInAnswer: SignInAgainAnswer = 'signed-in';
  readonly calls: string[] = [];
  setup = deferred<SetupResult>();

  getConnection(supermarket: SupermarketId): Promise<ConnectionAnswer> {
    this.calls.push(`getConnection ${supermarket}`);
    return Promise.resolve(this.connections.shift() ?? ready());
  }

  markSignedOut(supermarket: SupermarketId, connectionId: string): Promise<void> {
    this.calls.push(`markSignedOut ${supermarket} ${connectionId}`);
    return Promise.resolve();
  }

  signInAgain(supermarket: SupermarketId): Promise<SignInAgainAnswer> {
    this.calls.push(`signInAgain ${supermarket}`);
    return Promise.resolve(this.signInAnswer);
  }

  startSetup(supermarket: SupermarketId, returnTo: string): Promise<SetupResult> {
    this.calls.push(`startSetup ${supermarket} ${returnTo}`);
    return this.setup.promise;
  }

  changeStore(supermarket: SupermarketId, returnTo: string): Promise<SetupResult> {
    this.calls.push(`changeStore ${supermarket} ${returnTo}`);
    return this.setup.promise;
  }

  count(prefix: string): number {
    return this.calls.filter((c) => c.startsWith(prefix)).length;
  }
}

export class FakeConnectionViews {
  list: ConnectionView[] = [view('new-world'), view('paknsave')];

  views(): Promise<ConnectionView[]> {
    return Promise.resolve(this.list);
  }
}

export class FakeAuth {
  readonly user = signal<AuthUser | null>({ userId: 'user-1', email: 'a@example.test', displayName: 'A' });
  returnUrl: string | null = null;

  rememberReturnUrl(url: string): void {
    this.returnUrl = url;
  }
}

export class FakeAnnouncer {
  readonly said: string[] = [];

  announce(message: string): Promise<void> {
    this.said.push(message);
    return Promise.resolve();
  }
}

export const listItem = (id: string, name: string, extra: Partial<ListItem> = {}): ListItem => ({
  id,
  name,
  category: 'Other',
  checked: false,
  ...extra,
});

export function sendWorld() {
  const clock = new FakeClock();
  const port = new FakeSendPort();
  const api = new FakeSendApi();
  const access = new FakeAccess();
  const views = new FakeConnectionViews();
  const auth = new FakeAuth();
  const announcer = new FakeAnnouncer();
  api.list = { ...api.list, items: [listItem('1', 'Milk'), listItem('2', 'Flour'), listItem('3', 'Butter', { checked: true })] };
  const providers: Provider[] = [
    { provide: SEND_CLOCK, useValue: clock },
    { provide: SEND_PORT, useValue: port },
    { provide: ApiClient, useValue: api },
    { provide: SupermarketAccess, useValue: access },
    { provide: ConnectionService, useValue: views },
    { provide: Auth, useValue: auth },
    { provide: LiveAnnouncer, useValue: announcer },
  ];
  return { clock, port, api, access, views, auth, announcer, providers };
}

export type SendWorld = ReturnType<typeof sendWorld>;
