# Nabbit frontend

The Angular 22 app for Nabbit: an installable web app (standalone components, signals, zoneless change detection, Angular Material) that also builds as an Android app through Capacitor.

## Web build

```
npm run build -w frontend      # production web build into dist/
npm start -w frontend          # local dev server
```

The production build reads the `NG_APP_*` variables described in `SYSDOC.md`; with none set it writes a placeholder environment so the project still compiles.

## Android app build

```
npm run build:app -w frontend  # app web build into dist-app/browser
cd frontend && npx cap sync android
```

The app build uses the same variables, plus an optional `NG_APP_NATIVE_SCHEME` (default `com.bluefin605.nabbit`). The Android Gradle project is in `android/`; see `SYSDOC.md` for what it sets and how the app's web updates work.

The web app also has a public page at `/android` where people download the Android app. It checks that the install file is really there before the download starts, and says "The download didn't finish" with a Try again button if it is not. In a browser the signed-out front page and the signed-in account menu link to it as **Get the Android app**; inside the app those links are hidden.

## Supermarket sign-in (Android app only)

`src/app/features/supermarkets/` holds the screens where a person signs in to New World and Pak'nSave and chooses a store: a Supermarkets screen (reached from the avatar menu in the app), a two-step set-up screen, a "sign-in expired" dialog, and Disconnect. The password and the sign-in token stay on the phone, in its encrypted storage, and never go to a Nabbit server or a log. The screens do not exist in the web version: the routes send a browser to the home page and the menu has no entry.

The code talks to the supermarkets through a small port (`supermarket-port.ts`) with an injection token whose default answers "not supported", so every supermarket shows "Not available right now" until the shared supermarket package is connected to the token. Its tests use fake storage and a fake port; no test calls a real supermarket.

## Send to supermarket (Android app only)

`src/app/features/send/` holds the send flow. In the app the list screen has a "Send to supermarket" button that opens `/lists/:listId/send`: choose New World or Pak'nSave, check the product suggested for each unchecked item (swap, choose, skip or try again), then save the items as a list on the supermarket account and see what was saved. A list sent before can be updated or a new one made. The Nabbit list itself is never changed.

The searches and the list write go through a small port (`send-port.ts`) whose default answers "not available", so until the shared supermarket package is connected the app shows both supermarkets as "Not available right now". Its tests use stand-ins; no test calls a real supermarket.

## Search links for a list

`src/app/features/search-links/` holds the screen at `/lists/:listId/shop` (optionally `?supermarket=new-world` or `?supermarket=paknsave`). It shows one Search link for each unchecked item, which opens that supermarket's own search for the item's name in a new tab. It needs a Nabbit sign-in (the list is read from Nabbit) but no supermarket sign-in. In the web version the list screen has a "Shop this list" button that opens it, and the screen offers "Get the app". The link addresses come from the shared `@nabbit/supermarket-kit` package.

## Tests and checks

```
npm test -w frontend           # Jest
npm run typecheck -w frontend
npm run lint -w frontend
```

Specs never import a Capacitor package: the app-only services take the phone calls as injected functions.
