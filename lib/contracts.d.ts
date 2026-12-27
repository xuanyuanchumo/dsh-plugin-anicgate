/**
 * C1/C2 公共契约（v1.32 按领域拆分，本文件为兼容 barrel）。
 * 插件端与面板端只做类型导入（`dsh-plugin-anicgate/types`，对应标准导出键 `./types`）。
 * 各子域零宿主依赖、零 Node 依赖，可被浏览器类型检查引用。
 */
export * from './contracts/core.js';
export * from './contracts/workspace.js';
export * from './contracts/gateway.js';
export * from './contracts/pool.js';
export * from './contracts/audit-config.js';
export * from './contracts/diagnostics.js';
export * from './contracts/session.js';
