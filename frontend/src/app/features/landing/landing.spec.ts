import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Landing } from './landing';

describe('Landing', () => {
  afterEach(() => delete environment.nativeApp);

  function render() {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Landing);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('has a sign-in button pointing at /signin', () => {
    const btn = render().querySelector<HTMLAnchorElement>('.signin-btn');
    expect(btn?.getAttribute('href')).toBe('/signin');
  });

  it('links to the Android download page on the web', () => {
    const link = render().querySelector('[data-testid="android-link"]');
    expect(link?.getAttribute('href')).toBe('/android');
  });

  it('does not offer the Android app inside the app', () => {
    environment.nativeApp = {
      scheme: 'com.bluefin605.nabbit',
      siteOrigin: 'https://nabbit.example.com',
      updateFolder: '/android/bundles/',
      logoutUri: 'com.bluefin605.nabbit://signout',
    };
    expect(render().querySelector('[data-testid="android-link"]')).toBeNull();
  });

  it('renders the six FAQ panels', () => {
    const panels = render().querySelectorAll('mat-expansion-panel');
    expect(panels.length).toBe(6);
    expect(panels[0].textContent).toContain('What is Nabbit?');
  });

  it('renders the feature grid, three steps and a help link', () => {
    const el = render();
    expect(el.querySelectorAll('.feature').length).toBe(5);
    expect(el.querySelectorAll('.step').length).toBe(3);
    expect(el.querySelector('.help-link')?.getAttribute('href')).toBe('/help');
  });
});
