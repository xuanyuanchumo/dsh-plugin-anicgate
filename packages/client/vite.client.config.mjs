// IIFE 自包含 bundle：面板代码通过 `createClient(React)` 接收宿主注入的 React，
// 不 import React（由 scripts/build-client.mjs 的 factory(require) 传入），避免双份 React。
export default {
  build: {
    lib: {
      entry: 'src/client/main.ts',
      name: '__DSH_TOOL_GATEWAY_CLIENT__',
      formats: ['iife'],
      fileName: () => 'dsh-tool-gateway-client.bundle.js',
    },
    outDir: '../../.tmp/client-bundle',
    emptyOutDir: true,
    minify: false,
    target: 'es2022',
    sourcemap: false,
  },
}
