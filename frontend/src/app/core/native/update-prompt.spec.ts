import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { BROWSER_NAVIGATE } from '../auth/auth';
import { NATIVE_SHELL, type NativeShell } from './native-tokens';
import type { UpdateDecision } from './update-rules';
import { UpdateDialog } from './update-prompt';

const MANIFEST = { bundleVersion: '1.0.12', minNativeVersion: '1', url: 'u', checksum: 'c' };

function fakeShell(initial: UpdateDecision) {
  let decision = initial;
  let dismissed = false;
  const listeners: ((d: UpdateDecision) => void)[] = [];
  const apply = jest.fn().mockResolvedValue(undefined);
  const dismiss = jest.fn(() => {
    dismissed = true;
    listeners.forEach((l) => l(decision));
  });
  const shell = {
    updates: {
      decision: () => decision,
      promptVisible: () => !dismissed && decision.kind !== 'none',
      onChange: (l: (d: UpdateDecision) => void) => {
        listeners.push(l);
        return () => undefined;
      },
      apply,
      dismiss,
      start: () => Promise.resolve(),
    },
    diagnostics: {},
    start: () => undefined,
  } as unknown as NativeShell;
  return {
    shell,
    apply,
    dismiss,
    offer: (d: UpdateDecision) => {
      decision = d;
      listeners.forEach((l) => l(d));
    },
  };
}

async function create(initial: UpdateDecision) {
  const fake = fakeShell(initial);
  const open = jest.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({
    providers: [
      { provide: NATIVE_SHELL, useValue: fake.shell },
      { provide: BROWSER_NAVIGATE, useValue: open },
    ],
  });
  const fixture: ComponentFixture<UpdateDialog> = TestBed.createComponent(UpdateDialog);
  fixture.detectChanges();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const q = (id: string) => el.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  return { fixture, el, q, open, ...fake };
}

beforeEach(() => {
  environment.nativeApp = {
    scheme: 'com.bluefin605.nabbit',
    siteOrigin: 'https://nabbit.example.com',
    updateFolder: '/android/bundles/',
    logoutUri: 'com.bluefin605.nabbit://signout',
  };
});
afterEach(() => delete environment.nativeApp);

describe('UpdateDialog (S13, AC1.3.1, AC1.3.2, NFR7.1)', () => {
  it('shows nothing when no update was offered', async () => {
    const { el } = await create({ kind: 'none' });
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows nothing in a browser (no native shell)', () => {
    TestBed.configureTestingModule({});
    const fixture = TestBed.createComponent(UpdateDialog);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows an accessible dialog "A new version is ready" with Update now and Later', async () => {
    const { el, q } = await create({ kind: 'available', manifest: MANIFEST });
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = el.querySelector('#' + dialog.getAttribute('aria-labelledby'))!;
    expect(title.textContent).toBe('A new version is ready');
    expect(q('update-now')!.textContent.trim()).toBe('Update now');
    expect(q('update-later')!.textContent.trim()).toBe('Later');
    expect(q('update-get-app')).toBeNull();
  });

  it('Update now applies the update', async () => {
    const { q, apply } = await create({ kind: 'available', manifest: MANIFEST });
    q('update-now')!.click();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('shows "Install the new app file" with Get the app and Later when a newer install is needed', async () => {
    const { el, q, apply } = await create({ kind: 'native-required', manifest: MANIFEST });
    expect(el.querySelector('h2')!.textContent).toBe('Install the new app file');
    expect(el.textContent).toContain('This update needs a newer install.');
    expect(q('update-now')).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });

  it('Get the app opens the download page in the phone browser', async () => {
    const { q, open } = await create({ kind: 'native-required', manifest: MANIFEST });
    q('update-get-app')!.click();
    expect(open).toHaveBeenCalledWith('https://nabbit.example.com/android/');
  });

  it('Later closes the dialog', async () => {
    const { fixture, el, q, dismiss } = await create({ kind: 'available', manifest: MANIFEST });
    q('update-later')!.click();
    fixture.detectChanges();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('Escape acts as Later', async () => {
    const { fixture, el, dismiss } = await create({ kind: 'available', manifest: MANIFEST });
    el.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(dismiss).toHaveBeenCalled();
  });

  it('appears when an offer arrives after the screen was created', async () => {
    const { fixture, el, offer } = await create({ kind: 'none' });
    offer({ kind: 'available', manifest: MANIFEST });
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
  });
});
