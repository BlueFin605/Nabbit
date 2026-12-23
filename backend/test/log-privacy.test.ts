import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { handler, resetRoutes } from '../src/router.js';
import { registerListRoutes } from '../src/routes/lists.js';
import { registerHistoryRoutes } from '../src/routes/history.js';
import { setDb } from '../src/db.js';
import { createMemoryDb } from '../src/db-memory.js';

// Recognisable request text: none of it may appear in any logged line (NFR10.5, NFR9.11, O4).
const SECRET = ['ZZ-item-name', 'ZZ-product-name', 'ZZ-tag', 'ZZ-list-ref', 'ZZ-left-off-name', 'ZZ-pack'];

function event(method: string, path: string, body?: unknown, query = ''): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: query,
    headers: {},
    body: body === undefined ? undefined : JSON.stringify(body),
    isBase64Encoded: false,
    requestContext: { http: { method, path }, authorizer: { jwt: { claims: { sub: 'u1' }, scopes: [] } } },
  } as unknown as APIGatewayProxyEventV2;
}
const call = async (method: string, path: string, body?: unknown, query = '') =>
  (await handler(event(method, path, body, query))) as { statusCode: number };

let db: ReturnType<typeof createMemoryDb>;
let out: string[];
const capture = () => {
  out = [];
  for (const m of ['log', 'error', 'warn', 'info', 'debug'] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
      out.push(a.map((x) => (x instanceof Error ? `${x.message}\n${x.stack ?? ''}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
    });
  }
};
const expectNoRequestText = () => {
  const all = out.join('\n');
  for (const s of SECRET) expect(all, s).not.toContain(s);
};

beforeEach(() => {
  db = createMemoryDb();
  setDb(db);
  resetRoutes();
  registerListRoutes();
  registerHistoryRoutes();
  capture();
});
afterEach(() => vi.restoreAllMocks());

const makeList = async () => {
  const res = (await handler(event('POST', '/lists', { name: 'Weekly' }))) as { body?: string };
  return (JSON.parse(res.body!) as { id: string }).id;
};

describe('logs hold no request text', () => {
  it('on every history route, successful or refused', async () => {
    const id = await makeList();
    await call('PUT', '/history/choices', { item: SECRET[0], supermarket: 'new-world', productName: SECRET[1], productId: 'p', packSize: SECRET[5] });
    await call('GET', '/history/choices/suggestion', undefined, `supermarket=new-world&item=${SECRET[0]}`);
    await call('POST', `/lists/${id}/sends`, { supermarket: 'new-world', savedListRef: SECRET[3], itemsSent: [SECRET[2]], itemsLeftOff: [{ itemId: 'a', name: SECRET[4] }] });
    await call('GET', `/lists/${id}/sends/latest`, undefined, 'supermarket=new-world');
    await call('GET', `/lists/${id}/sends/not-sent`);
    await call('PUT', '/history/choices', { item: SECRET[0], supermarket: 'new-world', productName: SECRET[1], productId: 'p', owner: 'x' });
    await call('POST', `/lists/${id}/sends`, { supermarket: 'new-world', itemsSent: [], itemsLeftOff: [], tags: [SECRET[2]] });
    await call('DELETE', '/history/choices', undefined, 'supermarket=new-world');
    expect(out.filter((l) => l.includes('history_call')).length).toBe(8);
    expectNoRequestText();
  });

  it('on list writes carrying item, tag and amount text', async () => {
    const id = await makeList();
    await call('POST', `/lists/${id}/items`, { name: SECRET[0], tags: [SECRET[2]], quantity: 2, unit: 'kg' });
    await call('POST', `/lists/${id}/items`, { name: SECRET[0], quantity: 0, tags: [SECRET[2]] });
    expectNoRequestText();
  });

  it('after a forced table failure, including the router\'s own error log', async () => {
    const id = await makeList();
    vi.spyOn(db, 'putItem').mockRejectedValue(new Error('table fault'));
    const res = await call('PUT', '/history/choices', { item: SECRET[0], supermarket: 'new-world', productName: SECRET[1], productId: 'p' });
    expect(res.statusCode).toBe(500);
    const res2 = await call('POST', `/lists/${id}/sends`, { supermarket: 'new-world', savedListRef: SECRET[3], itemsSent: [SECRET[2]], itemsLeftOff: [{ itemId: 'a', name: SECRET[4] }] });
    expect(res2.statusCode).toBe(500);
    expect(out.some((l) => l.includes('"status":500'))).toBe(true);
    expectNoRequestText();
  });
});
