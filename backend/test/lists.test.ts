import { beforeEach, describe, expect, it } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { handler, resetRoutes } from '../src/router.js';
import { registerListRoutes } from '../src/routes/lists.js';
import { setDb } from '../src/db.js';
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

let db: ReturnType<typeof createMemoryDb>;
beforeEach(() => {
  db = createMemoryDb();
  setDb(db);
  resetRoutes();
  registerListRoutes();
});

const mk = async (sub = 'u1', name = 'Weekly') => (await call('POST', '/lists', sub, { name })).json;
const add = (id: string, body: unknown, sub = 'u1') => call('POST', `/lists/${id}/items`, sub, body);
const mem = (owner: string, name: string) => db.items.get(`OWNER#${owner}\u0000MEM#${name}`);

describe('lists CRUD', () => {
  it('creates, gets, lists and deletes', async () => {
    const res = await call('POST', '/lists', 'u1', { name: 'Weekly' });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ name: 'Weekly', items: [], version: 1 });
    expect((await call('GET', `/lists/${res.json.id}`, 'u1')).json.name).toBe('Weekly');
    const all = await call('GET', '/lists', 'u1');
    expect(all.json).toHaveLength(1);
    expect(all.json[0]).toMatchObject({ id: res.json.id, name: 'Weekly' });
    expect((await call('DELETE', `/lists/${res.json.id}`, 'u1')).status).toBe(204);
    expect((await call('GET', `/lists/${res.json.id}`, 'u1')).status).toBe(404);
  });
  it('rejects bad names', async () => {
    expect((await call('POST', '/lists', 'u1', {})).status).toBe(400);
    expect((await call('POST', '/lists', 'u1', { name: '  ' })).status).toBe(400);
    expect((await call('POST', '/lists', 'u1', { name: 'x'.repeat(101) })).status).toBe(400);
  });
  it('PUT replaces and bumps version; stale is 409', async () => {
    const l = await mk();
    const put = await call('PUT', `/lists/${l.id}`, 'u1', {
      name: 'Renamed',
      version: 1,
      items: [{ id: 'a', name: 'Milk', category: 'Dairy', checked: true }],
    });
    expect(put.status).toBe(200);
    expect(put.json).toMatchObject({ name: 'Renamed', version: 2 });
    expect(put.json.items[0]).toMatchObject({ id: 'a', name: 'Milk', checked: true });
    const stale = await call('PUT', `/lists/${l.id}`, 'u1', { name: 'X', version: 1, items: [] });
    expect(stale.status).toBe(409);
    expect((await call('PUT', `/lists/${l.id}`, 'u1', { name: 'X', items: [] })).status).toBe(400);
  });
  it('PUT rejects more than 500 items', async () => {
    const l = await mk();
    const items = Array.from({ length: 501 }, (_, i) => ({ id: `i${i}`, name: `n${i}`, category: 'Other', checked: false }));
    expect((await call('PUT', `/lists/${l.id}`, 'u1', { name: 'X', version: 1, items })).status).toBe(400);
  });
  it('enforces the 50 list limit', async () => {
    for (let i = 0; i < 50; i++) expect((await call('POST', '/lists', 'u1', { name: `L${i}` })).status).toBe(201);
    expect((await call('POST', '/lists', 'u1', { name: 'one more' })).status).toBe(400);
    expect((await call('POST', '/lists', 'u2', { name: 'other owner ok' })).status).toBe(201);
  });
});

describe('adding items', () => {
  it('defaults category to Other and bumps version', async () => {
    const l = await mk();
    const res = await add(l.id, { name: 'Widgets' });
    expect(res.status).toBe(201);
    expect(res.json.version).toBe(2);
    expect(res.json.items[0]).toMatchObject({ name: 'Widgets', category: 'Other', checked: false });
  });
  it('uses remembered category after a categorised add', async () => {
    const l = await mk();
    await add(l.id, { name: 'Milk', category: 'Dairy' });
    const l2 = await mk('u1', 'Second');
    const res = await add(l2.id, { name: 'milk' });
    expect(res.json.items[0].category).toBe('Dairy');
    expect(mem('u1', 'milk')).toMatchObject({ category: 'Dairy', uses: 2 });
  });
  it('merges onto an unchecked duplicate', async () => {
    const l = await mk();
    await add(l.id, { name: 'Eggs' });
    const res = await add(l.id, { name: 'EGGS' });
    expect(res.json.items).toHaveLength(1);
  });
  it('checked duplicate creates a new item', async () => {
    const l = await mk();
    const a = await add(l.id, { name: 'Eggs' });
    await call('PATCH', `/lists/${l.id}/items/${a.json.items[0].id}`, 'u1', { checked: true });
    const res = await add(l.id, { name: 'Eggs' });
    expect(res.json.items).toHaveLength(2);
  });
  it('accepts a batch, merging within the batch', async () => {
    const l = await mk();
    const res = await add(l.id, { items: [{ name: 'A' }, { name: 'B', category: 'Pantry' }, { name: 'a' }] });
    expect(res.status).toBe(201);
    expect(res.json.items.map((i: { name: string }) => i.name)).toEqual(['A', 'B']);
    expect(res.json.version).toBe(2);
  });
  it('validates', async () => {
    const l = await mk();
    expect((await add(l.id, {})).status).toBe(400);
    expect((await add(l.id, { name: '' })).status).toBe(400);
    expect((await add(l.id, { name: 'x'.repeat(101) })).status).toBe(400);
    expect((await add(l.id, { name: 'a', category: 5 })).status).toBe(400);
    expect((await add(l.id, { items: [{ name: 'ok' }, { name: '' }] })).status).toBe(400);
  });
  it('enforces 500 items per list', async () => {
    const l = await mk();
    const items = Array.from({ length: 500 }, (_, i) => ({ name: `item${i}` }));
    expect((await add(l.id, { items })).status).toBe(201);
    expect((await add(l.id, { name: 'overflow' })).status).toBe(400);
  });
});

describe('patch and delete item', () => {
  it('toggles checked, renames and recategorises (updating memory)', async () => {
    const l = await mk();
    const a = await add(l.id, { name: 'Bread' });
    const itemId = a.json.items[0].id;
    const p = await call('PATCH', `/lists/${l.id}/items/${itemId}`, 'u1', { checked: true, category: 'Bakery' });
    expect(p.status).toBe(200);
    expect(p.json.items[0]).toMatchObject({ checked: true, category: 'Bakery' });
    expect(p.json.version).toBe(3);
    expect(mem('u1', 'bread')).toMatchObject({ category: 'Bakery' });
    const r = await call('PATCH', `/lists/${l.id}/items/${itemId}`, 'u1', { name: 'Rolls' });
    expect(r.json.items[0].name).toBe('Rolls');
  });
  it('400 on bad patch, 404 on unknown item', async () => {
    const l = await mk();
    const a = await add(l.id, { name: 'Bread' });
    expect((await call('PATCH', `/lists/${l.id}/items/${a.json.items[0].id}`, 'u1', { checked: 'yes' })).status).toBe(400);
    expect((await call('PATCH', `/lists/${l.id}/items/nope`, 'u1', { checked: true })).status).toBe(404);
    expect((await call('DELETE', `/lists/${l.id}/items/nope`, 'u1')).status).toBe(404);
  });
  it('deletes an item', async () => {
    const l = await mk();
    const a = await add(l.id, { name: 'Bread' });
    const d = await call('DELETE', `/lists/${l.id}/items/${a.json.items[0].id}`, 'u1');
    expect(d.status).toBe(200);
    expect(d.json.items).toEqual([]);
  });
});

describe('suggest', () => {
  it('returns prefix matches ordered by uses desc with categories', async () => {
    const l = await mk();
    await add(l.id, { items: [{ name: 'Apple', category: 'Produce' }, { name: 'Avocado', category: 'Produce' }, { name: 'Bread' }] });
    const l2 = await mk('u1', 'Two');
    await add(l2.id, { name: 'Avocado' });
    const res = await call('GET', '/items/suggest', 'u1', undefined, 'q=A');
    expect(res.status).toBe(200);
    expect(res.json).toEqual([
      { name: 'avocado', category: 'Produce' },
      { name: 'apple', category: 'Produce' },
    ]);
  });
  it('caps at 8 and is owner scoped', async () => {
    const l = await mk();
    await add(l.id, { items: Array.from({ length: 12 }, (_, i) => ({ name: `tom${i}` })) });
    expect((await call('GET', '/items/suggest', 'u1', undefined, 'q=tom')).json).toHaveLength(8);
    expect((await call('GET', '/items/suggest', 'u2', undefined, 'q=tom')).json).toEqual([]);
  });
});

describe('cross-owner isolation', () => {
  it('every list route is 404 for another owner', async () => {
    const l = await mk('u1');
    const a = await add(l.id, { name: 'Milk' });
    const itemId = a.json.items[0].id;
    const calls: Array<[string, string, unknown?]> = [
      ['GET', `/lists/${l.id}`],
      ['PUT', `/lists/${l.id}`, { name: 'x', version: 2, items: [] }],
      ['DELETE', `/lists/${l.id}`],
      ['POST', `/lists/${l.id}/items`, { name: 'x' }],
      ['PATCH', `/lists/${l.id}/items/${itemId}`, { checked: true }],
      ['DELETE', `/lists/${l.id}/items/${itemId}`],
    ];
    for (const [m, p, b] of calls) expect((await call(m, p, 'u2', b)).status, `${m} ${p}`).toBe(404);
    expect((await call('GET', '/lists', 'u2')).json).toEqual([]);
    expect((await call('GET', `/lists/${l.id}`, 'u1')).json.items).toHaveLength(1);
  });
});

type Row = { id: string; name: string; checked: boolean; quantity?: number; unit?: string; tags?: string[] };
const rows = async (id: string, sub = 'u1'): Promise<Row[]> => (await call('GET', `/lists/${id}`, sub)).json.items;

describe('item amounts and tags on add (BR1.1 to BR1.3, BR4.1)', () => {
  it('stores quantity, the standard unit and tags', async () => {
    const l = await mk();
    const res = await add(l.id, { name: 'Flour', quantity: 1.5, unit: 'litres', tags: [' Baking ', 'baking', 'Party'] });
    expect(res.status).toBe(201);
    expect(res.json.items[0]).toMatchObject({ name: 'Flour', quantity: 1.5, unit: 'l', tags: ['Baking', 'Party'] });
  });
  it('accepts the fields on each item of a batch and leaves plain items plain', async () => {
    const l = await mk();
    const res = await add(l.id, { items: [{ name: 'Eggs', quantity: 6 }, { name: 'Salt' }] });
    expect(res.json.items[0]).toMatchObject({ name: 'Eggs', quantity: 6 });
    expect(res.json.items[1]).not.toHaveProperty('quantity');
    expect(res.json.items[1]).not.toHaveProperty('tags');
  });
  it.each([
    ['quantity of 0', { quantity: 0 }],
    ['quantity over 100000', { quantity: 100001 }],
    ['quantity as text', { quantity: '5' }],
    ['unknown unit', { quantity: 1, unit: 'furlong' }],
    ['unit without quantity', { unit: 'kg' }],
    ['sixth tag', { tags: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['31 character tag', { tags: ['x'.repeat(31)] }],
    ['an unknown field', { colour: 'red' }],
    ['an owner field', { owner: 'someone-else' }],
  ])('refuses %s and saves nothing', async (_label, extra) => {
    const l = await mk();
    const res = await add(l.id, { name: 'Flour', ...extra });
    expect(res.status).toBe(400);
    expect((await call('GET', `/lists/${l.id}`, 'u1')).json.version).toBe(1);
  });
  it('refuses an owner field on the body of a batch', async () => {
    const l = await mk();
    expect((await add(l.id, { items: [{ name: 'A' }], owner: 'x' })).status).toBe(400);
  });
});

describe('duplicate choice on add (BR2.2, BR2.3, NFR9.8)', () => {
  it('skips a match when no choice is sent (older app)', async () => {
    const l = await mk();
    await add(l.id, { name: 'Flour', quantity: 100, unit: 'g' });
    const res = await add(l.id, { name: ' flour ', quantity: 50, unit: 'g' });
    expect(res.json.items).toHaveLength(1);
    expect(res.json.items[0].quantity).toBe(100);
  });
  it('adds a separate row for separate', async () => {
    const l = await mk();
    await add(l.id, { name: 'Flour', quantity: 100, unit: 'g' });
    const res = await add(l.id, { name: 'Flour', quantity: 50, unit: 'g', onDuplicate: 'separate' });
    expect(res.json.items).toHaveLength(2);
  });
  it('adds the quantities onto the existing row for add-together and keeps its other fields', async () => {
    const l = await mk();
    await add(l.id, { name: 'Flour', category: 'Pantry', quantity: 100, unit: 'g', tags: ['baking'] });
    const res = await add(l.id, { name: 'flour', quantity: 50, unit: 'g', tags: ['other'], onDuplicate: 'add-together' });
    expect(res.status).toBe(201);
    expect(res.json.items).toHaveLength(1);
    expect(res.json.items[0]).toMatchObject({ name: 'Flour', category: 'Pantry', quantity: 150, unit: 'g', tags: ['baking'] });
  });
  it('adds together when both have a quantity and no unit', async () => {
    const l = await mk();
    await add(l.id, { name: 'Eggs', quantity: 6 });
    const res = await add(l.id, { name: 'Eggs', quantity: 6, onDuplicate: 'add-together' });
    expect(res.json.items[0].quantity).toBe(12);
  });
  it('refuses add-together for unlike units, a missing quantity and a sum over the ceiling', async () => {
    const l = await mk();
    await add(l.id, { name: 'Flour', quantity: 100, unit: 'g' });
    expect((await add(l.id, { name: 'Flour', quantity: 1, unit: 'kg', onDuplicate: 'add-together' })).status).toBe(400);
    expect((await add(l.id, { name: 'Flour', onDuplicate: 'add-together' })).status).toBe(400);
    const l2 = await mk('u1', 'Big');
    await add(l2.id, { name: 'Rice', quantity: 100000 });
    expect((await add(l2.id, { name: 'Rice', quantity: 1, onDuplicate: 'add-together' })).status).toBe(400);
    expect((await rows(l2.id))[0]!.quantity).toBe(100000);
  });
  it('refuses an unknown choice and ignores a choice when nothing matches', async () => {
    const l = await mk();
    expect((await add(l.id, { name: 'Milk', onDuplicate: 'merge' })).status).toBe(400);
    expect((await add(l.id, { name: 'Milk', onDuplicate: 'add-together' })).json.items).toHaveLength(1);
  });
  it('applies one choice per item in a batch, in order', async () => {
    const l = await mk();
    await add(l.id, { items: [{ name: 'Flour', quantity: 1, unit: 'kg' }, { name: 'Eggs', quantity: 6 }] });
    const res = await add(l.id, {
      items: [
        { name: 'flour', quantity: 2, unit: 'kg', onDuplicate: 'add-together' },
        { name: 'eggs', quantity: 6, onDuplicate: 'separate' },
        { name: 'Butter' },
      ],
    });
    expect(res.json.items.map((i: Row) => [i.name, i.quantity])).toEqual([
      ['Flour', 3],
      ['Eggs', 6],
      ['eggs', 6],
      ['Butter', undefined],
    ]);
  });
});

describe('item change with the new fields (BR3.3, NFR9.7)', () => {
  it('sets, keeps and clears fields', async () => {
    const l = await mk();
    const itemId = (await add(l.id, { name: 'Flour', quantity: 2, unit: 'kg', tags: ['a'] })).json.items[0].id;
    const p = (body: unknown) => call('PATCH', `/lists/${l.id}/items/${itemId}`, 'u1', body);
    expect((await p({ checked: true })).json.items[0]).toMatchObject({ quantity: 2, unit: 'kg', tags: ['a'] });
    expect((await p({ quantity: 3, tags: ['b', 'B'] })).json.items[0]).toMatchObject({ quantity: 3, unit: 'kg', tags: ['b'] });
    const cleared = (await p({ quantity: null, tags: [] })).json.items[0];
    expect(cleared).not.toHaveProperty('quantity');
    expect(cleared).not.toHaveProperty('unit');
    expect(cleared).not.toHaveProperty('tags');
  });
  it('refuses a unit on an item with no quantity, a bad quantity and an unknown field', async () => {
    const l = await mk();
    const itemId = (await add(l.id, { name: 'Salt' })).json.items[0].id;
    const p = (body: unknown) => call('PATCH', `/lists/${l.id}/items/${itemId}`, 'u1', body);
    expect((await p({ unit: 'g' })).status).toBe(400);
    expect((await p({ quantity: -2 })).status).toBe(400);
    expect((await p({ shelf: 3 })).status).toBe(400);
    expect((await call('GET', `/lists/${l.id}`, 'u1')).json.version).toBe(2);
  });
});

describe('whole-list save keeps or clears the new fields (BR3.1, BR3.2, BR1.3)', () => {
  const setup = async () => {
    const l = await mk();
    const saved = await add(l.id, { items: [{ name: 'Flour', quantity: 2, unit: 'kg', tags: ['a'] }, { name: 'Salt' }] });
    return { id: l.id as string, items: saved.json.items as Row[], version: saved.json.version as number };
  };
  it('an older app save without the fields leaves them in place', async () => {
    const { id, items, version } = await setup();
    const old = items.map((i) => ({ id: i.id, name: i.name, category: 'Other', checked: i.checked }));
    const res = await call('PUT', `/lists/${id}`, 'u1', { name: 'Weekly', version, items: old });
    expect(res.status).toBe(200);
    expect(res.json.items[0]).toMatchObject({ quantity: 2, unit: 'kg', tags: ['a'] });
    expect(res.json.items[1]).not.toHaveProperty('quantity');
  });
  it('null clears, a value sets, and a new id has only what it carries', async () => {
    const { id, items, version } = await setup();
    const res = await call('PUT', `/lists/${id}`, 'u1', {
      name: 'Weekly',
      version,
      items: [
        { id: items[0]!.id, name: 'Flour', category: 'Other', checked: false, quantity: null, tags: ['z'] },
        { id: items[1]!.id, name: 'Salt', category: 'Other', checked: false, quantity: 1, unit: 'tsp' },
        { id: 'fresh', name: 'New', category: 'Other', checked: false },
      ],
    });
    expect(res.json.items[0]).toMatchObject({ tags: ['z'] });
    expect(res.json.items[0]).not.toHaveProperty('quantity');
    expect(res.json.items[0]).not.toHaveProperty('unit');
    expect(res.json.items[1]).toMatchObject({ quantity: 1, unit: 'tsp' });
    expect(res.json.items[2]).not.toHaveProperty('quantity');
  });
  it('a stale version is still 409 and the stored list is untouched', async () => {
    const { id, items, version } = await setup();
    const res = await call('PUT', `/lists/${id}`, 'u1', { name: 'X', version: version - 1, items: [{ ...items[0], quantity: 9 }] });
    expect(res.status).toBe(409);
    const after = (await call('GET', `/lists/${id}`, 'u1')).json;
    expect(after.version).toBe(version);
    expect(after.items[0].quantity).toBe(2);
  });
  it('refuses a bad field, an unknown field and an owner field', async () => {
    const { id, items, version } = await setup();
    for (const extra of [{ quantity: 0 }, { unit: 'furlong' }, { tags: ['1', '2', '3', '4', '5', '6'] }, { shelf: 1 }, { owner: 'x' }]) {
      const res = await call('PUT', `/lists/${id}`, 'u1', { name: 'W', version, items: [{ ...items[0], ...extra }] });
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    expect((await call('PUT', `/lists/${id}`, 'u1', { name: 'W', version, items: [], owner: 'x' })).status).toBe(400);
  });
  it('refuses a list that passes 350 KB once the new fields are counted', async () => {
    const l = await mk();
    const wide = '€'.repeat(100);
    const items = Array.from({ length: 500 }, (_, i) => ({
      id: `id${i}`.padEnd(100, 'x'),
      name: wide,
      category: wide,
      checked: false,
      tags: Array.from({ length: 5 }, (_t, t) => `${t}${'€'.repeat(29)}`),
    }));
    const res = await call('PUT', `/lists/${l.id}`, 'u1', { name: 'Big', version: 1, items });
    expect(res.status).toBe(400);
    expect(res.json.error).toBe('too_large');
  });
  it("another owner's list cannot be saved or changed with the new fields", async () => {
    const { id, items, version } = await setup();
    expect((await call('PUT', `/lists/${id}`, 'u2', { name: 'x', version, items: [{ ...items[0], quantity: 9 }] })).status).toBe(404);
    expect((await call('PATCH', `/lists/${id}/items/${items[0]!.id}`, 'u2', { quantity: 9 })).status).toBe(404);
    expect((await rows(id))[0]!.quantity).toBe(2);
  });
});
