import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Auth, type AuthUser } from '../auth/auth';
import { UNITS_STORAGE, UnitsPreference } from '../units/units-preference';
import { AvatarMenu, avatarColour, avatarInitial } from './avatar-menu';

describe('avatarInitial', () => {
  it('uses the display name first, uppercased', () => {
    expect(avatarInitial({ displayName: 'dean', email: 'zed@x.com' })).toBe('D');
  });
  it('falls back to email when the display name is empty or blank', () => {
    expect(avatarInitial({ displayName: '', email: 'zed@x.com' })).toBe('Z');
    expect(avatarInitial({ displayName: '   ', email: 'zed@x.com' })).toBe('Z');
    expect(avatarInitial({ email: 'zed@x.com' })).toBe('Z');
  });
  it('falls back to ? for null or empty users', () => {
    expect(avatarInitial(null)).toBe('?');
    expect(avatarInitial({ displayName: '', email: '' })).toBe('?');
    expect(avatarInitial({})).toBe('?');
  });
  it('keeps a whole astral character', () => {
    expect(avatarInitial({ displayName: '\u{1F600} Grin' })).toBe('\u{1F600}');
  });
});

describe('avatarColour', () => {
  it('is stable for the same id and usually differs between ids', () => {
    expect(avatarColour('user-1')).toBe(avatarColour('user-1'));
    expect(avatarColour('user-1')).not.toBe(avatarColour('user-2'));
  });
  it('is an hsl() string', () => {
    expect(avatarColour('abc')).toMatch(/^hsl\(\d{1,3}, \d{1,3}%, \d{1,3}%\)$/);
    expect(avatarColour('')).toMatch(/^hsl\(/);
  });
  it('gives white text at least 4.5:1 contrast for every hue 0..359', () => {
    const lum = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    function hslToLum(h: number, s: number, l: number): number {
      const a = s * Math.min(l, 1 - l);
      const f = (n: number) => {
        const k = (n + h / 30) % 12;
        return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      };
      return 0.2126 * lum(f(0)) + 0.7152 * lum(f(8)) + 0.0722 * lum(f(4));
    }
    // Take the saturation/lightness the implementation really emits, then sweep every hue.
    const m = /^hsl\((\d+), (\d+)%, (\d+)%\)$/.exec(avatarColour('x'))!;
    for (let hue = 0; hue < 360; hue++) {
      const contrast = 1.05 / (hslToLum(hue, +m[2] / 100, +m[3] / 100) + 0.05);
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('maps ids to hues within 0..359', () => {
    for (let id = 0; id < 500; id++) {
      const hue = +/^hsl\((\d+),/.exec(avatarColour(`id-${id}`))![1];
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
  });
});

@Component({
  imports: [AvatarMenu],
  template: `
    <button id="outside" type="button">outside</button>
    <app-avatar-menu [closeRequested]="nav()" (signOut)="signedOut = signedOut + 1" />
  `,
})
class Host {
  nav = signal(0);
  signedOut = 0;
}

describe('AvatarMenu', () => {
  const user = signal<AuthUser | null>({ userId: 'u1', email: 'dev@example.com', displayName: 'Local Dev User' });
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let store: Map<string, string>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const btn = () => el().querySelector<HTMLButtonElement>('button.avatar-btn')!;
  const menu = () => el().querySelector<HTMLElement>('[role="menu"]');
  const popover = () => el().querySelector<HTMLElement>('.popover');
  const item = () => el().querySelector<HTMLButtonElement>('button.signout');
  const unitsRow = () => el().querySelector<HTMLButtonElement>('.units-row');
  const radios = () => Array.from(el().querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
  const back = () => el().querySelector<HTMLButtonElement>('.back-row');
  const checked = () => radios().filter((r) => r.getAttribute('aria-checked') === 'true');
  const press = (k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    (document.activeElement as HTMLElement).dispatchEvent(e);
    return e;
  };
  async function openUnits() {
    await open();
    unitsRow()!.click();
    await settle();
  }

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  async function open() {
    btn().click();
    await settle();
  }

  beforeEach(async () => {
    user.set({ userId: 'u1', email: 'dev@example.com', displayName: 'Local Dev User' });
    store = new Map<string, string>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Auth, useValue: { user } },
        {
          provide: UNITS_STORAGE,
          useValue: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
        },
        { provide: LiveAnnouncer, useValue: { announce: jest.fn().mockResolvedValue(undefined) } },
      ],
    });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    document.body.appendChild(el());
    await settle();
  });
  afterEach(() => el().remove());

  it('renders the initial with accessible button attributes, closed by default', () => {
    expect(btn().textContent.trim()).toBe('L');
    expect(btn().getAttribute('aria-label')).toBe('Account menu');
    expect(btn().getAttribute('aria-haspopup')).toBe('menu');
    expect(btn().getAttribute('aria-expanded')).toBe('false');
    expect(btn().style.backgroundColor).not.toBe('');
    expect(menu()).toBeNull();
  });

  it('renders ? with no user', async () => {
    user.set(null);
    await settle();
    expect(btn().textContent.trim()).toBe('?');
  });

  it('opens on click showing name, email and a Sign out menuitem, and moves focus into the menu', async () => {
    await open();
    expect(btn().getAttribute('aria-expanded')).toBe('true');
    expect(menu()).not.toBeNull();
    expect(popover()!.textContent).toContain('Local Dev User');
    expect(popover()!.textContent).toContain('dev@example.com');
    expect(menu()!.textContent).not.toContain('dev@example.com');
    expect(menu()!.querySelectorAll('[role="menuitem"]').length).toBe(4);
    expect(menu()!.querySelector('a[role="menuitem"]')!.getAttribute('href')).toBe('/help');
    expect(menu()!.getAttribute('aria-labelledby')).toBe(btn().id);
    expect(btn().getAttribute('aria-controls')).toBe(menu()!.id);
    expect(item()!.textContent).toContain('Sign out');
    expect(document.activeElement).toBe(item());
  });

  it('toggles closed on a second click and returns focus to the button', async () => {
    await open();
    btn().click();
    await settle();
    expect(menu()).toBeNull();
    expect(btn().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(btn());
  });

  it('closes on Escape and returns focus to the button', async () => {
    await open();
    item()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(btn());
  });

  it('moves between menu items with arrow keys, Home and End (wrapping), so Help is reachable', async () => {
    await open();
    const help = el().querySelector<HTMLElement>('a[role="menuitem"]')!;
    const key = (k: string) => {
      const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
      (document.activeElement as HTMLElement).dispatchEvent(e);
      return e;
    };
    expect(document.activeElement).toBe(item());
    expect(key('ArrowUp').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el().querySelector('[data-testid="android-link"]'));
    key('ArrowUp');
    expect(document.activeElement).toBe(help);
    key('ArrowUp');
    expect(document.activeElement).toBe(unitsRow());
    key('ArrowUp');
    expect(document.activeElement).toBe(item());
    key('ArrowDown');
    expect(document.activeElement).toBe(unitsRow());
    key('End');
    expect(document.activeElement).toBe(item());
    key('Home');
    expect(document.activeElement).toBe(unitsRow());
    expect(menu()).not.toBeNull();
  });

  it('closes on an outside click without stealing focus', async () => {
    await open();
    const outside = el().querySelector<HTMLButtonElement>('#outside')!;
    outside.focus();
    outside.click();
    await settle();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(outside);
  });

  it('does not close on a click inside the popover', async () => {
    await open();
    popover()!.click();
    await settle();
    expect(menu()).not.toBeNull();
    el().querySelector<HTMLElement>('.name')!.click();
    await settle();
    expect(menu()).not.toBeNull();
  });

  it('closes when Tab leaves the menu', async () => {
    await open();
    item()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await settle();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(btn());
  });

  it('closes when closeRequested changes, on every change', async () => {
    await open();
    host.nav.set(1);
    await settle();
    expect(menu()).toBeNull();
    await open();
    host.nav.set(2);
    await settle();
    expect(menu()).toBeNull();
  });

  it('stays open when closeRequested is set to the same value', async () => {
    await open();
    host.nav.set(0);
    await settle();
    expect(menu()).not.toBeNull();
  });

  it('emits signOut and closes when Sign out is clicked', async () => {
    await open();
    item()!.click();
    await settle();
    expect(host.signedOut).toBe(1);
    expect(menu()).toBeNull();
  });

  it('only listens for document clicks while open', async () => {
    const add = jest.spyOn(document, 'addEventListener');
    const remove = jest.spyOn(document, 'removeEventListener');
    const clicks = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls.filter((c) => c[0] === 'click').length;
    await open();
    expect(clicks(add)).toBe(1);
    btn().click();
    await settle();
    expect(clicks(remove)).toBe(1);
    add.mockRestore();
    remove.mockRestore();
  });

  it('works with an Auth that only exposes user (no other Auth calls)', async () => {
    await open();
    item()!.click();
    await settle();
    expect(host.signedOut).toBe(1);
  });

  it('handles long names and emails: full values are present in the popover', async () => {
    const longName = 'Bartholomew '.repeat(12).trim();
    const longEmail = `${'very.long.address'.repeat(8)}@example.com`;
    user.set({ userId: 'u2', email: longEmail, displayName: longName });
    await open();
    expect(popover()!.textContent).toContain(longName);
    expect(popover()!.textContent).toContain(longEmail);
  });

  describe('Units submenu', () => {
    it('orders the top-level rows Units, Help, Get the Android app, Sign out', async () => {
      await open();
      const rows = Array.from(menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      expect(rows.length).toBe(4);
      expect(rows[0]).toBe(unitsRow());
      expect(rows[1].textContent).toContain('Help');
      expect(rows[2].textContent).toContain('Get the Android app');
      expect(rows[3]).toBe(item());
    });

    it('gives the Units row its roles, text and accessible name', async () => {
      await open();
      const row = unitsRow()!;
      expect(row.getAttribute('role')).toBe('menuitem');
      expect(row.getAttribute('aria-haspopup')).toBe('menu');
      expect(row.getAttribute('aria-expanded')).toBe('false');
      expect(row.textContent).toContain('Units: As written');
      expect(row.getAttribute('aria-label')).toBe('Units, As written');
    });

    it('opens on click and focuses the checked radio', async () => {
      await openUnits();
      expect(radios().map((r) => r.textContent.replace('✓', '').trim())).toEqual(['Metric', 'Imperial', 'As written']);
      expect(document.activeElement).toBe(checked()[0]);
    });

    it('shows Back then three radios in a menu labelled Units, without name and email', async () => {
      await openUnits();
      expect(menu()!.getAttribute('aria-label')).toBe('Units');
      expect(menu()!.hasAttribute('aria-labelledby')).toBe(false);
      expect(popover()!.querySelector('.who')).toBeNull();
      expect(popover()!.textContent).not.toContain('dev@example.com');
      expect(back()!.getAttribute('aria-label')).toBe('Back to account menu');
      expect(back()!.textContent).toContain('Units');
      expect(radios().length).toBe(3);
      expect(menu()!.querySelector('.signout')).toBeNull();
      expect(menu()!.firstElementChild).toBe(back());
    });

    it('keeps aria-controls pointing at an existing element in both views', async () => {
      await open();
      expect(document.getElementById(btn().getAttribute('aria-controls')!)).toBe(menu());
      unitsRow()!.click();
      await settle();
      const target = document.getElementById(btn().getAttribute('aria-controls')!);
      expect(target).not.toBeNull();
      expect(target).toBe(menu());
    });

    it('flags exactly one radio as checked, with a visible check mark', async () => {
      await openUnits();
      expect(checked().length).toBe(1);
      expect(checked()[0].textContent).toContain('✓');
      expect(radios().filter((r) => r.textContent.includes('✓')).length).toBe(1);
    });

    it('opens from the Units row with Enter, Space and ArrowRight', async () => {
      for (const k of ['Enter', ' ', 'ArrowRight']) {
        await open();
        unitsRow()!.focus();
        if (k === 'ArrowRight') {
          expect(press(k).defaultPrevented).toBe(true);
        } else {
          unitsRow()!.click(); // a button turns Enter and Space into a click
        }
        await settle();
        expect(menu()!.getAttribute('aria-label')).toBe('Units');
        expect(document.activeElement).toBe(checked()[0]);
        btn().click();
        await settle();
      }
    });

    it('does not open the submenu on ArrowRight from another row', async () => {
      await open();
      press('ArrowRight');
      await settle();
      expect(unitsRow()).not.toBeNull();
    });

    it('chooses a mode, stays open on the submenu, moves the check and keeps focus on the row', async () => {
      await openUnits();
      const imperial = radios()[1];
      imperial.focus();
      imperial.click();
      await settle();
      expect(TestBed.inject(UnitsPreference).mode()).toBe('imperial');
      expect(store.get('nabbit.unitMode')).toBe('imperial');
      expect(menu()!.getAttribute('aria-label')).toBe('Units');
      expect(checked()).toEqual([radios()[1]]);
      expect(document.activeElement).toBe(radios()[1]);
    });

    it('shows a mode set elsewhere on the Units row', async () => {
      TestBed.inject(UnitsPreference).setMode('metric');
      await open();
      expect(unitsRow()!.textContent).toContain('Units: Metric');
      expect(unitsRow()!.getAttribute('aria-label')).toBe('Units, Metric');
    });

    it('moves with arrows, Home and End within the submenu, radios included, wrapping', async () => {
      await openUnits();
      expect(document.activeElement).toBe(radios()[2]);
      press('ArrowDown');
      expect(document.activeElement).toBe(back());
      press('ArrowUp');
      expect(document.activeElement).toBe(radios()[2]);
      press('Home');
      expect(document.activeElement).toBe(back());
      press('End');
      expect(document.activeElement).toBe(radios()[2]);
      press('ArrowUp');
      expect(document.activeElement).toBe(radios()[1]);
    });

    it('returns to the top level on ArrowLeft and focuses the Units row', async () => {
      await openUnits();
      press('ArrowLeft');
      await settle();
      expect(unitsRow()).not.toBeNull();
      expect(document.activeElement).toBe(unitsRow());
    });

    it('returns to the top level on Back and focuses the Units row', async () => {
      await openUnits();
      back()!.click();
      await settle();
      expect(radios().length).toBe(0);
      expect(popover()!.querySelector('.who')).not.toBeNull();
      expect(document.activeElement).toBe(unitsRow());
    });

    it('returns on the first Esc and closes with focus on the avatar button on the second', async () => {
      await openUnits();
      press('Escape');
      await settle();
      expect(menu()).not.toBeNull();
      expect(radios().length).toBe(0);
      expect(document.activeElement).toBe(unitsRow());
      press('Escape');
      await settle();
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(btn());
    });

    it('closes on Tab from the submenu and starts at the top level next time', async () => {
      await openUnits();
      press('Tab');
      await settle();
      expect(menu()).toBeNull();
      await open();
      expect(unitsRow()).not.toBeNull();
      expect(radios().length).toBe(0);
    });

    it('closes on an outside click from the submenu and resets to the top level', async () => {
      await openUnits();
      el().querySelector<HTMLButtonElement>('#outside')!.click();
      await settle();
      expect(menu()).toBeNull();
      await open();
      expect(unitsRow()).not.toBeNull();
    });

    it('resets to the top level when closeRequested changes while the submenu is open', async () => {
      await openUnits();
      host.nav.set(5);
      await settle();
      expect(menu()).toBeNull();
      await open();
      expect(unitsRow()).not.toBeNull();
      expect(radios().length).toBe(0);
    });

    it('resets to the top level when the avatar button closes the popover', async () => {
      await openUnits();
      btn().click();
      await settle();
      await open();
      expect(unitsRow()).not.toBeNull();
    });
  });
});

describe('AvatarMenu "About the app" entry (NFR6.2, NFR7.1)', () => {
  const user = signal<AuthUser | null>({ userId: 'u1', email: 'dev@example.com', displayName: 'Local Dev User' });

  async function openMenu(): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: Auth, useValue: { user } }] });
    const fixture = TestBed.createComponent(Host);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    fixture.detectChanges();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button.avatar-btn')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return el;
  }

  afterEach(() => {
    delete environment.nativeApp;
    document.body.innerHTML = '';
  });

  it('links to the Android download page on the web only', async () => {
    const el = await openMenu();
    expect(el.querySelector('[data-testid="android-link"]')?.getAttribute('href')).toBe('/android');
  });

  it('does not offer the Android app inside the app', async () => {
    environment.nativeApp = {
      scheme: 'com.bluefin605.nabbit',
      siteOrigin: 'https://nabbit.example.com',
      updateFolder: '/android/bundles/',
      logoutUri: 'com.bluefin605.nabbit://signout',
    };
    const el = await openMenu();
    expect(el.querySelector('[data-testid="android-link"]')).toBeNull();
  });

  it('is absent in the web build', async () => {
    const el = await openMenu();
    expect(el.querySelector('[data-testid="about-link"]')).toBeNull();
  });

  it('is a menu item linking to /about in the app', async () => {
    environment.nativeApp = {
      scheme: 'com.bluefin605.nabbit',
      siteOrigin: 'https://nabbit.example.com',
      updateFolder: '/android/bundles/',
      logoutUri: 'com.bluefin605.nabbit://signout',
    };
    const el = await openMenu();
    const link = el.querySelector<HTMLAnchorElement>('[data-testid="about-link"]')!;
    expect(link.textContent.trim()).toBe('About the app');
    expect(link.getAttribute('role')).toBe('menuitem');
    expect(link.getAttribute('href')).toBe('/about');
  });

  it('has no Supermarkets entry in the web build (D11)', async () => {
    const el = await openMenu();
    expect(el.querySelector('[data-testid="supermarkets-link"]')).toBeNull();
  });

  it('has a Supermarkets menu item linking to /supermarkets in the app', async () => {
    environment.nativeApp = {
      scheme: 'com.bluefin605.nabbit',
      siteOrigin: 'https://nabbit.example.com',
      updateFolder: '/android/bundles/',
      logoutUri: 'com.bluefin605.nabbit://signout',
    };
    const el = await openMenu();
    const link = el.querySelector<HTMLAnchorElement>('[data-testid="supermarkets-link"]')!;
    expect(link.textContent.trim()).toBe('Supermarkets');
    expect(link.getAttribute('role')).toBe('menuitem');
    expect(link.getAttribute('href')).toBe('/supermarkets');
  });
});
