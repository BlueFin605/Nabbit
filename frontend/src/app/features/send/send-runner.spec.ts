import { TestBed } from '@angular/core/testing';
import type { WriteAnswer } from './send-port';
import { SendRunner, type SendRequest } from './send-runner';
import { deferred, fakeRequest, flush, product } from './testing/send-fakes';
import { ready, sendWorld, type SendWorld } from './testing/send-harness';

const request: SendRequest = {
  listId: 'l1',
  listName: 'Weekly shop',
  supermarket: 'new-world',
  entries: [
    { product: product('a'), items: [{ itemId: '1', name: 'Milk' }] },
    { product: product('b'), items: [{ itemId: '2', name: 'Flour' }] },
  ],
  leftOff: [{ itemId: '4', name: 'Salt' }],
};
const connection = { request: fakeRequest, connectionId: 'connection-1' };
const part: WriteAnswer = { outcome: 'unreachable', savedListRef: 'ref-1', itemsSaved: 1, writeStarted: true };

describe('send runner', () => {
  let world: SendWorld;
  let runner: SendRunner;

  beforeEach(() => {
    world = sendWorld();
    TestBed.configureTestingModule({ providers: world.providers });
    runner = TestBed.inject(SendRunner);
  });

  const start = () => runner.start(request, connection, 'new')!;

  it('saves a choice for each row, writes once with the list name, and records the send', async () => {
    const state = await start();
    expect(world.port.writes).toEqual([
      { supermarket: 'new-world', listName: 'Weekly shop', productIds: ['a', 'b'], mode: 'new', request: fakeRequest },
    ]);
    expect(world.api.savedChoices).toEqual([
      { item: 'Milk', supermarket: 'new-world', productName: 'Product a', productId: 'a', packSize: '1kg' },
      { item: 'Flour', supermarket: 'new-world', productName: 'Product b', productId: 'b', packSize: '1kg' },
    ]);
    expect(world.api.records).toEqual([
      { listId: 'l1', send: { supermarket: 'new-world', savedListRef: 'list-ref-1', itemsSent: ['1', '2'], itemsLeftOff: request.leftOff } },
    ]);
    expect(state).toMatchObject({ status: 'done', kind: 'all-saved', recordFailed: false, choicesFailed: false });
  });

  it('refuses a second send while one runs, and accepts one afterwards', async () => {
    const write = deferred<WriteAnswer>();
    world.port.writeAnswers.push(write.promise);
    const first = start();
    expect(runner.running()).toBe(true);
    expect(runner.start({ ...request, listId: 'l2' }, connection, 'new')).toBeNull();
    write.resolve({ outcome: 'ok', itemsSaved: 2, savedListRef: 'r' });
    await first;
    expect(runner.running()).toBe(false);
    expect(start()).not.toBeNull();
  });

  it('a choice that cannot be saved does not stop the send', async () => {
    world.api.saveFails = true;
    await expect(start()).resolves.toMatchObject({ kind: 'all-saved', choicesFailed: true });
  });

  it('choice saves share 5 seconds and cannot hold the send up longer', async () => {
    world.api.saveHangs = true;
    let done = false;
    const running = start().then((s) => {
      done = true;
      return s;
    });
    await world.clock.advance(4_999);
    expect(done).toBe(false);
    await world.clock.advance(1);
    await expect(running).resolves.toMatchObject({ choicesFailed: true, kind: 'all-saved' });
  });

  it('a record that hangs fails after 10 seconds and can be retried on its own', async () => {
    world.api.recordHangs = true;
    const running = start();
    await world.clock.advance(10_000);
    await expect(running).resolves.toMatchObject({ kind: 'all-saved', recordFailed: true });
    expect(runner.running()).toBe(false);
    world.api.recordHangs = false;
    await runner.retryRecord();
    expect(runner.stateFor('l1')!.recordFailed).toBe(false);
    expect(world.port.writes).toHaveLength(1);
    expect(world.api.records).toHaveLength(1);
  });

  it('records a part save with the unsaved items left off', async () => {
    world.port.writeAnswers.push(part);
    await expect(start()).resolves.toMatchObject({ kind: 'part-saved', reason: 'unreachable', itemsSaved: 1 });
    expect(world.api.records[0].send).toMatchObject({ savedListRef: 'ref-1', itemsSent: ['1'] });
    expect(world.api.records[0].send.itemsLeftOff.map((i) => i.itemId)).toEqual(['4', '2']);
  });

  it('records nothing for unknown, nothing begun or list gone', async () => {
    for (const answer of [
      { outcome: 'too-slow', writeStarted: true, itemsSaved: 0 },
      { outcome: 'unreachable', itemsSaved: 0 },
      { outcome: 'list-gone', itemsSaved: 0 },
    ] as WriteAnswer[]) {
      world.port.writeAnswers.push(answer);
      await start();
    }
    expect(world.api.records).toEqual([]);
    expect(world.port.writes).toHaveLength(3);
  });

  it('a writer that throws shows Unknown, and the runner is released', async () => {
    world.port.writeSavedList = () => Promise.reject(new Error('boom'));
    await expect(start()).resolves.toMatchObject({ kind: 'unknown', status: 'done' });
    expect(runner.running()).toBe(false);
  });

  it('removes the old sign-in when the write answers signed out', async () => {
    world.port.writeAnswers.push({ outcome: 'signed-out', itemsSaved: 0 });
    await expect(start()).resolves.toMatchObject({ kind: 'nothing-begun', reason: 'signed-out' });
    expect(world.access.calls).toContain('markSignedOut new-world connection-1');
  });

  it('Try again asks for a fresh connection and updates the same list with all the products', async () => {
    world.port.writeAnswers.push(part);
    await start();
    await runner.tryAgain();
    expect(world.access.count('getConnection')).toBe(1);
    expect(world.port.writes[1]).toMatchObject({ mode: { update: 'ref-1' }, productIds: ['a', 'b'] });
    expect(runner.stateFor('l1')!.kind).toBe('all-saved');
    expect(world.api.records).toHaveLength(2);
    expect(world.api.savedChoices).toHaveLength(2);
  });

  it('a retry that fails before writing keeps the part save', async () => {
    world.port.writeAnswers.push(part, { outcome: 'rate-limited', itemsSaved: 0 });
    await start();
    await runner.tryAgain();
    expect(runner.stateFor('l1')).toMatchObject({ kind: 'part-saved', reason: 'rate-limited', itemsSaved: 1, savedListRef: 'ref-1' });
  });

  it('a retry that cannot connect keeps the result and says why, without writing', async () => {
    world.port.writeAnswers.push(part);
    await start();
    world.access.connections.push({ state: 'unavailable', reason: 'unreachable' });
    await runner.tryAgain();
    expect(world.port.writes).toHaveLength(1);
    expect(runner.stateFor('l1')!.message).toContain('Check your internet');
    expect(runner.running()).toBe(false);
  });

  it('a cancelled sign-in keeps the result', async () => {
    world.port.writeAnswers.push({ outcome: 'signed-out', savedListRef: 'ref-1', itemsSaved: 1, writeStarted: true });
    await start();
    expect(runner.stateFor('l1')!.signInNeeded).toBe(true);
    world.access.signInAnswer = 'cancelled';
    await runner.signIn();
    expect(runner.stateFor('l1')).toMatchObject({ kind: 'part-saved', signInNeeded: true });
    world.access.signInAnswer = 'signed-in';
    await runner.signIn();
    expect(runner.stateFor('l1')!.signInNeeded).toBe(false);
    expect(world.port.writes).toHaveLength(1);
  });

  it('Create new list writes a new list with a fresh connection', async () => {
    world.port.writeAnswers.push({ outcome: 'list-gone', itemsSaved: 0 });
    await runner.start(request, connection, { update: 'old-ref' });
    world.access.connections.push(ready('connection-2'));
    await runner.createNew();
    expect(world.port.writes[1].mode).toBe('new');
    expect(runner.stateFor('l1')!.kind).toBe('all-saved');
  });

  const fourRows: SendRequest = {
    ...request,
    entries: ['a', 'b', 'c', 'd'].map((id, i) => ({ product: product(id), items: [{ itemId: `${i + 1}`, name: `Item ${id}` }] })),
    leftOff: [],
  };
  const threeSaved: WriteAnswer = { ...part, itemsSaved: 3 };

  it('a new list after list gone counts and records only what the new list saved', async () => {
    world.port.writeAnswers.push(threeSaved, { outcome: 'list-gone', itemsSaved: 0 }, { ...part, savedListRef: 'ref-2', itemsSaved: 1 });
    await runner.start(fourRows, connection, 'new');
    await runner.tryAgain();
    await runner.createNew();
    expect(runner.stateFor('l1')).toMatchObject({ kind: 'part-saved', itemsSaved: 1, savedListRef: 'ref-2' });
    expect(world.api.records).toHaveLength(2);
    expect(world.api.records[1].send).toMatchObject({ savedListRef: 'ref-2', itemsSent: ['1'] });
    expect(world.api.records[1].send.itemsLeftOff.map((i) => i.itemId)).toEqual(['2', '3', '4']);
  });

  it.each<[string, WriteAnswer]>([
    ['list-gone', { outcome: 'list-gone', itemsSaved: 0 }],
    ['unknown', { outcome: 'too-slow', writeStarted: true, itemsSaved: 0 }],
  ])('a retry that ends %s keeps neither the earlier count nor the earlier record failure', async (kind, answer) => {
    world.api.recordFails = true;
    world.port.writeAnswers.push(threeSaved, answer.outcome === 'list-gone' ? answer : { ...answer, listUnknown: true });
    await runner.start(fourRows, connection, 'new');
    expect(runner.stateFor('l1')).toMatchObject({ itemsSaved: 3, recordFailed: true });
    await runner.tryAgain();
    expect(runner.stateFor('l1')).toMatchObject({ kind, itemsSaved: 0, recordFailed: false });
  });

  it('a retry that throws keeps neither the earlier count nor the earlier record failure', async () => {
    world.api.recordFails = true;
    world.port.writeAnswers.push(threeSaved);
    await runner.start(fourRows, connection, 'new');
    world.access.markSignedOut = () => {
      throw new Error('boom');
    };
    world.port.writeAnswers.push({ outcome: 'signed-out', itemsSaved: 0 });
    await runner.tryAgain();
    expect(runner.stateFor('l1')).toMatchObject({ kind: 'unknown', itemsSaved: 0, recordFailed: false });
  });

  it('lets a running write finish after the Nabbit sign-in is lost, and fails its record', async () => {
    const write = deferred<WriteAnswer>();
    world.port.writeAnswers.push(write.promise);
    const running = start();
    world.auth.user.set(null);
    write.resolve({ outcome: 'ok', itemsSaved: 2, savedListRef: 'r' });
    await expect(running).resolves.toMatchObject({ kind: 'all-saved', recordFailed: true });
    expect(world.api.records).toEqual([]);
  });

  it('writes nothing when the Nabbit sign-in is already gone (D4)', async () => {
    world.auth.user.set(null);
    await expect(start()).resolves.toMatchObject({ kind: 'nothing-begun' });
    expect(world.port.writes).toEqual([]);
    expect(world.api.savedChoices).toEqual([]);
  });

  it('drops what it holds when another user signs in', async () => {
    await start();
    TestBed.tick();
    world.auth.user.set({ userId: 'user-2', email: 'b@example.test', displayName: 'B' });
    TestBed.tick();
    await flush();
    expect(runner.stateFor('l1')).toBeNull();
  });

  it('gives the state for its own list only, and dismisses it', async () => {
    await start();
    expect(runner.stateFor('l2')).toBeNull();
    runner.dismiss('l2');
    expect(runner.stateFor('l1')).not.toBeNull();
    runner.dismiss('l1');
    expect(runner.stateFor('l1')).toBeNull();
  });
});
