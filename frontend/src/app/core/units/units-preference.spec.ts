import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import type { UnitMode } from '@nabbit/recipe-core';
import { UNITS_KEY, UNITS_STORAGE, UnitsPreference, unitModeLabel } from './units-preference';

interface FakeStorage {
  getItem: jest.Mock<string | null, [string]>;
  setItem: jest.Mock<void, [string, string]>;
}

function fakeStorage(initial?: string): FakeStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set('nabbit.unitMode', initial);
  return {
    data,
    getItem: jest.fn((k: string) => data.get(k) ?? null),
    setItem: jest.fn((k: string, v: string) => void data.set(k, v)),
  };
}

function create(storage: unknown) {
  const announce = jest.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({
    providers: [
      { provide: UNITS_STORAGE, useValue: storage },
      { provide: LiveAnnouncer, useValue: { announce } },
    ],
  });
  return { service: TestBed.inject(UnitsPreference), announce };
}

describe('UnitsPreference', () => {
  it('uses the key nabbit.unitMode', () => {
    expect(UNITS_KEY).toBe('nabbit.unitMode');
  });

  it('defaults to original when nothing is stored, and writes and announces nothing at startup', () => {
    const storage = fakeStorage();
    const { service, announce } = create(storage);
    expect(service.mode()).toBe('original');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it.each(['metric', 'imperial', 'original'] as const)('honours a stored %s', (mode) => {
    const { service } = create(fakeStorage(mode));
    expect(service.mode()).toBe(mode);
  });

  it.each(['grams', '', 'Metric', 'IMPERIAL', ' metric', '{"a":1}', 'null'])(
    'gives original for the unrecognised stored value %j',
    (value) => {
      const { service } = create(fakeStorage(value));
      expect(service.mode()).toBe('original');
    },
  );

  it('gives original, with no error, when getItem throws', () => {
    const storage = fakeStorage();
    storage.getItem.mockImplementation(() => {
      throw new Error('blocked');
    });
    const { service } = create(storage);
    expect(service.mode()).toBe('original');
  });

  it('changes the mode in memory when setItem throws, and raises nothing', () => {
    const storage = fakeStorage();
    storage.setItem.mockImplementation(() => {
      throw new Error('quota');
    });
    const { service, announce } = create(storage);
    expect(() => service.setMode('imperial')).not.toThrow();
    expect(service.mode()).toBe('imperial');
    expect(announce).toHaveBeenCalledWith('Units: Imperial', 'polite');
  });

  it('works in memory with null storage', () => {
    const { service, announce } = create(null);
    expect(service.mode()).toBe('original');
    expect(() => service.setMode('metric')).not.toThrow();
    expect(service.mode()).toBe('metric');
    expect(announce).toHaveBeenCalledWith('Units: Metric', 'polite');
  });

  it('writes the key and changes the signal on a real change', () => {
    const storage = fakeStorage();
    const { service } = create(storage);
    service.setMode('imperial');
    expect(service.mode()).toBe('imperial');
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(storage.setItem).toHaveBeenCalledWith('nabbit.unitMode', 'imperial');
    expect(storage.data.get('nabbit.unitMode')).toBe('imperial');
  });

  it('is a no-op for the current mode: no write, no announcement', () => {
    const storage = fakeStorage('metric');
    const { service, announce } = create(storage);
    service.setMode('metric');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
    expect(service.mode()).toBe('metric');
  });

  it('treats the default as the current mode: choosing original at startup is a no-op', () => {
    const storage = fakeStorage();
    const { service, announce } = create(storage);
    service.setMode('original');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it.each([
    ['metric', 'Units: Metric'],
    ['imperial', 'Units: Imperial'],
    ['original', 'Units: As written'],
  ] as const)('announces %s politely as "%s"', (mode, text) => {
    const { service, announce } = create(fakeStorage(mode === 'metric' ? 'imperial' : 'metric'));
    service.setMode(mode);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(text, 'polite');
  });

  it('exposes a read-only signal (no set or update)', () => {
    const { service } = create(fakeStorage());
    const signal = service.mode as unknown as Record<string, unknown>;
    expect(signal['set']).toBeUndefined();
    expect(signal['update']).toBeUndefined();
  });

  it('survives an announcer that rejects', async () => {
    const storage = fakeStorage();
    const announce = jest.fn().mockRejectedValue(new Error('no live region'));
    TestBed.configureTestingModule({
      providers: [
        { provide: UNITS_STORAGE, useValue: storage },
        { provide: LiveAnnouncer, useValue: { announce } },
      ],
    });
    const service = TestBed.inject(UnitsPreference);
    expect(() => service.setMode('metric')).not.toThrow();
    await Promise.resolve();
    expect(service.mode()).toBe('metric');
  });
});

describe('unitModeLabel', () => {
  it('maps each mode to its on-screen label', () => {
    const labels: Record<UnitMode, string> = { metric: 'Metric', imperial: 'Imperial', original: 'As written' };
    for (const mode of Object.keys(labels) as UnitMode[]) expect(unitModeLabel(mode)).toBe(labels[mode]);
  });
});
