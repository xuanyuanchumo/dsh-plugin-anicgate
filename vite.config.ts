import { defineConfig } from 'vite-plus'

export default defineConfig({
  lint: {
    ignorePatterns: [
      '**/dist/**',
      '**/lib/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/client.js',
    ],
    options: { typeAware: true, typeCheck: false },
  },
  fmt: { semi: false, singleQuote: true, printWidth: 100 },
  test: {
    include: ['packages/*/test/**/*.test.{ts,tsx}'],
    environment: 'node',
    pool: 'forks',
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts', 'packages/client/src/client/**', 'packages/gateway/src/index.ts'],
      thresholds: { lines: 85, branches: 80, functions: 85 },
    },
  },
  run: {
    tasks: {
      'pack:check': { command: 'node scripts/pack-check.mjs', cache: { env: ['CI'] } },
    },
  },
})
