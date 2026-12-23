# @nabbit/backend

Nabbit's HTTP API: Node 24 and TypeScript handlers for recipes, recipe import, shopping lists and send history. Shared recipe and list rules come from `@nabbit/recipe-core`.

## Run it

From the Nabbit repository root:

```powershell
npm ci
npm run dev
```

This starts the backend on `http://localhost:3000` with its local table and image store. It needs Docker; see the root `README.md` for the details.

## Test it

```powershell
npm test -w backend
npm run typecheck -w backend
npm run build -w backend
```

Unit and handler tests are in `test/` and use an in-memory table. The HTTP API collection (FullyRested) is `tests/api/nabbit.frcol`; its `local` environment expects the backend on port 3000.

See `SYSDOC.md` for the routes, data layout and import pipeline.
