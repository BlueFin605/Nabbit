import { defineConfig } from 'vitest/config';

// The cache goes into the repository's root node_modules so the folder holds only its own files.
export default defineConfig({
  cacheDir: '../node_modules/.vite/extension',
  test: {
    include: ['test/**/*.test.ts'],
  },
});
