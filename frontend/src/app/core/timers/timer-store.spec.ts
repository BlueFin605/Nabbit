import { TestBed } from '@angular/core/testing';
import { TimerStore, TIMER_STORAGE, settle } from './timer-store';
import { DAY_MS, MAX_TIMERS, TIMERS_KEY, type Timer } from './timer.model';

const NOW = 1_800_000_000_000;

/** A small in-memory Storage; `failOn` makes the named methods throw. */
function fakeStorage(failOn: ('getItem' | 'setItem' | 'removeItem')[] = []) {
  const data = new Map<string, string>();
  const mocks = {
    getItem: jest.fn((k: string) => {
      if (failOn.includes('getItem')) throw new Error('blocked');
      return data.get(k) ?? null;
    }),
    setItem: jest.fn((k: string, v: string) => {
      if (failOn.includes('setItem')) throw new Error('quota');
      data.set(k, v);
    }),
    removeItem: jest.fn((k: string) => {
      if (failOn.includes('removeItem')) throw new Error('blocked');
      data.delete(k);
    }),
  };
  return { data, storage: mocks as unknown as Storage, mocks };
}

function setup(storage: Storage | null) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: TIMER_STORAGE, useValue: storage }] });
  return TestBed.inject(TimerStore);
}

const running = (over: Record<string, unknown> = {}) => ({
  timerKey: 'r1|2-1|0',
  recipeId: 'r1',
  stepPath: [2, 1],
  durationIndex: 0,
  recipeTitle: 'Pancakes',
  stepText: 'Simmer 10 minutes',
  durationSeconds: 600,
  status: 'running',
  startedAt: NOW - 1000,
  endsAt: NOW + 599_000,
  ...over,
});
const paused = (over: Record<string, unknown> = {}) => {
  const { endsAt: _e, ...rest } = running();
  void _e;
  return { ...rest, status: 'paused', remainingMs: 180_000, pausedAt: NOW - 500, ...over };
};
const finished = (over: Record<string, unknown> = {}) => {
  const { endsAt: _e, ...rest } = running();
  void _e;
  return { ...rest, status: 'finished', finishedAt: NOW - 5000, ...over };
};

/** Seeds storage with raw entries and reads them back. */
function readOf(entries: unknown[], failOn: ('getItem' | 'setItem' | 'removeItem')[] = []) {
  const fake = fakeStorage(failOn);
  fake.data.set(TIMERS_KEY, JSON.stringify(entries));
  const store = setup(fake.storage);
  return { ...fake, store, timers: store.read(NOW) };
}

describe('TimerStore', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('reading', () => {
    it('reads a valid running timer', () => {
      const { timers } = readOf([running()]);
      expect(timers).toEqual([running()]);
    });

    it('reads valid paused and finished timers, with their own fields only', () => {
      const { timers } = readOf([paused({ timerKey: 'r1|0|0', stepPath: [0] }), finished({ timerKey: 'r1|1|0', stepPath: [1], alertedAt: NOW - 4000 })]);
      expect(timers.map((t) => t.status)).toEqual(['paused', 'finished']);
      expect(timers[0].remainingMs).toBe(180_000);
      expect(timers[1].alertedAt).toBe(NOW - 4000);
      expect('endsAt' in timers[0]).toBe(false);
    });

    it('returns nothing for a missing key and writes nothing', () => {
      const fake = fakeStorage();
      const store = setup(fake.storage);
      expect(store.read(NOW)).toEqual([]);
      expect(fake.mocks.setItem).not.toHaveBeenCalled();
    });

    it('S-11: discards invalid JSON and removes the key', () => {
      const fake = fakeStorage();
      fake.data.set(TIMERS_KEY, '[1,2');
      const store = setup(fake.storage);
      expect(store.read(NOW)).toEqual([]);
      expect(fake.data.has(TIMERS_KEY)).toBe(false);
    });

    it.each(['{}', '"x"', '42', 'null', '{"0":{}}'])('discards a non-array value %s and removes the key', (raw) => {
      const fake = fakeStorage();
      fake.data.set(TIMERS_KEY, raw);
      const store = setup(fake.storage);
      expect(store.read(NOW)).toEqual([]);
      expect(fake.data.has(TIMERS_KEY)).toBe(false);
    });

    it('survives storage that throws, warning once without a value', () => {
      const fake = fakeStorage(['getItem']);
      const store = setup(fake.storage);
      expect(store.read(NOW)).toEqual([]);
      expect(store.read(NOW)).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]).toEqual(['[timers] timer storage unavailable']);
    });

    it('survives no storage at all', () => {
      const store = setup(null);
      expect(store.read(NOW)).toEqual([]);
      expect(() => store.write([])).not.toThrow();
    });

    it('drops elements that are not plain objects, keeping the rest', () => {
      const { timers } = readOf([null, 5, 'x', [1], running()]);
      expect(timers).toHaveLength(1);
    });
  });

  describe('ST2 validation', () => {
    it.each([
      ['an unknown status', running({ status: 'done' })],
      ['a missing status', (() => { const r = running(); delete (r as Record<string, unknown>)['status']; return r; })()],
      ['a running timer without endsAt', running({ endsAt: undefined })],
      ['a running timer with a non-finite endsAt', running({ endsAt: 'soon' })],
      ['a paused timer without remainingMs', paused({ remainingMs: undefined })],
      ['a paused timer without pausedAt', paused({ pausedAt: undefined })],
      ['a finished timer without finishedAt', finished({ finishedAt: undefined })],
      ['a finished timer with a non-finite alertedAt', finished({ alertedAt: 'yes' })],
      ['a missing startedAt', running({ startedAt: undefined })],
      ['durationSeconds 0', running({ durationSeconds: 0 })],
      ['durationSeconds over 24 hours', running({ durationSeconds: 86_401 })],
      ['a fractional durationSeconds', running({ durationSeconds: 1.5 })],
      ['a string durationSeconds', running({ durationSeconds: '600' })],
      ['a negative remainingMs', paused({ remainingMs: -1 })],
      ['a remainingMs above the duration', paused({ remainingMs: 600_001 })],
      ['an empty recipeId', running({ recipeId: '', timerKey: '|2-1|0' })],
      ['a recipeId with a space', running({ recipeId: 'a b', timerKey: 'a b|2-1|0' })],
      ['a recipeId of 65 characters', running({ recipeId: 'a'.repeat(65), timerKey: `${'a'.repeat(65)}|2-1|0` })],
      ['a numeric recipeId', running({ recipeId: 5 })],
      ['an empty stepPath', running({ stepPath: [], timerKey: 'r1||0' })],
      ['a stepPath of nine indexes', running({ stepPath: [0, 0, 0, 0, 0, 0, 0, 0, 0], timerKey: 'r1|0-0-0-0-0-0-0-0-0|0' })],
      ['a negative stepPath index', running({ stepPath: [2, -1], timerKey: 'r1|2--1|0' })],
      ['a fractional stepPath index', running({ stepPath: [1.5], timerKey: 'r1|1.5|0' })],
      ['a non-array stepPath', running({ stepPath: '2-1' })],
      ['a string stepPath index', running({ stepPath: ['2'], timerKey: 'r1|2|0' })],
      ['a durationIndex of 20', running({ durationIndex: 20, timerKey: 'r1|2-1|20' })],
      ['a negative durationIndex', running({ durationIndex: -1, timerKey: 'r1|2-1|-1' })],
      ['a fractional durationIndex', running({ durationIndex: 0.5, timerKey: 'r1|2-1|0.5' })],
      ['a mismatched timerKey', running({ timerKey: 'r1|2-1|1' })],
      ['a missing timerKey', running({ timerKey: undefined })],
      ['a non-string recipeTitle', running({ recipeTitle: 4 })],
      ['a non-string stepText', running({ stepText: null })],
    ])('drops %s', (_name, entry) => {
      expect(readOf([entry]).timers).toEqual([]);
    });

    it('keeps the boundary values: 24 hours, a path of 8 and a durationIndex of 19', () => {
      const path = [1, 2, 3, 4, 5, 6, 7, 8];
      const { timers } = readOf([
        running({ durationSeconds: 86_400, endsAt: NOW + 86_400_000 }),
        running({ stepPath: path, timerKey: `r1|${path.join('-')}|19`, durationIndex: 19 }),
      ]);
      expect(timers).toHaveLength(2);
    });

    it('rebuilds the key and drops a second element with the same key, keeping the first', () => {
      const { timers } = readOf([running({ recipeTitle: 'First' }), running({ recipeTitle: 'Second' })]);
      expect(timers.map((t) => t.recipeTitle)).toEqual(['First']);
    });

    it('cuts long text to 200 and 500 characters', () => {
      const { timers } = readOf([running({ recipeTitle: 't'.repeat(300), stepText: 's'.repeat(900) })]);
      expect(timers[0].recipeTitle).toHaveLength(200);
      expect(timers[0].stepText).toHaveLength(500);
    });

    it('keeps a short range label and drops a non-string or overlong one', () => {
      expect(readOf([running({ rangeLabel: '25–30 min' })]).timers[0].rangeLabel).toBe('25–30 min');
      expect(readOf([running({ rangeLabel: 7 })]).timers[0].rangeLabel).toBeUndefined();
      expect(readOf([running({ rangeLabel: 'x'.repeat(80) })]).timers[0].rangeLabel).toHaveLength(40);
    });

    it('T7b: clamps an endsAt beyond now + duration', () => {
      const { timers } = readOf([running({ endsAt: NOW + 10 * 600_000 })]);
      expect(timers[0].endsAt).toBe(NOW + 600_000);
    });

    it('clamps a future finishedAt, pausedAt and alertedAt to now', () => {
      const { timers } = readOf([
        finished({ finishedAt: NOW + 99_000, alertedAt: NOW + 50_000, timerKey: 'r1|0|0', stepPath: [0] }),
        paused({ pausedAt: NOW + 7000, timerKey: 'r1|1|0', stepPath: [1] }),
      ]);
      expect(timers[0].finishedAt).toBe(NOW);
      expect(timers[0].alertedAt).toBe(NOW);
      expect(timers[1].pausedAt).toBe(NOW);
    });

    it('never copies the keys __proto__, constructor or prototype', () => {
      const fake = fakeStorage();
      const entry = JSON.stringify(running())
        .replace('{', '{"__proto__":{"polluted":true},"constructor":{"x":1},"prototype":{"y":2},')
        .replace('"recipeTitle"', '"recipeTitle"');
      fake.data.set(TIMERS_KEY, `[${entry}]`);
      const store = setup(fake.storage);
      const [t] = store.read(NOW);
      expect(Object.keys(t)).not.toEqual(expect.arrayContaining(['__proto__', 'constructor', 'prototype']));
      expect(Object.prototype.hasOwnProperty.call(t, '__proto__')).toBe(false);
      expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
      expect((t as unknown as Record<string, unknown>)['polluted']).toBeUndefined();
    });

    it('keeps at most 100 timers, the first 100 by startedAt', () => {
      const entries = Array.from({ length: 105 }, (_, i) =>
        running({ recipeId: `r${i}`, timerKey: `r${i}|0|0`, stepPath: [0], startedAt: NOW - 1000 + (104 - i) }),
      );
      const { timers } = readOf(entries);
      expect(timers).toHaveLength(MAX_TIMERS);
      expect(timers.some((t) => t.recipeId === 'r0')).toBe(false);
      expect(timers.some((t) => t.recipeId === 'r104')).toBe(true);
    });
  });

  describe('expiry on load (ST3)', () => {
    it('T7a: a running timer overdue by less than 24 h becomes finished at its endsAt, not yet alerted', () => {
      const { timers } = readOf([running({ endsAt: NOW - 7 * 60_000 })]);
      expect(timers[0].status).toBe('finished');
      expect(timers[0].finishedAt).toBe(NOW - 7 * 60_000);
      expect(timers[0].alertedAt).toBeUndefined();
      expect(timers[0].endsAt).toBeUndefined();
    });

    it('T7a: one overdue by more than 24 h is dropped silently', () => {
      expect(readOf([running({ endsAt: NOW - DAY_MS - 1 })]).timers).toEqual([]);
    });

    it('T7: a finished timer older than 24 h and a paused one older than 24 h are dropped', () => {
      const { timers } = readOf([
        finished({ finishedAt: NOW - DAY_MS - 1, timerKey: 'r1|0|0', stepPath: [0] }),
        paused({ pausedAt: NOW - DAY_MS - 1, timerKey: 'r1|1|0', stepPath: [1] }),
        finished({ finishedAt: NOW - DAY_MS + 1000, timerKey: 'r1|2|0', stepPath: [2] }),
        paused({ pausedAt: NOW - DAY_MS + 1000, timerKey: 'r1|3|0', stepPath: [3] }),
      ]);
      expect(timers.map((t) => t.stepPath[0])).toEqual([2, 3]);
    });

    it('a finished timer with alertedAt keeps it, and one without stays unalerted', () => {
      const { timers } = readOf([
        finished({ alertedAt: NOW - 4000 }),
        finished({ timerKey: 'r1|0|0', stepPath: [0] }),
      ]);
      expect(timers.find((t) => t.stepPath[0] === 2)?.alertedAt).toBe(NOW - 4000);
      expect(timers.find((t) => t.stepPath[0] === 0)?.alertedAt).toBeUndefined();
    });
  });

  describe('writing', () => {
    it('writes the cleaned list back once when something was dropped', () => {
      const { data, mocks } = readOf([running(), { junk: true }]);
      expect(mocks.setItem).toHaveBeenCalledTimes(1);
      expect(JSON.parse(data.get(TIMERS_KEY) ?? '[]')).toHaveLength(1);
    });

    it('does not write back a list that is already clean', () => {
      const fake = fakeStorage();
      const store = setup(fake.storage);
      store.write([running() as unknown as Timer]);
      fake.mocks.setItem.mockClear();
      expect(store.read(NOW)).toHaveLength(1);
      expect(fake.mocks.setItem).not.toHaveBeenCalled();
    });

    it('write stores the array under the one key', () => {
      const fake = fakeStorage();
      const store = setup(fake.storage);
      store.write([running() as unknown as Timer]);
      expect(JSON.parse(fake.data.get(TIMERS_KEY) ?? 'null')).toEqual([running()]);
    });

    it('ST5: a failed write warns once and does not throw', () => {
      const fake = fakeStorage(['setItem']);
      const store = setup(fake.storage);
      expect(() => store.write([running() as unknown as Timer])).not.toThrow();
      expect(() => store.write([])).not.toThrow();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(warn.mock.calls)).not.toContain('Pancakes');
    });
  });

  describe('settle', () => {
    const t = (over: Partial<Timer>): Timer => ({ ...(running() as unknown as Timer), ...over });

    it('returns the same list when nothing changes', () => {
      const list = [t({})];
      const out = settle(list, NOW);
      expect(out.changed).toBe(false);
      expect(out.timers).toBe(list);
    });

    it('finishes exactly at endsAt and not before (T5)', () => {
      const list = [t({ endsAt: NOW + 1000 })];
      expect(settle(list, NOW + 999).changed).toBe(false);
      const out = settle(list, NOW + 1000);
      expect(out.changed).toBe(true);
      expect(out.timers[0]).toMatchObject({ status: 'finished', finishedAt: NOW + 1000 });
    });

    it('does not mutate its input', () => {
      const original = t({ endsAt: NOW - 1 });
      settle([original], NOW);
      expect(original.status).toBe('running');
    });
  });
});
