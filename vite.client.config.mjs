// IIFE 自包含 bundle：面板代码通过 `createClient(React)` 接收宿主注入的 React，
// 不 import React（由 scripts/build-client.mjs 的 factory(require) 传入），避免双份 React。
// v1.28：v1.27 的 client.js 已贴满 320 KB 体积预算（327,679 字节）；诊断页上线后改为 esbuild 压缩输出，
// 在保持同一 IIFE / ModuleLoader 契约的前提下显著降低下发体积，预算护栏维持 320 KB 不变。
export default {
  build: {
    lib: {
      entry: 'src/client/main.ts',
      name: '__DSH_PLUGIN_ANICGATE__',
      formats: ['iife'],
      fileName: () => 'dsh-plugin-anicgate.bundle.js',
    },
    outDir: '.tmp/client-bundle',
    emptyOutDir: true,
    minify: 'oxc',
    target: 'es2022',
    sourcemap: false,
  },
}
