import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeResizeObserver, fakeTimerClock, timerFakeProviders } from '../../testing/timer-fakes';
import { TimerBanner } from './timer-banner';
import { TimerService } from './timer.service';
import type { Timer, TimerSpec } from './timer.model';

@Component({ template: '<app-timer-banner /><main tabindex="-1">page</main>', imports: [TimerBanner] })
class Shell {}

const spec = (over: Partial<TimerSpec> = {}): TimerSpec => ({
  recipeId: 'r1',
  recipeTitle: 'Pancakes',
  stepPath: [2, 1],
  stepText: 'Simmer 10 minutes',
  durationIndex: 0,
  durationSeconds: 5,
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
const rows = (f: ComponentFixture<Shell>) => Array.from(el(f).querySelectorAll<HTMLElement>('[data-testid="timer-banner-row"]'));
const settle = async (f: ComponentFixture<Shell>) => {
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
};
const cssVar = () => document.documentElement.style.getPropertyValue('--timer-banner-h');

/** Starts timers that finish at once, one per recipe, in the order given. */
async function finishAll(env: ReturnType<typeof setup>, ids: string[]) {
  for (const id of ids) {
    env.service.start(spec({ recipeId: id, recipeTitle: `R-${id}`, stepText: `Step of ${id}`, stepPath: [0] }));
    env.clock.advance(1000);
  }
  env.clock.advance(5000);
  await settle(env.fixture);
}

describe('TimerBanner', () => {
  beforeEach(() => {
    FakeResizeObserver.install();
    document.documentElement.style.removeProperty('--timer-banner-h');
  });
  afterEach(() => {
    document.body.innerHTML = '';
    FakeResizeObserver.uninstall();
    TestBed.resetTestingModule();
  });

  it('renders nothing while no timer has finished', async () => {
    const { fixture, service } = setup();
    service.start(spec({ durationSeconds: 600 }));
    await settle(fixture);
    expect(el(fixture).querySelector('[data-testid="timer-banner"]')).toBeNull();
    expect(cssVar()).toBe('');
  });

  it('A1: shows a row for a finished timer, from the saved title and step, linking to the step (C4)', async () => {
    const env = setup();
    await finishAll(env, ['r1']);
    const section = el(env.fixture).querySelector('[data-testid="timer-banner"]')!;
    expect(section.getAttribute('aria-label')).toBe('Finished timers');
    expect(section.tagName).toBe('SECTION');
    const [row] = rows(env.fixture);
    expect(row.querySelector('a')!.textContent.trim()).toBe('R-r1: Step of r1 — done');
    expect(row.querySelector('a')!.getAttribute('href')).toBe('/recipes/r1?tab=instructions&step=0');
    expect(row.querySelector('[role="alert"]')).toBeNull();
    expect(section.getAttribute('role')).toBeNull();
  });

  it('shows the newest row at the bottom', async () => {
    const env = setup();
    await finishAll(env, ['a', 'b']);
    expect(rows(env.fixture).map((r) => r.querySelector('a')!.textContent.trim().split(':')[0])).toEqual(['R-a', 'R-b']);
  });

  it('shows three rows and "+N more" for the rest', async () => {
    const env = setup();
    await finishAll(env, ['a', 'b', 'c', 'd', 'e']);
    expect(rows(env.fixture)).toHaveLength(3);
    expect(rows(env.fixture).map((r) => r.querySelector('a')!.textContent.trim().split(':')[0])).toEqual(['R-c', 'R-d', 'R-e']);
    expect(el(env.fixture).querySelector('[data-testid="timer-banner-more"]')!.textContent.trim()).toBe('+2 more');
  });

  it('dismisses a row with its own Dismiss button, named for the step', async () => {
    const env = setup();
    await finishAll(env, ['a', 'b']);
    const dismiss = el(env.fixture).querySelectorAll<HTMLButtonElement>('[data-testid="timer-banner-dismiss"]');
    expect(dismiss[0].getAttribute('aria-label')).toBe('Dismiss Step of a timer');
    dismiss[0].click();
    await settle(env.fixture);
    expect(rows(env.fixture)).toHaveLength(1);
    expect(env.service.get('a|0|0')).toBeUndefined();
    expect(env.service.get('b|0|0')?.status).toBe('finished');
    expect(env.announce).not.toHaveBeenCalledWith(expect.stringMatching(/dismiss/i), expect.anything());
  });

  it('Escape on a row dismisses it and moves focus to the row that took its place', async () => {
    const env = setup();
    await finishAll(env, ['a', 'b', 'c']);
    const first = rows(env.fixture)[0];
    first.querySelector('a')!.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(env.fixture);
    expect(env.service.get('a|0|0')).toBeUndefined();
    expect(document.activeElement).toBe(rows(env.fixture)[0].querySelector('a'));
    expect(document.activeElement!.textContent).toContain('R-b');
  });

  it('after the last row is dismissed, focus goes to the page', async () => {
    const env = setup();
    await finishAll(env, ['a']);
    el(env.fixture).querySelector<HTMLButtonElement>('[data-testid="timer-banner-dismiss"]')!.click();
    await settle(env.fixture);
    expect(rows(env.fixture)).toHaveLength(0);
    expect(document.activeElement).toBe(el(env.fixture).querySelector('main'));
  });

  it('does not move focus when a row appears', async () => {
    const env = setup();
    const main = el(env.fixture).querySelector<HTMLElement>('main')!;
    main.focus();
    await finishAll(env, ['a']);
    expect(document.activeElement).toBe(main);
  });

  it('A6: a timer found late reads "finished N minutes ago"', async () => {
    const env = setup();
    env.service.start(spec({ durationSeconds: 300 }));
    env.clock.time += 12 * 60_000;
    document.dispatchEvent(new Event('visibilitychange'));
    await settle(env.fixture);
    expect(rows(env.fixture)[0].querySelector('a')!.textContent.trim()).toBe('Pancakes: Simmer 10 minutes — finished 7 minutes ago');
  });

  it('renders a title with HTML in it as text only', async () => {
    const env = setup();
    env.service.start(spec({ recipeTitle: '<img src=x onerror=alert(1)>', stepText: '<b>bold</b>' }));
    env.clock.advance(5000);
    await settle(env.fixture);
    expect(el(env.fixture).querySelector('img')).toBeNull();
    expect(el(env.fixture).querySelector('b')).toBeNull();
    expect(rows(env.fixture)[0].querySelector('a')!.textContent).toContain('<img src=x onerror=alert(1)>: <b>bold</b>');
  });

  describe('links are built only by deepLink (SEC-2)', () => {
    it('a tampered record cannot make a malformed link', async () => {
      const tampered: Timer = {
        timerKey: 'x',
        recipeId: 'r1/../admin?x=1#frag',
        stepPath: [2, 1],
        durationIndex: 0,
        recipeTitle: 'T',
        stepText: 'S',
        durationSeconds: 5,
        status: 'finished',
        startedAt: 0,
        finishedAt: 0,
        alertedAt: 0,
      };
      const finished = signal<readonly Timer[]>([tampered]);
      TestBed.configureTestingModule({
        imports: [Shell],
        providers: [provideRouter([]), { provide: TimerService, useValue: { finished, now: signal(0), dismiss: jest.fn() } }],
      });
      const fixture = TestBed.createComponent(Shell);
      document.body.appendChild(fixture.nativeElement as HTMLElement);
      await settle(fixture);
      const href = rows(fixture)[0].querySelector('a')!.getAttribute('href')!;
      expect(href.startsWith('/recipes/')).toBe(true);
      expect(href).not.toMatch(/[#]|\.\.\//);
      expect(href.split('?')).toHaveLength(2);
      expect(href.split('?')[1]).toBe('tab=instructions&step=2-1');
    });
  });

  describe('--timer-banner-h (LAY-1)', () => {
    it('observes the border box and writes the rounded height, only when it changes', async () => {
      const env = setup();
      await finishAll(env, ['a']);
      const observer = FakeResizeObserver.last();
      expect(observer.observe).toHaveBeenCalledWith(expect.any(HTMLElement), { box: 'border-box' });
      observer.trigger(123.4);
      expect(cssVar()).toBe('123px');
      const spy = jest.spyOn(document.documentElement.style, 'setProperty');
      observer.trigger(123.2);
      expect(spy).not.toHaveBeenCalled();
      observer.trigger(180);
      expect(cssVar()).toBe('180px');
    });

    it('goes back to 0px when the last row is dismissed', async () => {
      const env = setup();
      await finishAll(env, ['a']);
      FakeResizeObserver.last().trigger(96);
      expect(cssVar()).toBe('96px');
      env.service.dismiss('a|0|0');
      await settle(env.fixture);
      expect(cssVar()).toBe('0px');
      expect(FakeResizeObserver.last().disconnect).toHaveBeenCalled();
    });

    it('goes back to 0px when the banner is destroyed', async () => {
      const env = setup();
      await finishAll(env, ['a']);
      FakeResizeObserver.last().trigger(96);
      env.fixture.destroy();
      expect(cssVar()).toBe('0px');
    });

    it('still works where there is no ResizeObserver', async () => {
      FakeResizeObserver.uninstall();
      const env = setup();
      await finishAll(env, ['a']);
      expect(rows(env.fixture)).toHaveLength(1);
    });
  });
});
