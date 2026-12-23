# supermarket-kit — Nabbit

What this is: `@nabbit/supermarket-kit`, the TypeScript library that talks to New World and Pak'nSave for Nabbit's shopping-list features. No network call of its own, no runtime dependencies, no Android or phone code, no logging, no state between calls. Consumed as source through the npm workspace (like `recipe-core`), with no build step.

## How it is built

- **One door out.** Every call is handed a request function `(req: { method, url, headers?, body? }) => Promise<Reply | { failure }>` and uses nothing else. A plain one is used for `signIn`; every other call gets one that already carries the sign-in token, which the package never reads.
- **Named outcomes, not exceptions.** `src/outcomes.ts` is the only place an outcome is made. Failures carry fixed names and, for `changed`, one code from a closed list (`bad-shape`, `unreadable`, `too-large`, `no-store`); no text from a reply, request or credential can reach an outcome. Wrong calls (empty item name, unknown supermarket, update mode without a reference) throw.
- **Reply guard.** `src/guard.ts` checks each reply before any value is read: request failure, 429 (`rate-limited` with `retryAfter` only when a readable number is given), signed-out status or marker, size (over 1,000,000 characters is `changed`/`too-large` before parsing), readability, then a small hand-written shape check. A write that had begun adds `writeStarted`.
- **Ranking.** `src/ranking.ts` drops sponsored products, ranks by name band (same name, every word, some words), then pack closeness (`src/packsize.ts`: one unit table in mL and g, multipacks totalled, counts and per-unit strings not comparable, ties to the covering then smaller pack; with nothing comparable the most common pack leads), then price (`src/price.ts`: whole cents or null, never 0), then the supermarket's own order; keeps five. `searchRanked` makes one more search with a simplified name when nothing is usable.
- **Links.** `src/link.ts` holds each supermarket's fixed search address and builds a link from the trimmed, URL-encoded name. It is not affected by an adapter switch.
- **Types.** `src/types.ts` holds the shapes of contract C3. Changes are additive only.

## Where things are

| Path | What |
|---|---|
| `src/` | `types`, `outcomes`, `guard`, `price`, `packsize`, `ranking`, `link` |
| `test/` | Vitest specs, one file per concern; `test/support/secret-scan.ts` is the fixture scanner |
| `test/fixtures/` | Recorded real replies (JSON) and `known-product-ids.json` |
| `tools/record-replies.mjs` | Hand-run script that records one reply and scrubs secrets; not run by tests, build or CI |

Run `npm --prefix Nabbit test -w @nabbit/supermarket-kit` and `npm --prefix Nabbit run typecheck -w @nabbit/supermarket-kit` from the folder holding `Nabbit/`. The coverage run adds `-- --coverage` (line floor 80% on `src`).

## Test guards

- **Source scan** (`test/source-scan.test.ts`): reads every file in `src` as text, removes comments, and fails on `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `console`, `setTimeout`, `setInterval`, `Buffer`, `node:`, `capacitor` or `android`. The root ESLint config forbids the same names in `src` too.
- **Fixture scan** (`test/fixture-scan.test.ts`): fails on a three-part token, a `Bearer` value, `Authorization`, `Cookie` or `Set-Cookie` header values, an email address, or an unbroken run of 32 or more letters and digits that is not listed in `known-product-ids.json`.
- No test calls a real supermarket. Replies read by a test are recorded fixtures, never hand-written fakes.

## Not yet in the package

The New World and Pak'nSave adapters (`signIn`, `listStores`, `setStore`, searches), the saved-list writer, `createSupermarketKit` and the whole-package timing test need recorded real replies, because the wire shapes belong to the supermarkets. They are added once the replies are in `test/fixtures/`. Replies needed: sign-in (accepted, refused, asking for a code), store list, set store, search (with adverts, without, no results), create saved list, add one product, read saved list, an update after a deleted list if a reply can show it, an expired sign-in, a rate-limited reply, and a reply of the wrong shape; for each supermarket where it works.

## By-hand results

Real-service checks are made by hand and recorded here. Each is not yet measured.

| Check | Target | Result |
|---|---|---|
| Time to send a real 15-item list, New World | 30 seconds | not yet measured |
| Time to send a real 15-item list, Pak'nSave | 30 seconds | not yet measured |
| First-suggestion rate on a real 15-item list after one round of confirmations | 80% | not yet measured |
| A reply can show a deleted saved list (BR4.5) | confirmed or not | not yet measured |
| How a missing store shows in a reply (BR3.1) | confirmed or not | not yet measured |
| Pak'nSave saved-list writes work | confirmed or not | not yet measured |
| Search-link address for New World and Pak'nSave (`src/link.ts`) matches the real site | confirmed or not | not yet measured |
