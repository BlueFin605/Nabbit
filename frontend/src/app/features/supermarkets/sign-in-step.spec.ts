import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { LOCKOUT_WARNING } from './outcome-messages';
import { SignInStep, type SignInFailure } from './sign-in-step';
import type { Credentials } from './supermarket-port';

describe('SignInStep', () => {
  let fixture: ComponentFixture<SignInStep>;
  let submitted: Credentials[];
  const root = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const emailInput = () => q('signin-email') as HTMLInputElement;
  const passwordInput = () => q('signin-password') as HTMLInputElement;

  async function setup(email = '') {
    submitted = [];
    fixture = TestBed.createComponent(SignInStep);
    fixture.componentRef.setInput('email', email);
    fixture.componentInstance.submitted.subscribe((c) => submitted.push(c));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function fail(f: SignInFailure | null) {
    fixture.componentRef.setInput('failure', f);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const type = (email: string, password: string) => {
    emailInput().value = email;
    passwordInput().value = password;
  };
  const submit = async () => {
    q('signin-submit')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('has labelled Email and Password fields; the password uses the phone password type and manager (NFR7.1, SD14)', async () => {
    await setup();
    expect(root().querySelector('label[for="' + emailInput().id + '"]')!.textContent).toBe('Email');
    expect(root().querySelector('label[for="' + passwordInput().id + '"]')!.textContent).toBe('Password');
    expect(passwordInput().type).toBe('password');
    expect(passwordInput().getAttribute('autocomplete')).toBe('current-password');
  });

  it('starts with the email it was given', async () => {
    await setup('a@example.test');
    expect(emailInput().value).toBe('a@example.test');
  });

  it('empty fields give a message under the failing field and keep what was typed (D2)', async () => {
    await setup();
    type('a@example.test', '');
    await submit();
    expect(submitted).toEqual([]);
    expect(q('signin-password-error')!.textContent).toBe('Enter your password');
    expect(q('signin-email-error')).toBeNull();
    expect(passwordInput().getAttribute('aria-describedby')).toBe(q('signin-password-error')!.id);
    expect(emailInput().value).toBe('a@example.test');
    type('   ', 'fake-pass');
    await submit();
    expect(q('signin-email-error')!.textContent).toBe('Enter your email');
    expect(passwordInput().value).toBe('fake-pass');
  });

  it('submits the trimmed email and the password once, and empties the password field at once (D1, SD1)', async () => {
    await setup();
    type('  a@example.test ', 'fake-pass');
    await submit();
    expect(submitted).toEqual([{ email: 'a@example.test', password: 'fake-pass' }]);
    expect(passwordInput().value).toBe('');
    expect(root().innerHTML).not.toContain('fake-pass');
  });

  it('D13: shows no website sign-in link or mention (the switch is off and the route is not built)', async () => {
    await setup();
    await fail({ outcome: 'needs-code', message: "The supermarket asked for an extra code, which Nabbit can't take." });
    expect(root().textContent).not.toMatch(/website instead|Sign-in not working/i);
    expect(root().querySelectorAll('a').length).toBe(0);
  });

  it('shows the busy label and ignores a tap while busy (D7)', async () => {
    await setup();
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    expect(q('signin-submit')!.textContent.trim()).toBe('Signing in...');
    expect((q('signin-submit') as HTMLButtonElement).disabled).toBe(true);
    type('a@example.test', 'fake-pass');
    await submit();
    expect(submitted).toEqual([]);
  });

  it('shows the fixed failure message in a polite status region', async () => {
    await setup();
    await fail({ outcome: 'refused', message: 'The supermarket did not accept that email and password.' });
    expect(q('signin-message')!.getAttribute('aria-live')).toBe('polite');
    expect(q('signin-message')!.textContent).toContain('did not accept');
  });

  it('after three refusals in a row the message becomes the lockout warning (SD9, NFR3.8)', async () => {
    await setup();
    const refused = () => ({ outcome: 'refused', message: 'The supermarket did not accept that email and password.' });
    await fail(refused());
    await fail(refused());
    expect(q('signin-message')!.textContent).not.toContain(LOCKOUT_WARNING);
    await fail(refused());
    expect(q('signin-message')!.textContent).toContain(LOCKOUT_WARNING);
  });

  it('a different failure breaks the run, so the count starts again', async () => {
    await setup();
    const refused = () => ({ outcome: 'refused', message: 'no' });
    await fail(refused());
    await fail(refused());
    await fail({ outcome: 'unreachable', message: 'Offline message' });
    await fail(refused());
    await fail(refused());
    expect(q('signin-message')!.textContent).not.toContain(LOCKOUT_WARNING);
  });

  it('a new screen starts the count at zero (leaving the step resets it)', async () => {
    await setup();
    for (let i = 0; i < 3; i++) await fail({ outcome: 'refused', message: 'no' });
    TestBed.resetTestingModule();
    await setup();
    await fail({ outcome: 'refused', message: 'no' });
    expect(q('signin-message')!.textContent).not.toContain(LOCKOUT_WARNING);
  });
});
