export default {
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
    deps: { neverBundle: [/^@deepseek-ai\//, /^dsh-tool-gateway/] },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
}
