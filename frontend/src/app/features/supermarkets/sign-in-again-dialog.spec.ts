import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ConnectionService } from './connection-service';
import { SignInAgainDialog } from './sign-in-again-dialog';

const stores = [
  { storeId: 's1', storeName: 'Store One' },
  { storeId: 's2', storeName: 'Store Two' },
];

describe('SignInAgainDialog', () => {
  let fixture: ComponentFixture<SignInAgainDialog>;
  let close: jest.Mock;
  let service: Record<string, jest.Mock>;
  const root = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  };

  async function setup() {
    close = jest.fn();
    service = {
      storedEmail: jest.fn(() => Promise.resolve('a@example.test')),
      signIn: jest.fn(() => Promise.resolve({ ok: true })),
      afterSignInAgain: jest.fn(() => Promise.resolve({ ok: true, needsStore: false })),
      loadStores: jest.fn(() => Promise.resolve({ ok: true, stores })),
      finishSetup: jest.fn(() => Promise.resolve({ ok: true })),
      leave: jest.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { supermarket: 'new-world' } },
        { provide: MatDialogRef, useValue: { close } },
        { provide: ConnectionService, useValue: service },
      ],
    });
    fixture = TestBed.createComponent(SignInAgainDialog);
    await settle();
  }

  async function submit(email: string, password = 'fake-pass') {
    (q('signin-email') as HTMLInputElement).value = email;
    (q('signin-password') as HTMLInputElement).value = password;
    q('signin-submit')!.click();
    await settle();
  }

  it('says "Sign in to <Supermarket> again" and that nothing was sent, with Sign in and Cancel', async () => {
    await setup();
    expect(q('again-title')!.textContent).toBe('Sign in to New World again');
    expect(q('again-message')!.textContent).toBe('Your sign-in has expired. Nothing was sent.');
    expect(q('again-sign-in')).not.toBeNull();
    expect(q('again-cancel')).not.toBeNull();
  });

  it('starts focus on Sign in (AC3.2.1)', async () => {
    await setup();
    expect(q('again-sign-in')!.hasAttribute('cdkfocusinitial')).toBe(true);
    expect(q('again-cancel')!.hasAttribute('cdkfocusinitial')).toBe(false);
  });

  it('Cancel answers cancelled and writes nothing (AC3.2.3)', async () => {
    await setup();
    q('again-cancel')!.click();
    expect(close).toHaveBeenCalledWith('cancelled');
    expect(service['signIn']).not.toHaveBeenCalled();
    expect(service['finishSetup']).not.toHaveBeenCalled();
  });

  it('Sign in opens the sign-in step with the email from the phone filled in', async () => {
    await setup();
    q('again-sign-in')!.click();
    await settle();
    expect((q('signin-email') as HTMLInputElement).value).toBe('a@example.test');
    expect(q('again-sign-in')).toBeNull();
  });

  it('Back from the sign-in step returns to the question; Cancel is still there', async () => {
    await setup();
    q('again-sign-in')!.click();
    await settle();
    q('again-back')!.click();
    await settle();
    expect(q('again-message')).not.toBeNull();
    expect(q('again-cancel')).not.toBeNull();
    expect(service['leave']).toHaveBeenCalledWith('new-world');
  });

  it('the same account answers signed-in without a store step', async () => {
    await setup();
    q('again-sign-in')!.click();
    await settle();
    await submit('a@example.test');
    expect(service['signIn']).toHaveBeenCalledWith('new-world', 'a@example.test', 'fake-pass');
    expect(close).toHaveBeenCalledWith('signed-in');
    expect(service['loadStores']).not.toHaveBeenCalled();
  });

  it('a different account runs the store step first, then answers signed-in after Done (D6)', async () => {
    await setup();
    service['afterSignInAgain'].mockResolvedValue({ ok: true, needsStore: true });
    q('again-sign-in')!.click();
    await settle();
    await submit('other@example.test');
    expect(close).not.toHaveBeenCalled();
    expect(q('again-store-intro')).not.toBeNull();
    expect(service['loadStores']).toHaveBeenCalledWith('new-world', 'session');
    root().querySelectorAll<HTMLInputElement>('[data-testid="store-option"]')[1].click();
    await settle();
    q('store-done')!.click();
    await settle();
    expect(service['finishSetup']).toHaveBeenCalledWith('new-world', 'new', 's2');
    expect(close).toHaveBeenCalledWith('signed-in');
  });

  it('a refused sign-in shows the fixed message and keeps the dialog open', async () => {
    await setup();
    service['signIn'].mockResolvedValue({ ok: false, outcome: 'refused', message: 'The supermarket did not accept that email and password.', action: 'try-again', stale: false });
    q('again-sign-in')!.click();
    await settle();
    await submit('a@example.test');
    expect(q('signin-message')!.textContent).toContain('did not accept');
    expect(close).not.toHaveBeenCalled();
  });

  it('drops the held token when the dialog is destroyed', async () => {
    await setup();
    fixture.destroy();
    expect(service['leave']).toHaveBeenCalledWith('new-world');
  });
});
