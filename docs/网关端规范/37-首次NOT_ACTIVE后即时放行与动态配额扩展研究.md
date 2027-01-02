# 37 · 首次 NOT_ACTIVE 后即时放行与动态配额扩展研究

> 状态：v1.44 基线　|　读者：维护者、评审者、策略与前端开发者　|　前置阅读：[03-核心策略规范](./03-核心策略规范.md)、[04-契约与接口设计](./04-契约与接口设计.md)、[11-数学模型与算法分析](./11-数学模型与算法分析.md)、[12-数据结构与算法实现规范](./12-数据结构与算法实现规范.md)、[20-去硬预算与无死锁策略研究](./20-去硬预算与无死锁策略研究.md)、[25-预设官方工具集最小常驻集研究](./25-预设官方工具集最小常驻集研究.md)、[34-会话身份宿主工作空间v3同步与最小工具集求解研究](./34-会话身份宿主工作空间v3同步与最小工具集求解研究.md)、[35-会话级最小工具集自定义配置与持久化闭环研究](./35-会话级最小工具集自定义配置与持久化闭环研究.md)、[36-会话栏入口当前会话独立抽屉与会话面板分区研究](./36-会话栏入口当前会话独立抽屉与会话面板分区研究.md)　|　相关：[06-测试验收与质量规范](./06-测试验收与质量规范.md)、[15-安全威胁模型与隐私规范](./15-安全威胁模型与隐私规范.md)、[23-统一日志与错误观测体系研究](./23-统一日志与错误观测体系研究.md)

## 1. 版本目标

v1.41 聚焦真实用户反馈的两条主线，同时补齐其暴露的边界缺口：

1. **首次隐藏调用 `NOT_ACTIVE` 可接受，但后续必须放行**：高频工具（如 `pwsh`、`timeline_pull`、`timeline_read`、`gitkb_check`）首次以隐藏调用触发反馈后，满足自动解锁条件的工具在当次守卫内即时写入激活态并同步宿主 restrict，同一步并行/重试调用与后续步骤直接放行，不再等到下一次 `agent/pre-step`，也不因旧快照/目录切换反复 `NOT_ACTIVE`。
2. **动态配额上限自动扩展**：将 `baseTools`、动态晋升集、调用计数表与隐藏调用反馈队列统一到「配置值作软下限、按需求/池规模自动扩容、安全护栏 4096」模型，修复默认 `maxBaseTools=24` 截断用户显式基础工具、固定 16/128/64 限制阻塞大工具池宿主的问题。
3. **会话最小工具集可见域闭环**：未运行会话也投影宿主根作用域插件工具到会话可见域（`inSessionUniverse`），使 `timeline_pull`/`timeline_read`/`gitkb_check` 等根级工具可出现在会话详情并可由会话自定义 `added` 添加，同时保持工作空间 `scope/denied` 硬上界、内部入口不可移除、默认继承会话 Agent 预设官方工具集不变。
4. 延续 v1.24～v1.40 的约束：不设宿主版本上界、开放准入不设工具预算闸门、单文件实现 ≤500 行并按领域边界拆分、统一审计/指标/日志与错误信封、分支管理与沙箱 + 真机双验证。

## 2. 真实 profile 证据与根因

对真实 DSH 0.3.0-rc.5 桌面 profile 的只读审计（`tool-gateway/gateway-state.json`、`workspace-usage.json`、profile 依赖与宿主 app.asar 官方预设）：

- 状态文件登记 30 个会话，多数 `baseSet` 为 33 项；审计事件存在大量 `hidden_call_blocked`（`NOT_ACTIVE`），典型形态是同一秒内同一工具连续 4 次被拦（如 `gitkb_check`），以及并行/重试调用成批被拦。
- 部分会话残留非空 `feedbackQueue`（例如同时滞留 `gitkb_search`、`timeline_pull`、`gitkb_check` 且 `feedbackActivated=[]`），说明会话在上一步隐藏调用入队后、下一次 pre-step 激活前已 dispose/重启，旧快照恢复后这些候选仍会再次被拦。
- 根作用域第三方/官方插件工具（`@deepseek-ai/dsh-timeline` 的 `timeline_*`、`dsh-plugin-git-dev-kb` 的 `gitkb_*`）不属于内置预设官方工具集，不在 v1.29 `derivePresetToolset` 常驻集中；`pwsh` 属于 standard/minimal/cordis 等预设官方工具集，但在用户自定义会话/配置错误时仍可能因旧配额与旧快照被重复阻断。

根因归纳：

| 编号 | 根因                                                                                                                                | 后果                                                                      |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| R1   | 旧反馈流程只在 `tools/pre-execute` 守卫内入队 `feedbackQueue`，真正激活要等下一次 `agent/pre-step` 的 `decideStep [3.5]`            | 同一步并行调用、宿主重试、同秒多次调用在 pre-step 前全部再次 `NOT_ACTIVE` |
| R2   | 隐藏调用入队后若会话 dispose/重启，持久化快照保留非空 `feedbackQueue`；恢复后 `alreadyQueued` 只改变文案、不直接激活                | 重启后的首次调用仍然 `NOT_ACTIVE`，候选长期滞留                           |
| R3   | `decideStep [2.2]` 目录切换只保留 `pinned ∪ baseSet`，丢弃 `activeSet`（含 `feedbackActivated`）                                    | 切换 cwd/workspace 后已反馈放行的工具再次 `NOT_ACTIVE`                    |
| R4   | `hidden-verdict` 的 `enqueueable` 未排除显式 `deactivated`                                                                          | 显式停用的工具仍进入反馈队列，造成队列污染与语义冲突                      |
| R5   | `resolveBase` 直接用固定 `cfg.maxBaseTools` 截断显式 `baseTools`；晋升/计数/反馈队列使用 16/128/64 固定上限                         | 用户显式加入 `baseTools` 的高频工具被默认 24 截断；310+ 工具宿主容量不足  |
| R6   | 未运行会话在 `solveForContext` 中 `universe=null`，只列预设工具，根作用域插件工具不在 `detail.tools`；前端禁用所有 `!inPreset` 工具 | 用户无法在会话自定义中增量添加 `timeline_*`/`gitkb_*` 等根工具            |

## 3. 反馈即时放行状态机与无复发放行

### 3.1 状态与事件

- `feedbackQueue`：隐藏调用首次触发、等待自动解锁的候选队列（有序去重，动态容量见 §4）。
- `feedbackActivated`：经反馈路径激活的工具集合，与 `manualActivated` 互斥，受工作空间与预设/会话可见域、显式禁用/停用约束。
- 审计 `hidden_call_blocked`（首次）与 `feedback_unlock { actor: 'policy', detail: { mode: 'immediate' } }`（即时放行，旧路径可保留 step 标记）；指标新增 `feedback_immediate_unlock_total`。
- 隐藏调用判定 `hiddenCallVerdict`：`enqueue`/`alreadyQueued` 且 `enqueueable===true` 时判定 `canRelease=true`。首调仍先入队/记审计/指标并返回 `NOT_ACTIVE`（保持用户接受的首调语义与可观测性），随后在同一守卫内调用 `promoteFeedbackToolNow` 尝试即时激活；成功则记录工具需求并返回“已记录为解锁候选并立即放行，后续调用将成功”的提示文案；不满足即时解锁条件时保持原队列/原因文案。

### 3.2 即时解锁前置条件（纯函数域 `src/gateway/feedback-promote.ts`）

`canPromoteFeedbackNow` 必须全部满足：

1. 网关 `enabled`、处于开放准入且 `autoUnlockEnabled` 开启；
2. 工具未在会话 `activeSet` 中，未显式 `deactivated`/`denied`/`suspended`；
3. 工具已注册且池内满足可用性（`availability===null` 或 `available`）；
4. 在会话可见域内（`inUniverse`）；未纳管工具不得绕过 `isGovernedUnmanaged`；`manual-only` 或托管 `hints.autoUnlock===false` 不自动解锁；
5. 工作空间自定义视图下：视图未 `denied` 该工具；受 `allowed` 约束时必须在 `allowed` 中；
6. 内部工具、PTC 直通会话、legacy-cap 旧路径不因本路径改变原语义。

`markFeedbackActivated` 原子更新状态：`activeSet.add`、`manualActivated.delete`、`feedbackActivated.add`；同时从 `feedbackQueue` 移除并清理 `suspended`。即时激活成功后若存在 `agentRef`，调用 `applyVisibility` 通过 v1.42 微任务合并刷新宿主 restrict（同一 tick 同会话合并一次）并写回 `appliedNames`/`appliedFingerprint`；刷新失败不回滚内存激活态，由下一步重算/对账收口；始终写审计、指标并持久化会话条目（`persistSessionEntry`）。

### 3.3 跨步、跨目录与持久化恢复

- `decideStep [2.2]` 检测工作空间切换时，seed 保留 `pinned ∪ baseSet ∪ feedbackActivated`（过滤 `deactivated`），随后 `[3]` 对账分支（denied/override/workspace denied/未注册/不可用/未纳管/工作空间与预设重算）同步删除 `feedbackActivated` 中失效项；因此已放行的反馈工具在目录切换后只要仍在新工作空间 `allowed` 与可用域内就不会再次 `NOT_ACTIVE`。
- 从持久化快照恢复时，若发现旧版遗留 `feedbackQueue`，`hiddenCallVerdict` 仍返回 `NOT_ACTIVE` 首调语义，但同守卫内按同一 `canPromoteFeedbackNow` 校验即时放行，避免重启/重试反复阻断；不满足条件（如工具已显式 `deactivate`）则移出候选、文案明确“未加入自动解锁候选”。
- 显式 `deny` 时同步从 `feedbackActivated` 删除，保证手工禁用立即生效；手工 `unlock` 仍走 `manualActivated` 并清理 `feedbackActivated`。

## 4. 动态配额模型

统一公式（`src/shared/limits.ts`）：

限制生效值由配置值与实际需求/池规模共同决定。计算公式为：E(configured, demand) = min(HARD, max(configured, demand))，其中 HARD = 4096。

| 配额                | 函数                                                                                                                   | 下限/需求                                                     | 语义                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| baseTools           | `effectiveBaseToolsLimit(configured, explicitCount)`                                                                   | `configured<=0` 返回 0；否则 `max(configured, explicitCount)` | 0 保留“关闭非内部基础注入”旧语义；正数配置为软下限，显式 `baseTools` 永不被默认 24 截断（配置校验仍限 100 项）；内部入口不占配额 |
| 动态晋升集          | `effectiveSessionPromotedLimit(poolSize)`                                                                              | `max(16, poolSize)`                                           | 随工具池规模自动扩容，避免 310+ 工具宿主晋升截断                                                                                 |
| 会话调用计数        | `effectiveSessionCallCountLimit(poolSize)`                                                                             | `max(128, poolSize)`                                          | 同上，仅 legacy-cap 晋升使用；open 准入保持 early-return                                                                         |
| 反馈队列            | `effectiveFeedbackQueueLimit(poolSize)`                                                                                | `max(64, poolSize)`                                           | 随池规模扩容；4096 最终护栏                                                                                                      |
| 已有 v1.25 动态容量 | `effectivePinnedLimit/effectiveDeniedLimit/effectiveScopeToolsLimit/effectiveSessionDeniedLimit/effectivePoolCapacity` | 配置作软下限 + 池规模                                         | 保持既有语义，与 v1.41 统一为同一配额模型                                                                                        |

- `maxActiveTools`、`maxActiveTokens`、`maxUnlockPerStep` 在 open 准入下不参与预算，仅 legacy-cap 保留旧上限语义；会话覆盖 512/1024、profile suggestions 128 仍作为持久化安全护栏。
- 所有上限均按 `Math.floor` 归一化并经 `EFFECTIVE_TOOL_QUOTA_HARD=4096` 封顶，防止异常配置或超大宿主造成内存/持久化膨胀。

## 5. 会话可见域投影闭环

- `SessionToolItem` 新增 `inSessionUniverse: boolean`。`toolset-solver` 将 `input.universe` 与（已知预设时）`presetSet` 的根工具并入待展示列表，再经工具池、排序与 `SESSION_TOOL_DETAIL_MAX=2048` 截断；`inSessionUniverse` 为 internal 或位于 universe 内（无 universe 但预设已知时按预设集）。
- 未运行会话（`solveForContext` 中 `entry=null` 且预设已知）使用合成会话调用 `deriveSessionUniverse` 得到 `预设官方 ∪ hostRootTools ∪ internal` 可见域；PTC 预设仍返回 null（直通语义不变）。
- 前端 `session-toolsets.ts` 的 `toolDisabled` 由 `!row.inPreset` 调整为 `!row.available || !row.inSessionUniverse`：允许在工作空间硬上界内添加预设外、但位于会话 universe 的根级插件工具；`inPreset` 仅作展示徽标。
- 写入路径由 `session-override` 规范化与校验结构不变量（`added ∩ removed = ∅`、`inherit` 空 delta、总项数与工具名合法性），`toolset-solver` 与 `session-override` 计算有效最小集：冲突/越界 `added` 会作为冲突项展示并被求解阶段排除（`added` 仅在非内部、预设可见域/会话 universe 内、可用、非工作空间 denied 且位于 allowed 时生效）；工作空间 `scope/denied` 恒为硬上界；内部入口不可移除。v1.43 进一步规定 `removed` 仅移出最小常驻基础集，不阻断按需动态解锁/手工解锁，显式 `deny` 仍为硬拒绝。

## 6. 文件落点与拆分

| 模块                                                                                                         | 说明                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/shared/limits.ts`                                                                                       | v1.41 动态配额统一模型与 `EFFECTIVE_TOOL_QUOTA_HARD`                                                                                             |
| `src/policy/base.ts`                                                                                         | 显式 `baseTools` 与兜底循环使用 `effectiveBaseToolsLimit`                                                                                        |
| `src/gateway/hidden-verdict.ts`                                                                              | 排除 `deactivated`、队列动态上限                                                                                                                 |
| `src/gateway/feedback-promote.ts`                                                                            | 新纯函数域：即时解锁条件判定与状态标记                                                                                                           |
| `src/gateway/policy-views.ts`                                                                                | 新纯函数域：手工/即时同步后的占位决策构造                                                                                                        |
| `src/gateway/core-visible.ts`                                                                                | 首次 `NOT_ACTIVE` 后触发即时放行、共享需求记录与动态计数上限                                                                                     |
| `src/gateway/core-policy.ts`                                                                                 | `promoteFeedbackToolNow`、deny 清理 `feedbackActivated`、手工同步复用占位决策                                                                    |
| `src/policy/decide.ts`                                                                                       | 工作空间切换保留 `feedbackActivated`、各对账分支清理                                                                                             |
| `src/session/toolset-solver.ts`、`src/gateway/core-session.ts`                                               | 会话可见域投影、`inSessionUniverse`                                                                                                              |
| `src/contracts/session.ts`、`src/client/types-session.ts`、`src/client/pages/workspaces/session-toolsets.ts` | DTO 与编辑器禁用条件闭环                                                                                                                         |
| `test/v141.test.ts`                                                                                          | 7 条测试：动态配额、基础配额扩展、首调后同批/下一步放行、旧队列首调释放、显式 deactivated 排除、目录切换保留、未运行会话根工具可见域与自定义添加 |

拆分遵循单文件 ≤500 行与领域边界：即时解锁判定抽为纯函数文件，手工同步决策构造抽为纯函数文件，避免 `core-policy.ts`/`core-visible.ts` 继续膨胀。

## 7. 验证与发布

- 测试夹具 `test/helpers/v124-fixture.ts`、`v129-fixture.ts` 的 `restrict` 对齐宿主官方交集语义（`baseVisible` + 多帧 `restrictions`，disposer 移除对应帧，`setVisible` 模拟宿主 own/include 强制广告），生产 `applyVisibility` 保持先 `applyRestriction` 成功再 dispose 旧适配器的顺序。
- 验证结果（2026-12-28）：`pnpm run check` 0 warning / 0 error；`compat:check`、`selfcheck`（v1.41.0）、`typecheck` 通过；`test:coverage` 52 测试文件 384 用例全部通过；`build` + `pack:check`（`client.js` 204.1 KB ≤ 320 KB，host bundle 509.94 KB）；`docs:check` 46 篇 0 warning；`release:check` 116 closure files 并更新 `SHA256SUMS`。
- 沙箱：`pnpm run e2e:sandbox` 39/39 通过（真实 DSH 0.3.0-rc.5 CLI，隔离 DSH_HOME 与 profile，策略 progressive/open、配置持久化与热重载、安全头/错误信封 39 项）。
- 真机：`pnpm run verify:real` 37/37 通过（`gateway version/apiVersion = 1.41.0`，真实宿主能力探测 restrict/guard/preExecute/toolsChange/preStep/getAll/webServer/agentPresets/workspaceRegistry 全通过、无加载错误、隔离 DSH_HOME 不触碰用户数据）。
- 发布：`feature/v1.41-feedback-quota` → 合并 `main` → tag `v1.41.0` → 推送。

## 8. 已知边界

- 首次隐藏调用仍返回 `NOT_ACTIVE`（用户明确接受），这是自动解锁反馈的可观测入口；高频工具（如 `pwsh` 与预设官方工具集）优先由 v1.29 最小常驻集直接加载，不依赖反馈路径。
- 不满足自动解锁条件的工具（manual-only、托管 `autoUnlock=false`、被 denied/deactivated/suspended、不可用、不在会话可见域、自定义视图不允许）即使进入 `feedbackQueue` 也不会被即时放行，需要用户手工激活或修复限制后由下一步重算。
- 即时激活时若宿主 restrict 同步短暂失败，以内存激活态和持久化为准，下一步 pre-step 的重算与 E-03 校验兜底恢复；不通过重试 restrict 放大事件循环负载。
- 未运行会话的可见域基于预设映射与宿主根工具动态目录；若宿主尚未加载 preset 映射，退化为预设快照/池内工具集合，不把未知工具标为可添加。

## 9. 变更记录

| 版本    | 日期       | 说明                                                                                                                                                                                                                                                                                                 |
| ------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1.44   | 2027-01-02 | 收口 v1.44 闭环对账与前端工作流体验：修复 removed×动态/手工解锁对账短路与 manualActivated 清理、求解器未纳管 deny 口径（SESSION_ADD_UNMANAGED/UNMANAGED_DENIED）、PUT 保存即收紧宿主 restrict，新增总览 5 步闭环工作流与当前会话内嵌最小工具集编辑器及多项前端缺陷/样式修复（文档 40）；文档集 49 篇 |
| v1.43.1 | 2026-01-01 | 复核真实 DSH 0.4.0-rc.2 官方契约与能力探测，确认 v1.42/v1.43 修复无需代码变更，隔离 DSH_HOME 真机 37/37 通过；文档集 48 篇同步版本                                                                                                                                                                   |
| v1.43   | 2026-01-01 | 收口会话最小工具集与动态放行闭环、PUT 清理陈旧激活与队列、deny 清理手工激活、持久化交集校验、客户端编辑会话域隔离、标题栏最近主会话来源修正与热路径零宿主回读优化（文档 39）；文档集 48 篇                                                                                                           |
| v1.42   | 2026-12-29 | 同步 v1.42 多会话并发安全：全局单监听按 Agent 路由、跨会话隔离与微任务 restrict 防重入、回调异常隔离与生命周期释放（文档 38）；文档集 47 篇                                                                                                                                                          |
| v1.41   | 2026-12-28 | 首次 `NOT_ACTIVE` 后同守卫即时放行并同步 restrict/持久化；旧反馈队列首调释放、目录切换保留 `feedbackActivated`、显式 `deactivated` 排除；baseTools/promoted/callCounts/feedbackQueue 统一动态配额模型（4096 护栏）；未运行会话投影根工具可见域并允许会话自定义添加；新增 7 条测试与文档 37 号        |
