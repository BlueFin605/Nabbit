import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', 'e2e/.dist/**', 'e2e/test-results/**', 'e2e/playwright-report/**', '**/node_modules/**', '**/cdk.out/**', 'frontend/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['**/*.mjs'], languageOptions: { globals: { URL: 'readonly', fetch: 'readonly', process: 'readonly', console: 'readonly' } } },
  {
    // The supermarket package has no way to reach the network, a timer, a log or Node (NFR1.2, NFR3.2, NFR3.3, NFR6.1).
    files: ['shared/supermarket-kit/src/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Buffer', 'setTimeout', 'setInterval', 'console'].map((name) => ({
          name,
          message: 'The supermarket package makes no network call, timer, log or Node-only call of its own.',
        })),
      ],
      'no-restricted-imports': ['error', { patterns: [{ group: ['node:*'], message: 'No Node-only import in the supermarket package.' }] }],
    },
  },
);
