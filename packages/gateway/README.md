# dsh-tool-gateway

DSH（DeepSeek Harness / Cordis）宿主插件：**工作空间最小工具集 + 渐进披露 + 动态筛选 + 缓存优先**的工具可见性网关。

- 仓库：<https://github.com/xuanyuanchumo/dsh-plugin-anicgate>　|　作者：[@xuanyuanchumo](https://github.com/xuanyuanchumo)　|　问题反馈：<https://github.com/xuanyuanchumo/dsh-plugin-anicgate/issues>
- 完整文档集：[docs/README.md](../../docs/README.md)

- 按会话工作空间（`workspaceRoot` 规范化路径）维护**最小工具集**：常驻集 `baseTools`（新会话 seed）→ 按需解锁（手动/自动）→ 预算（工具数/Token 数）。
- 三层状态合成：`eligible`（可选）/ `pinned`（工作空间常驻）/ `denied`（工作空间禁止）；`deny` 优先于 `pin`，范围（scope）外工具对工作空间不可见。
- 自动拉取：按调用次数/会话数窗口统计，产出建议（`suggest`）或在 `auto` 模式下自动提升。
- 缓存优先：工具定义指纹（sha256）驱动工具池视图缓存，命中时零重算；每步决策带解释链（`explain`）。
- 宿主适配层按能力探测降级：`restrict({deny})` 可见性裁剪 + `guard` 单调拒绝 + `tools/pre-execute` 兜底拦截，缺失能力逐级降级并审计 `adapter_degraded`。
- 可选注册 `gateway_status` 诊断工具（`statusToolEnabled`，默认关闭）。

## 安装

在 DSH profile 中安装（与面板桥 `dsh-tool-gateway-client` 一起使用体验最佳）：

```bash
dsh plugin --profile web add dsh-tool-gateway dsh-tool-gateway-client
```

`cordis.patch.yml` 组合层先挂 host 插件（`dsh-tool-gateway`），再挂 panel 桥（`dsh-tool-gateway-client`）。

## 配置摘要

| 分组     | 键                                                                                                                                  | 默认                                                                                            | 说明                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 基础     | `enabled` / `mode` / `failMode` / `unmanagedPolicy`                                                                                 | `true` / `scope-restrict` / `open` / `pass-through`                                             | 模式可选 `scope-restrict`、`dispatch-proxy`、`observe-only` |
| 常驻集   | `maxBaseTools` / `allowEmptyBase` / `baseTools`                                                                                     | `24` / `true` / `[]`                                                                            | 新会话 seed 上限与名单                                      |
| 预算     | `maxActiveTools` / `maxActiveTokens` / `maxUnlockPerStep` / `tokenWarnRatio`                                                        | `60` / `12000` / `3` / `0.8`                                                                    | 活跃集硬预算与警告比                                        |
| 筛选     | `filterEnabled` / `filterMode` / `autoUnlock` / `autoUnlockThreshold` / `unlockCooldownSteps`                                       | `true` / `rules+keywords` / `true` / `0.75` / `2`                                               | 关键词与规则筛选、冷却                                      |
| 宿主行为 | `guardEnabled` / `fallbackGuard` / `ptcPolicy` / `debounceMs` / `maxSessions` / `statusToolEnabled`                                 | `true` / `pre-execute` / `relax` / `200` / `64` / `false`                                       | PTC root 与全量拦截策略                                     |
| 审计指标 | `audit.*` / `metrics.*`                                                                                                             | 7 天 / 10000 条 · 缓冲 1000                                                                     | 审计留存与抖动告警                                          |
| 工作空间 | `workspace.enabled` / `matchMode` / `storeDir` / `maxWorkspaces` / `maxPinnedTools` / `maxDeniedTools` / `applyMode` / `autoPull.*` | `true` / `exact` / `<DSH_HOME>/tool-gateway` / `64` / `32` / `256` / `next-session` / `suggest` | 工作空间策略存储（`workspaces.json` 0600 原子写 + `.bak`）  |

## 服务契约

`ctx.provide('toolGateway', service)`，契约见 `dsh-tool-gateway/types`（`apiVersion` 与包主版本联动，当前 `1.4.0`）：

- 只读：`status`、`explain`、`listWorkspaces`、`getWorkspace`、`poolEntries`、`auditEvents`、`getConfig`、`agentIdOfSessionIndex`
- 动作：`unlock`、`deny`、`undeny`、`putWorkspace`、`deleteWorkspace`、`actWorkspaceSuggestion`、`updateConfig`（全部带 `If-Match` 修订号乐观锁）
- 工作空间预览：`pinnedCount / deniedCount / eligibleCount / seedCount / seedTokens / allTokens / savedRatio / conflicts / unmatched`

错误码区间：`GW-E-301~309`（不可见/禁止/工作空间策略）、`GW-E-401~404`（预算/冷却）、`GW-E-501~504`（策略/降级/会话）、`GW-E-601~612`（校验/冲突/限流/工作空间）。

## 兼容性

- `engines.dsh: >=0.2.3-alpha.2`（**只设下限、无上界**）；peer 使用预发布元组范围：`@deepseek-ai/cordis: >=4.0.0 || >=4.2.0-0`、`@deepseek-ai/dsh-tools: >=0.2.3-alpha.2 || >=0.3.0-0`、`@deepseek-ai/schemastery: >=3.18.5 || >=3.20.0-0`，并同时声明在 `devDependencies`。
- 包入口只导出 Loader 四件套（`name`/`inject`/`Config`/`apply`），无默认导出；公共类型契约通过标准子路径 `dsh-tool-gateway/types` 导出（`import type`）。
- `x-host-compat.policy = open-ended`；运行期由 `detectCapabilities` 探测可用能力并逐面降级。
- 已验证宿主：`0.3.0-rc.4`（本机沙箱/真机），另有类型核查记录见 `docs/网关端规范/10-破坏性变更与兼容策略.md`。

## 开发

```bash
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run pack:check
```
