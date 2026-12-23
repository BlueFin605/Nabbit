# extension — Nabbit

What this is: `@nabbit/extension`, a do-nothing browser extension skeleton (manifest version 3, Chrome and Edge) and the design note for a later one. It imports nothing, nothing imports it, and it has no dependencies or build step.

## Where things are

| Path | What |
|---|---|
| `manifest.json` | Names the extension and one popup page. No permissions, site access, background or content script |
| `popup.html` | Static text: a heading and one line |
| `test/checks.ts` | `manifestProblems` and `pageProblems`, the two allow-list checks |
| `test/manifest.test.ts` | Runs the checks on the real files and on bad samples |
| `DESIGN.md` | How a later extension would reuse `shared/supermarket-kit` |

The folder is an npm workspace only so that its test and typecheck run with the rest.

## The checks

Both work by allow-list: anything not named is a problem.

- **Manifest:** exactly `manifest_version` (3), `name`, `version`, `description` and `action`; `action` holds only `default_popup: "popup.html"`, and that file exists; `version` is one to four whole numbers up to 65535, not all zero.
- **Page:** only the doctype, `html` (`lang`), `head`, `meta` (`charset`, or the viewport), `title`, `body`, `h1` and `p`, with quoted attributes. Comments and any other `<` are problems.

Giving the extension behaviour means widening these checks on purpose, in the same change.
