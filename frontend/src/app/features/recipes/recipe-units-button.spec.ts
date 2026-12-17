import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { UNITS_STORAGE, UnitsPreference } from '../../core/units/units-preference';
import { AvatarMenu } from '../../core/shell/avatar-menu';
import { Auth } from '../../core/auth/auth';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { RecipeUnitsButton } from './recipe-units-button';

@Component({
  imports: [RecipeUnitsButton],
  template: `<app-recipe-units-button /><app-recipe-units-button class="second" />`,
})
class Host {}

@Component({
  imports: [RecipeUnitsButton, AvatarMenu],
  template: `<app-recipe-units-button /><app-avatar-menu />`,
})
class WithAvatar {}

describe('RecipeUnitsButton', () => {
  let store: Map<string, string>;
  let announce: jest.Mock;
  let fixture: ComponentFixture<unknown>;

  const root = () => fixture.nativeElement as HTMLElement;
  const trigger = (n = 0) => root().querySelectorAll<HTMLButtonElement>('app-recipe-units-button button')[n];
  const items = () => Array.from(document.querySelectorAll<HTMLElement>('.cdk-overlay-container [role="menuitemradio"]'));
  const menuPanel = () => document.querySelector<HTMLElement>('.cdk-overlay-container [role="menu"]');
  /** The panel lingers while its exit animation runs (it never finishes in jsdom), so closed means the trigger says so. */
  const closed = () => trigger().getAttribute('aria-expanded') === 'false';

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  async function start(component: typeof Host | typeof WithAvatar, stored?: string) {
    store = new Map<string, string>();
    if (stored !== undefined) store.set('nabbit.unitMode', stored);
    announce = jest.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Auth, useValue: { user: signal(null) } },
        {
          provide: UNITS_STORAGE,
          useValue: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
        },
        { provide: LiveAnnouncer, useValue: { announce } },
      ],
    });
    fixture = TestBed.createComponent(component);
    document.body.appendChild(root());
    await settle();
  }
  async function openMenu(n = 0) {
    trigger(n).click();
    await settle();
  }

  afterEach(() => {
    root().remove();
    document.querySelectorAll('.cdk-overlay-container').forEach((c) => (c.innerHTML = ''));
  });

  it('reads Units: As written with nothing stored, with a matching accessible name', async () => {
    await start(Host);
    expect(trigger().textContent.trim()).toBe('Units: As written');
    expect(trigger().getAttribute('aria-label')).toBe('Units, As written');
    expect(trigger().disabled).toBe(false);
  });

  it('shows a stored imperial mode at startup', async () => {
    await start(Host, 'imperial');
    expect(trigger().textContent.trim()).toBe('Units: Imperial');
    expect(trigger().getAttribute('aria-label')).toBe('Units, Imperial');
  });

  it('follows the mode when the service changes it', async () => {
    await start(Host);
    TestBed.inject(UnitsPreference).setMode('metric');
    await settle();
    expect(trigger().textContent.trim()).toBe('Units: Metric');
    expect(trigger().getAttribute('aria-label')).toBe('Units, Metric');
  });

  it('opens a menu labelled Units with three radio items, one checked and marked', async () => {
    await start(Host, 'metric');
    await openMenu();
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(menuPanel()!.getAttribute('aria-label')).toBe('Units');
    expect(items().map((i) => i.textContent.replace('✓', '').trim())).toEqual(['Metric', 'Imperial', 'As written']);
    const checked = items().filter((i) => i.getAttribute('aria-checked') === 'true');
    expect(checked.length).toBe(1);
    expect(checked[0].textContent).toContain('Metric');
    expect(checked[0].textContent).toContain('✓');
    expect(items().filter((i) => i.textContent.includes('✓')).length).toBe(1);
  });

  it('focuses the checked item when the menu opens', async () => {
    await start(Host, 'imperial');
    await openMenu();
    expect(document.activeElement).toBe(items()[1]);
  });

  it('picking an item sets the shared mode, stores it, announces, closes the menu and returns focus', async () => {
    await start(Host);
    await openMenu();
    items()[1].click();
    await settle();
    expect(TestBed.inject(UnitsPreference).mode()).toBe('imperial');
    expect(store.get('nabbit.unitMode')).toBe('imperial');
    expect(announce).toHaveBeenCalledWith('Units: Imperial', 'polite');
    expect(closed()).toBe(true);
    expect(trigger().textContent.trim()).toBe('Units: Imperial');
    expect(document.activeElement).toBe(trigger());
  });

  it('picking the current mode closes the menu and returns focus but changes and announces nothing', async () => {
    await start(Host, 'metric');
    await openMenu();
    items()[0].click();
    await settle();
    expect(closed()).toBe(true);
    expect(announce).not.toHaveBeenCalled();
    expect(store.get('nabbit.unitMode')).toBe('metric');
    expect(document.activeElement).toBe(trigger());
  });

  it('opens from the keyboard with ArrowDown on the button, and selects an item', async () => {
    await start(Host);
    trigger().focus();
    const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    trigger().dispatchEvent(e);
    await settle();
    expect(e.defaultPrevented).toBe(true);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(items().length).toBe(3);
    // Enter and Space on a button become a click in the browser.
    items()[0].click();
    await settle();
    expect(TestBed.inject(UnitsPreference).mode()).toBe('metric');
    expect(closed()).toBe(true);
  });

  it('opens from the keyboard with Enter, which a button turns into a click', async () => {
    await start(Host);
    trigger().focus();
    trigger().click();
    await settle();
    expect(items().length).toBe(3);
  });

  it('closes on Escape without changing the mode and returns focus to the button', async () => {
    await start(Host);
    await openMenu();
    menuPanel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
    await settle();
    expect(closed()).toBe(true);
    expect(TestBed.inject(UnitsPreference).mode()).toBe('original');
    expect(document.activeElement).toBe(trigger());
  });

  it('keeps two buttons in step through the one shared service', async () => {
    await start(Host);
    await openMenu(0);
    items()[2 - 1].click();
    await settle();
    expect(trigger(0).textContent.trim()).toBe('Units: Imperial');
    expect(trigger(1).textContent.trim()).toBe('Units: Imperial');
  });

  it('stays in step with the avatar menu', async () => {
    await start(WithAvatar);
    await openMenu();
    items()[0].click();
    await settle();
    const avatar = root().querySelector<HTMLButtonElement>('button.avatar-btn')!;
    avatar.click();
    await settle();
    expect(root().querySelector('.units-row')!.textContent).toContain('Units: Metric');
    root().querySelector<HTMLButtonElement>('.units-row')!.click();
    await settle();
    root().querySelectorAll<HTMLElement>('[role="menuitemradio"]')[1].click();
    await settle();
    expect(trigger().textContent.trim()).toBe('Units: Imperial');
  });
});
