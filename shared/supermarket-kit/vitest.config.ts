import { defineConfig } from 'vitest/config';

// The coverage block is used only by the coverage command (`-- --coverage`); a plain test run ignores the threshold.
// The cache goes into the repository's root node_modules so the package folder holds only its own source.
export default defineConfig({
  cacheDir: '../../node_modules/.vite/supermarket-kit',
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      thresholds: { lines: 80 },
    },
  },
});
