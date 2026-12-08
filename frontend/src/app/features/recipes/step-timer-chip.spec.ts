import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TIMER_ALERTS, TimerService } from '../../core/timers/timer.service';
import { TIMER_STORAGE } from '../../core/timers/timer-store';
import { MAX_TIMERS, TIMER_NOW, TIMER_TICKER, makeTimerKey } from '../../core/timers/timer.model';
import { StepTimerChip, TIMERS_FULL_MESSAGE } from './step-timer-chip';

const T0 = 1_800_000_000_000;

function setup(inputs: Partial<{ seconds: number; rangeLabel: string; index: number; stepPath: number[] }> = {}) {
  const clock = {
    time: T0,
    fn: null as null | (() => void),
    advance(ms: number) {
      for (let left = ms; left > 0; left -= 250) {
        clock.time += Math.min(250, left);
        clock.fn?.();
      }
    },
  };
  const data = new Map<string, string>();
  const announce = jest.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({
    providers: [
      {
        provide: TIMER_STORAGE,
        useValue: {
          getItem: (k: string) => data.get(k) ?? null,
          setItem: (k: string, v: string) => void data.set(k, v),
          removeItem: (k: string) => void data.delete(k),
        } as unknown as Storage,
      },
      { provide: TIMER_NOW, useValue: () => clock.time },
      {
        provide: TIMER_TICKER,
        useValue: {
          start: (fn: () => void) => {
            clock.fn = fn;
            return () => {
              clock.fn = null;
            };
          },
        },
      },
      {
        provide: TIMER_ALERTS,
        useValue: { announceFinish: jest.fn(), requestPermissionOnce: jest.fn(), armAudioUnlock: jest.fn(), tick: jest.fn(), stopSound: jest.fn() },
      },
      { provide: LiveAnnouncer, useValue: { announce } },
    ],
  });
  const fixture = TestBed.createComponent(StepTimerChip);
  document.body.appendChild(fixture.nativeElement as HTMLElement);
  const duration = { seconds: inputs.seconds ?? 1200, ...(inputs.rangeLabel ? { rangeLabel: inputs.rangeLabel } : {}) };
  fixture.componentRef.setInput('recipeId', 'r1');
  fixture.componentRef.setInput('recipeTitle', 'Pancakes');
  fixture.componentRef.setInput('stepPath', inputs.stepPath ?? [2, 1]);
  fixture.componentRef.setInput('stepText', 'Simmer for 20 minutes');
  fixture.componentRef.setInput('duration', duration);
  fixture.componentRef.setInput('index', inputs.index ?? 0);
  fixture.detectChanges();
  return { fixture, clock, announce, service: TestBed.inject(TimerService), key: makeTimerKey('r1', inputs.stepPath ?? [2, 1], inputs.index ?? 0) };
}

const q = (f: ComponentFixture<StepTimerChip>, id: string) => (f.nativeElement as HTMLElement).querySelector<HTMLElement>(`[data-testid="${id}"]`);
const settle = async (f: ComponentFixture<StepTimerChip>) => {
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
};
const press = async (f: ComponentFixture<StepTimerChip>, id: string) => {
  q(f, id)?.click();
  await settle(f);
};

describe('StepTimerChip', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    jest.useRealTimers();
    TestBed.resetTestingModule();
  });

  describe('offered', () => {
    it('is an outlined chip with the length and a start name', () => {
      const { fixture } = setup();
      const chip = q(fixture, 'step-timer')!;
      expect(chip.tagName).toBe('BUTTON');
      expect(chip.getAttribute('data-state')).toBe('offered');
      expect(chip.textContent).toContain('⏱ 20:00');
      expect(chip.getAttribute('aria-label')).toBe('Start 20 minute timer');
    });

    it('shows the range the recipe gave, and names it', () => {
      const { fixture } = setup({ seconds: 1500, rangeLabel: '25–30 min' });
      const chip = q(fixture, 'step-timer')!;
      expect(chip.textContent).toContain('⏱ 25:00');
      expect(chip.textContent).toContain('(25–30 min)');
      expect(chip.getAttribute('aria-label')).toBe('Start 25 minute timer, recipe says 25 to 30 minutes');
    });

    it('shows hours as h:mm:ss', () => {
      const { fixture } = setup({ seconds: 4500 });
      expect(q(fixture, 'step-timer')!.textContent).toContain('⏱ 1:15:00');
    });

    it('is a real button, so Enter and Space start it', () => {
      const { fixture } = setup();
      const chip = q(fixture, 'step-timer') as HTMLButtonElement;
      expect(chip.type).toBe('button');
      expect(chip.tabIndex).toBe(0);
      expect(chip.disabled).toBe(false);
    });
  });

  describe('starting', () => {
    it('starts the timer and shows the countdown with Pause and Cancel, focus on Pause', async () => {
      const { fixture, service, key } = setup();
      await press(fixture, 'step-timer');
      expect(service.get(key)).toMatchObject({ status: 'running', durationSeconds: 1200, recipeTitle: 'Pancakes', stepText: 'Simmer for 20 minutes', stepPath: [2, 1] });
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('running');
      expect(q(fixture, 'step-timer')!.textContent).toContain('⏱ 20:00');
      expect(q(fixture, 'step-timer-pause')!.getAttribute('aria-label')).toBe('Pause 20 minute timer');
      expect(q(fixture, 'step-timer-cancel')!.getAttribute('aria-label')).toBe('Cancel 20 minute timer');
      expect(document.activeElement).toBe(q(fixture, 'step-timer-pause'));
    });

    it('stores the range label with the timer', async () => {
      const { fixture, service, key } = setup({ seconds: 1500, rangeLabel: '25–30 min' });
      await press(fixture, 'step-timer');
      expect(service.get(key)?.rangeLabel).toBe('25–30 min');
    });

    it('counts down, changing the text once a second', async () => {
      const { fixture, clock } = setup();
      await press(fixture, 'step-timer');
      clock.advance(1000);
      await settle(fixture);
      expect(q(fixture, 'step-timer')!.textContent).toContain('⏱ 19:59');
      clock.advance(60_000);
      await settle(fixture);
      expect(q(fixture, 'step-timer')!.textContent).toContain('⏱ 18:59');
    });

    it('does not make the countdown a live region', async () => {
      const { fixture } = setup();
      await press(fixture, 'step-timer');
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[aria-live]')).toBeNull();
      expect(root.querySelector('[role="status"], [role="alert"], [role="timer"]')).toBeNull();
    });

    it('shows a timer another page already started as running (the key is shared)', () => {
      const { fixture, service } = setup();
      service.start({ recipeId: 'r1', recipeTitle: 'Pancakes', stepPath: [2, 1], stepText: 'x', durationIndex: 0, durationSeconds: 1200 });
      fixture.detectChanges();
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('running');
    });

    it('two durations in one step are independent chips', async () => {
      const a = setup({ index: 0 });
      await press(a.fixture, 'step-timer');
      const second = TestBed.createComponent(StepTimerChip);
      document.body.appendChild(second.nativeElement as HTMLElement);
      second.componentRef.setInput('recipeId', 'r1');
      second.componentRef.setInput('recipeTitle', 'Pancakes');
      second.componentRef.setInput('stepPath', [2, 1]);
      second.componentRef.setInput('stepText', 'Simmer for 20 minutes');
      second.componentRef.setInput('duration', { seconds: 600 });
      second.componentRef.setInput('index', 1);
      second.detectChanges();
      expect(q(second, 'step-timer')!.getAttribute('data-state')).toBe('offered');
    });
  });

  describe('pause, resume, cancel', () => {
    it('Pause shows the frozen time and Resume, with focus on Resume', async () => {
      const { fixture, clock } = setup();
      await press(fixture, 'step-timer');
      clock.advance(60_000);
      await press(fixture, 'step-timer-pause');
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('paused');
      expect(q(fixture, 'step-timer')!.textContent).toContain('⏸ 19:00');
      expect(q(fixture, 'step-timer')!.textContent).toContain('paused');
      expect(q(fixture, 'step-timer-resume')!.getAttribute('aria-label')).toBe('Resume 20 minute timer');
      expect(document.activeElement).toBe(q(fixture, 'step-timer-resume'));
      clock.advance(60_000);
      await settle(fixture);
      expect(q(fixture, 'step-timer')!.textContent).toContain('⏸ 19:00');
    });

    it('Resume continues from the frozen time, focus back on Pause', async () => {
      const { fixture, clock } = setup();
      await press(fixture, 'step-timer');
      clock.advance(60_000);
      await press(fixture, 'step-timer-pause');
      await press(fixture, 'step-timer-resume');
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('running');
      expect(document.activeElement).toBe(q(fixture, 'step-timer-pause'));
      clock.advance(1000);
      await settle(fixture);
      expect(q(fixture, 'step-timer')!.textContent).toContain('⏱ 18:59');
    });

    it('Cancel from running returns the offered chip, with focus on it', async () => {
      const { fixture, service, key } = setup();
      await press(fixture, 'step-timer');
      await press(fixture, 'step-timer-cancel');
      expect(service.get(key)).toBeUndefined();
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('offered');
      expect(document.activeElement).toBe(q(fixture, 'step-timer'));
    });

    it('Cancel from paused returns the offered chip too', async () => {
      const { fixture } = setup();
      await press(fixture, 'step-timer');
      await press(fixture, 'step-timer-pause');
      await press(fixture, 'step-timer-cancel');
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('offered');
    });
  });

  describe('finished', () => {
    it('shows Done with Dismiss, and Dismiss returns the offered chip with focus', async () => {
      const { fixture, clock, service, key } = setup({ seconds: 5 });
      await press(fixture, 'step-timer');
      clock.advance(5000);
      await settle(fixture);
      const done = q(fixture, 'step-timer')!;
      expect(done.getAttribute('data-state')).toBe('finished');
      expect(done.textContent).toContain('⏱ 0:00');
      expect(done.textContent).toContain('Done');
      expect(q(fixture, 'step-timer-dismiss')!.getAttribute('aria-label')).toBe('Dismiss 5 second timer');
      await press(fixture, 'step-timer-dismiss');
      expect(service.get(key)).toBeUndefined();
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('offered');
      expect(document.activeElement).toBe(q(fixture, 'step-timer'));
    });
  });

  describe('too many timers (ST4)', () => {
    it('shows the status line and announces it, then clears it after 5 seconds', async () => {
      const { fixture, service, announce } = setup();
      for (let i = 0; i < MAX_TIMERS; i++) {
        service.start({ recipeId: `x${i}`, recipeTitle: 't', stepPath: [0], stepText: 's', durationIndex: 0, durationSeconds: 60 });
      }
      announce.mockClear();
      jest.useFakeTimers();
      await press(fixture, 'step-timer');
      const note = q(fixture, 'step-timer-full')!;
      expect(note.textContent).toBe(TIMERS_FULL_MESSAGE);
      expect(note.getAttribute('role')).toBe('status');
      expect(announce).toHaveBeenCalledWith(TIMERS_FULL_MESSAGE, 'polite');
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('offered');
      jest.advanceTimersByTime(5000);
      await settle(fixture);
      expect(q(fixture, 'step-timer-full')).toBeNull();
    });

    it('clears the line on the next tap', async () => {
      const { fixture, service } = setup();
      for (let i = 0; i < MAX_TIMERS; i++) {
        service.start({ recipeId: `x${i}`, recipeTitle: 't', stepPath: [0], stepText: 's', durationIndex: 0, durationSeconds: 60 });
      }
      await press(fixture, 'step-timer');
      expect(q(fixture, 'step-timer-full')).not.toBeNull();
      service.cancel(makeTimerKey('x0', [0], 0));
      await press(fixture, 'step-timer');
      expect(q(fixture, 'step-timer-full')).toBeNull();
      expect(q(fixture, 'step-timer')!.getAttribute('data-state')).toBe('running');
    });
  });
});
