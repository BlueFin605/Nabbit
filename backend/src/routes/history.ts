/**
 * Shopping history endpoints (contract C1). Remembered product choices and send records, private to
 * the signed-in owner: the owner comes from the token only, a request field named `owner` (or any field
 * outside a route's allowlist) is refused with 400 `validation`, and another owner's list or record is
 * answered 404 `not_found` exactly like one that does not exist.
 *   GET    /history/choices/suggestion?supermarket&item   {choice: Choice | null}
 *   PUT    /history/choices                               {item, supermarket, productName, productId, packSize?} -> Choice
 *   DELETE /history/choices?supermarket                   204 (also when there are none)
 *   POST   /lists/{listId}/sends                          {supermarket, savedListRef?, itemsSent[], itemsLeftOff[{itemId,name}]} -> 201 SendRecord
 *   GET    /lists/{listId}/sends/latest?supermarket       latest SendRecord or 404
 *   GET    /lists/{listId}/sends/not-sent                 {[supermarket]: itemId[]} for supermarkets that have had a send
 * Stored as pk=OWNER#{ownerId} with sk=CHOICE#{supermarket}#{item key} and sk=SEND#{listId}#{supermarket}#{sentAt}#{sendId}
 * (see db.ts). Send records carry `ttl` (whole seconds, sentAt + 90 days); readers ignore rows whose ttl has
 * passed because the table removes them later. Recording a send never reads the list for write, so a send
 * cannot change a list or its version. Each route writes one call log line through logCall (no request text).
 */
import { itemKey, newId, notSentItemIds, type ShoppingList } from '@nabbit/recipe-core';
import { CHOICE_SK_PREFIX, choiceSk, getDb, listSk, ownerPk, sendPrefix, sendSk, type Item } from '../db.js';
import { logCall, type CallLog } from '../log-call.js';
import { HttpError, route, type RequestCtx, type RouteHandler } from '../router.js';

export const SUPERMARKETS = ['new-world', 'paknsave'] as const;
export type SupermarketId = (typeof SUPERMARKETS)[number];

const MAX_ITEM_NAME = 100;
const MAX_PRODUCT_NAME = 200;
const MAX_PRODUCT_ID = 100;
const MAX_PACK_SIZE = 50;
const MAX_SAVED_LIST_REF = 200;
const MAX_ENTRIES = 500;
const MAX_PARAM_ID = 100;
const SEND_RETENTION_DAYS = 90;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Every refusal answers the code `validation`; the reason is for the reader of the code only. */
const bad = (reason: string): never => {
  void reason;
  throw new HttpError(400, 'validation');
};
const notFound = (): never => {
  throw new HttpError(404, 'not_found');
};

function allow(o: Obj, allowed: readonly string[]): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) bad(`unknown field ${k}`);
}
function text(v: unknown, max: number, field: string): string {
  if (typeof v !== 'string') return bad(`${field} must be a string`);
  const t = v.trim();
  if (t === '' || t.length > max) return bad(`${field} must be 1-${max} characters`);
  return t;
}
function optionalText(v: unknown, max: number, field: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  return text(v, max, field);
}
function supermarketOf(v: unknown): SupermarketId {
  return typeof v === 'string' && (SUPERMARKETS as readonly string[]).includes(v) ? (v as SupermarketId) : bad('supermarket is not known');
}
function queryOf(ctx: RequestCtx, allowed: readonly string[]): Record<string, string> {
  allow(ctx.query, allowed);
  return ctx.query;
}

interface Choice {
  item: string;
  supermarket: SupermarketId;
  productName: string;
  productId: string;
  packSize?: string;
  confirmedAt: string;
}
interface SendRecord {
  sendId: string;
  supermarket: SupermarketId;
  savedListRef?: string;
  itemsSent: string[];
  itemsLeftOff: { itemId: string; name: string }[];
  sentAt: string;
}

const toChoice = (r: Item): Choice => ({
  item: r.item as string,
  supermarket: r.supermarket as SupermarketId,
  productName: r.productName as string,
  productId: r.productId as string,
  ...(typeof r.packSize === 'string' ? { packSize: r.packSize } : {}),
  confirmedAt: r.confirmedAt as string,
});
const toSend = (r: Item): SendRecord => ({
  sendId: r.sendId as string,
  supermarket: r.supermarket as SupermarketId,
  ...(typeof r.savedListRef === 'string' ? { savedListRef: r.savedListRef } : {}),
  itemsSent: r.itemsSent as string[],
  itemsLeftOff: r.itemsLeftOff as { itemId: string; name: string }[],
  sentAt: r.sentAt as string,
});

export interface HistoryDeps {
  now?: () => Date;
  sendId?: () => string;
}

/** Register the history routes (also runs once on import; tests call it again after `resetRoutes` with a fixed clock). */
export function registerHistoryRoutes(deps: HistoryDeps = {}): void {
  const now = deps.now ?? (() => new Date());
  const nextSendId = deps.sendId ?? newId;

  /** Wrap a handler so it writes exactly one call log line, also when it refuses or fails. */
  type Meta = Pick<CallLog, 'supermarket' | 'counts'>;
  const logged =
    (routeName: string, h: (ctx: RequestCtx, meta: Meta) => ReturnType<RouteHandler>): RouteHandler =>
    async (ctx) => {
      const started = Date.now();
      const meta: Meta = {};
      const write = (status: number) =>
        logCall({ route: routeName, status, owner: ctx.ownerId, ...meta, ms: Date.now() - started });
      try {
        const res = await h(ctx, meta);
        write(res.status);
        return res;
      } catch (err) {
        write(err instanceof HttpError ? err.status : 500);
        throw err;
      }
    };

  /** Records of one list and supermarket that have not expired, oldest first. */
  async function liveSends(ownerId: string, listId: string, supermarket: SupermarketId): Promise<Item[]> {
    const nowSec = Math.floor(now().getTime() / 1000);
    const rows = await getDb().queryItems(ownerPk(ownerId), sendPrefix(listId, supermarket));
    return rows.filter((r) => typeof r.ttl !== 'number' || r.ttl > nowSec);
  }

  route(
    'GET',
    '/history/choices/suggestion',
    logged('GET /history/choices/suggestion', async (ctx, meta) => {
      const q = queryOf(ctx, ['supermarket', 'item']);
      const supermarket = supermarketOf(q.supermarket);
      meta.supermarket = supermarket;
      const key = itemKey(text(q.item, MAX_ITEM_NAME, 'item'));
      const found = await getDb().getItem(ownerPk(ctx.ownerId), choiceSk(supermarket, key));
      return { status: 200, body: { choice: found ? toChoice(found) : null } };
    }),
  );

  route(
    'PUT',
    '/history/choices',
    logged('PUT /history/choices', async (ctx, meta) => {
      if (!isObj(ctx.body)) return bad('body must be a JSON object');
      const b = ctx.body;
      allow(b, ['item', 'supermarket', 'productName', 'productId', 'packSize']);
      const supermarket = supermarketOf(b.supermarket);
      meta.supermarket = supermarket;
      const item = text(b.item, MAX_ITEM_NAME, 'item');
      const packSize = optionalText(b.packSize, MAX_PACK_SIZE, 'packSize');
      const record = {
        item,
        supermarket,
        productName: text(b.productName, MAX_PRODUCT_NAME, 'productName'),
        productId: text(b.productId, MAX_PRODUCT_ID, 'productId'),
        ...(packSize !== undefined ? { packSize } : {}),
        confirmedAt: now().toISOString(),
      };
      await getDb().putItem({ pk: ownerPk(ctx.ownerId), sk: choiceSk(supermarket, itemKey(item)), itemKey: itemKey(item), ...record });
      return { status: 200, body: record };
    }),
  );

  route(
    'DELETE',
    '/history/choices',
    logged('DELETE /history/choices', async (ctx, meta) => {
      const supermarket = supermarketOf(queryOf(ctx, ['supermarket']).supermarket);
      meta.supermarket = supermarket;
      const rows = await getDb().queryItems(ownerPk(ctx.ownerId), `${CHOICE_SK_PREFIX}${supermarket}#`);
      for (const r of rows) await getDb().deleteItem(r.pk, r.sk);
      meta.counts = { removed: rows.length };
      return { status: 204 };
    }),
  );

  route(
    'POST',
    '/lists/{listId}/sends',
    logged('POST /lists/{listId}/sends', async (ctx, meta) => {
      if (!isObj(ctx.body)) return bad('body must be a JSON object');
      const b = ctx.body;
      allow(b, ['supermarket', 'savedListRef', 'itemsSent', 'itemsLeftOff']);
      const supermarket = supermarketOf(b.supermarket);
      meta.supermarket = supermarket;
      const savedListRef = optionalText(b.savedListRef, MAX_SAVED_LIST_REF, 'savedListRef');
      if (!Array.isArray(b.itemsSent) || b.itemsSent.length > MAX_ENTRIES) return bad('itemsSent must be an array');
      const itemsSent = (b.itemsSent as unknown[]).map((id) => text(id, MAX_PARAM_ID, 'itemsSent entry'));
      if (!Array.isArray(b.itemsLeftOff) || b.itemsLeftOff.length > MAX_ENTRIES) return bad('itemsLeftOff must be an array');
      const itemsLeftOff = (b.itemsLeftOff as unknown[]).map((e) => {
        if (!isObj(e)) return bad('itemsLeftOff entry must be an object');
        allow(e, ['itemId', 'name']);
        return { itemId: text(e.itemId, MAX_PARAM_ID, 'itemId'), name: text(e.name, MAX_ITEM_NAME, 'name') };
      });
      meta.counts = { items: itemsSent.length, leftOff: itemsLeftOff.length };

      const listId = ctx.params.listId!;
      // The list is only read to check it is the caller's; it is never written, so its version cannot change.
      if (!(await getDb().getItem(ownerPk(ctx.ownerId), listSk(listId)))) return notFound();

      const sentAtDate = now();
      const rec: SendRecord = {
        sendId: nextSendId(),
        supermarket,
        ...(savedListRef !== undefined ? { savedListRef } : {}),
        itemsSent,
        itemsLeftOff,
        sentAt: sentAtDate.toISOString(),
      };
      await getDb().putItem({
        pk: ownerPk(ctx.ownerId),
        sk: sendSk(listId, supermarket, rec.sentAt, rec.sendId),
        listId,
        ...rec,
        ttl: Math.floor(sentAtDate.getTime() / 1000) + SEND_RETENTION_DAYS * 86400,
      });
      return { status: 201, body: rec };
    }),
  );

  route(
    'GET',
    '/lists/{listId}/sends/latest',
    logged('GET /lists/{listId}/sends/latest', async (ctx, meta) => {
      const supermarket = supermarketOf(queryOf(ctx, ['supermarket']).supermarket);
      meta.supermarket = supermarket;
      const rows = await liveSends(ctx.ownerId, ctx.params.listId!, supermarket);
      const latest = rows[rows.length - 1];
      return latest ? { status: 200, body: toSend(latest) } : notFound();
    }),
  );

  route(
    'GET',
    '/lists/{listId}/sends/not-sent',
    logged('GET /lists/{listId}/sends/not-sent', async (ctx, meta) => {
      queryOf(ctx, []);
      const listItem = await getDb().getItem(ownerPk(ctx.ownerId), listSk(ctx.params.listId!));
      if (!listItem) return notFound();
      const list = listItem as unknown as ShoppingList;
      const perMarket = await Promise.all(SUPERMARKETS.map((s) => liveSends(ctx.ownerId, ctx.params.listId!, s)));
      const body: Record<string, string[]> = {};
      let marks = 0;
      SUPERMARKETS.forEach((s, i) => {
        const latest = perMarket[i]![perMarket[i]!.length - 1];
        if (!latest) return;
        body[s] = notSentItemIds(latest.itemsLeftOff as { itemId: string; name: string }[], list.items);
        marks += body[s].length;
      });
      meta.counts = { items: marks };
      return { status: 200, body };
    }),
  );
}

registerHistoryRoutes();
