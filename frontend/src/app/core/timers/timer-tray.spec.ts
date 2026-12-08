import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeResizeObserver, fakeTimerClock, timerFakeProviders } from '../../testing/timer-fakes';
import { TimerTray } from './timer-tray';
import { TimerService } from './timer.service';
import type { Timer, TimerSpec } from './timer.model';

@Component({ template: '<app-timer-tray />', imports: [TimerTray] })
class Shell {}

const spec = (over: Partial<TimerSpec> = {}): TimerSpec => ({
  recipeId: 'r1',
  recipeTitle: 'Pancakes',
  stepPath: [2, 1],
  stepText: 'Simmer 10 minutes',
  durationIndex: 0,
  durationSeconds: 600,
  ...over,
});

function setup() {
  const fakes = timerFakeProviders(fakeTimerClock());
  TestBed.configureTestingModule({ imports: [Shell], providers: [provideRouter([]), ...fakes.providers] });
  const fixture = TestBed.createComponent(Shell);
  document.body.appendChild(fixture.nativeElement as HTMLElement);
  fixture.detectChanges();
  return { fixture, service: TestBed.inject(TimerService), ...fakes };
}

const el = (f: ComponentFixture<Shell>) => f.nativeElement as HTMLElement;
const q = (f: ComponentFixture<Shell>, id: string) => el(f).querySelector<HTMLElement>(`[data-testid="${id}"]`);
const rows = (f: ComponentFixture<Shell>) => Array.from(el(f).querySelectorAll<HTMLElement>('[data-testid="timer-tray-row"]'));
const settle = async (f: ComponentFixture<Shell>) => {
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
};
const cssVar = () => document.documentElement.style.getPropertyValue('--timer-tray-h');

describe('TimerTray', () => {
  beforeEach(() => {
    FakeResizeObserver.install();
    document.documentElement.style.removeProperty('--timer-tray-h');
  });
  afterEach(() => {
    document.body.innerHTML = '';
    FakeResizeObserver.uninstall();
    TestBed.resetTestingModule();
  });

  it('is hidden while nothing is running or paused', async () => {
    const { fixture, service, clock } = setup();
    expect(q(fixture, 'timer-tray')).toBeNull();
    service.start(spec({ durationSeconds: 5 }));
    clock.advance(5000);
    await settle(fixture);
    expect(q(fixture, 'timer-tray')).toBeNull();
  });

  it('is a labelled region with the soonest timer, linking to its step, with the time left in its name', async () => {
    const { fixture, service, clock } = setup();
    service.start(spec({ recipeId: 'late', recipeTitle: 'Stew', durationSeconds: 3000, stepPath: [0] }));
    service.start(spec({ durationSeconds: 600 }));
    clock.advance(1000);
    await settle(fixture);
    const tray = q(fixture, 'timer-tray')!;
    expect(tray.getAttribute('aria-label')).toBe('Running timers');
    expect(tray.tagName).toBe('SECTION');
    expect(rows(fixture)).toHaveLength(1);
    const row = rows(fixture)[0];
    expect(row.getAttribute('aria-label')).toBe('Pancakes: Simmer 10 minutes, 9 minutes 59 seconds left');
    expect(row.getAttribute('href')).toBe('/recipes/r1?tab=instructions&step=2-1');
    expect(row.textContent).toContain('9:59');
  });

  it('collapsed shows "+N more" on a toggle with aria-expanded, and no toggle for a single timer', async () => {
    const { fixture, service } = setup();
    service.start(spec());
    await settle(fixture);
    expect(q(fixture, 'timer-tray-toggle')).toBeNull();
    service.start(spec({ stepPath: [0] }));
    service.start(spec({ stepPath: [1] }));
    await settle(fixture);
    const toggle = q(fixture, 'timer-tray-toggle')!;
    expect(toggle.textContent.trim()).toBe('+2 more');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('expanded lists every running or paused timer, grouped by recipe', async () => {
    const { fixture, service } = setup();
    service.start(spec({ recipeId: 'a', recipeTitle: 'Soup', stepPath: [0], durationSeconds: 100 }));
    service.start(spec({ recipeId: 'b', recipeTitle: 'Stew', stepPath: [0], durationSeconds: 200 }));
    service.start(spec({ recipeId: 'a', recipeTitle: 'Soup', stepPath: [1], durationSeconds: 300 }));
    service.pause('a|1|0');
    await settle(fixture);
    q(fixture, 'timer-tray-toggle')!.click();
    await settle(fixture);
    expect(q(fixture, 'timer-tray-toggle')!.getAttribute('aria-expanded')).toBe('true');
    expect(q(fixture, 'timer-tray-toggle')!.textContent.trim()).toBe('Show less');
    expect(Array.from(el(fixture).querySelectorAll('h2')).map((h) => h.textContent.trim())).toEqual(['Soup', 'Stew']);
    expect(rows(fixture)).toHaveLength(3);
    expect(rows(fixture).map((r) => r.getAttribute('href'))).toEqual([
      '/recipes/a?tab=instructions&step=0',
      '/recipes/a?tab=instructions&step=1',
      '/recipes/b?tab=instructions&step=0',
    ]);
    expect(rows(fixture)[1].textContent).toContain('⏸');
    expect(rows(fixture)[1].getAttribute('aria-label')).toContain('paused');
    q(fixture, 'timer-tray-toggle')!.click();
    await settle(fixture);
    expect(rows(fixture)).toHaveLength(1);
  });

  it('finished timers are not in the tray', async () => {
    const { fixture, service, clock } = setup();
    service.start(spec({ durationSeconds: 5 }));
    service.start(spec({ stepPath: [0], durationSeconds: 600 }));
    clock.advance(5000);
    await settle(fixture);
    expect(rows(fixture)).toHaveLength(1);
    expect(q(fixture, 'timer-tray-toggle')).toBeNull();
  });

  it('keeps the countdown current, changing once a second', async () => {
    const { fixture, service, clock } = setup();
    service.start(spec());
    await settle(fixture);
    expect(rows(fixture)[0].textContent).toContain('10:00');
    clock.advance(61_000);
    await settle(fixture);
    expect(rows(fixture)[0].textContent).toContain('8:59');
  });

  it('renders a title with HTML in it as text only', async () => {
    const { fixture, service } = setup();
    service.start(spec({ recipeTitle: '<img src=x onerror=alert(1)>', stepText: '<script>x</script>' }));
    await settle(fixture);
    expect(el(fixture).querySelector('img')).toBeNull();
    expect(el(fixture).querySelector('script')).toBeNull();
    expect(rows(fixture)[0].textContent).toContain('<script>x</script>');
  });

  it('a tampered record cannot make a malformed link (SEC-2)', async () => {
    const tampered: Timer = {
      timerKey: 'x',
      recipeId: 'r1/../admin?x=1#frag',
      stepPath: [2, 1],
      durationIndex: 0,
      recipeTitle: 'T',
      stepText: 'S',
      durationSeconds: 600,
      status: 'running',
      startedAt: 0,
      endsAt: 600_000,
    };
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter([]),
        { provide: TimerService, useValue: { active: signal<readonly Timer[]>([tampered]), now: signal(0), remainingMs: () => 600_000 } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    await settle(fixture);
    const href = rows(fixture)[0].getAttribute('href')!;
    expect(href.startsWith('/recipes/')).toBe(true);
    expect(href).not.toMatch(/[#]|\.\.\//);
    expect(href.split('?')[1]).toBe('tab=instructions&step=2-1');
  });

  describe('--timer-tray-h (LAY-1)', () => {
    it('writes the border-box height from the observer, including the expanded state', async () => {
      const { fixture, service } = setup();
      service.start(spec());
      service.start(spec({ stepPath: [0] }));
      await settle(fixture);
      const observer = FakeResizeObserver.last();
      expect(observer.observe).toHaveBeenCalledWith(expect.any(HTMLElement), { box: 'border-box' });
      observer.trigger(72);
      expect(cssVar()).toBe('72px');
      q(fixture, 'timer-tray-toggle')!.click();
      await settle(fixture);
      FakeResizeObserver.last().trigger(300.6);
      expect(cssVar()).toBe('301px');
    });

    it('goes back to 0px when the tray hides', async () => {
      const { fixture, service } = setup();
      service.start(spec());
      await settle(fixture);
      FakeResizeObserver.last().trigger(72);
      service.cancel('r1|2-1|0');
      await settle(fixture);
      expect(cssVar()).toBe('0px');
    });

    it('goes back to 0px when destroyed', async () => {
      const { fixture, service } = setup();
      service.start(spec());
      await settle(fixture);
      FakeResizeObserver.last().trigger(72);
      fixture.destroy();
      expect(cssVar()).toBe('0px');
    });
  });
});
