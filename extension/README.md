# @nabbit/extension

A skeleton browser extension for Chrome and Edge. It does nothing yet: its button opens a page that says so. It is groundwork for later sending a Nabbit shopping list to a supermarket from a desktop browser.

It is not part of the web app, the Android app or the server.

## Load it unpacked

1. Open `chrome://extensions` in Chrome, or `edge://extensions` in Edge.
2. Turn on developer mode.
3. Choose "Load unpacked" and pick this folder (`Nabbit/extension/`).
4. It should be listed with no errors. Its button opens the static page.

There is nothing to build.

## Run its test

From the folder that holds `Nabbit/`:

```powershell
npm --prefix Nabbit test -w extension
npm --prefix Nabbit run typecheck -w extension
```

The test fails if the manifest or the page gains anything that could act, such as a permission, a script or a link.

## Documents

- `DESIGN.md`: how a later extension would reuse the shared supermarket package
- `SYSDOC.md`: how this folder is put together
