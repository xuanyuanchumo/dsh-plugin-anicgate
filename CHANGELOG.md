# Changelog

本文件记录 `dsh-tool-gateway` 与 `dsh-tool-gateway-client` 的发布变更。格式参考 Keep a Changelog，版本遵循 semver。

## [1.4.0] - 2026-12-20

首个按 v1.4 规范集落地的实现版本（`feat/v1.4-landing`）。

### Added

- **网关内核**（`dsh-tool-gateway` 1.4.0）：工具池注册表（`PoolRegistry`，工具定义指纹 + 视图缓存）、会话运行时（`SessionStore`）、纯函数政策层（`base` / `keywords` / `decide`）、工作空间策略层（`path` / `view` / `store` / `usage` / `manager`）、指标与审计（环形缓冲 + 按日留存）、宿主适配层（能力探测 + `restrict` / `guard` / `pre-execute` 降级链）。
- **Cordis 入口**：`defineTool` 兼容 `0.3` 的 `output` 契约（`gateway_status` 可选注册）；`ctx.provide('toolGateway', service)`；事件订阅（`tools/change`、`agent/created`、`agent/disposed`、`agent/pre-step`、`session/event`）；`ctx.effect` 全量清理。
- **工作空间最小工具集**：`WorkspaceProfile` / `WorkspaceView` / `WorkspacePreview` / `WorkspaceDetail`；三态工具矩阵（`pinned` / `denied` / 可选）、`scope` 限制、`autoPull` 建议与自动提升、`If-Match` 修订号乐观锁、原子写 + `.bak` 回滚 + 校验和、崩溃自愈。
- **契约与面板桥支持**（字段只增）：`WorkspacePreview.seedCount` / `unmatched`、`WorkspaceDetail.scope`、`WorkspaceDetailTool.baseCandidate`；`ToolGatewayService` 可选方法 `agentIdOfSessionIndex` / `poolEntries` / `auditEvents` / `getConfig` / `updateConfig`；`ConfigEnvelope` / `ConfigUpdateResult`。
- **面板桥**（`dsh-tool-gateway-client` 1.4.0，宿主侧）：15 条逻辑路由（9 exact + 1 `/workspaces` prefix）；loopback/Host/同源/桌面标记头 `x-dsh-tg-desktop` 防护；ETag/304；`If-Match` 并发控制；令牌桶限流；请求体上限；超时；固定英文错误文案。
- **浏览器 React 面板**：六标签（总览 / 工作空间 / 工具池 / 当前会话 / 审计 / 配置）、侧栏入口、i18n（内置中英 + 宿主 locale 优先）、解释抽屉、Toast、工作空间三态矩阵与虚拟滚动键盘操作、草稿脏检查、409 冲突保留草稿、`beforeunload` 保护。
- **工程门禁**：`scripts/build-client.mjs`、`pack-check.mjs`、`check-dsh-compat.mjs`、`check-release.mjs`、`e2e-sandbox.mjs`、`verify-real.mjs`；`docs/check-docs.mjs` 文档校验。

### Changed

- 两个包的 `dsh-plugin.json` 对齐社区 0.15 清单结构：`manifestVersion: "0.15"`、`facets`、`requires`、`permissions[{name, scope, reason}]`、`contributes`、`compat.hosts`（仅下限）、`x-host-compat`（`open-ended`）。
- `engines.dsh` 维持 `>=0.2.3-alpha.2`（只设下限、无上界）；`peerDependencies` 中 `@deepseek-ai/dsh-tools: >=0.2.3-alpha.2`。
- 浏览器面板改为无 JSX 的 `React.createElement` 封装（`.ts`），由自包含 Vite IIFE 构建 + `ModuleLoader` 包装，React 由宿主注入。
- 宿主侧桥对服务采用结构化鸭子类型，不跨包 import `dsh-tool-gateway/contracts`，避免构建顺序耦合。
- 文档集由 v1.3 升至 v1.4：同步实现偏差（打分权重/拦截顺序、错误码、路由注册方式、桌面标记头、构建方式、清单结构）。

### Fixed

- 面板桥 PUT/DELETE 工作空间路由现在按写请求处理（同源校验、限流、请求体读取），修复此前被误判为只读导致写入 400 的问题。
- 修复 `adapter_degraded` 审计原因码与错误码定义的映射，清理无用的 `await`/悬空表达式与未使用导入。
- 修复搜索/关键词切分正则中的多余转义、在遍历 Map/Set 时避免不必要的数组拷贝。
- 工具可用性与工作空间预览的 `seedCount` 在服务端与客户端预览中保持一致。

### Security

- 面板桥仅监听 loopback 并校验 `Host`；写路由强制同源（`Sec-Fetch-Site` / `Origin`）或桌面标记头；缺失/跨站返回 403 `GW-E-606`。
- 统一安全响应头：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Cross-Origin-Resource-Policy: same-origin`。
- 错误响应不回显用户输入、路径或内部异常；未知异常统一 500 `GW-E-604`。
- 工作空间存储文件 0600、目录 0700，原子写与校验和校验；运行时数据文件不进入发布闭包。

### Breaking

- 无（v1.3 契约字段与 15 条逻辑路由语义完全保留，仅新增可选字段/方法）。

## [1.3.0] - 2026-12-20

- 规范文档集 v1.3（工作空间最小工具集、15 条 HTTP 路由、错误码 `GW-E-307~309 / 609~612`、`testMode` 等）；尚未包含本仓库的代码实现。
