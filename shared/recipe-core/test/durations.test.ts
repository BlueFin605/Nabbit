import { describe, expect, it } from 'vitest';
import { findDurations } from '../src/index';

const secs = (text: string): number[] => findDurations(text).map((d) => d.seconds);

describe('findDurations: examples S-1 to S-5', () => {
  it('S-1: simmer for 20 minutes', () => {
    const [d, ...rest] = findDurations('Simmer for 20 minutes');
    expect(rest).toEqual([]);
    expect(d).toEqual({ index: 0, seconds: 1200, matchedText: '20 minutes', start: 11, end: 21 });
    expect(d.rangeLabel).toBeUndefined();
  });

  it('S-2: a range uses the lower bound and carries a label', () => {
    const [d, ...rest] = findDurations('Bake 25–30 min');
    expect(rest).toEqual([]);
    expect(d.seconds).toBe(1500);
    expect(d.rangeLabel).toBe('25–30 min');
  });

  it('S-3: two separate durations in text order', () => {
    const found = findDurations('Cook 1 hr 15 min, then rest 10 minutes');
    expect(found.map((d) => d.seconds)).toEqual([4500, 600]);
    expect(found.map((d) => d.index)).toEqual([0, 1]);
  });

  it.each([
    'Preheat to 180°C',
    'Add 2 cups',
    'Leave overnight',
    'Marinate 48 hours',
    'Cook 0 minutes',
  ])('S-4: no chip for %s', (text) => {
    expect(findDurations(text)).toEqual([]);
  });

  it('S-5: exactly 24 hours is allowed', () => {
    expect(secs('Rest 24 hours')).toEqual([86400]);
  });
});

describe('D1 units and case', () => {
  it.each([
    ['5 s', 5],
    ['5 sec', 5],
    ['5 secs', 5],
    ['5 second', 5],
    ['5 seconds', 5],
    ['5 m', 300],
    ['5 min', 300],
    ['5 mins', 300],
    ['5 minute', 300],
    ['5 minutes', 300],
    ['2 h', 7200],
    ['2 hr', 7200],
    ['2 hrs', 7200],
    ['2 hour', 7200],
    ['2 hours', 7200],
    ['5 MINUTES', 300],
    ['5 Min', 300],
    ['20m', 1200],
    ['20 m', 1200],
    ['20min', 1200],
    ['1h', 3600],
  ])('%s', (text, expected) => {
    expect(secs(text)).toEqual([expected]);
  });

  it.each(['5 minced onions', '5 hot peppers', '5 secure', '5 mix', '5 hoursx','minced'])(
    'a unit is not the start of a longer word: %s',
    (text) => {
      expect(findDurations(text)).toEqual([]);
    },
  );

  it('a one-letter unit with no number before it gives nothing', () => {
    expect(findDurations('add m and h and s')).toEqual([]);
  });

  it('D1a: a hyphenated adjective is one duration and not a range', () => {
    const found = findDurations('A 20-minute simmer, then a 1-hour rest');
    expect(found.map((d) => d.seconds)).toEqual([1200, 3600]);
    expect(found.every((d) => d.rangeLabel === undefined)).toBe(true);
  });
});

describe('D2 numbers', () => {
  it.each([
    ['20 min', 1200],
    ['1.5 hours', 5400],
    ['1/2 hour', 1800],
    ['1 1/2 hours', 5400],
    ['½ hour', 1800],
    ['1½ hours', 5400],
    ['1 ½ hours', 5400],
    ['0.5 min', 30],
  ])('%s', (text, expected) => {
    expect(secs(text)).toEqual([expected]);
  });

  it('a zero denominator never produces a duration or throws', () => {
    expect(() => findDurations('1/0 minutes')).not.toThrow();
    expect(findDurations('1/0 minutes')).toEqual([]);
  });
});

describe('D3 compounds', () => {
  it.each([
    ['1 hour 30 minutes', 5400],
    ['1 hr 15 min', 4500],
    ['1 h 30 m', 5400],
    ['1h30m', 5400],
    ['1 hour and 30 minutes', 5400],
    ['1 hour, 30 minutes', 5400],
    ['1 hour 30 minutes 15 seconds', 5415],
    ['10 minutes, 30 seconds apart', 630],
  ])('%s is one duration', (text, expected) => {
    expect(secs(text)).toEqual([expected]);
  });

  it('units must descend: 30 minutes 1 hour is two durations', () => {
    expect(secs('30 minutes 1 hour')).toEqual([1800, 3600]);
  });

  it('equal units are not joined', () => {
    expect(secs('5 minutes 5 minutes')).toEqual([300, 300]);
  });
});

describe('D4 ranges', () => {
  it.each([
    ['25-30 min', 1500, '25–30 min'],
    ['25–30 min', 1500, '25–30 min'],
    ['10 to 15 minutes', 600, '10–15 min'],
    ['1-2 hours', 3600, '1–2 hr'],
    ['30-45 sec', 30, '30–45 sec'],
    ['20-25 m', 1200, '20–25 min'],
    ['20-25m', 1200, '20–25 min'],
    ['5 min - 10 min', 300, '5–10 min'],
    ['45 min to 1 hour', 2700, '45 min–1 hr'],
  ])('%s', (text, expected, label) => {
    const found = findDurations(text);
    expect(found).toHaveLength(1);
    expect(found[0].seconds).toBe(expected);
    expect(found[0].rangeLabel).toBe(label);
  });

  it('a bad upper bound is not a range: lower number only, no label', () => {
    const found = findDurations('Bake 30-20 min');
    expect(found).toHaveLength(1);
    expect(found[0].seconds).toBe(1800);
    expect(found[0].rangeLabel).toBeUndefined();
  });

  it('an equal upper bound is not a range either', () => {
    const found = findDurations('Bake 20-20 min');
    expect(found[0].seconds).toBe(1200);
    expect(found[0].rangeLabel).toBeUndefined();
  });

  it('a zero lower bound fails D9 and gives no chip', () => {
    expect(findDurations('Rest 0-5 min')).toEqual([]);
  });

  it('a range whose second number has no unit is not a range', () => {
    expect(findDurations('Heat to 350-400 degrees')).toEqual([]);
    expect(secs('Cook 10 minutes - 15 cm deep')).toEqual([600]);
  });
});

describe('D5 separate durations', () => {
  it('each gets its own entry in text order', () => {
    const found = findDurations('simmer 10 minutes, then rest 5 minutes');
    expect(found.map((d) => d.seconds)).toEqual([600, 300]);
  });
});

describe('non-matches', () => {
  it.each([
    'Heat the oven to 350 °F',
    'Bake at 180 C',
    'Bake at 350F',
    'Add 2 cups of flour',
    'Add 500 g butter',
    'Leave overnight',
    'Wait a few minutes',
    'Bake until golden',
    'Set to gas mark 4',
    'Step 3 of 5',
    'Serves 4',
    'Add 2 eggs',
    '',
    '   ',
  ])('%j gives nothing', (text) => {
    expect(findDurations(text)).toEqual([]);
  });

  it('D9: 0 seconds and more than 24 hours give nothing', () => {
    expect(findDurations('0 seconds')).toEqual([]);
    expect(findDurations('86401 seconds')).toEqual([]);
    expect(findDurations('25 hours')).toEqual([]);
  });

  it('never throws on non-string input', () => {
    expect(findDurations(undefined as unknown as string)).toEqual([]);
    expect(findDurations(null as unknown as string)).toEqual([]);
    expect(findDurations(42 as unknown as string)).toEqual([]);
  });
});

describe('D11 rounding and the cap', () => {
  it('rounds to whole seconds', () => {
    expect(secs('1.3 sec')).toEqual([1]);
    expect(secs('1/7 hour')).toEqual([514]);
  });

  it('a duration that rounds to 0 gives no chip', () => {
    expect(findDurations('0.2 sec')).toEqual([]);
  });

  it('returns at most 20 durations, the first 20', () => {
    const text = Array.from({ length: 25 }, (_, i) => `${i + 1} min`).join(', ');
    const found = findDurations(text);
    expect(found).toHaveLength(20);
    expect(found.map((d) => d.index)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(found[19].seconds).toBe(20 * 60);
  });
});

describe('offsets and order', () => {
  it('start and end locate matchedText in the source', () => {
    const text = 'Sear 3 min per side, then roast 1 hr 15 min until done';
    const found = findDurations(text);
    expect(found).toHaveLength(2);
    for (const d of found) {
      expect(text.slice(d.start, d.end)).toBe(d.matchedText);
    }
    expect(found[0].matchedText).toBe('3 min');
    expect(found[1].matchedText).toBe('1 hr 15 min');
    expect(found[0].start).toBeLessThan(found[1].start);
  });
});

describe('performance guard (NFR3.8)', () => {
  const time = (text: string): number => {
    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      findDurations(text);
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };

  it.each([
    ['digits', (n: number) => '1'.repeat(n)],
    ['repeats of "1 1 1 "', (n: number) => '1 1 1 '.repeat(Math.ceil(n / 6))],
    ['spaces after a number', (n: number) => '1' + ' '.repeat(n)],
    ['dash chains', (n: number) => '1-'.repeat(Math.ceil(n / 2))],
    ['zero durations', (n: number) => '0 min '.repeat(Math.ceil(n / 6))],
  ])('a 50 000 character %s text stays under 250 ms', (_name, make) => {
    expect(time(make(50_000))).toBeLessThan(250);
  });

  it('a 10 times longer text takes no more than 20 times as long', () => {
    const make = (n: number) => '1 1 1 x 1/ 1 1 mix '.repeat(Math.ceil(n / 19));
    const small = Math.max(time(make(5_000)), 0.5);
    const large = time(make(50_000));
    expect(large).toBeLessThanOrEqual(small * 20);
  });
});
