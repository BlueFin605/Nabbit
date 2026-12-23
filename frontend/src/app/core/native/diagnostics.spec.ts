import { createDiagnostics, MAX_REASON_LENGTH, type DiagnosticsStore } from './diagnostics';

function memoryStore(): DiagnosticsStore & { value: string | null } {
  const s = {
    value: null as string | null,
    read: () => s.value,
    write: (v: string) => {
      s.value = v;
    },
  };
  return s;
}

describe('diagnostics (NFR10.1)', () => {
  it('starts with versions only and no update result', () => {
    const d = createDiagnostics({ store: memoryStore(), log: jest.fn(), installedVersion: '1.0.7' });
    expect(d.snapshot()).toEqual({ installedVersion: '1.0.7', webVersion: '1.0.7', lastUpdate: null });
  });

  it('keeps an applied result with the web part version', () => {
    const log = jest.fn();
    const d = createDiagnostics({ store: memoryStore(), log, installedVersion: '1.0.7' });
    d.setWebVersion('1.0.12');
    d.record({ kind: 'applied', version: '1.0.12' });
    expect(d.snapshot().webVersion).toBe('1.0.12');
    expect(d.snapshot().lastUpdate).toEqual({ kind: 'applied', version: '1.0.12' });
  });

  it.each([
    [{ kind: 'refused', reason: 'untrusted-address' } as const],
    [{ kind: 'rolled-back', version: '1.0.12' } as const],
    [{ kind: 'check-failed', reason: 'timeout' } as const],
  ])('keeps %j and writes it through the injected log function', (result) => {
    const log = jest.fn();
    const d = createDiagnostics({ store: memoryStore(), log, installedVersion: '1.0.7' });
    d.record(result);
    expect(d.snapshot().lastUpdate).toEqual(result);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('survives a restart: the last result is read back from the store', () => {
    const store = memoryStore();
    createDiagnostics({ store, log: jest.fn(), installedVersion: '1.0.7' }).record({ kind: 'applied', version: '1.0.9' });
    const again = createDiagnostics({ store, log: jest.fn(), installedVersion: '1.0.7' });
    expect(again.snapshot().lastUpdate).toEqual({ kind: 'applied', version: '1.0.9' });
  });

  it('cuts a long reason and refuses free text with spaces or punctuation (no replies, names or tokens)', () => {
    const d = createDiagnostics({ store: memoryStore(), log: jest.fn(), installedVersion: '1.0.7' });
    d.record({ kind: 'check-failed', reason: 'a'.repeat(500) });
    const long = d.snapshot().lastUpdate;
    expect(long && 'reason' in long ? long.reason.length : -1).toBeLessThanOrEqual(MAX_REASON_LENGTH);

    d.record({ kind: 'check-failed', reason: 'Bearer eyJhbGciOi.secret token for Jane Smith' });
    expect(d.snapshot().lastUpdate).toEqual({ kind: 'check-failed', reason: 'unspecified' });
  });

  it('refuses a token-shaped reason even when it has no spaces', () => {
    const d = createDiagnostics({ store: memoryStore(), log: jest.fn(), installedVersion: '1.0.7' });
    d.record({ kind: 'refused', reason: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig' });
    expect(d.snapshot().lastUpdate).toEqual({ kind: 'refused', reason: 'unspecified' });
  });

  it('logs no free text: the log line holds only the kind, version and the cleaned reason', () => {
    const log = jest.fn();
    const d = createDiagnostics({ store: memoryStore(), log, installedVersion: '1.0.7' });
    d.record({ kind: 'check-failed', reason: 'my password is hunter2' });
    const line = String((log.mock.calls as string[][])[0][0]);
    expect(line).not.toContain('hunter2');
  });

  it('ignores a damaged stored value', () => {
    const store = memoryStore();
    store.value = '{not json';
    const d = createDiagnostics({ store, log: jest.fn(), installedVersion: '1.0.7' });
    expect(d.snapshot().lastUpdate).toBeNull();
    store.value = JSON.stringify({ kind: 'applied', version: 'x y z', extra: 'free text' });
    expect(createDiagnostics({ store, log: jest.fn(), installedVersion: '1.0.7' }).snapshot().lastUpdate).toBeNull();
  });

  it('copes with a store that cannot write', () => {
    const store: DiagnosticsStore = {
      read: () => null,
      write: () => {
        throw new Error('full');
      },
    };
    const d = createDiagnostics({ store, log: jest.fn(), installedVersion: '1.0.7' });
    expect(() => d.record({ kind: 'applied', version: '1.0.8' })).not.toThrow();
    expect(d.snapshot().lastUpdate).toEqual({ kind: 'applied', version: '1.0.8' });
  });
});
