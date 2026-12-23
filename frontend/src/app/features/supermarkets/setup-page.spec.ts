import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ConnectionService } from './connection-service';
import { SetupPage } from './setup-page';
import { SupermarketAccess } from './supermarket-access';
import type { Store } from './supermarket-port';

const stores: Store[] = [
  { storeId: 's1', storeName: 'Store One' },
  { storeId: 's2', storeName: 'Store Two' },
];

describe('SetupPage', () => {
  let fixture: ComponentFixture<SetupPage>;
  let service: Record<string, jest.Mock>;
  let access: Record<string, jest.Mock>;
  const root = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  };

  async function setup(opts: { supermarket?: string; available?: boolean; mode?: 'new' | 'store-only' } = {}) {
    service = {
      isAvailable: jest.fn(() => opts.available ?? true),
      signIn: jest.fn(() => Promise.resolve({ ok: true })),
      loadStores: jest.fn(() => Promise.resolve({ ok: true, stores })),
      finishSetup: jest.fn(() => Promise.resolve({ ok: true })),
      currentStore: jest.fn(() => Promise.resolve({ storeId: 's2', storeName: 'Store Two' })),
      leave: jest.fn(),
    };
    access = {
      setupRequest: jest.fn(() => ({ mode: opts.mode ?? 'new', returnTo: '/supermarkets' })),
      finishPage: jest.fn(),
      abandonPage: jest.fn(),
      signInAgain: jest.fn(() => Promise.resolve('signed-in')),
      goBack: jest.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ConnectionService, useValue: service },
        { provide: SupermarketAccess, useValue: access },
      ],
    });
    fixture = TestBed.createComponent(SetupPage);
    fixture.componentRef.setInput('supermarket', opts.supermarket ?? 'new-world');
    await settle();
  }

  async function signInWith(email = 'a@example.test', password = 'fake-pass') {
    (q('signin-email') as HTMLInputElement).value = email;
    (q('signin-password') as HTMLInputElement).value = password;
    q('signin-submit')!.click();
    await settle();
  }

  it('opens with two steps: step 1 open, step 2 locked with "Sign in first" (AC3.1.1)', async () => {
    await setup();
    expect(q('setup-title')!.tagName).toBe('H1');
    expect(q('setup-title')!.textContent).toBe('Set up New World');
    expect(q('signin-submit')).not.toBeNull();
    expect(q('store-locked')!.textContent).toBe('Sign in first');
    expect(service['loadStores']).not.toHaveBeenCalled();
  });

  it('signing in shows "Signed in", opens step 2 and announces it', async () => {
    await setup();
    await signInWith();
    expect(service['signIn']).toHaveBeenCalledWith('new-world', 'a@example.test', 'fake-pass');
    expect(q('step1-done')!.textContent).toBe('Signed in');
    expect(q('setup-status')!.textContent).toBe('Signed in. Choose your store.');
    expect(service['loadStores']).toHaveBeenCalledWith('new-world', 'session');
    expect(q('store-locked')).toBeNull();
    expect(root().textContent).toContain('Store One');
  });

  it('a refused sign-in shows the fixed message, keeps step 2 locked and calls no store list', async () => {
    await setup();
    service['signIn'].mockResolvedValue({ ok: false, outcome: 'refused', message: 'The supermarket did not accept that email and password.', action: 'try-again', stale: false });
    await signInWith();
    expect(q('signin-message')!.textContent).toContain('did not accept');
    expect(q('store-locked')).not.toBeNull();
    expect(service['loadStores']).not.toHaveBeenCalled();
  });

  it('a stale sign-in answer shows nothing', async () => {
    await setup();
    service['signIn'].mockResolvedValue({ ok: false, outcome: 'stale', message: '', action: 'close', stale: true });
    await signInWith();
    expect(q('signin-message')!.textContent.trim()).toBe('');
    expect(q('store-locked')).not.toBeNull();
  });

  it('a store list failure shows the message with Try again, which loads the list again', async () => {
    await setup();
    service['loadStores'].mockResolvedValueOnce({ ok: false, outcome: 'unreachable', message: 'No connection, or the supermarket can\'t be reached. Check your internet and try again.', action: 'try-again', stale: false });
    await signInWith();
    expect(q('store-error')!.textContent).toContain('Check your internet');
    q('store-retry')!.click();
    await settle();
    expect(service['loadStores']).toHaveBeenCalledTimes(2);
    expect(root().textContent).toContain('Store Two');
  });

  it('Done stays disabled until a store is picked, then finishes in one call and answers done', async () => {
    await setup();
    await signInWith();
    expect((q('store-done') as HTMLButtonElement).disabled).toBe(true);
    root().querySelectorAll<HTMLInputElement>('[data-testid="store-option"]')[1].click();
    await settle();
    q('store-done')!.click();
    await settle();
    expect(service['finishSetup']).toHaveBeenCalledWith('new-world', 'new', 's2');
    expect(q('setup-status')!.textContent).toBe('New World is set up');
    expect(access['finishPage']).toHaveBeenCalledWith('new-world', 'done');
  });

  it('a failed Done shows the message, stays on step 2 and does not answer done', async () => {
    await setup();
    await signInWith();
    service['finishSetup'].mockResolvedValue({ ok: false, outcome: 'storage', message: "We couldn't save this on your phone. Try again.", action: 'try-again', stale: false });
    root().querySelectorAll<HTMLInputElement>('[data-testid="store-option"]')[0].click();
    await settle();
    q('store-done')!.click();
    await settle();
    expect(q('setup-status')!.textContent).toBe("We couldn't save this on your phone. Try again.");
    expect(access['finishPage']).not.toHaveBeenCalled();
  });

  it('Back drops the token and answers cancelled', async () => {
    await setup();
    q('setup-back')!.click();
    expect(service['leave']).toHaveBeenCalledWith('new-world');
    expect(access['finishPage']).toHaveBeenCalledWith('new-world', 'cancelled');
  });

  it('leaving the screen any other way drops the token and answers cancelled without navigating', async () => {
    await setup();
    fixture.destroy();
    expect(service['leave']).toHaveBeenCalledWith('new-world');
    expect(access['abandonPage']).toHaveBeenCalledWith('new-world');
    expect(access['finishPage']).not.toHaveBeenCalled();
  });

  it('after Done, leaving does not answer cancelled a second time', async () => {
    await setup();
    await signInWith();
    root().querySelectorAll<HTMLInputElement>('[data-testid="store-option"]')[0].click();
    await settle();
    q('store-done')!.click();
    await settle();
    fixture.destroy();
    expect(access['abandonPage']).not.toHaveBeenCalled();
  });

  it('an adapter that is off shows "<Supermarket> is not available right now" and offers Back only', async () => {
    await setup({ available: false });
    expect(q('setup-unavailable')!.textContent).toBe('New World is not available right now');
    expect(q('signin-submit')).toBeNull();
    expect(q('setup-back')).not.toBeNull();
  });

  it('an unknown supermarket in the address shows a plain message', async () => {
    await setup({ supermarket: 'nope' });
    expect(q('setup-unknown')).not.toBeNull();
    expect(q('signin-submit')).toBeNull();
  });

  it('store-only mode (Change store): step 1 is already done, the stored list loads, the current store is marked and chosen', async () => {
    await setup({ mode: 'store-only', supermarket: 'paknsave' });
    expect(q('step1-done')!.textContent).toBe('Signed in');
    expect(service['loadStores']).toHaveBeenCalledWith('paknsave', 'stored');
    expect(root().textContent).toContain('Store Two (current store)');
    q('store-done')!.click();
    await settle();
    expect(service['finishSetup']).toHaveBeenCalledWith('paknsave', 'store-only', 's2');
  });

  it('store-only mode: a signed-out answer offers Sign in, which opens sign in again and then reloads the list', async () => {
    service = {};
    TestBed.resetTestingModule();
    const expired = { ok: false, outcome: 'signed-out', message: 'Your sign-in has expired. Nothing was sent.', action: 'sign-in', stale: false };
    await setup({ mode: 'store-only' });
    // the first list answered with the stores; make the next one (after signing in again) the interesting one
    service['loadStores'].mockResolvedValueOnce(expired);
    fixture.destroy();
    fixture = TestBed.createComponent(SetupPage);
    fixture.componentRef.setInput('supermarket', 'new-world');
    await settle();
    expect(q('store-error')!.textContent).toContain('sign-in has expired');
    q('store-sign-in')!.click();
    await settle();
    expect(access['signInAgain']).toHaveBeenCalledWith('new-world');
    expect(service['loadStores']).toHaveBeenCalledTimes(3);
    expect(q('store-error')).toBeNull();
  });
});
