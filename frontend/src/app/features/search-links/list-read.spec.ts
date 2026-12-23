import { ListReader, READ_LIMIT_MS, type LoadState } from './list-read';
import { FakeClock, FakeListApi, aList, anItem } from './testing/search-links-fakes';

function setup() {
  const api = new FakeListApi();
  const clock = new FakeClock();
  const states: LoadState[] = [];
  const reader = new ListReader(api.getList, clock, (s) => states.push(s));
  const kinds = () => states.map((s) => s.kind);
  return { api, clock, states, reader, kinds };
}

describe('ListReader', () => {
  it('reads once and gives loading then the list, leaving no timer behind', () => {
    const { api, clock, states, reader, kinds } = setup();
    const list = aList([anItem('Milk')]);
    reader.load('L1');
    api.answer(list);
    expect(api.calls).toEqual(['L1']);
    expect(kinds()).toEqual(['loading', 'loaded']);
    expect(states[1]).toEqual({ kind: 'loaded', list });
    expect(clock.pending).toBe(0);
  });

  it('handles an answer that arrives at once', () => {
    const { api, clock, reader, kinds } = setup();
    api.instant = aList();
    reader.load('L1');
    expect(kinds()).toEqual(['loading', 'loaded']);
    expect(clock.pending).toBe(0);
  });

  it('gives not-found on a 404 and failed on any other error (NFR10.1)', () => {
    const { api, clock, reader, kinds } = setup();
    reader.load('L1');
    api.fail(404);
    reader.load('L2');
    api.fail(500);
    reader.load('L3');
    api.fail(0);
    expect(kinds()).toEqual(['loading', 'not-found', 'loading', 'failed', 'loading', 'failed']);
    expect(clock.pending).toBe(0);
  });

  it('gives failed after 10 seconds, drops the read and ignores a late answer (NFR1.1)', () => {
    const { api, clock, reader, kinds } = setup();
    reader.load('L1');
    clock.advance(READ_LIMIT_MS - 1);
    expect(kinds()).toEqual(['loading']);
    clock.advance(1);
    expect(kinds()).toEqual(['loading', 'failed']);
    expect(api.reads[0].dropped).toBe(true);
    api.answer(aList());
    expect(kinds()).toEqual(['loading', 'failed']);
  });

  it('reads again on retry, once however often it is pressed (NFR9.1)', () => {
    const { api, reader, kinds } = setup();
    reader.load('L1');
    api.fail(500);
    reader.retry();
    reader.retry();
    reader.retry();
    expect(api.calls).toEqual(['L1', 'L1']);
    api.answer(aList());
    expect(kinds()).toEqual(['loading', 'failed', 'loading', 'loaded']);
  });

  it('drops the answer for a list that is no longer the current one (D1)', () => {
    const { api, clock, states, reader } = setup();
    reader.load('L1');
    reader.load('L2');
    expect(api.reads[0].dropped).toBe(true);
    expect(clock.pending).toBe(1);
    api.answer(aList([], { id: 'L1' }), 0);
    expect(states.map((s) => s.kind)).toEqual(['loading', 'loading']);
    api.answer(aList([], { id: 'L2' }));
    expect(states.at(-1)).toEqual({ kind: 'loaded', list: aList([], { id: 'L2' }) });
  });

  it('stops quietly when the screen is left', () => {
    const { api, clock, reader, kinds } = setup();
    reader.load('L1');
    reader.stop();
    api.answer(aList());
    clock.advance(READ_LIMIT_MS);
    expect(kinds()).toEqual(['loading']);
    expect(api.reads[0].dropped).toBe(true);
    expect(clock.pending).toBe(0);
  });
});
