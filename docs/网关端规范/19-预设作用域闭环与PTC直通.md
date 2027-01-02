# 19 · 预设作用域闭环与 PTC 直通

> 状态：v1.44 基线　|　读者：网关核心开发者、宿主适配维护者、评审者　|　校验：`node docs/check-docs.mjs`
>
> 仓库：<https://github.com/xuanyuanchumo/dsh-plugin-anicgate>　|　作者：[@xuanyuanchumo](https://github.com/xuanyuanchumo)　|　许可：MIT

## 1. 本轮审计发现

v1.22 引入预设感知工作集、频率晋升与动态预算后，全链路复核发现五处未闭环问题：

| 编号 | 问题                                                                                                                                                     | 影响                                                                                                                       | 修复                                                                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-1  | `decideStep` 仅在 `resolveBase` 使用 `presetUniverse`；活跃集对账、feedbackQueue 解锁尝试、关键词候选打分未使用该约束                                    | 预设作用域外工具可被关键词自动解锁，或在工作集收窄后保留在 `activeSet` 并走 guard 快速放行                                 | seed、active 对账（`preset_reconcile`）、反馈队列（`PRESET_SCOPE_BLOCKED`）、`scoreCandidates` 候选过滤与自动解锁全部复用 `inUniverse`                                      |
| G-2  | PTC 投影判定使用 `U(s)\I`，包含根作用域 `team_task_*`；且判定为投影后只返回 `universe=null`，`resolveBase` 仍按全局自动基础集裁剪，`run_code` 反而被隐藏 | 真实 DSH `ptc` 会话的 `run_code` 无法被模型看到，程序内绑定工具也可能被 guard 拦截                                         | 投影判定只看“预设专属工具”（排除内部入口、根作用域、宿主豁免），并优先使用 `hostPresetTools` 映射；投影会话进入直通模式（不施加 restrict/guard）                            |
| G-3  | `onAgentPresetSelected` 首步前切换预设时清空 base/active/快照，但未清空 `promotedTools`、`callCounts` 与有效预算                                         | 旧预设下的调用频率与晋升结果跨预设残留                                                                                     | 切换时同时清空晋升集、计数表、有效预算、PTC 直通标记与 overBudget                                                                                                           |
| G-4  | `resolveAgentPresets` 要求 `list` 与 `acquireScope` 同时存在；`agentPresets` 服务仅在 `apply` 时解析一次；`acquireScope` 键只接受对象                    | 仅提供 `composedPreset`/`presetForSession` 的宿主无法解析预设；晚就绪/热替换的服务要等下个插件重载；Symbol ScopeKey 被丢弃 | 能力发现改为 `(list ∧ acquireScope) ∨ composedPreset ∨ presetForSession`；解析/采集每次动态重探测并监听 `agentPresets` 注入；ScopeKey 接受任意非空键；预设 id 校验与上限 64 |
| G-5  | 总览页预算仪表仍使用静态 `maxActiveTools/maxActiveTokens`，未展示动态有效预算、晋升数与 PTC 直通                                                         | 界面口径与后端状态不一致，用户无法理解动态预算实际生效值                                                                   | 总览预算优先使用 `session.budgetTools/budgetTokens`，展示动态/固定徽标、有效上限与静态硬上限、动态常驻数、PTC 直通说明与功能开关徽标                                        |

## 2. 修复后的预设作用域语义

### 2.1 作用域算子

设 \(I\) 为网关内部入口，\(R\) 为根作用域工具，\(E\) 为宿主豁免工具，\(S_{\text{pre}}\) 为首次 restrict 前可见快照，\(S_{\text{preset}}(p)\) 为宿主预设映射：

\[
U(s) = S_{\text{pre}} \cup S_{\text{preset}}(p) \cup R \cup E \cup I
\]

当 \(S_{\text{pre}}\) 不可用但宿主已采集 \(S_{\text{preset}}(p)\) 时，仍以映射为锚点构造 \(U(s)\)，不再退化为全局池；两者皆无时才返回 null 保守不过滤。

### 2.2 全链路约束

- **Seed 与活跃集**：`decideStep` 在 seed 合并前过滤 `!inUniverse(n)`；活跃集对账阶段把作用域外工具移除并记录 `preset_reconcile`，不进入下一步候选。
- **反馈队列**：`feedbackQueue` 中作用域外工具直接返回 `PRESET_SCOPE_BLOCKED` 终态，不保留到下一步，不写入候选队列。
- **候选打分与自动解锁**：`scoreCandidates` 新增可选 `presetUniverse`，作用域外工具不产生候选、不产生 blocked 噪音、不进入 `manualOnly`，因此不会被消息关键词自动解锁。
- **发现与激活**：search/list/status/activate 与 guard 继续使用 `isInSessionUniverse`；激活预算使用有效动态预算；作用域外激活返回 `PRESET_SCOPE_BLOCKED`。
- **内部入口**：`gateway_tools`/`gateway_status` 始终在作用域内（`inUniverse` 对 `pool.internalNames` 放行），不占 `maxBaseTools` 配额。
- **状态投影**：`status.session` 保留 `presetId/presetToolCount/promotedTools/budgetTools/budgetTokens/budgetDynamic`，新增 `ptcBypass`；总览与会话页按有效预算与直通态渲染。

## 3. PTC 投影直通模式

### 3.1 判定规则

`isPtcProjection(entry)` 只在预设专属工具非空且全部为 `run_code` 时返回真：

\[
C(p) = (S_{\text{preset}}(p) \text{ 或 } S_{\text{pre}}) \setminus (I \cup R \cup E), \quad C(p) \neq \varnothing \land \forall x \in C(p), x = \texttt{run\_code}
\]

- 优先使用 `hostPresetTools[presetId]`；映射为空时回退首次 pre-restrict 快照。
- 根作用域 `team_task_*`、内部入口 `gateway_tools/gateway_status` 与宿主豁免工具不参与判定，解决真实宿主因根工具存在而误判的问题。
- 关闭 `presetAwareEnabled` 时，已进入直通的会话保持直通，避免热切配置误裁剪 `run_code`；新会话按旧行为回到全局池。重新启用后按当前映射重新判定。

### 3.2 直通行为

- **不施加 restrict**：`primeSessionRestriction`、`runPreStep`、`applyVisibility` 均跳过裁剪；若进入直通前已施加 restrict，则 `disposeAdapter` 撤销。
- **只读观测**：每步仍更新 `activeSet` 为宿主真实可见工具（`run_code` + 根工具 + 已注册内部入口），`baseSet=[]`、`budgetTools=0`、`budgetTokens=0`、`budgetDynamic=false`、`overBudget=false`、`promotedTools` 清空、`feedbackQueue` 清空；写 `preset_ptc_bypass_total`（进入一次）与 `ptc_bypass_steps_total`（每步）指标及 `preset_ptc_bypass` 审计。
- **Guard 直通但保留显式禁令**：`hiddenCallVerdict` 对直通会话放行程序内绑定的工具，但仍尊重 `state.denied`（`USER_DENIED`）、工作空间 `denied`（`WORKSPACE_DENIED`）与 custom `allowed`（`WORKSPACE_SCOPE_BLOCKED`），拦截同样写审计与指标。
- **发现收敛**：`isDiscoverableInSession` 对直通会话只允许当前 `activeSet` 中的工具，避免 `gateway_tools search/list` 暴露程序绑定池；`gateway_tools activate` 返回 `PTC_BYPASS` 错误，不修改状态。
- **切换退出**：首步前 `onAgentPresetSelected` 切换到非 PTC 预设时撤销直通、重捕获作用域并按普通会话预置 restrict；首步后宿主锁定预设，事件不再改变工作集。

## 4. 宿主兼容与生命周期增量

- `AgentPresetsFace.acquireScope` 键类型放宽为 `unknown`，`collectHostToolDefs` 接受对象、Symbol 等任意非空 ScopeKey，并校验预设 id（安全字符集、≤64 字符）与采集上限 64。
- `resolveAgentPresets` 接受三种可用形态：`list+acquireScope`（可采集 + 解析）、仅 `composedPreset`/`presetForSession`（只解析 id）、两者皆无（返回 null）。
- `apply` 内改为动态 `getAgentPresets()`，每次解析与采集重新探测；通过 `host.inject(['agentPresets'], ...)` 在服务晚就绪时触发 `scheduleCollect(0)`，热重载/替换后无需重启宿主。
- 全部新增宿主调用仍为可选、只读、try/catch fail-soft；`engines.dsh` 维持 `>=0.2.3-alpha.2`，不设置版本上界。

## 5. 配置、契约与界面增量

- **契约**：`ReasonType` 新增 `preset_reconcile`；`GatewayStatus['session']` 与客户端 `SessionView` 新增 `ptcBypass?: boolean`；`API_VERSION`/`VERSION`/`EXPECTED_VERSION` 升至 `1.23.0`。
- **总览页**：预算仪表使用有效动态预算；新增“动态预算/固定预算”徽标、有效上限与静态硬上限说明、动态常驻数徽标、PTC 直通说明；能力卡片新增“预设感知/频率晋升/动态预算”开关徽标。
- **会话页**：预设徽标改为“预设 {preset} · 作用域 {count} 工具”，PTC 直通会话显示“预设 {preset} · PTC 直通”与直通徽标，隐藏预算徽标；动态常驻卡片显示直通说明。
- **配置页**：在 `presetAwareEnabled`、`promoteAfterCalls`、`dynamicBudgetReserveRatio` 下方新增内联说明，中英文 i18n 同步。
- **阻塞码/原因码**：`preset_reconcile`、`PTC_BYPASS` 与 `PRESET_SCOPE_BLOCKED` 在客户端原因标签中可本地化展示。

## 6. 测试与验收

新增 `test/v123.test.ts` 6 条：

1. `decideStep` 在作用域约束下移除活跃集外工具（`preset_reconcile`）、阻断反馈队列（`PRESET_SCOPE_BLOCKED`）、不产生作用域外候选且不自动解锁。
2. PTC 投影在存在根工具与宿主映射时进入直通：不施加 restrict、`run_code` 可见、guard 放行程序绑定工具、`activate` 返回 `PTC_BYPASS`、发现仅限可见工具、指标计数正确。
3. 首步前从 PTC 切换到普通预设撤销直通并重新预置 restrict。
4. 首步前预设确认清空晋升集、计数与作用域外工具。
5. 仅提供 `composedPreset` 的 `agentPresets` 形态可解析预设 id。
6. 采集器接受 Symbol ScopeKey、校验非法 id、释放 lease 并记录映射。

回归范围：20 个测试文件 239 条全部通过；覆盖率 Stmts 90.41% / Branch 83.76% / Funcs 92.97% / Lines 94.38%；`pnpm run gate` 全绿（135 文件格式、88 文件 lint 0 warning、compat/selfcheck 22 项、双 tsconfig typecheck、build、pack:check 6 组、docs:check 28 篇 0 warning、release:check 52 闭包文件）；先沙箱 `pnpm run e2e:sandbox` **35/35**，后真机 `pnpm run verify:real` **34/34**（DSH 0.3.0-rc.4、`1.23.0/1.23.0`、`degraded=false`、`baseTokens=1119`、`saved=11342`、工具池 38、`/pool/plugins total=244 installed=1`）。真实宿主预设冒烟：`standard` 35→8 工具（`cl100k` 7926→1820，-77.04%；请求总 token 31071→13899，-55.27%，21/21）；`minimal` 5→3（`cl100k` 1273→1174，-7.78%，21/21）；`ptc` 两臂均只暴露 `run_code`（1/1 工具、`cl100k` 889/889、稳态指纹一致、无 `gateway_tools`/合成工具注入，17/17）。`client.js` 310.9 KB（≤320 KB），`lib/index.js` 375.75 KB（gzip 103.22 KB）。

## 7. 风险与边界

- PTC 直通意味着网关不在 PTC 会话中做渐进披露裁剪；这是为保留宿主程序入口与原生工具绑定的必要取舍，已通过 `ptcBypass` 状态、指标与面板徽标保持可观测，并继续执行用户/工作空间显式禁止。
- 预设映射可能因宿主插件异步加载而短暂为空：`sessionUniverseFor` 在映射为空时回退快照；若两者皆无则返回 null 保守不过滤，避免误隐藏。
- `presetScopeNames` 为单调快照集合，用于抵御 restrict 后回读缩小；预设映射热更新通过 `setHostPresetTools` 合并并触发 `needBaseResolve`，新工具下一步即可进入基础集或发现范围。
- 首步后宿主已锁定预设，网关刻意忽略后续预设切换事件，防止会话中途扩大可见工具集。

## v1.24 兼容说明

v1.24 开放准入（`admissionPolicy='open'`）下，预设作用域 `U(s)` 与 PTC 直通语义保持不变：作用域外工具仍返回 `PRESET_SCOPE_BLOCKED`，PTC 会话继续不裁剪并保留用户/工作空间显式禁止；`activate` 预算阻断仅在 `legacy-cap` 保留。官方只读核心只从预设作用域与宿主目录官方来源的交集中选取。

## 8. 变更记录

| 版本    | 日期       | 说明                                                                                                                                                                                                                                                                                                 |
| ------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1.44   | 2027-01-02 | 收口 v1.44 闭环对账与前端工作流体验：修复 removed×动态/手工解锁对账短路与 manualActivated 清理、求解器未纳管 deny 口径（SESSION_ADD_UNMANAGED/UNMANAGED_DENIED）、PUT 保存即收紧宿主 restrict，新增总览 5 步闭环工作流与当前会话内嵌最小工具集编辑器及多项前端缺陷/样式修复（文档 40）；文档集 49 篇 |
| v1.43.1 | 2026-01-01 | 复核真实 DSH 0.4.0-rc.2 官方契约与能力探测，确认 v1.42/v1.43 修复无需代码变更，隔离 DSH_HOME 真机 37/37 通过；文档集 48 篇同步版本                                                                                                                                                                   |
| v1.43   | 2026-01-01 | 收口会话最小工具集与动态放行闭环、PUT 清理陈旧激活与队列、deny 清理手工激活、持久化交集校验、客户端编辑会话域隔离、标题栏最近主会话来源修正与热路径零宿主回读优化（文档 39）；文档集 48 篇                                                                                                           |
| v1.42   | 2026-12-29 | 同步 v1.42 多会话并发安全：全局单监听按 Agent 路由、跨会话隔离与微任务 restrict 防重入、回调异常隔离与生命周期释放（文档 38）；文档集 47 篇                                                                                                                                                          |
| v1.41   | 2026-12-28 | 同步 v1.41 首次 `NOT_ACTIVE` 后即时放行、动态配额上限扩展与会话可见域闭环（文档 37）；文档集 46 篇                                                                                                                                                                                                   |
| v1.40   | 2026-12-27 | 同步 v1.40 会话栏入口、当前会话独立抽屉、会话面板分区与主面板会话定位；文档集 45 篇                                                                                                                                                                                                                  |
| v1.39   | 2026-12-27 | 同步 v1.39 会话级最小工具集配置、PUT 路由与工作空间会话编辑器；文档集 44 篇                                                                                                                                                                                                                          |
| v1.38   | 2026-12-27 | 同步 v1.38 会话身份、宿主工作空间 v3 同步、成员投影与最小工具集求解器基线（文档 34）：新增不透明 sessionRef、会话只读路由与 9 条测试，全量 49 测试文件 365 用例                                                                                                                                      |
| v1.37   | 2026-12-25 | 同步 v1.37 第七批测试/脚本/评估探针大文件治理与宿主夹具复用基线（文档 33）：全仓代码文件 ≤ 500 行，测试 48 文件 356 用例，新增 12 条护栏与事件桥测试                                                                                                                                                 |
| v1.36   | 2026-12-25 | 同步 v1.36 第六批核心/工作空间/工具池/入口大文件分层拆分基线（文档 32）：src 全量 TS/TSX ≤ 500 行，新增 6 条护栏测试                                                                                                                                                                                 |
| v1.35   | 2026-12-25 | 同步 v1.35 第五批工具池页面职责拆分基线（文档 31）：Pool 页面拆为 pool/model、pool/parts、pool/toolbar，Pool.ts 854→474，公开导出与行为不变                                                                                                                                                          |
| v1.34   | 2026-12-24 | 同步 v1.34 第四批面板页面职责拆分基线（文档 30）：Audit 模型/过滤条、Config 表单、Overview 视图/预算卡片，公开导出与页面行为不变                                                                                                                                                                     |
| v1.33   | 2026-12-24 | 同步 v1.33 第三批常见标准行数治理基线（文档 29）：route-table 三域、derive-data 词表、config types/validate、usage-model、host owner-types/owner-collect，公开导出与运行时行为不变                                                                                                                   |
| v1.32   | 2026-12-24 | 同步 v1.32 常见标准行数治理基线（文档 28）：workspace/patch、panel-css/icons、state-codec、plugin-catalog-normalize、contracts 6 领域 barrel、route-table 拆分，公开导出与运行时行为不变                                                                                                             |
| v1.31   | 2026-12-24 | 同步 v1.31 第二批单文件拆分基线（文档 27）：config/defaults、pool/tool-def、i18n messages.zh/en、visible-set、matrix-row、config/model、owner-evidence 抽离，公开导出与运行时行为不变                                                                                                                |
| v1.30   | 2026-12-24 | 同步 v1.30 网关核心模块化与文件行数治理基线（文档 26）；7 个网关纯函数域与 3 个面板模块拆分，公开契约与运行时行为不变                                                                                                                                                                                |
| v1.29   | 2026-12-24 | 同步 v1.29 预设官方工具集最小常驻集基线（文档 25）                                                                                                                                                                                                                                                   |
| v1.28   | 2026-12-24 | 同步 v1.28 持久化热启停与诊断面板闭环基线                                                                                                                                                                                                                                                            |
| v1.27   | 2026-12-24 | 同步 v1.27 统一日志与错误观测体系                                                                                                                                                                                                                                                                    |
| v1.26   | 2026-12-23 | 同步 v1.26 关闭预算、持久化性能与安全加固基线                                                                                                                                                                                                                                                        |
| v1.25   | 2026-12-23 | 同步 v1.25 动态容量、持久化缓存与状态恢复基线                                                                                                                                                                                                                                                        |
| v1.24   | 2026-12-23 | 同步 v1.24 基线；预设作用域与 PTC 直通语义保持兼容                                                                                                                                                                                                                                                   |
| v1.23   | 2026-12-23 | 预设作用域全链路闭环与 PTC 投影直通                                                                                                                                                                                                                                                                  |

| 版本  | 日期       | 说明                                                                                                                        |
| ----- | ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| v1.23 | 2026-12-23 | 新增：预设作用域全链路闭环、PTC 投影直通、预设切换状态清理、宿主服务动态探测与 Symbol ScopeKey 兼容、总览/会话/配置界面增量 |
