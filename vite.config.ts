import { defineConfig } from 'vite-plus'

export default defineConfig({
  pack: {
    entry: ['src/index.ts', 'src/contracts.ts'],
    format: ['esm'],
    platform: 'node',
    target: 'node24',
    outDir: 'lib',
    outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
    dts: false,
    sourcemap: false,
    clean: true,
    deps: { neverBundle: [/^@deepseek-ai\//, /^dsh-plugin-anicgate/] },
  },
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
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    pool: 'forks',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts', 'src/client/**', 'src/index.ts'],
      thresholds: { lines: 85, branches: 80, functions: 85 },
    },
  },
  run: {
    tasks: {
      'pack:check': { command: 'node scripts/pack-check.mjs', cache: { env: ['CI'] } },
    },
  },
})
