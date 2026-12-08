import { TestBed } from '@angular/core/testing';
import { TAB_MEMORY_KEY, TAB_MEMORY_MAX, TAB_MEMORY_STORAGE, TabMemory } from './tab-memory';

/** A small in-memory Storage; `failOn` makes the named methods throw. */
function fakeStorage(failOn: ('getItem' | 'setItem')[] = []) {
  const data = new Map<string, string>();
  const storage = {
    getItem: jest.fn((k: string) => {
      if (failOn.includes('getItem')) throw new Error('blocked');
      return data.get(k) ?? null;
    }),
    setItem: jest.fn((k: string, v: string) => {
      if (failOn.includes('setItem')) throw new Error('quota');
      data.set(k, v);
    }),
    removeItem: jest.fn((k: string) => {
      data.delete(k);
    }),
  };
  return { data, storage: storage as unknown as Storage, mocks: storage };
}

function setup(failOn: ('getItem' | 'setItem')[] = []) {
  const fake = fakeStorage(failOn);
  TestBed.configureTestingModule({ providers: [{ provide: TAB_MEMORY_STORAGE, useValue: fake.storage }] });
  return { ...fake, memory: TestBed.inject(TabMemory) };
}

const stored = (data: Map<string, string>) => JSON.parse(data.get(TAB_MEMORY_KEY) ?? 'null') as Record<string, { tab: string; lastUsedAt: number }>;

describe('TabMemory', () => {
  let warn: jest.SpyInstance;
  let now: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    now = jest.spyOn(Date, 'now').mockReturnValue(5000);
  });
  afterEach(() => jest.restoreAllMocks());

  it('gives null for a missing key', () => {
    const { memory } = setup();
    expect(memory.read('r1')).toBeNull();
  });

  it('gives the saved tab back, per recipe', () => {
    const { memory, data } = setup();
    memory.save('r1', 'instructions');
    memory.save('r2', 'ingredients');
    expect(memory.read('r1')).toBe('instructions');
    expect(memory.read('r2')).toBe('ingredients');
    expect(memory.read('r3')).toBeNull();
    expect(stored(data)['r1']).toEqual({ tab: 'instructions', lastUsedAt: 5000 });
  });

  it('drops the oldest entry when the 201st is saved', () => {
    const { memory, data } = setup();
    for (let i = 0; i < TAB_MEMORY_MAX; i++) {
      now.mockReturnValue(1000 + i);
      memory.save(`r${i}`, 'instructions');
    }
    expect(Object.keys(stored(data))).toHaveLength(TAB_MEMORY_MAX);
    now.mockReturnValue(9000);
    memory.save('newest', 'instructions');
    const map = stored(data);
    expect(Object.keys(map)).toHaveLength(TAB_MEMORY_MAX);
    expect(map['r0']).toBeUndefined();
    expect(map['r1']).toBeDefined();
    expect(map['newest']).toBeDefined();
  });

  it.each([['non-JSON', '{oops'], ['an array', '[1,2]'], ['a primitive', '42'], ['null', 'null']])('clears the key when the data is %s', (_n, raw) => {
    const { memory, data } = setup();
    data.set(TAB_MEMORY_KEY, raw);
    expect(memory.read('r1')).toBeNull();
    expect(data.has(TAB_MEMORY_KEY)).toBe(false);
  });

  it('ignores an entry with a wrong tab or a non-finite lastUsedAt, keeping the valid ones', () => {
    const { memory, data } = setup();
    data.set(
      TAB_MEMORY_KEY,
      JSON.stringify({
        bad1: { tab: 'steps', lastUsedAt: 1 },
        bad2: { tab: 'instructions', lastUsedAt: 'x' },
        bad3: { tab: 'instructions', lastUsedAt: null },
        bad4: 'instructions',
        good: { tab: 'instructions', lastUsedAt: 10 },
      }),
    );
    expect(memory.read('bad1')).toBeNull();
    expect(memory.read('bad2')).toBeNull();
    expect(memory.read('bad3')).toBeNull();
    expect(memory.read('bad4')).toBeNull();
    expect(memory.read('good')).toBe('instructions');
  });

  it('skips __proto__, constructor and prototype keys', () => {
    const { memory, data } = setup();
    data.set(
      TAB_MEMORY_KEY,
      '{"__proto__":{"tab":"instructions","lastUsedAt":1},"constructor":{"tab":"instructions","lastUsedAt":1},"prototype":{"tab":"instructions","lastUsedAt":1},"ok":{"tab":"instructions","lastUsedAt":1}}',
    );
    expect(memory.read('__proto__')).toBeNull();
    expect(memory.read('constructor')).toBeNull();
    expect(memory.read('prototype')).toBeNull();
    expect(memory.read('ok')).toBe('instructions');
    memory.save('other', 'ingredients');
    const map = stored(data);
    expect(Object.keys(map).sort()).toEqual(['ok', 'other']);
  });

  it('never saves those keys either', () => {
    const { memory, data } = setup();
    memory.save('__proto__', 'instructions');
    expect(data.has(TAB_MEMORY_KEY)).toBe(false);
    expect(memory.read('__proto__')).toBeNull();
  });

  it('clamps a future lastUsedAt to now', () => {
    const { memory, data } = setup();
    data.set(TAB_MEMORY_KEY, JSON.stringify({ future: { tab: 'instructions', lastUsedAt: 9e15 } }));
    expect(memory.read('future')).toBe('instructions');
    memory.save('other', 'ingredients');
    expect(stored(data)['future'].lastUsedAt).toBe(5000);
  });

  it('returns null and warns once when getItem throws', () => {
    const { memory } = setup(['getItem']);
    expect(memory.read('r1')).toBeNull();
    expect(memory.read('r1')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[tabs] tab memory unavailable', expect.any(Error));
  });

  it('does nothing quietly and warns once when setItem throws', () => {
    const { memory } = setup(['setItem']);
    expect(() => memory.save('r1', 'instructions')).not.toThrow();
    expect(() => memory.save('r2', 'instructions')).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not read or write for a null recipe id', () => {
    const { memory, mocks } = setup();
    expect(memory.read(null)).toBeNull();
    memory.save(null, 'instructions');
    expect(mocks.getItem).not.toHaveBeenCalled();
    expect(mocks.setItem).not.toHaveBeenCalled();
  });

  it('works without any storage (null)', () => {
    TestBed.configureTestingModule({ providers: [{ provide: TAB_MEMORY_STORAGE, useValue: null }] });
    const memory = TestBed.inject(TabMemory);
    expect(memory.read('r1')).toBeNull();
    expect(() => memory.save('r1', 'instructions')).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
