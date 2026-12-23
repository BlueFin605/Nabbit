# A later browser extension: design note

This note describes how a browser extension could reuse `@nabbit/supermarket-kit`. Nothing here is built: the folder holds only a skeleton that does nothing.

The "today" and "not built" lists below were taken from the source and `SYSDOC.md` of `shared/supermarket-kit` when this note was written. Check them again before building on them.

## Goal

Send a Nabbit shopping list to the person's own New World or Pak'nSave account from a desktop browser (Chrome and Edge), with the same product matching the phone app is designed around. Supermarket sign-in and calls stay on the person's own device; no supermarket credential or token reaches a Nabbit server or a log.

## What the shared package provides today

The package makes no network call, sets no timer, writes no log and keeps no state between calls.

| File (`shared/supermarket-kit/src/`) | Provides |
|---|---|
| `types.ts` | The shapes: supermarket ids, the request function, products, stores, search and write results, outcomes |
| `outcomes.ts` | The closed list of outcome names and detail codes, their constructors, and the mapping from a request failure or a 429 reply |
| `guard.ts` | `checkReply`: failure, rate limit, signed-out status, size, readability and shape checks on one reply |
| `ranking.ts` | `rankProducts` and `searchRanked`: drop adverts, rank by name, pack size and price, keep five, one more search with a simplified name |
| `packsize.ts` | Pack size reading and closeness |
| `price.ts` | `readPriceCents`: whole cents, or null when unknown |
| `link.ts` | `buildSearchLink`: a supermarket search address for an item name |

`ranking.ts` expects products already read out of a supermarket's reply; the package cannot yet read one. The search addresses in `link.ts` are not yet checked against the real sites.

## Designed, but not built

These are in the shared package's design (contract C3) and do not exist yet. They wait for recorded real replies from the supermarkets.

- The New World and Pak'nSave adapters: `signIn`, `listStores`, `setStore` and product search
- The saved-list writer (`writeSavedList`), including updating a list without adding a product twice
- `createSupermarketKit`, and switching one supermarket off (the `not-supported` outcome exists; nothing answers it yet)
- The package's public entry file: `package.json` names `src/index.ts`, which does not exist, so callers import single files, for example `@nabbit/supermarket-kit/src/link`

## What the extension must supply

The package is meant to be reused unchanged. Everything around it is the extension's job.

| Need | Detail |
|---|---|
| Request function | `(req: { method, url, headers?, body? }) => Promise<{ status, headers?, body? } \| { failure: 'timeout' \| 'offline' \| 'blocked' }>`. A plain one for sign-in, and one that already carries the token for every other call. The package never reads the token |
| Time limit and one retry | A limit of 10 seconds per call, ending as `timeout`. One automatic retry, only for calls that are safe to repeat (reads), after `too-slow` or `unreachable`. A saved-list write is never retried automatically |
| Supermarket sign-in | Screens for credentials, a one-time code (`needs-code`) and signing in again (`signed-out`), and choosing a store |
| Safe token storage | A place for tokens that other sites and extensions cannot read, separated by Nabbit user, and cleared on disconnect. The password is not kept |
| Nabbit sign-in and list reading | Sign in to Nabbit and read the chosen shopping list from the Nabbit API |
| Remembered choices and send records | Use the Nabbit API's `/history/choices` and `/lists/{listId}/sends` routes, so choices and history are shared with the phone app. These carry product names and ids, never a token |
| Messages | A plain message for every outcome; an unknown outcome name is treated as `changed` |
| A build step | The package is TypeScript consumed as source. A browser needs it bundled into JavaScript inside the extension folder |

## Differences from the phone app

- **Permissions.** The extension must ask the browser for site access to each supermarket it calls, and for the Nabbit API. The person sees those requests. The skeleton asks for nothing, and `test/checks.ts` enforces that; a real extension has to widen that check on purpose.
- **Network calls.** The phone makes its supermarket calls outside the web view's browser rules. An extension calls from the browser, which adds its own origin and cookies and does not let code set some headers.
- **Storage.** There is no Android encrypted storage. Browser extension storage is not the same thing, so where a token lives needs its own decision.
- **Lifetime.** A popup closes when it loses focus, and a version 3 background service worker is stopped when idle. A send has to survive that or report exactly where it stopped.
- **Updates.** The app's native-version and web update files do not apply; the extension has its own versions.

## What is still unproven

- How each supermarket's sign-in, store choice, search and saved-list write really work; the reply shapes are not yet recorded.
- Whether Pak'nSave accepts saved-list writes.
- Whether a reply can show that a saved list was deleted (`list-gone`).
- Whether the supermarkets accept calls made from a browser extension, including their bot protection.
- Whether the sign-in route that works on the phone also works in a browser.
- How the extension signs in to Nabbit, and whether the Nabbit API's cross-origin rules need to change for it.
- Whether Chrome and Edge load the skeleton without complaint; it has no icons and this is checked by hand.

## Firefox

Firefox is not a target. Supporting it would need, each to be checked against Firefox at the time:

- a `browser_specific_settings.gecko.id` entry in the manifest (and the manifest check widened to allow it);
- a background script entry in place of a service worker, if a background part is added;
- handling site access that the person can refuse or withdraw at any time;
- a pass over the extension APIs used, and its own load check and packaging.

The shared package itself uses nothing browser-specific.
