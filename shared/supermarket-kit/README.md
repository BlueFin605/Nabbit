# @nabbit/supermarket-kit

Shared TypeScript package for talking to New World and Pak'nSave: reply checks, named outcomes, product ranking and pack sizes, search links, and (from recorded replies) the supermarket adapters and the saved-list writer.

It makes no network call of its own. Whoever uses it hands in a request function, and every outcome that is an expected problem is a named value, never a thrown error.

## Use

The package is imported as source through the npm workspace:

```ts
import { buildSearchLink } from '@nabbit/supermarket-kit/src/link';
```

The web app imports the link builder this way for its search-link screen.

- `buildSearchLink(supermarket, itemName)`: a supermarket search address for the trimmed, encoded item name. Pure; throws only on a wrong call (empty name, unknown supermarket).
- `rankProducts(candidates, query)` and `searchRanked(search, query)`: drop adverts, rank by name match, pack size and price, keep five, and search once more with a simplified name when nothing usable comes back.
- `checkReply(reply, shape, options)`: size, readability, shape and signed-out checks on one reply, answering a value or an outcome.
- Outcome constructors (`ok`, `changed`, `tooSlow`, `rateLimited`, ...), `readPriceCents`, `parsePackSize`.

Outcome names: `ok`, `changed`, `signed-out`, `too-slow`, `rate-limited`, `unreachable`, `list-gone`, `not-supported`, `refused`, `needs-code`. A caller that meets a name it does not know treats it as `changed`. Changes to the calls are additive only.

## Run its tests

From the folder that holds `Nabbit/`:

```powershell
npm --prefix Nabbit test -w @nabbit/supermarket-kit
npm --prefix Nabbit run typecheck -w @nabbit/supermarket-kit
npm --prefix Nabbit test -w @nabbit/supermarket-kit -- --coverage
```

No test calls a real supermarket. Anything that reads a supermarket reply uses a recorded reply from `test/fixtures/`. Record one by hand with `node tools/record-replies.mjs` (see the header of that file); it replaces tokens, credentials and personal details with fixed placeholders before saving.

See `SYSDOC.md` for how the package is built.
