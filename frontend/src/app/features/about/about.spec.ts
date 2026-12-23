import { TestBed } from '@angular/core/testing';
import type { DiagnosticsSnapshot } from '../../core/native/diagnostics';
import { NATIVE_SHELL, type NativeShell } from '../../core/native/native-tokens';
import { About, describeUpdate } from './about';

function render(snapshot: DiagnosticsSnapshot | null): HTMLElement {
  const shell = snapshot ? ({ diagnostics: { snapshot: () => snapshot } } as unknown as NativeShell) : null;
  TestBed.configureTestingModule({ providers: [{ provide: NATIVE_SHELL, useValue: shell }] });
  const fixture = TestBed.createComponent(About);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('About (NFR10.1, NFR7.1)', () => {
  it('has one h1 and shows the app version, web part version and last update result', () => {
    const el = render({
      installedVersion: '1.0.10',
      webVersion: '1.0.12',
      lastUpdate: { kind: 'applied', version: '1.0.12' },
    });
    expect(el.querySelectorAll('h1')).toHaveLength(1);
    expect(el.querySelector('h1')!.textContent).toBe('About the app');
    expect(el.querySelector('[data-testid="about-app-version"]')!.textContent).toBe('1.0.10');
    expect(el.querySelector('[data-testid="about-web-version"]')!.textContent).toBe('1.0.12');
    expect(el.querySelector('[data-testid="about-last-update"]')!.textContent).toBe('Updated to 1.0.12');
  });

  it('says so when there has been no update', () => {
    const el = render({ installedVersion: '1.0.10', webVersion: '1.0.10', lastUpdate: null });
    expect(el.querySelector('[data-testid="about-last-update"]')!.textContent).toBe('No update yet');
  });

  it('shows a plain note in a browser', () => {
    const el = render(null);
    expect(el.querySelector('[data-testid="about-web-note"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="about-app-version"]')).toBeNull();
  });
});

describe('describeUpdate', () => {
  it.each([
    [{ kind: 'rolled-back', version: '1.0.13' } as const, 'Update 1.0.13 did not start and was rolled back'],
    [{ kind: 'refused', reason: 'untrusted-address' } as const, 'Update refused (untrusted-address)'],
    [{ kind: 'check-failed', reason: 'timeout' } as const, 'Update check failed (timeout)'],
  ])('words %j', (result, text) => expect(describeUpdate(result)).toBe(text));
});
