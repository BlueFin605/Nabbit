import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { handler, resetRoutes } from '../src/router.js';
import { registerListRoutes } from '../src/routes/lists.js';
import { registerHistoryRoutes } from '../src/routes/history.js';
import { choiceSk, ownerPk, sendSk, setDb } from '../src/db.js';
import { createMemoryDb } from '../src/db-memory.js';

function event(method: string, path: string, sub: string, body?: unknown, query = ''): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: query,
    headers: {},
    body: body === undefined ? undefined : JSON.stringify(body),
    isBase64Encoded: false,
    requestContext: { http: { method, path }, authorizer: { jwt: { claims: { sub }, scopes: [] } } },
  } as unknown as APIGatewayProxyEventV2;
}
const call = async (method: string, path: string, sub: string, body?: unknown, query = '') => {
  const res = (await handler(event(method, path, sub, body, query))) as { statusCode: number; body?: string };
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : undefined };
};

const T0 = new Date('2026-12-18T03:00:00.000Z');
let db: ReturnType<typeof createMemoryDb>;
let clock = T0;
let seq = 0;
beforeEach(() => {
  db = createMemoryDb();
  setDb(db);
  clock = T0;
  seq = 0;
  resetRoutes();
  registerListRoutes();
  registerHistoryRoutes({ now: () => clock, sendId: () => `s${String(++seq).padStart(3, '0')}` });
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const mkList = async (sub = 'u1') => (await call('POST', '/lists', sub, { name: 'Weekly' })).json as { id: string; version: number };
const choice = (over: Record<string, unknown> = {}) => ({
  item: 'Whole Milk',
  supermarket: 'new-world',
  productName: 'Anchor Milk 2L',
  productId: 'P1',
  packSize: '2L',
  ...over,
});
const send = (listId: string, over: Record<string, unknown> = {}, sub = 'u1') =>
  call('POST', `/lists/${listId}/sends`, sub, { supermarket: 'new-world', itemsSent: ['a'], itemsLeftOff: [], ...over });

describe('remembered choices (BR5.1 to BR5.6)', () => {
  it('saves a choice with a server time and nothing else', async () => {
    const res = await call('PUT', '/history/choices', 'u1', choice());
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ...choice(), confirmedAt: T0.toISOString() });
    const stored = db.items.get(`${ownerPk('u1')}\u0000${choiceSk('new-world', 'whole milk')}`)!;
    expect(Object.keys(stored).sort()).toEqual(['confirmedAt', 'item', 'itemKey', 'packSize', 'pk', 'productId', 'productName', 'sk', 'supermarket']);
  });
  it('suggests by name ignoring case and spacing, and answers null when there is none', async () => {
    await call('PUT', '/history/choices', 'u1', choice());
    const hit = await call('GET', '/history/choices/suggestion', 'u1', undefined, 'supermarket=new-world&item=%20whole%20%20MILK');
    expect(hit.json.choice).toMatchObject({ productId: 'P1', item: 'Whole Milk' });
    expect((await call('GET', '/history/choices/suggestion', 'u1', undefined, 'supermarket=paknsave&item=whole%20milk')).json).toEqual({ choice: null });
    expect((await call('GET', '/history/choices/suggestion', 'u1', undefined, 'supermarket=new-world&item=bread')).json).toEqual({ choice: null });
  });
  it('replaces the earlier choice for the same item and supermarket', async () => {
    await call('PUT', '/history/choices', 'u1', choice());
    clock = new Date('2026-12-19T00:00:00.000Z');
    await call('PUT', '/history/choices', 'u1', choice({ item: ' whole  milk', productId: 'P2', productName: 'Meadow Fresh 2L' }));
    const rows = [...db.items.values()].filter((i) => i.sk.startsWith('CHOICE#'));
    expect(rows).toHaveLength(1);
    const res = await call('GET', '/history/choices/suggestion', 'u1', undefined, 'supermarket=new-world&item=Whole%20Milk');
    expect(res.json.choice).toMatchObject({ productId: 'P2', confirmedAt: '2026-12-19T00:00:00.000Z' });
  });
  it('is private to the signed-in owner and the same on every device of that owner', async () => {
    await call('PUT', '/history/choices', 'u1', choice());
    expect((await call('GET', '/history/choices/suggestion', 'u2', undefined, 'supermarket=new-world&item=whole%20milk')).json).toEqual({ choice: null });
    expect((await call('GET', '/history/choices/suggestion', 'u1', undefined, 'supermarket=new-world&item=whole%20milk')).json.choice).not.toBeNull();
  });
  it.each([
    ['an owner field', { owner: 'u2' }],
    ['a token field', { token: 'secret' }],
    ['a missing product id', { productId: undefined }],
    ['a bad supermarket', { supermarket: 'countdown' }],
    ['an item over 100 characters', { item: 'x'.repeat(101) }],
    ['a product name over 200', { productName: 'x'.repeat(201) }],
    ['a product id over 100', { productId: 'x'.repeat(101) }],
    ['a pack size over 50', { packSize: 'x'.repeat(51) }],
    ['a blank item', { item: '   ' }],
  ])('refuses %s and stores nothing', async (_label, over) => {
    const res = await call('PUT', '/history/choices', 'u1', choice(over));
    expect(res.status).toBe(400);
    expect(res.json.error).toBe('validation');
    expect([...db.items.values()].some((i) => i.sk.startsWith('CHOICE#'))).toBe(false);
  });
  it('refuses a suggestion query with an owner or missing fields', async () => {
    expect((await call('GET', '/history/choices/suggestion', 'u1', undefined, 'supermarket=new-world&item=a&owner=u2')).status).toBe(400);
    expect((await call('GET', '/history/choices/suggestion', 'u1', undefined, 'supermarket=new-world')).status).toBe(400);
  });
  it('clears every choice for one supermarket only, and clearing none is 204', async () => {
    await call('PUT', '/history/choices', 'u1', choice());
    await call('PUT', '/history/choices', 'u1', choice({ item: 'Bread' }));
    await call('PUT', '/history/choices', 'u1', choice({ supermarket: 'paknsave' }));
    await call('PUT', '/history/choices', 'u2', choice());
    expect((await call('DELETE', '/history/choices', 'u1', undefined, 'supermarket=new-world')).status).toBe(204);
    const left = [...db.items.values()].filter((i) => i.sk.startsWith('CHOICE#')).map((i) => `${i.pk}|${i.sk}`);
    expect(left.sort()).toEqual(['OWNER#u1|CHOICE#paknsave#whole milk', 'OWNER#u2|CHOICE#new-world#whole milk']);
    expect((await call('DELETE', '/history/choices', 'u1', undefined, 'supermarket=new-world')).status).toBe(204);
    expect((await call('DELETE', '/history/choices', 'u1', undefined, 'supermarket=x')).status).toBe(400);
    expect((await call('DELETE', '/history/choices', 'u1')).status).toBe(400);
  });
});

describe('recording a send (BR6.1, BR6.6, BR6.7, NFR5.2)', () => {
  it('records the send, answers 201 and leaves the list and its version alone', async () => {
    const l = await mkList();
    const before = structuredClone(db.items.get(`${ownerPk('u1')}\u0000LIST#${l.id}`));
    const res = await send(l.id, { savedListRef: 'ref-1', itemsSent: ['a', 'b'], itemsLeftOff: [{ itemId: 'c', name: 'Jam' }] });
    expect(res.status).toBe(201);
    expect(res.json).toEqual({
      sendId: 's001',
      supermarket: 'new-world',
      savedListRef: 'ref-1',
      itemsSent: ['a', 'b'],
      itemsLeftOff: [{ itemId: 'c', name: 'Jam' }],
      sentAt: T0.toISOString(),
    });
    expect(db.items.get(`${ownerPk('u1')}\u0000LIST#${l.id}`)).toEqual(before);
    expect((await call('GET', `/lists/${l.id}`, 'u1')).json.version).toBe(l.version);
  });
  it('writes ttl as a number of whole seconds, send time plus 90 days', async () => {
    const l = await mkList();
    await send(l.id);
    const rec = [...db.items.values()].find((i) => i.sk.startsWith('SEND#'))!;
    expect(typeof rec.ttl).toBe('number');
    expect(Number.isInteger(rec.ttl)).toBe(true);
    expect(rec.ttl).toBe(Math.floor(T0.getTime() / 1000) + 90 * 86400);
    expect(rec.sk).toBe(sendSk(l.id, 'new-world', T0.toISOString(), 's001'));
    expect(rec).not.toHaveProperty('owner');
  });
  it('is 404 for an unknown list and for another owner\'s list, and writes nothing', async () => {
    const l = await mkList('u1');
    expect((await send('nope')).status).toBe(404);
    expect((await send(l.id, {}, 'u2')).status).toBe(404);
    expect([...db.items.values()].some((i) => i.sk.startsWith('SEND#'))).toBe(false);
  });
  it.each([
    ['an owner field', { owner: 'u2' }],
    ['a tag field', { tags: ['x'] }],
    ['a quantity field', { quantity: 2 }],
    ['a bad supermarket', { supermarket: 'woolworths' }],
    ['items sent that is not an array', { itemsSent: 'a' }],
    ['more than 500 items sent', { itemsSent: Array.from({ length: 501 }, (_, i) => `i${i}`) }],
    ['a left-off entry with a product field', { itemsLeftOff: [{ itemId: 'a', name: 'x', productName: 'y' }] }],
    ['a left-off name over 100 characters', { itemsLeftOff: [{ itemId: 'a', name: 'x'.repeat(101) }] }],
    ['a saved list reference over 200', { savedListRef: 'x'.repeat(201) }],
  ])('refuses %s with validation', async (_label, over) => {
    const l = await mkList();
    const res = await send(l.id, over);
    expect(res.status).toBe(400);
    expect(res.json.error).toBe('validation');
  });
});

describe('latest send (BR6.2, NFR9.6)', () => {
  it('returns the newest send for the supermarket, and 404 when there is none', async () => {
    const l = await mkList();
    expect((await call('GET', `/lists/${l.id}/sends/latest`, 'u1', undefined, 'supermarket=new-world')).status).toBe(404);
    await send(l.id, { itemsSent: ['old'] });
    clock = new Date('2026-12-19T03:00:00.000Z');
    await send(l.id, { itemsSent: ['new'] });
    await send(l.id, { supermarket: 'paknsave', itemsSent: ['pak'] });
    const res = await call('GET', `/lists/${l.id}/sends/latest`, 'u1', undefined, 'supermarket=new-world');
    expect(res.json).toMatchObject({ sendId: 's002', itemsSent: ['new'] });
    expect((await call('GET', `/lists/${l.id}/sends/latest`, 'u1', undefined, 'supermarket=paknsave')).json.itemsSent).toEqual(['pak']);
  });
  it('gives a tie on time to the larger send id', async () => {
    const l = await mkList();
    await send(l.id, { itemsSent: ['first'] });
    await send(l.id, { itemsSent: ['second'] });
    expect((await call('GET', `/lists/${l.id}/sends/latest`, 'u1', undefined, 'supermarket=new-world')).json.sendId).toBe('s002');
  });
  it('ignores an expired record', async () => {
    const l = await mkList();
    await send(l.id, { itemsSent: ['kept'] });
    clock = new Date('2026-12-19T03:00:00.000Z');
    await send(l.id, { itemsSent: ['expired'] });
    const newest = [...db.items.values()].find((i) => i.sk.includes('s002'))!;
    newest.ttl = Math.floor(clock.getTime() / 1000) - 10;
    const res = await call('GET', `/lists/${l.id}/sends/latest`, 'u1', undefined, 'supermarket=new-world');
    expect(res.json.itemsSent).toEqual(['kept']);
  });
  it('is 404 for another owner and 400 for a missing or bad supermarket', async () => {
    const l = await mkList();
    await send(l.id);
    expect((await call('GET', `/lists/${l.id}/sends/latest`, 'u2', undefined, 'supermarket=new-world')).status).toBe(404);
    expect((await call('GET', `/lists/${l.id}/sends/latest`, 'u1')).status).toBe(400);
    expect((await call('GET', `/lists/${l.id}/sends/latest`, 'u1', undefined, 'supermarket=x')).status).toBe(400);
  });
});

describe('not sent marks (BR6.3, BR6.4, NFR1.3)', () => {
  const setup = async () => {
    const l = await mkList();
    const saved = await call('POST', `/lists/${l.id}/items`, 'u1', { items: [{ name: 'Bread' }, { name: 'Jam' }, { name: 'Eggs' }] });
    const [bread, jam, eggs] = saved.json.items as { id: string; name: string }[];
    return { id: l.id, bread: bread!, jam: jam!, eggs: eggs! };
  };
  const notSent = (id: string, sub = 'u1') => call('GET', `/lists/${id}/sends/not-sent`, sub);

  it('lists the left-off items still present, unchecked and unrenamed, per supermarket with a send', async () => {
    const { id, bread, jam, eggs } = await setup();
    await send(id, { itemsLeftOff: [bread, jam, eggs].map((i) => ({ itemId: i.id, name: i.name })) });
    expect((await notSent(id)).json).toEqual({ 'new-world': [bread.id, jam.id, eggs.id] });
    await call('PATCH', `/lists/${id}/items/${bread.id}`, 'u1', { checked: true });
    await call('PATCH', `/lists/${id}/items/${jam.id}`, 'u1', { name: 'Jam strawberry' });
    await call('DELETE', `/lists/${id}/items/${eggs.id}`, 'u1');
    expect((await notSent(id)).json).toEqual({ 'new-world': [] });
  });
  it('lets a later send remove the mark and keeps supermarkets apart', async () => {
    const { id, bread } = await setup();
    await send(id, { itemsLeftOff: [{ itemId: bread.id, name: 'Bread' }] });
    await send(id, { supermarket: 'paknsave', itemsLeftOff: [{ itemId: bread.id, name: 'Bread' }] });
    clock = new Date('2026-12-19T03:00:00.000Z');
    await send(id, { itemsSent: [bread.id], itemsLeftOff: [] });
    expect((await notSent(id)).json).toEqual({ 'new-world': [], paknsave: [bread.id] });
  });
  it('answers an empty object when nothing has been sent, and ignores expired sends', async () => {
    const { id, bread } = await setup();
    expect((await notSent(id)).json).toEqual({});
    await send(id, { itemsLeftOff: [{ itemId: bread.id, name: 'Bread' }] });
    [...db.items.values()].find((i) => i.sk.startsWith('SEND#'))!.ttl = 1;
    expect((await notSent(id)).json).toEqual({});
  });
  it('is 404 for an unknown list or another owner\'s list', async () => {
    const { id } = await setup();
    expect((await notSent('nope')).status).toBe(404);
    expect((await notSent(id, 'u2')).status).toBe(404);
  });
  it('uses three table calls: one list read and one send read for each supermarket', async () => {
    const { id, bread } = await setup();
    await send(id, { itemsLeftOff: [{ itemId: bread.id, name: 'Bread' }] });
    const spies = (['getItem', 'queryItems', 'putItem', 'deleteItem'] as const).map((m) => vi.spyOn(db, m));
    await notSent(id);
    expect(spies.reduce((n, s) => n + s.mock.calls.length, 0)).toBe(3);
  });
  it('never stores a mark on an item', async () => {
    const { id, bread } = await setup();
    await send(id, { itemsLeftOff: [{ itemId: bread.id, name: 'Bread' }] });
    await notSent(id);
    const list = (await call('GET', `/lists/${id}`, 'u1')).json;
    for (const i of list.items) expect(Object.keys(i).sort()).toEqual(['category', 'checked', 'id', 'name']);
  });
});

describe('deleting a list removes its send records first (BR6.5, NFR9.4)', () => {
  const sendRows = () => [...db.items.values()].filter((i) => i.sk.startsWith('SEND#'));
  it('deletes the list\'s records and none of another list\'s', async () => {
    const a = await mkList();
    const b = await mkList();
    await send(a.id);
    await send(a.id, { supermarket: 'paknsave' });
    await send(b.id);
    expect((await call('DELETE', `/lists/${a.id}`, 'u1')).status).toBe(204);
    expect(sendRows().map((r) => r.listId)).toEqual([b.id]);
    expect((await call('GET', `/lists/${a.id}`, 'u1')).status).toBe(404);
  });
  it('keeps the list when a record cannot be deleted, and the delete can be repeated', async () => {
    const l = await mkList();
    await send(l.id);
    await send(l.id, { supermarket: 'paknsave' });
    const real = db.deleteItem.bind(db);
    const fault = vi.spyOn(db, 'deleteItem').mockImplementation(async (pk, sk) => {
      if (sk.startsWith('SEND#') && sk.includes('paknsave')) throw new Error('table fault');
      return real(pk, sk);
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await call('DELETE', `/lists/${l.id}`, 'u1')).status).toBe(500);
    expect((await call('GET', `/lists/${l.id}`, 'u1')).status).toBe(200);
    expect(sendRows()).toHaveLength(1);
    fault.mockRestore();
    expect((await call('DELETE', `/lists/${l.id}`, 'u1')).status).toBe(204);
    expect(sendRows()).toHaveLength(0);
  });
  it('does not delete another owner\'s list or records', async () => {
    const l = await mkList('u1');
    await send(l.id);
    expect((await call('DELETE', `/lists/${l.id}`, 'u2')).status).toBe(404);
    expect(sendRows()).toHaveLength(1);
  });
});

describe('call log (NFR10.5, O1)', () => {
  const lines = () => vi.mocked(console.log).mock.calls.map((c) => JSON.parse(c[0] as string) as Record<string, unknown>);
  it('logs each history call once, including a refusal', async () => {
    const l = await mkList();
    vi.mocked(console.log).mockClear();
    await call('PUT', '/history/choices', 'u1', choice());
    await call('PUT', '/history/choices', 'u1', choice({ owner: 'x' }));
    await send(l.id, { itemsSent: ['a', 'b'], itemsLeftOff: [{ itemId: 'c', name: 'Jam' }] });
    await call('GET', `/lists/${l.id}/sends/latest`, 'u1', undefined, 'supermarket=paknsave');
    const out = lines();
    expect(out.map((o) => [o.route, o.status])).toEqual([
      ['PUT /history/choices', 200],
      ['PUT /history/choices', 400],
      ['POST /lists/{listId}/sends', 201],
      ['GET /lists/{listId}/sends/latest', 404],
    ]);
    expect(out[2]).toMatchObject({ owner: 'u1', supermarket: 'new-world', counts: { items: 2, leftOff: 1 } });
    expect(typeof out[2]!.ms).toBe('number');
  });
});
