import {
  agoText,
  deepLink,
  finishedRowText,
  formatClock,
  formatCountdown,
  rowLabel,
  spokenDuration,
  spokenRange,
  startName,
} from './format';
import type { Timer } from './timer.model';

const base: Timer = {
  timerKey: 'r1|2-1|0',
  recipeId: 'r1',
  stepPath: [2, 1],
  durationIndex: 0,
  recipeTitle: 'Pancakes',
  stepText: 'Simmer 10 minutes',
  durationSeconds: 600,
  status: 'running',
  startedAt: 0,
  endsAt: 600_000,
};

describe('format', () => {
  describe('countdown', () => {
    it.each([
      [0, '0:00'],
      [5, '0:05'],
      [600, '10:00'],
      [1200, '20:00'],
      [3599, '59:59'],
      [3600, '1:00:00'],
      [4500, '1:15:00'],
      [86400, '24:00:00'],
    ])('formatClock(%d) is %s', (seconds, text) => {
      expect(formatClock(seconds)).toBe(text);
    });

    it('rounds up, so a running timer never shows 0:00 early (NFR3.1)', () => {
      expect(formatCountdown(1)).toBe('0:01');
      expect(formatCountdown(999)).toBe('0:01');
      expect(formatCountdown(1000)).toBe('0:01');
      expect(formatCountdown(1001)).toBe('0:02');
      expect(formatCountdown(0)).toBe('0:00');
      expect(formatCountdown(-50)).toBe('0:00');
    });
  });

  describe('spokenDuration', () => {
    it.each([
      [45, '45 seconds'],
      [1, '1 second'],
      [60, '1 minute'],
      [1200, '20 minutes'],
      [1122, '18 minutes 42 seconds'],
      [3600, '1 hour'],
      [4500, '1 hour 15 minutes'],
      [7265, '2 hours 1 minute 5 seconds'],
    ])('%d seconds reads %s', (seconds, text) => {
      expect(spokenDuration(seconds)).toBe(text);
    });
  });

  describe('spokenRange', () => {
    it.each([
      ['25–30 min', '25 to 30 minutes'],
      ['1–2 hr', '1 to 2 hours'],
      ['30–45 sec', '30 to 45 seconds'],
      ['45 min–1 hr', '45 minutes to 1 hour'],
      ['1–2 min', '1 to 2 minutes'],
    ])('%s reads %s', (label, text) => {
      expect(spokenRange(label)).toBe(text);
    });
  });

  describe('agoText (A6)', () => {
    it.each([
      [0, 'less than a minute ago'],
      [59_000, 'less than a minute ago'],
      [60_000, '1 minute ago'],
      [119_000, '1 minute ago'],
      [120_000, '2 minutes ago'],
      [59 * 60_000, '59 minutes ago'],
      [60 * 60_000, '1 hour ago'],
      [61 * 60_000, '1 hour ago'],
      [25 * 3600_000, '25 hours ago'],
      [-5000, 'less than a minute ago'],
    ])('%d ms reads %s', (ms, text) => {
      expect(agoText(ms)).toBe(text);
    });
  });

  describe('names', () => {
    it('names the offered chip', () => {
      expect(startName(1200)).toBe('Start 20 minute timer');
      expect(startName(45)).toBe('Start 45 second timer');
      expect(startName(3600)).toBe('Start 1 hour timer');
      expect(startName(4500)).toBe('Start 1 hour 15 minute timer');
    });

    it('adds the range the recipe gave', () => {
      expect(startName(1500, '25–30 min')).toBe('Start 25 minute timer, recipe says 25 to 30 minutes');
    });

    it('names a running and a paused row with the time left', () => {
      expect(rowLabel(base, 1_122_000)).toBe('Pancakes: Simmer 10 minutes, 18 minutes 42 seconds left');
      expect(rowLabel({ ...base, status: 'paused' }, 180_000)).toBe('Pancakes: Simmer 10 minutes, paused, 3 minutes left');
    });

    it('names a finished row with how long ago', () => {
      const finished: Timer = { ...base, status: 'finished', finishedAt: 0, alertedAt: 0 };
      expect(rowLabel(finished, 0, 7 * 60_000)).toBe('Pancakes: Simmer 10 minutes, finished 7 minutes ago');
    });
  });

  describe('finishedRowText (A1, A6)', () => {
    const finished: Timer = { ...base, status: 'finished', finishedAt: 1_000_000, alertedAt: 1_000_100 };

    it('reads done for a timer that finished while the person was here', () => {
      expect(finishedRowText(finished, 1_030_000)).toBe('Pancakes: Simmer 10 minutes — done');
    });

    it('reads finished ago once a minute has passed', () => {
      expect(finishedRowText(finished, 1_000_000 + 125_000)).toBe('Pancakes: Simmer 10 minutes — finished 2 minutes ago');
    });

    it('reads finished ago for a timer that was found late', () => {
      const late: Timer = { ...finished, alertedAt: 1_000_000 + 7 * 60_000 };
      expect(finishedRowText(late, late.alertedAt! + 100)).toBe('Pancakes: Simmer 10 minutes — finished 7 minutes ago');
    });
  });

  describe('deepLink (C4, SEC-2)', () => {
    it('builds commands and query parameters from the id and path only', () => {
      expect(deepLink('r1', [2, 1])).toEqual({
        commands: ['/recipes', 'r1'],
        queryParams: { tab: 'instructions', step: '2-1' },
      });
      expect(deepLink('abc_9-x', [0]).queryParams.step).toBe('0');
    });
  });
});
