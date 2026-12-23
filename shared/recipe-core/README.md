# @nabbit/recipe-core

Pure TypeScript rules for recipes and shopping lists, shared by the backend and the web app: ingredient parsing, unit conversion, scaling, step timers and the list item rules (quantity, unit, tags, duplicates). No network, no files, no runtime dependencies.

## Use

The package is imported as source through the npm workspace:

```ts
import { itemDisplayText, parseIngredient } from '@nabbit/recipe-core';
```

## Test it

From the Nabbit repository root:

```powershell
npm test -w @nabbit/recipe-core
npm run typecheck -w @nabbit/recipe-core
```

See `SYSDOC.md` for the public calls and how the package is laid out.
