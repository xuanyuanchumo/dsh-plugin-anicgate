# Changelog

本文件记录 `dsh-plugin-anicgate` 的发布变更（v1.6 及更早历史条目保留当时的 `dsh-tool-gateway` 双包/旧命名记录）。格式参考 Keep a Changelog，版本遵循 semver。

## [1.44.1] - 2027-01-02

v1.44.1 发布补丁（`fix/v1.44.1-release-sums`）：修复 v1.44.0 的 Release 工作流因 `SHA256SUMS` 中两份 README 哈希滞后而失败的问题；功能代码与 v1.44.0 等价，`v1.44.0` 标签保留不动。

### Added

- 无新增功能面；本版本只更新版本号、校验清单与发布记录，发布产物与 v1.44.0 功能等价。

### Changed

- 版本统一 `1.44.1`（`package.json` / `dsh-plugin.json` / `API_VERSION` / `GatewayCore.VERSION` / 真机脚本与测试断言）；文档 manifest 保持 `setVersion=1.44`。
- 在 README / CHANGELOG / 文档集全部定稿后重算 `SHA256SUMS`（118 个闭包文件），干净检出上重跑门禁后 `git diff --exit-code -- SHA256SUMS` 可复现。

### Fixed

- 修复 v1.44.0 合并后 `SHA256SUMS` 仍记录旧版 `README.md` / `README.en.md` 哈希，导致 Release 工作流 `Verify gates` 步骤失败、GitHub Release 未创建的问题。
- 发布纪律补充：`release:check` 必须在最后一次文档/README 修订之后运行，避免哈希清单与最终提交不一致。

### Security

- 无新增依赖、端点、存储键或宿主 API 变更；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界，安全边界与 v1.44.0 相同。

## [1.44.0] - 2027-01-02

v1.44 全链路闭环对账与前端工作流体验优化（`feature/v1.44-workflow-ux-closure`）：修复 `removed` 动态/手工解锁对账短路、求解器未纳管 deny 口径不一致与 PUT 保存后宿主可见集滞后，并把总览/会话/工具池/审计串成可操作的闭环工作流。

### Added

- 总览新增「闭环工作流」导览卡（`src/client/pages/overview/workflow.ts`）：5 步纯函数模型 `buildWorkflowSteps` + 响应式栅格，展示配置/工作空间/当前会话/工具池/审计诊断的实时状态徽标与直达动作，存在会话未选择时提供「使用会话 sN」一键绑定。
- 当前会话页内嵌「会话最小工具集」编辑卡（`src/client/pages/session/toolset-card.ts`，复用共享编辑器），新增「查看审计」入口与全局视图可操作空态。
- 契约 `SessionToolsetConflictCode` 增加 `SESSION_ADD_UNMANAGED`；新增中英工作流文案模块 `messages.workflow.{zh,en}.ts`；新增 `test/v144.test.ts` 10 条与文档 40 号。

### Changed

- `decideStep` 的 `removed` 保留分支不再 `continue`：动态/手工解锁的移除项继续接受工作空间禁止、注销、不可用挂起、未纳管 `deny`、scope 与预设域对账；失败时通过 `dropActive` 同步清理 `manualActivated` 并按变化写回 `SessionStatePatch.manualActivated`。
- `solveSessionToolset` 在 `unmanagedPolicy=deny` 下将未纳管继承/pinned 候选标记 `UNMANAGED_DENIED` 并排除出有效常驻集，额外添加未纳管工具产生 `SESSION_ADD_UNMANAGED`。
- `putSessionToolset` 完成清理后立即 `reapplyAfterManual`，宿主 `restrict` 同步扣除被移除工具。
- 版本统一 `1.44.0`；文档集 49 篇（网关端 00～40），manifest `setVersion=1.44`。

### Fixed

- 修复 `removed` 后动态/手工解锁工具被工作空间禁用、注销或不可用时仍滞留在 `activeSet`/宿主可见集的问题。
- 修复会话工具集编辑器保存/刷新按钮误传 `kind`、选中会话按钮使用不存在的 `tg-btn-primary` 类的问题；按钮恢复 primary/ghost 变体。
- 修复标题栏抽屉详情加载完成后仍显示「加载中」、配置页保存栏空闲提示误用「正常」、`app.ts` 注释仍写六标签的文案与注释漂移。
- 补齐 `tg-card-actions`/`tg-check-row`/`tg-empty-text`/`tg-modal-message`/`tg-toast-text` 与 `.tg-workflow*` 样式；`customNote` 明确「移除仅影响最小常驻集，仍可按需动态解锁」。

### Security

- 工作空间禁止/scope、未纳管 deny、不可用与预设作用域继续是硬上界，任何被动态/手工解锁的移除项每步均接受对账；未新增宿主私有依赖，`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界，未新增端点或存储键。

## [1.43.1] - 2026-01-01

v1.43.1 宿主基线复核（`feature/v1.43.1-dsh040-baseline`）：当前真实 DSH 运行时更新至 0.4.0-rc.2，复核随包官方文档/类型与能力探测确认 v1.42/v1.43 修复无需代码变更，并更新版本、文档与真实 profile。

### Added

- 新增 08 号文档「DSH 0.4.0-rc.2 基线复核」实证小节与 README/README.en/docs 总览的 0.4.0-rc.2 复核说明，记录 `ToolExecution.agent`、`tools/pre-execute` waterfall、`ctx.tools.guard()` 与作用域 `restrict` 契约在当前运行时的核对结论。

### Changed

- 版本统一 `1.43.1`；文档集 48 篇同步 `v1.43` 文档基线状态行并追加 v1.43.1 变更记录，manifest `setVersion=1.43`。
- README / README.en / docs 08 记录 DSH 0.4.0-rc.2 官方契约复核证据：`ToolExecution.agent`、`tools/pre-execute` waterfall、`ctx.tools.guard()` 在 extensible pre-execute policy 之后评估、作用域 `ctx.tools.restrict()` 语义保持一致；保留 0.3.0-rc.5 与 0.2 最低声明兼容，不设宿主上界。

### Fixed

- 修正文档中唯一真机基线仍写 0.3.0-rc.5 的漂移，明确 v1.43.1 在当前 0.4.0-rc.2 真实运行时完成隔离 `DSH_HOME` 真机 37/37 验证。

### Security

- `engines.dsh` 维持 `>=0.2.3-alpha.2` 无上界；当前运行时仅其他插件 `dsh-connect-workbuddy@5.41.0` 存在不兼容告警，`dsh-plugin-anicgate` 无告警并在真实 profile 正常加载。

## [1.43.0] - 2026-01-01

v1.43 会话最小工具集与动态放行闭环及编辑隔离（`feature/v1.43-session-override-ux`）：修复会话自定义移除与 v1.41 首调即时放行的语义冲突、PUT 清理不完整、客户端编辑器跨会话旧状态串写/误保存、标题栏入口多会话覆盖最近主会话、隐藏调用热路径重复宿主回读及持久化交集校验缺口。

### Added

- 新增 `test/v143.test.ts` 5 条测试与文档 `docs/网关端规范/39-会话最小工具集与动态放行闭环及编辑隔离研究.md`。
- 客户端工具集编辑器错误状态按 `ref` 存储（`{ ref, code }`），保存结果增加 `latestRef.current === saveRef` 防串写保护。

### Changed

- `decideStep` 对 `overrideInfo.removed` 的对账仅在工具既未 `feedbackActivated` 也未 `manualActivated` 时移出 `activeSet`；动态/手工解锁后的移除项跨 pre-step 与目录切换保持激活，不再反复 `NOT_ACTIVE`。
- `putSessionToolset` 在显式移出工具时同步清理 `activeSet`/`feedbackActivated`/`manualActivated` 与 `feedbackQueue` 残留项。
- `hiddenCallVerdict` 对已激活普通工具直接放行并跳过宿主 `tools.getAll()` 回读；PTC 直通分支同样跳过宿主豁免刷新，降低 pre-execute + guard 热路径开销。
- `SessionHeaderGatewayEntry` 仅在用户主动打开本会话抽屉时更新最近主会话引用，不再在组件挂载时覆盖。
- 版本统一 `1.43.0`，文档集 48 篇（网关端 00～39），manifest `setVersion=1.43`；修正文档 37 关于同步 restrict 与写入路径校验的表述漂移。

### Fixed

- 修复从最小常驻集移除的工具在首调即时放行后，下一次 pre-step 又被 `session_override` 清除导致后续调用反复 `NOT_ACTIVE` 的问题。
- 修复 PUT 移除工具后旧 `feedbackQueue` 或 `feedbackActivated`/`manualActivated` 在下一步/目录切换时回填激活态的问题。
- 修复显式 `deny()` 未清理 `manualActivated` 造成的来源统计残留。
- 修复客户端 `useSessionToolsetEditor` 切换会话后短暂返回旧详情/旧错误并可能用旧 revision 保存到新会话的问题。
- 修复持久化校验未拒绝 `added` 与 `removed` 交集、与 PUT 归一化不变量不一致的问题。

### Security

- 会话最小常驻集语义明确：`removed` 仅影响常驻基础集，不覆盖显式 `deny` 与工作空间 `scope/denied` 硬上界；被移除工具的陈旧动态/手工激活与队列立即清理，后续按需解锁重新受完整校验约束。
- 持久化文件新增 `added ∩ removed = ∅` 结构校验；客户端保存结果只写回发起会话，避免跨会话数据污染。

## [1.42.0] - 2026-12-29

v1.42 多会话并发安全与宿主重入隔离（`feature/v1.42-multisession-safety`）：针对多会话同时使用插件时冲突并导致 DSH 宿主/渲染器崩溃风险，修复每会话在根插件 `ctx` 重复订阅全局 `tools/pre-execute` 的架构缺陷，按官方 `ToolExecution.agent` 做插件级单监听路由与跨会话隔离，并把宿主回调栈内的同步 restrict 改为微任务合并刷新。

### Added

- 新增 `src/gateway/visibility-scheduler.ts`：`scheduleVisibilityOnce(key, run, onError?)` 基于 `WeakSet` 合并同 tick 微任务，避免宿主 guard/pre-execute 回调内同步 mutation 重入与多次 restrict 放大。
- 新增 `src/gateway/workspace-fact.ts`：从 `core-policy.ts` 抽离宿主工作目录只读事实采集，保持单文件 ≤500 行与领域边界。
- `core-helpers.ts`/`core.ts` 导出 `agentOfPayload`（`plugin-host.ts` 复用）；`HostAdapter` 导出 `hiddenToolDenial` 并新增 `internalHookDenial`、`listenPreExecute`/`failClosedOnError` 与 `onError` 回调。
- 新增指标 `pre_execute_error_total`、`pre_execute_subscribe_failed_total`、`hook_dispose_failed_total`、`visibility_sync_failed_total` 及统一错误键 `pre_execute`/`pre_execute_subscribe`/`pre_execute_dispose`/`visibility_sync`。
- 新增 `test/v142.test.ts` 5 条测试与文档 `docs/网关端规范/38-多会话并发安全与宿主重入隔离研究.md`。

### Changed

- `GatewayCoreBase` 构造期只调用一次 `hostOn('tools/pre-execute')` 并保存 disposer；订阅失败关闭 `capabilities.preExecute` 并记录指标/错误；`dispose()` 显式释放插件级监听。
- `GatewayCoreVisible.handleHostPreExecute` 按 `exec.agent` 定位会话后复用 `hiddenCallVerdict`/`visibleCall`，拒绝返回 `{kind:'deny', ...}`；未知/缺失 Agent、名称为空、禁用或已销毁时直接 `next()` 放行；内部异常按 `failMode` 做 fail-open 或结构化 `INTERNAL_ERROR` 拒绝，`next()` 始终在 try 外调用。
- `attachAgent` 新增 `isOwnAgent` 归属校验，防止共享 scope/异常载荷跨会话误伤；存在 `hostOn` 时 `installHooks` 仅装每 Agent guard，不再重复订阅 pre-execute。
- `promoteFeedbackToolNow` 仍同步写入 `activeSet`/`feedbackActivated`/队列/审计/指标，但宿主 `restrict` 改由 `scheduleFeedbackVisibility` 微任务执行，失败不回滚内存激活态并由下一步重算/对账收口。
- 版本统一 `1.42.0`，文档集 47 篇（网关端 00～38），manifest `setVersion=1.42`。

### Fixed

- 修复每会话 attach 在根插件 ctx 重复注册全局 `tools/pre-execute` 监听，导致 A 会话调用触发 B 会话回调并用自身 visible/activeSet 误判/拦截、计数/审计/反馈污染及 O(N) 回调放大的问题。
- 修复首次隐藏调用即时放行在宿主 guard/pre-execute 回调栈内同步调用 `scopeTools.restrict` 造成的重入风险。
- 修复 `HostAdapter` guard/pre-execute 内部异常未捕获可能穿透宿主工具执行管线的问题。
- 修复热重载/插件卸载后插件级 pre-execute 监听缺少显式释放路径的隐患。

### Security

- 跨会话归属不变量：任一工具调用只影响 `exec.agent` 对应会话；无法归属会话的调用不拦截、不记账，交由 Agent 作用域 guard 兜底。
- 内部异常默认 fail-open，`failMode=closed` 返回 `GatewayHiddenToolError`/`INTERNAL_ERROR` 结构化拒绝；不新增网络面、不读取/输出原始 sessionId/cwd/路径，协议与权限硬上界保持不变。

## [1.41.0] - 2026-12-28

v1.41 首次隐藏调用 `NOT_ACTIVE` 后即时放行与动态配额扩展（`feature/v1.41-feedback-quota`）：依据真实 profile 中同秒多次 `hidden_call_blocked`、遗留 `feedbackQueue` 与根级插件工具可见域缺口，修复高频工具重复阻断并把工具相关配额统一到按需求/池规模自动扩容、4096 护栏的模型。

### Added

- 新增纯函数域 `src/gateway/feedback-promote.ts`：`canPromoteFeedbackNow` 校验开放准入/自动解锁开关、工具注册与可用性、会话可见域、未纳管/手动策略/托管 `autoUnlock=false`、工作空间自定义视图 denied/allowed 与显式 `deactivated`；`markFeedbackActivated` 原子更新 `activeSet`/`feedbackActivated` 并清理队列。
- 新增 `src/gateway/policy-views.ts` 的 `buildResyncedDecision`，供手工与即时同步后构造占位决策；新增指标 `feedback_immediate_unlock_total` 与审计 `feedback_unlock { detail: { mode: 'immediate' } }`。
- 会话最小工具集 `SessionToolItem` 新增 `inSessionUniverse`；未运行会话通过合成会话投影 `预设官方 ∪ hostRootTools ∪ internal` 可见域，根级插件工具（`timeline_*`/`gitkb_*` 等）可在会话详情列出并由自定义 `added` 添加。
- 新增 `test/v141.test.ts` 7 条测试与文档 `docs/网关端规范/37-首次NOT_ACTIVE后即时放行与动态配额扩展研究.md`。

### Changed

- `hiddenCallVerdict` 首次隐藏调用仍返回 `NOT_ACTIVE`，满足条件且 `enqueue`/`alreadyQueued` 时在同守卫调用 `promoteFeedbackToolNow`：写入激活态、同步宿主 restrict 与 `appliedNames`/`appliedFingerprint`、审计/指标/持久化，使同一步并行重试与后续步骤直接放行；旧快照遗留 `feedbackQueue` 首调即校验释放。
- `decideStep [2.2]` 工作空间切换 seed 保留 `pinned ∪ baseSet ∪ feedbackActivated`（过滤 `deactivated`），`[3]` 各对账分支清理失效 `feedbackActivated`；`deny` 同步清理 `feedbackActivated`。
- `src/shared/limits.ts` 新增 `EFFECTIVE_TOOL_QUOTA_HARD=4096` 与 `effectiveBaseToolsLimit`/`effectiveSessionPromotedLimit`/`effectiveSessionCallCountLimit`/`effectiveFeedbackQueueLimit`；`resolveBase` 显式基础工具不再被默认 `maxBaseTools=24` 截断（0 仍保留关闭语义）；旧 v1.29 固定上限断言同步动态配额语义。
- 前端 `session-toolsets.ts` 禁用条件改为 `!row.available || !row.inSessionUniverse`，允许添加会话 universe 内预设外根工具；`inPreset` 仅作展示徽标；版本统一 `1.41.0`，文档集 46 篇（网关端 00～37），manifest `setVersion=1.41`；全量 52 测试文件 384 用例，沙箱 39/39、真机 37/37 通过，`client.js` 204.1 KB。

### Fixed

- 修复同一步并行/重试调用在下次 pre-step 前反复 `NOT_ACTIVE` 的问题；修复会话 dispose/重启后遗留 `feedbackQueue` 再次阻断的问题；修复目录切换丢弃 `feedbackActivated` 导致再次阻断的问题。
- 修复显式 `deactivated` 工具仍可进入隐藏反馈候选的队列污染问题。
- 修复未运行会话详情缺少根作用域插件工具、前端无法在会话自定义中添加的问题；同步测试夹具 `v124-fixture`/`v129-fixture` 的 `restrict` 为宿主官方交集语义（先 `applyRestriction` 成功再 dispose 旧适配器）。

### Security

- 即时放行严格复用统一策略校验：工作空间 `scope/denied` 恒为硬上界、显式 `deactivated`/`denied`/不可用/未纳管/manual-only/托管 `autoUnlock=false` 不自动放行；工作空间切换后仅保留仍满足新工作空间 allowed 与可用域的反馈激活项；内部入口不可由会话自定义移除。
- 所有动态配额经 `Math.floor` 归一化并封顶 4096，保留持久化 512/1024 与 profile suggestions 128 护栏；即时放行不新增网络面与宿主私有 API，审计/指标不记录原始 sessionId/cwd/路径。

## [1.40.0] - 2026-12-27

v1.40 会话栏入口、当前会话独立抽屉与会话面板分区（`feature/v1.40-session-drawer`）：依据 DSH 0.3 官方客户端 slot 契约把逐会话最小工具集配置带到用户所在会话界面，并让主面板通过宿主 `useSessions` 定位当前会话。

### Added

- 会话标题栏入口：向 `conversation.session.header.utilities`（`id=tool-gateway`、`order=60`）贡献图标按钮，点击仅在当前会话弹出独立抽屉（portal 到 `document.body`），不切换主面板；抽屉复用共享最小工具集编辑器并展示工作空间、Agent 预设与运行状态摘要。
- 会话面板分区：向 `conversation.session.panel.section`（`id=tool-gateway`、`order=120`）贡献静态分区，无数据时返回 `null` 隐藏标题。
- 主面板宿主会话定位：`src/client/main-bridge.ts` 通过 `useSessions` 读取 `retainedBy.mainView` 当前主会话并记忆不透明 `sessionRef`（`src/client/session-tracker.ts`），`App` 按 `GatewayStatus.sessions[].sessionRef` 自动定位 runtime `sN`，无匹配回退“全部会话”；旧宿主缺 `useSessions` 时回退普通主面板。
- 新增 `test/v140.test.ts` 7 条测试与文档 36 号；v1.40 中英文文案按领域拆分到 `messages.session-drawer.{zh,en}.ts` 并由消息表合并。

### Changed

- `apiGet` 新增可选 `ttlMs` 与缓存时间戳（TTL 内复用、过期带 `If-None-Match` 验证）；共享编辑器对会话详情增加 single-flight 合并、强制刷新绕过与 `visibilitychange` 可见性暂停。
- 会话标题栏入口与面板分区遵循 `ctx.slots.inject` 生命周期，组件保持模块级稳定身份；抽屉覆盖层使用 portal 宿主类与高 z-index 避免被会话标题栏裁剪。
- 客户端入口注册数 4→8（新增 header utilities 与 session panel section 的两次激活稳定注册）；版本统一 `1.40.0`，全量 51 测试文件 377 用例，文档集 45 篇（网关端 00～36），manifest `setVersion=1.40`。

### Fixed

- 修复 `src/client/types.ts` 与 `src/client/i18n/messages.en.ts` 在 v1.39 新增 DTO/文案后超过 500 行的问题：按领域拆出 `types-session.ts` 与 `messages.sessions.en.ts` 并保持再导出/合并兼容。
- 清理 `src/gateway/core-session.ts` 未使用的类型导入并修正 `useSessionToolsetEditor` 卸载后的过期回调保护。

### Security

- 会话栏入口与抽屉仅把宿主 `sessionId` 在客户端哈希为 `sessionRef`，HTTP 请求、DOM 属性与内存跟踪器均不出现原始 sessionId/cwd/标题/路径；抽屉无持久化存储、无新增网络轮询；保留 `role="dialog"`、`aria-modal`、焦点陷阱、Escape 关闭、关闭后焦点恢复与遮罩点击关闭；slot 注册失败仅丢 UI 不影响网关。

## [1.39.0] - 2026-12-27

v1.39 会话级最小工具集自定义配置与持久化闭环（`feature/v1.39-session-toolset`）：在继承会话预设官方工具集之上支持逐会话增量自定义，独立存储、乐观锁 PUT、步进决策热生效与工作空间编辑器闭环。

### Added

- 新增独立会话覆盖存储 `src/session/toolset-store.ts`（`session-toolsets.json`/`.bak`、校验和、原子写、512 键 LRU、规范化护栏与降级回退）与 `src/policy/session-override.ts`（decideStep delta 应用纯函数）。
- 新增 `PUT /api/tool-gateway/session/:ref/toolset`（`If-Match` 乐观锁、跨源/写限流/严格 JSON、冲突 409 `GW-E-613`、非法补丁 400 `GW-E-614`、存储降级 503 `GW-E-615`）；写入后标记在途会话重新求解并即时剔除被移除工具，审计 `session_toolset_changed`。
- 工作空间页面新增「会话与最小工具集」面板与共享 `useSessionToolsetEditor` 状态机（继承/自定义切换、工具勾选、冲突与生效摘要、409 自动重载），中英文文案同步；新增 `test/v139.test.ts` 5 条与文档 35 号。

### Changed

- `StepContext` 增加 `sessionToolset`，`ReasonType` 增加 `session_override`，`decideStep` 在 `needResolve` 时应用会话 delta，并对账移除 `Removed` 项；默认 `mode=inherit`/空 delta 与 v1.38 行为一致。
- 会话 delta 语义：`added` 仅允许预设可见域内且可用、非工作空间 `denied` 且位于工作空间 `allowed` 的非内部工具；`removed` 可移除继承默认或工作空间常驻的非内部工具，内部入口恒不可移除；工作空间 `scope/denied` 恒为硬上界。
- 版本统一 `1.39.0`；全量 50 测试文件 370 用例；文档集 44 篇（网关端 00～35），manifest `setVersion=1.39`。

### Fixed

- 清理 `src/gateway/core-session.ts` 未使用的 `SessionToolsetOverrideView` 类型导入，规范化会话面板刷新状态，避免过期回调覆盖新草稿。

### Security

- 会话覆盖持久化、HTTP 响应、日志与审计均不含原始 sessionId/cwd/标题/路径；写接口强制同源/Origin 校验、`If-Match` 必填、负载规范化与长度/数量/文件大小上限，符号链接/非普通文件拒绝加载，损坏主文件回退备份或安全重置，写失败回滚内存并返回统一错误码。

## [1.38.0] - 2026-12-27

v1.38 会话身份、宿主工作空间 v3 同步与最小工具集求解器基线（`feature/v1.38-session-identity`）：补齐稳定不透明会话引用、宿主工作空间 v3 读取、会话成员投影与只读会话路由，为 v1.39 逐会话最小工具集配置与 v1.40 会话栏入口/独立抽屉奠定身份基座。

### Added

- 新增共享会话引用纯函数 `src/shared/session-ref.ts`（`sr_<sha256 前 16 hex>`）并把零依赖 SHA-256 迁入 `src/shared/sha256.ts`，`src/cache/sha256.ts` 保留兼容再导出。
- 新增会话契约 `src/contracts/session.ts`、最小工具集求解器 `src/session/toolset-solver.ts`、会话投影域 `src/gateway/core-session.ts` 与会话前缀路由 `src/bridge/route-sessions.ts`。
- 新增 `GET /api/tool-gateway/workspaces/:idx/sessions`（分页成员摘要）与 `GET /api/tool-gateway/session/:ref`（会话继承默认最小工具集只读详情）；`GatewayStatus.sessions[]`/`session` 增加可选 `sessionRef`。
- 新增 `test/v138.test.ts` 9 条测试与文档 `docs/网关端规范/34-会话身份宿主工作空间v3同步与最小工具集求解研究.md`。

### Changed

- 宿主工作空间读取升级 v3：支持 `defaultEnvironmentId` + `workspaceRegistry.environments.mainDirectory()` 解析主目录，优先 `getSessionHeaders()` 有序成员并过滤 `origin=subagent|side`，旧 `path`/`sessionIds` 保留回退。
- 工作空间会话成员 = 宿主有序成员 + 仅观测去重并集；`sessionCount` 采用联合口径；运行期观察、释放与自动拉取统一使用稳定 `agentId`（替代临时 `sN`）。
- 会话只读投影按当前已提交工作空间档案实时合成视图，`scope/denied` 始终作为硬上界；求解器实现继承默认、delta 冲突码与内部工具保护（自定义写入在 v1.39 开放）。
- 路由注册增至 15 条（13 exact + workspaces/session 两条前缀）；版本统一 `1.38.0`；文档集 43 篇（网关端 00～34）同步 v1.38，全量 49 测试文件 365 用例。

### Fixed

- 修复运行期工作空间观察、释放与自动拉取使用临时 `entry.index`（`sN`）导致重启/重建后观察项漂移、宿主成员与观测成员重复计数的问题，统一改用稳定 `agentId`；会话只读投影改为按当前已提交工作空间档案实时合成视图，避免运行期冻结视图滞后掩盖 `denied/scope` 硬上界。
- 修复旧宿主 `sessionIds` 纯声明计数在 v3 成员投影下丢失的问题，保留 `min(sessionIds.length, 100000)` 兼容口径。

### Security

- HTTP 响应、日志、审计与持久化均不暴露原始 sessionId、cwd、标题或路径，仅返回不透明 `sessionRef`；新增路由均为只读 GET，沿用 loopback/Host/同源/限流/安全头与严格引用正则校验。

## [1.37.0] - 2026-12-25

v1.37 第七批测试/脚本/评估探针大文件治理与脚本宿主夹具复用（`feature/v1.37-test-scripts-split`）：全仓代码文件收敛至 ≤ 500 行，运行时策略/契约/清理顺序零漂移。

### Added

- 新增共享宿主夹具 `scripts/lib/host-harness.mjs`（170）：运行时解析、本地 web 启停、token 登录与 HTTP 封装，供沙箱与真机脚本复用。
- 新增评估子域 `scripts/lib/eval-ab-metrics.mjs`（259）、`scripts/lib/eval-ab-runtime.mjs`（307）与探针纯函数模块 `eval/probe-plugin/lib/request-summary.js`（134）。
- 新增 10 个单源测试夹具 `test/helpers/{workspace,bridge,core,v119,policy,v117,v124,v129,v120,entry}-fixture.ts` 与 20 个场景测试文件。
- 新增 `test/v137.test.ts` 12 条护栏/宿主事件桥/探针摘要测试与 `docs/网关端规范/33-第七批测试脚本大文件治理与脚本宿主夹具复用研究.md`。

### Changed

- 10 个超长测试按业务场景拆分并去除头部重复常量，原顶层 `afterEach` 改为显式 `cleanupTmpDirs`；原 344 条用例断言语义保持不变，测试合计 48 文件 356 条。
- `scripts/e2e-sandbox.mjs` 520→375、`scripts/verify-real.mjs` 525→397、`scripts/eval-ab.mjs` 857→304、`eval/probe-plugin/index.js` 556→427，均沿职责边界拆分且保持 CLI/输出格式不变。
- 版本统一 `1.37.0`：`package.json`、`dsh-plugin.json`、`API_VERSION`、`GatewayCore.VERSION`、真机脚本与测试断言；文档集 42 篇（网关端 00～33）同步 v1.37。

### Fixed

- 补齐 `src/plugin-host.ts` 宿主事件桥（7 事件注册/释放、`tools/change` 防抖与异常指标、`agent/created|disposed`、`agent/pre-step` reject/open/closed）直接单测覆盖，消除事件桥测试闭环缺口。
- 拆分脚本与测试后清理未使用导入与重复夹具，全量 `vp check` 0 warning/0 error。

### Security

- 未修改运行时策略、可见集校验、工作空间 scope、脱敏与审计错误码路径；真机与沙箱脚本继续使用隔离 `DSH_HOME` 且不触碰真实用户数据，无新增端点、动态脚本、`innerHTML` 或本地存储键。

## [1.36.0] - 2026-12-25

v1.36 第六批核心/工作空间/工具池/入口大文件分层拆分（`feature/v1.36-file-split`）：`src/` 下全部 TS/TSX 文件收敛至 ≤ 500 行，公开导出、策略语义、DOM/i18n 与清理顺序零漂移。

### Added

- 新增网关核心分层模块 `src/gateway/core-helpers.ts`（172）、`core-base.ts`（405）、`core-config-pool.ts`（316）、`core-preset.ts`（223）、`core-pre-step.ts`（333）、`core-agent.ts`（354）、`core-visible.ts`（337）、`core-policy.ts`（462）、`core-service.ts`（368）。
- 新增工作空间页子域 `src/client/pages/workspaces/actions.ts`（353）与 `editor.ts`（444）；新增管理器和工具池分层模块 `manager-base.ts`/`manager-view.ts`、`pool-base.ts`/`pool-rebuild.ts`/`pool-declare.ts`。
- 新增插件入口子域 `src/plugin-schema.ts`（85）、`plugin-apply.ts`（294）、`plugin-host.ts`（166）、`plugin-internal-tools.ts`（155）。
- 新增 `test/v136.test.ts` 7 条护栏测试与 `docs/网关端规范/32-第六批核心工作空间工具池入口大文件分层拆分研究.md`。

### Changed

- `src/gateway/core.ts` 2932→118、`src/client/pages/Workspaces.ts` 994→475、`src/workspace/manager.ts` 919→250、`src/pool/pool.ts` 861→156、`src/index.ts` 650→18，分别改为单继承域链/动作与视图组合/基座与视图分层/注册表分层/Cordis 四件套壳并保留兼容再导出。
- `test/v129/v130/v131/conventions.test.ts` 的源码静态断言按新模块聚合读取；运行时官方 schema 白名单扩展至 `plugin-schema.ts`（仍仅 `@deepseek-ai/schemastery`）。
- 版本统一 `1.36.0`：`package.json`、`dsh-plugin.json`、`API_VERSION`、`GatewayCore.VERSION`、真机脚本与测试断言；文档集 41 篇（网关端 00～32）同步 v1.36。

### Fixed

- 修正拆分过程中被合并到上一方法尾部的 JSDoc 注释与拼接导入语句，清理拆分模块中未使用的导入，保持全量 lint 0 warning/0 error。

### Security

- 策略判定、可见集校验、工作空间 scope、敏感文本脱敏、审计记录与错误码路径不变；插件入口仍按能力探测降级并在单次 `ctx.effect` 清理中逆序释放监听器/服务/内嵌工具/桥，无新增端点、`innerHTML`、动态脚本或本地存储键。

## [1.35.0] - 2026-12-25

v1.35 第五批工具池页面职责拆分（`feature/v1.35-file-split`）：继续沿领域/职责边界拆分 `src/client/pages/Pool.ts`（854→474），DOM/i18n/回调语义与页面状态机零漂移。

### Added

- 新增纯模型域 `src/client/pages/pool/model.ts`（37 行）：`STATE_ORDER`、`ActionKind`、`stateKind`、`localizedPluginText`、`pluginTitle`、`originKind`。
- 新增展示域 `src/client/pages/pool/parts.ts`（306 行：`PoolRow`/`PoolGroupSection`）与 `src/client/pages/pool/toolbar.ts`（177 行：`PoolToolbar`/`PoolCatalogBar`/`PoolGroupControls`/`PoolNeedSession`）。
- 新增 `test/v135.test.ts` 5 条：4 文件行数上限与导出组件、Pool 去重复实现与组合、版本一致性、徽章/来源映射、文案本地化回退。
- 新增 `docs/网关端规范/31-第五批工具池页面职责拆分与纯模型展示域抽离研究.md`。

### Changed

- `src/client/pages/Pool.ts` 854→474 行：改为组合子组件与纯模型，容器保留取数/轮询/焦点/确认弹窗/解释抽屉状态机。
- 版本统一 `1.35.0`：`package.json`、`dsh-plugin.json`、`API_VERSION`、`GatewayCore.VERSION`、真机脚本与测试断言。
- 文档集同步 v1.35：40 篇文档、manifest、README/README.en/00 索引与 02/06/09/11/12 增量章节。

### Fixed

- 清理 `Pool.ts` 迁出后未使用的导入；修正 `pool/parts.ts` 误带入的模块级 `locale` 依赖，改为组件内解析。

### Security

- 沿用既有安全不变量：行操作仍经确认弹窗后由页面 `runAction` 执行，子展示组件不直接访问 API/存储，无新增 `innerHTML`/本地存储键/网络端点。

## [1.34.0] - 2026-12-24

v1.34 第四批面板页面职责拆分（`feature/v1.34-file-split`）：继续沿领域/职责边界拆分 3 个 500～700 行面板页面，页面容器、纯模型、派生视图与展示卡片分层，DOM/i18n/状态机/请求与清理行为零漂移；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零新增运行时依赖、无新增宿主 API/路由/配置项/持久化字段。

### Added

- **审计页纯模型/展示域**：`src/client/pages/audit/model.ts`（60 行）、`src/client/pages/audit/filter-bar.ts`（235 行：`AuditStats`/`AuditFilterBar`）。
- **配置页表单域**：`src/client/pages/config/form.ts`（433 行：`ConfigForm` 字段渲染器/常驻集多选/分组表单）。
- **总览页视图/卡片域**：`src/client/pages/overview/view.ts`（361 行：`OverviewView`）、`src/client/pages/overview/budget.ts`（277 行：`BudgetCard`/`StabilityCard`）。
- **护栏测试** `test/v134.test.ts` 5 条：8 文件行数上限与导出可调用、原页面去重复实现与组合、版本 `1.34.0` 一致性、`filterParams` 过滤边界、审计窗口/详情/时间格式化。

### Changed

- `src/client/pages/Audit.ts` 623 → 360 行：保留取数/导出/分页/展开状态机与页面组合，新增 `setFilter` 统一更新过滤字段并重置页码。
- `src/client/pages/Config.ts` 685 → 268 行：保留草稿/If-Match 保存/冲突重载/持久化降级/保存栏与包裹布局，清理迁出后未使用导入。
- `src/client/pages/Overview.ts` 596 → 57 行：仅保留配置拉取与降级重试 hooks，渲染交 `OverviewView`。
- `test/v129.test.ts` Config 源码静态断言改为 `Config.ts + config/form.ts` 聚合。
- **版本统一**：`package.json`、`dsh-plugin.json`、`src/contracts/diagnostics.ts`（`API_VERSION`）、`GatewayCore.VERSION`、`scripts/verify-real.mjs` 统一 `1.34.0`；`test/core/v127/v129/v130/v131/v132/v133.test.ts` 版本断言同步。
- **文档集同步**：新增 `docs/网关端规范/30-第四批面板页面职责拆分与展示域抽离研究.md`，文档集 39 篇同步至 v1.34；02/06/09/11/12 增 v1.34 增量章节，README/README.en/docs README/00 索引与 CHANGELOG 增 v1.34 摘要，`doc-manifest.json` `setVersion=1.34` 并新增 `gateway-30`。

### Fixed

- **第四批面板页面职责混杂（G-40～G-42）**：审计纯模型/统计/过滤条、配置字段渲染器与表单、总览派生视图与预算/稳定度卡片从页面组件抽离，保持 DOM/i18n/状态机/请求与清理行为零漂移。

### Security

- 安全与隐私边界不变：`filterParams` 仍 trim 后经 `URLSearchParams` 编码；配置保存仍通过 `apiWrite` 携带 If-Match，不绕过 409 冲突保护；子展示组件不直接访问网络/存储；零新增运行时依赖，`engines.dsh` 无上界。

## [1.33.0] - 2026-12-24

v1.33 第三批常见标准行数治理（`feature/v1.33-file-split`）：围绕「单文件代码行数需符合常见开发标准——沿着清晰的领域边界和职责边界进行拆分」，对 5 个 500～900 行核心文件按领域边界跨层再拆分；公开导出以兼容再导出保留，运行时行为、策略语义与配置/状态契约不变。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、无新增宿主 API/路由/配置项/持久化字段/定时器/监听器。

### Added

- **桥接路由三域**：`src/bridge/route-types.ts`（67 行）、`src/bridge/route-parsers.ts`（115 行）、`src/bridge/route-workspaces.ts`（144 行）。
- **推断词表数据域**：`src/pool/derive-data.ts`（184 行，`STOPWORDS`/`RISKY_TERMS`）。
- **配置类型/校验域**：`src/config/types.ts`（89 行）、`src/config/validate.ts`（399 行）。
- **使用统计纯模型域**：`src/workspace/usage-model.ts`（131 行）。
- **宿主归属类型/采集域**：`src/host/owner-types.ts`（63 行）、`src/host/owner-collect.ts`（203 行）。
- **护栏测试** `test/v133.test.ts` 7 条：行数上限、兼容再导出、版本一致性 `1.33.0`、桥接解析、词表推断、配置校验、usage 模型与归属采集行为。

### Changed

- `src/bridge/route-table.ts` 524 → 250 行：保留 `buildExactGroups`/`EXACT_GROUPS`/`EXACT_BY_PATH`，兼容再导出 `route-types`/`route-workspaces`。
- `src/pool/derive.ts` 524 → 349 行：词表外置，推断/打分算法与公开常量不变。
- `src/config.ts` 895 → 432 行：类型外置、分节校验外置，保留 `normalizeConfig`/`exportConfig` 与类型再导出。
- `src/workspace/usage.ts` 511 → 405 行：纯模型外置并 `export *` 再导出，`WorkspaceUsageTracker` 状态机不变。
- `src/host/plugin-owners.ts` 668 → 442 行：类型与只读采集外置并再导出，归属匹配算法不变。
- **版本统一**：`package.json`、`dsh-plugin.json`、`src/contracts/diagnostics.ts`（`API_VERSION`）、`GatewayCore.VERSION`、`scripts/verify-real.mjs` 统一 `1.33.0`；`test/core.test.ts`、`v127/v129/v130/v131/v132.test.ts` 版本断言同步。
- **文档集同步**：新增 `docs/网关端规范/29-第三批常见标准行数治理与跨层再拆分研究.md`，文档集 38 篇（00～29 + 插件端 00～06 + 总览）同步至 v1.33；02/06/09/11/12 增 v1.33 增量章节，README/README.en/docs README/00 索引与 CHANGELOG 增 v1.33 摘要，`doc-manifest.json` `setVersion=1.33` 并新增 `gateway-29`。

### Fixed

- **第四批大文件职责混杂（G-35～G-39）**：路由类型/解析/前缀分发、词表数据、配置类型/校验、使用统计模型、宿主归属类型/采集从大文件抽离并可直接单测；保持行为零漂移与公开导出兼容。

### Security

- 安全边界保持不变：`parseToolName` 仍以 `TOOL_NAME_RE` 白名单校验工具名，`parseLimit` 仍夹取上下界；`config/validate` 仍拒绝 `__proto__`/`constructor`/`prototype` 与未知字段；`usage-model` 仅落不可逆会话哈希前缀；`owner-collect` 对宿主 getter/toString/getEffects 全部 try/catch 降级并保留 600 KB/600 标签/400 候选上限；零新增运行时依赖，`engines.dsh` 无上界。

## [1.32.0] - 2026-12-24

v1.32 常见标准行数治理（`feature/v1.32-file-split`）：围绕「单文件代码行数需符合常见开发标准——沿着清晰的领域边界和职责边界进行拆分」，第三批抽离 12 个领域文件并把 `contracts.ts` 收口为 6 领域 barrel；公开导出以兼容再导出保留，运行时行为、策略语义与配置/状态契约不变。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、无新增宿主 API/路由/配置项/持久化字段/定时器/监听器。

### Added

- **工作空间 patch 纯域** `src/workspace/patch.ts`（289 行）：`cloneScope`/`PatchValidation`/`validatePatch`/`ApplyPatchContext`/`applyWorkspacePatch`/`isProfileTooLarge`/`isTightening` 与 `PATCH_KEYS`/`SCOPE_KEYS`/`PLUGIN_ID_RE`/`TAG_RE`。
- **面板展示数据域** `src/client/panel-css.ts`（212 行，`PANEL_CSS`）与 `src/client/icons.ts`（66 行，`GatewayIcon`/`ExternalLinkIcon`/`GithubIcon`）。
- **状态编解码纯域** `src/storage/state-codec.ts`（400 行）：`STATE_FILE`/`STATE_BACKUP_FILE`/`STATE_SCHEMA_VERSION`/`MAX_STATE_BYTES`/`MAX_AUDIT_EVENTS`/`MAX_LOAD_SESSIONS`/`STALE_TMP_MS`/`TMP_PREFIX`/`ADAPTIVE_DEBOUNCE_MAX_MS`、`SessionSnapshot`/`PersistedStateData`/`StateLoadResult`/`StateStoreStats`/`StateFileEnvelope`、`sessionToSnapshot`/`isValidSessionSnapshot`/`sanitizeSessionSnapshot`/`snapshotDigest`/`checksumOf`/`parseStateFile`。
- **宿主插件目录规范化纯域** `src/host/plugin-catalog-normalize.ts`（436 行）：`OFFICIAL_SCOPE_PREFIX`、目录上限常量、`HostPluginCatalogRecord`/`HostPluginCatalog`/`MutableRecord`、`readLocalizedPluginText`/`sanitizePluginIcon`/`ensureRecord`/`applyInventorySnapshot`/`applyBundles`/`applyLoaderEntries`/`sanitizeHostPluginCatalog`/`emptyHostPluginCatalog`。
- **契约领域文件** `src/contracts/core.ts`（41）、`workspace.ts`（170）、`gateway.ts`（233）、`pool.ts`（55）、`audit-config.ts`（153）、`diagnostics.ts`（128，含 `API_VERSION`/`CONTRACTS_SCHEMA_VERSION`）。
- **HTTP 路由表纯域** `src/bridge/route-table.ts`（524 行）：`API_BASE`/`WORKSPACES_BASE`/`Method`/`BridgePersistence*`/`BridgeError`/`RouteContext`/`Reply`/`EndpointDef`/`ExactGroup`/`WorkspaceClass`、参数解析、`handleWorkspaces`、`buildExactGroups`/`EXACT_GROUPS`/`EXACT_BY_PATH`。
- **护栏测试** `test/v132.test.ts` 9 条：12 个主文件行数上限与 6 个契约领域 ≤ 250 行、原文件不再重复定义、兼容再导出文本断言、版本一致性 `1.32.0`、patch/state-codec/plugin-catalog/route-table/ui/contracts 行为。

### Changed

- `src/workspace/view.ts` 642 → 375 行：删除 patch 块与重复常量，导入 `cloneScope` 并再导出 `applyWorkspacePatch`/`cloneScope`/`isProfileTooLarge`/`isTightening`/`validatePatch` 与类型。
- `src/client/ui.ts` 760 → 495 行：移除内联样式与图标，末尾再导出 `PANEL_CSS` 与 3 个图标组件。
- `src/storage/state-store.ts` 734 → 377 行：保留 `readSafe`/`STALE_TMP_RE`/`StateStore`，导入并再导出编解码符号。
- `src/host/plugin-catalog.ts` 631 → 224 行：保留 `withDeadline`/`resolveHostCatalogSources`/`collectHostPluginCatalog` 与兼容再导出。
- `src/contracts.ts` 768 → 11 行：收口为 6 行 `export *` barrel，`./types` 导出键与类型声明不变。
- `src/bridge/routes.ts` 865 → 372 行：保留 `BridgeDeps`/`createBridge`/`bridgeRoutes`/`registerBridge`/`withTimeout` 与兼容再导出。
- **版本统一**：`package.json`、`dsh-plugin.json`、`src/contracts/diagnostics.ts`（`API_VERSION`）、`GatewayCore.VERSION`、`scripts/verify-real.mjs` 统一 `1.32.0`；`test/core.test.ts`、`v127/v129/v130/v131.test.ts` 版本断言同步。
- **文档集同步**：新增 `docs/网关端规范/28-常见标准行数治理与领域再拆分研究.md`，文档集 37 篇（00～28 + 插件端 00～06 + 总览）同步至 v1.32；02/06/09/11/12 增 v1.32 增量章节（含不变量 M-11～M-15），README/README.en/docs README/00 索引与 CHANGELOG 增 v1.32 摘要，`doc-manifest.json` `setVersion=1.32` 并新增 `gateway-28`。

### Fixed

- **第三批大文件职责混杂（G-29～G-34）**：patch 校验/收紧判定、面板样式/图标、状态编解码、插件目录规范化、类型契约、路由表从大文件抽离并可直接单测；保持行为零漂移与公开导出兼容。

### Security

- 拆分保持既有安全边界不变：`validatePatch` 仍拒绝 `__proto__`/`constructor`/`prototype` 键且错误信息只含字段路径；`sanitizeHostPluginCatalog` 仍执行来源/阶段白名单与图标 data URL 白名单；`StateStore` 仍保持 8 MiB 上限 + 校验和先验后清洗；HTTP 路由表迁移不改变回环/Host/同源/桌面标记校验与独立读写令牌桶；新增模块未引入宿主/Node 依赖到浏览器侧，零新增运行时依赖，`engines.dsh` 无上界。

## [1.31.0] - 2026-12-24

v1.31 第二批单文件拆分（`feature/v1.31-file-split`）：延续「单文件代码行数——沿着清晰的领域边界和职责边界进行拆分」，从 7 个 800～1200 行主文件中抽离 8 个纯数据/纯校验/展示领域模块；公开导出以兼容再导出保留，运行时行为、策略语义与配置/状态契约不变。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、无新增宿主 API/路由/配置项/持久化字段/定时器/监听器。

### Added

- **配置默认值域** `src/config/defaults.ts`：`DEFAULT_SYNONYMS`（冻结同义词表）、`DEFAULT_WORKSPACE`、`DEFAULT_PERSISTENCE`、`DEFAULT_CONFIG`。
- **工具池校验域** `src/pool/tool-def.ts`：`ManifestResult`/`normalizeKeyword`/`validateManifest`/`AvailabilityResult`/`validateAvailability`/`HostToolDef`/`buildKeywords`/`TAG_RE`/`UNATTRIBUTED_AVAIL_TTL_MS`。
- **国际化数据域** `src/client/i18n/messages.zh.ts` 与 `messages.en.ts`：`ZH_MESSAGES`/`EN_MESSAGES` 文案表（键集合一致）。
- **网关可见集域** `src/gateway/visible-set.ts`：`readHostVisibleNamesFromTools`/`computeVisibleSet`/`mergeVisibleNames`/`addPassThroughScopeVisible`/`buildHostUniverseKey`/`buildDenyKey`（纯集合与宿主快照读取，不写状态/审计/指标）。
- **工作空间矩阵行组件** `src/client/pages/workspaces/matrix-row.ts`：`MatrixRow`/`MatrixRowProps`/`MatrixGroup`（组行四态与工具行徽标/建议操作/三段状态按钮）。
- **配置页纯模型** `src/client/pages/config/model.ts`：`Obj`/`L`/`getPath`/`asText`/`setPath`/`NumSpec`/`NUM_SPECS`/`normalizeNumberDraft`。
- **宿主归属证据域** `src/host/owner-evidence.ts`：`containsIdentifier`/`splitTokens`/`stemToken`/`toolNameTokens`/`isDistinctiveToolName`/`packageTokens`/`prefixScore`/`toolPascalName`/`hasBoundaryAt`/`hasRegistrationStyleMatch`/`hasToolLabelEvidence`/`hasToolDefinitionLiteral`/`hasBacktickQuotedReference` 等纯文本/词法匹配函数。
- **护栏测试** `test/v131.test.ts` 10 条：7 个主文件行数上限（`core.ts ≤ 3000`、`config.ts ≤ 950`、`pool.ts ≤ 900`、`dict.ts ≤ 120`、`Workspaces.ts ≤ 1050`、`Config.ts ≤ 720`、`plugin-owners.ts ≤ 700`）与 8 个新文件 ≤ 500 行、原实现不再重复定义、兼容再导出文本断言、版本一致性 `1.31.0`、visible-set/config-defaults/tool-def/词典/配置页模型行为。

### Changed

- `src/config.ts` 1172 → 898 行：保留 schema 类型、`isOpenAdmission`、`normalizeConfig`、`exportConfig` 与 `PERSISTENCE_LIMITS`；`export { DEFAULT_CONFIG, DEFAULT_SYNONYMS } from './config/defaults.js'` 兼容再导出。
- `src/pool/pool.ts` 1023 → 861 行：`PoolRegistry` 状态机/缓存/持久化不变，导入并再导出校验/关键词 API 与 `ManifestResult`/`AvailabilityResult`/`HostToolDef`。
- `src/client/i18n/dict.ts` 1003 → 84 行：`MESSAGES` 聚合 `ZH_MESSAGES`/`EN_MESSAGES`，`Locale`/`t()`/`setLocale()`/`getLocale()`/`setHostTranslator()`/`subscribeLocaleChange()` 等运行时 API 不变。
- `src/gateway/core.ts` 3009 → 2932 行：`visibleSetOf`/`hostUniverseKey`/`denyKeyOf`/`computeVisible`/`readHostVisibleNames` 改为薄委托；`computeVisible` 仍负责 `presetScopeNames`/`seenHostNames` 状态写入；`VERSION=1.31.0`。
- `src/client/pages/Workspaces.ts` 1115 → 994 行：删除内联 `renderRow`，改为 `h(MatrixRow, {...})`；焦点/跟随/禁用态/建议回调语义不变。
- `src/client/pages/Config.ts` 913 → 686 行：引用 `pages/config/model.ts`，移除未使用 `CONFIG_LIMITS` 直接导入。
- `src/host/plugin-owners.ts` 843 → 669 行：保留宿主 fiber 采集与归属决策，导入证据函数并再导出 `containsIdentifier`/`hasRegistrationStyleMatch`/`hasToolDefinitionLiteral`/`hasToolLabelEvidence`。
- **测试静态断言调整**：`test/conventions.test.ts`、`test/v118.test.ts`、`test/v129.test.ts` 的词典断言改为聚合读取 `dict.ts + messages.zh.ts + messages.en.ts`；`test/core.test.ts`、`v127/v129/v130.test.ts` 版本断言同步 `1.31.0`。
- **版本统一**：`package.json`、`dsh-plugin.json`、`src/contracts.ts`（`API_VERSION`）、`GatewayCore.VERSION`、`scripts/verify-real.mjs` 统一 `1.31.0`。
- **文档集同步**：新增 `docs/网关端规范/27-大文件持续拆分与数据校验域抽离研究.md`，文档集 36 篇（00～27 + 插件端 00～06 + 总览）同步至 v1.31；02/06/09/11/12 增 v1.31 增量章节（含不变量 M-6～M-10），README/README.en/docs README/00 索引与 CHANGELOG 增 v1.31 摘要，`doc-manifest.json` `setVersion=1.31` 并新增 `gateway-27`。

### Fixed

- **第二批大文件职责混杂（G-22～G-28）**：数据表/默认值、校验纯函数、证据匹配、可见集与展示组件从大文件抽离并可直接单测；保持行为零漂移与公开导出兼容。

### Security

- 无新增路由、配置项、持久化字段、定时器或监听器；新增模块无模块级可变状态、数据表只读（`DEFAULT_SYNONYMS` 保持冻结）；校验规则（4 KB 上限、proto 污染键拒绝、受控词表、hints 冲突降级）逐条保持；不扩大权限边界。

## [1.30.0] - 2026-12-24

v1.30 网关核心模块化与文件行数治理迭代（`feature/v1.30-core-modularization`）：按领域边界与职责边界拆分超大单文件，将 `GatewayCore` 的纯判定/投影域与工作空间面板纯模型/展示组件抽出为独立模块，公开 API、策略语义、配置/状态契约与运行时行为保持不变。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、不依赖宿主新 API。

### Added

- **网关核心纯函数域** `src/gateway/`：新增 `preset-scope.ts`（`isPresetAwareActive`/`isPresetToolsetBaseEnabled`/`derivePresetToolset`（G-15 剔除 `I ∪ hostRootTools`）/`isPtcProjectionModel`/`deriveSessionUniverse`）、`hidden-verdict.ts`（`computeHiddenCallVerdict`：阻断码优先级与反馈入队判定，无副作用）、`explain.ts`（`buildToolExplain`）、`discover.ts`（`sanitizeDiscoverText`/`expandQueryTerms`/`searchDiscoverItems`/`listDiscoverItems`）、`tools-command.ts`（`runGatewayToolsCommand` 与 `GatewayToolsCommandHost`/`DiscoveryOutcome`，迁移五类 action、`PTC_BYPASS`/参数校验/legacy 预算与激活/停用结果回传）、`pool-view.ts`（`buildPoolEntries`/`buildPoolPlugins`）、`status-builder.ts`（`buildGatewayStatus` 与 `STATUS_HINT_CAP=16`）。
- **面板工作空间页分层** `src/client/pages/workspaces/`：新增 `model.ts`（`Draft`/`Limits`/`DEFAULT_LIMITS`/`ROW_H`/`VIEWPORT_H`/`cmpStr`/`emptyScope`/`cloneDraft`/`draftFromDetail`/`symDiff`/`countChanges`/`normalizeScope`/`patchFromDraft`/`inDraftScope`/`computePreview`/`groupStateOf`/`stateOf`/`VRow`/`draftDiff`）、`list-bar.ts`（`WorkspaceListBar` 列表工具条）、`scope-editor.ts`（`ScopeEditor` scope 折叠编辑区）。
- **护栏测试** `test/v130.test.ts` 8 条：拆分边界与行数上限（`core.ts ≤ 3100`、`Workspaces.ts ≤ 1250`、10 个新文件 ≤ 400 行、核心不再重复定义已迁移实现）、版本一致性（`1.30.0`）、抽取纯函数行为（G-15 剔除/预快照回退/开关、阻断码优先级/PTC bypass/入队语义、文本净化/同义词扩展）、工作空间纯模型（草稿变更/补丁/差异、本地同构预览冲突与三态分组）。

### Changed

- **核心拆分与清理** `src/gateway/core.ts`：`hiddenCallVerdict`/`explain`/`searchGatewayTools`/`listGatewayTools`/`runGatewayTools`（经 `toolsCommandHost()` 适配）/`poolEntries`/`poolPlugins`/`status`/`presetToolsetFor` 等改为委托纯模块；`feedbackQueue.push`、`hidden_call_blocked`、`discovery_activate_total`/`discovery_deactivate_total` 与 `discovery_activate`/`discovery_deactivate` 审计仍由核心统一执行；移除未使用导入；文件行数 3705 → 3009。
- **工作空间页拆分** `src/client/pages/Workspaces.ts`：删除顶部纯模型与列表工具条/scope 编辑器内联 JSX，改为引用 `workspaces/*`；清理未使用导入；文件行数 1507 → 约 1120。
- **版本统一**：`package.json`、`dsh-plugin.json`、`src/contracts.ts`（`API_VERSION`）、`GatewayCore.VERSION`、`scripts/verify-real.mjs` 期望版本统一至 `1.30.0`；`test/core.test.ts`、`test/v127.test.ts`、`test/v129.test.ts` 版本断言同步。
- **文档集同步**：新增研究文档 `docs/网关端规范/26-网关核心模块化与文件行数治理研究.md`，文档集 35 篇（00～26 + 插件端 00～06 + 总览）同步至 v1.30；02 增模块化增量、06 增测试增量、09 增 TS-09 行数治理进度、11 增模块化不变量 M-1～M-5、12 增模块边界数据结构、README/README.en/docs README/00 索引与 CHANGELOG 增 v1.30 摘要，`doc-manifest.json` `setVersion=1.30` 并新增 `gateway-26`。

### Fixed

- **超大单文件与纯逻辑不可独立验证（G-16～G-21）**：核心与面板按领域边界拆分，纯判定/投影/预览模型可脱离宿主与 DOM 直接单测；未改动任何策略公式、阻断码优先级、副作用顺序或同构预览语义，杜绝拆分漂移。
- **行数治理无回归护栏**：`test/v130.test.ts` 固化行数上限与拆分边界断言。

### Security

- 无新增路由、配置项、持久化字段、定时器或监听器；纯模块无状态且不缓存配置引用，热更新无残留；不扩大权限边界，阻断码优先级与宿主豁免/G-15 剔除逻辑保持一致；`client.js` 182.7 KB（≤320 KB 预算），构建闭包重算 `SHA256SUMS` 通过。

## [1.29.0] - 2026-12-24

v1.29 预设官方工具集最小常驻集迭代（`feature/v1.29-preset-toolset-base`）：解决「当前会话使用 Agent 预设时，预设包含的工具（含频繁调用的 `pwsh`）不在最小可见集、被守卫报 `NOT_ACTIVE`」问题——动态获取会话所用 Agent 预设包含的官方工具集（宿主 `agentPresets.acquireScope(presetId)` 采集的 `hostPresetTools[presetId]`）作为该会话的最小常驻集并入 `baseSet`，其余（根作用域第三方/社区插件、MCP、CUA own/include 等）保持现有 progressive 动态发现/激活与隐藏调用反馈方案。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、不依赖宿主新 API。

### Added

- **预设官方工具集常驻层** `src/policy/base.ts` / `src/policy/decide.ts`：`BaseOptions.presetTools`、`StepContext.presetTools` 透传；在 `open` 准入 ∧ `progressive` ∧ `presetAwareEnabled` ∧ `presetToolsetBaseEnabled` 下将预设官方工具集紧随内部入口并入 `baseSet`，保持宿主顺序、去重、不占 `maxBaseTools` 配额、不受 `isManualOnly` 启发式限制；不可用工具进入 `suspended`，未注册/universe 外/`deactivate` 跳过；`allowEmptyBase=false` 兜底判定改为「基础集仅含内部入口」。
- **预设工具集解析与首步重预置** `src/gateway/core.ts`：`presetToolsetFor(entry)`（宿主映射优先 → 无映射且根作用域已采集时用「预快照 − 根作用域 − 宿主豁免 − 内部入口」近似 → 两者皆无时保守空集）、`presetToolsetBaseActive()`；`setHostPresetTools` 对 `steps===0`、非直通且新映射下 `T(s)` 变化的会话合并预设名进 `presetScopeNames`、撤销旧 restrict（`disposeAdapter`）并 `primeSessionRestriction` 重预置，累计指标 `preset_toolset_reprime_total`；`steps>0` 仅置 `needBaseResolve=true` 下一步增量生效。
- **配置字段** `src/config.ts` / `src/index.ts`：新增 `presetToolsetBaseEnabled: boolean`（默认 `true`，校验错误前缀 `config.presetToolsetBaseEnabled`），接入宿主 Schema 与 `GET/PUT /config`。
- **状态契约增量** `src/contracts.ts` / `src/client/types.ts`：`GatewayStatus.session` 新增可选 `presetToolsetCount`、`presetToolsetApplied`（PTC 直通不上报）、`presetToolsetBaseCount`（`baseSet ∩ activeSet` 中预设工具数）；`API_VERSION` 升至 `1.29.0`。
- **面板闭环** `src/client/pages/Session.ts` / `Config.ts` / `i18n/dict.ts`：会话页绿色 success 徽标「官方工具集常驻 {count}/{total}」（`gateway.session.presetToolset`）与说明 `title`；配置页新增 `presetToolsetBaseEnabled` 开关与内联说明 `gateway.config.presetToolsetBase.note`；中英 i18n 各补 3 键；`explain` 与 `poolEntries` 的 `baseCandidate` 判定传入会话预设工具集。
- **测试与文档**：新增 `test/v129.test.ts` 10 条；`test/v124.test.ts` 预设夹具同步为预设最小集并更新 `minimal`/31 工具场景；新增研究文档 `docs/网关端规范/25-预设官方工具集最小常驻集研究.md`，文档集 34 篇同步至 v1.29（00/01/03/04/06/11/12/13/14/17/18 增补章节 + 全量状态行/变更记录/manifest）；`scripts/e2e-sandbox.mjs` 新增面板 bundle 绑定与 `/config` 默认值检查，`scripts/verify-real.mjs` patch 与配置断言纳入 `presetToolsetBaseEnabled: true`。

### Changed

- **版本统一**：`package.json`、`dsh-plugin.json`、`API_VERSION`、`GatewayCore.VERSION`、`verify-real.mjs` 期望版本统一至 `1.29.0`；`dsh-plugin.json` 描述与 `x-components` 计数勘正为「七标签」。
- **状态与观测**：`status()` 会话视图计算 `presetToolsetCount`/`presetToolsetApplied`/`presetToolsetBaseCount`（`baseSet` 含预设层后 `presetToolsetBaseCount` 随 activeSet 变化）；`runPreStep` 上下文传入 `presetTools`。
- **测试断言**：`test/core.test.ts`、`test/v127.test.ts` 版本断言更新为 `1.29.0`。

### Fixed

- **预设官方工具常驻消失（NOT_ACTIVE）**：`standard`/`cordis`（31 官方工具）与 `minimal`（`pwsh` + `read_image`）会话首步即可见预设包含的官方工具，`pwsh` 等高频工具不再需要隐藏调用反馈才放行；根级第三方工具仍按动态方案在下一步精确反馈解锁。
- **映射晚到导致首请求缺失**：宿主预设映射晚于 `agent/created` 预置到达时，首步前撤销旧 restrict 并按新映射重预置，避免首个模型请求仍看不到 `pwsh`。
- **根作用域插件被误并入最小常驻集（G-15，A/B 沙箱发现）**：实测宿主 `agentPresets.acquireScope(presetId).getAll` 返回「根级插件工具 ∪ 预设官方工具」并集（如 eval 探针插件、`gateway_tools`），初版 `T(s)` 仅剔除内部入口，导致根级第三方插件被常驻且绕过隐藏调用守卫；`presetToolsetFor` 映射分支改为同时剔除 `I ∪ hostRootTools`，根级第三方/社区插件保持隐藏 → `NOT_ACTIVE` → 反馈/发现激活动态方案（新增单测 1 条；`eval:ab` 三臂全部通过）。
- **底层无映射回退安全**：根作用域尚未采集时不把未知第三方工具并入最小常驻集；旧 v1.28 快照恢复后下一步自动重算基础集补入预设官方工具。
- **解释与工具池口径一致**：`explain`/`poolEntries` 的 `baseCandidate` 与 `resolveBase` 同口径（含预设层），不再把常驻的 `pwsh` 标为非基础候选。

### Security

- 预设官方工具集来自宿主自身 `agentPresets.acquireScope(presetId)` 隔离作用域（等价于未安装网关时宿主向该预设会话暴露的工具集），属于宿主授权来源而非提权；映射同时剔除内部入口与根作用域 `hostRootTools`，根级第三方/社区插件不会因预设层进入常驻集；仍受用户 `denied`、工作空间 `custom` 允许/禁止、可用性、会话 universe 与 `deactivate` 约束，PTC 直通会话不施加额外 restrict/guard 裁剪。
- 无新增定时器、监听器、路由或持久化字段；每步新增开销仅为对 ≤512 项预设工具集与 ≤512 项根作用域工具集的一次过滤（O(|T|+|R|)），不改变 restrict/guard 主路径与指纹稳定性；`presetToolsetBaseEnabled` 可热关闭回退只读核心。

## [1.28.0] - 2026-12-24

v1.28 持久化热启停与诊断面板闭环迭代（`feature/v1.28-persistence-lifecycle-diagnostics-ui`）：修复启动时禁用持久化后运行期热启用为静默空操作、`persistence.loaded` 语义失真、关闭审计落盘抹除历史审计、热启用时磁盘旧快照回盖活跃会话等缺口，并把持久化配置范围收敛为单一事实来源、把 v1.27 的诊断快照闭环到运维面板（新增「诊断」标签页与配置页「持久化」分组）。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、不依赖宿主新 API。

### Added

- **持久化热启停状态机** `src/gateway/core.ts`：`persistenceLoaded`（仅加载尝试后置 true）与 `persistenceLoading` 单飞 Promise；`initPersistence()` 禁用态不再假置已加载；`syncPersistenceConfig(prev)` 处理禁用→启用按需加载、启用→禁用先 `flush()` 一次再停写、`cacheEnabled`/`auditEnabled` 热开启；`ready()` 额外等待热启用加载完成。
- **活跃会话内存优先**：`loadPersistence()` 完成后对现存会话置 `restoreChecked=true` 并立即 `persistSessionEntry()`，禁止磁盘旧快照回盖实时状态。
- **面板诊断页** `src/client/pages/Diagnostics.ts`：消费 `GET /api/tool-gateway/diagnostics`，展示日志统计与最近日志（级别筛选、Badge、抑制标注、共享分页）、错误聚合、步骤摘要（最近 20 步）、持久化写盘统计、指标计数器（最多 24 项）；内容签名去重 + `AbortController` 取消 + 首错重试/陈旧快照提示；`app.ts` 新增「诊断」标签（七标签）。
- **配置页「持久化」分组**：`persistence.enabled/cacheEnabled/auditEnabled` 三个开关与 `sessionTtlHours/maxSessionSnapshots/flushDebounceMs` 三个数值项（min/max 直接读取 `CONFIG_LIMITS.persistence`）。
- **客户端 DTO**：`src/client/types.ts` 新增 `DiagnosticsSnapshot / DiagnosticsError / DiagnosticsLogEntry / StepSummary / DiagnosticsLogLevel` 与 `GatewayStatus.gateway.errors?`；`API.diagnostics` 端点常量。
- **测试与文档**：新增 `test/v128.test.ts` 6 条；新增研究文档 `docs/网关端规范/24-持久化热启停与诊断面板闭环研究.md`，文档集 33 篇同步至 v1.28（同步更新 00/01/04/12/13/14/23）。

### Changed

- **持久化配置 SSOT**：`CONFIG_LIMITS` 新增 `persistence` 范围，`src/config.ts` 删除本地 `PERSISTENCE_LIMITS` 副本改为引用同源常量。
- **`persistence.loaded` 语义**：由「初始化流程完成」修正为「持久化存储实际完成加载尝试」——禁用态返回 `false`，热启用加载后返回 `true`（`status()` 与 `diagnostics()` 一致）。
- **审计 provider**：`auditEnabled=false` 时返回加载完成时的磁盘审计快照 `loadedAudit`（而非空数组）；热开启时与内存审计合并恢复，防止任一方向相互覆盖。
- **样式**：`ui.ts` 新增 `.tg-diag-metrics` / `.tg-diag-metric` 纯令牌样式类（无硬编码颜色、字号行高配对）。
- **脚本**：`scripts/e2e-sandbox.mjs` 与 `scripts/verify-real.mjs` 新增「面板产物包含诊断标签页与 `/diagnostics` 绑定」检查；`verify-real.mjs` 期望版本升至 `1.28.0`、宿主基线注释更新为 `0.3.0-rc.5+`。
- **版本与测试断言**：`package.json`、`dsh-plugin.json`、`API_VERSION`、`GatewayCore.VERSION` 统一 `1.28.0`；`test/core.test.ts`、`test/v127.test.ts` 版本断言同步。
- **客户端产物压缩**：`vite.client.config.mjs` 切换 `minify: 'oxc'`、`scripts/build-client.mjs` 不再 `vp fmt` 展开压缩结果、`vite.config.ts` fmt 忽略 `**/client.js`；`client.js` 由 344.7 KB 降至 181.4 KB（gzip 49.5 KB），320 KB 预算护栏保持不变。

### Fixed

- **热启用持久化静默无效**：修复启动时 `persistence.enabled=false`、运行期经 `PUT /config` 改为 `true` 后永不加载/落盘的问题。
- **历史审计被空集覆盖**：修复 `auditEnabled=false` 启动时首次刷盘以 `audit: []` 抹除磁盘既有审计的问题。
- **活跃会话被旧快照回盖**：修复运行期热启用持久化时磁盘旧快照覆盖在途会话步数/解锁/禁用状态的问题。

### Security

- 诊断页仅展示既有脱敏诊断快照（日志字段经 `redactText`、错误摘要不含 `agentId`/绝对路径、步骤摘要不含消息原文与参数），不新增敏感面与路由。
- 诊断页日志分页（20/50/100）与步骤固定 20 行、指标最多 24 项渲染，避免大快照造成 UI 卡顿；热切换不新增定时器或常驻任务。

## [1.27.0] - 2026-12-24

v1.27 统一日志与错误观测体系迭代（`feature/v1.27-logging-observability`）：补齐“错误契约完善但日志/观测链路不完善”的缺口，实现统一结构化日志、统一脱敏、错误聚合与诊断快照、步骤摘要与抖动告警、HTTP 请求 ID 与桥错误回调，并接通此前未使用的指标配置。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、不依赖宿主新 API。

### Added

- **共享脱敏** `src/shared/redact.ts`：`redactText(input, maxLen)` 去除控制字符、压缩空白、脱敏 Bearer/Basic 令牌、token/secret/password/api_key/authorization/cookie 键值、Windows/UNC/POSIX 绝对路径（`<path>` / `<redacted>`）并按上限截断；`safeToken` 限定 `[A-Za-z0-9_.:-]`。
- **统一日志** `src/shared/logger.ts`：`GatewayLogger` 支持 debug/info/warn/error、字段上限 12 与值上限 120、固定窗口限流（默认 60s/20 条，跨窗口保留 `suppressed` 计数）、10..2000 可配环形缓冲（默认 200）、宿主 `LogSink` 按级别转发与逐级回退、`recent/stats/levelSummary/sinked`。
- **步骤摘要** `src/metrics/steps.ts`：`StepBuffer` 记录每步摘要，滚动 20 步统计 `changed`，超过 `churnWarnPer20Steps` 且满足 20 步冷却时回调 `onChurn`；`recent/stats` 输出缓冲与窗口统计。
- **诊断契约** `src/contracts.ts`：新增 `DiagnosticsError`、`StepSummary`、`DiagnosticsSnapshot`；`GatewayStatus.gateway.errors?`；`ToolGatewayService` 新增可选 `diagnostics?()` 与 `recordError?(scope, err, code?)`。
- **HTTP 诊断与请求 ID**：新增 `GET /api/tool-gateway/diagnostics`（缺失诊断能力返回 503 `GW-E-604`）；所有响应携带 `x-request-id`；`BridgeDeps.onHttpError`、`MountBridgeOptions.onHttpError/onRouteError` 可选回调。
- **测试与文档**：新增 `test/v127.test.ts` 9 条；新增研究文档 `docs/网关端规范/23-统一日志与错误观测体系研究.md`，文档集 32 篇同步至 v1.27。

### Changed

- **核心观测**：`GatewayCore` 持有 `log` 与 `stepBuffer`，构造时绑定 `audit.logToHost`、`metrics.stepBufferSize`、`metrics.churnWarnPer20Steps`（接通死配置）；`onPreStep` 记录步骤摘要并在抖动时写 `churn_warning_total` 指标、审计 `churn_warning` 与告警日志；`recordError` 聚合最多 32 组错误并输出 `errors_total{scope}` 与限流日志；`status().gateway.errors` 返回最近 5 组；`diagnostics()` 汇总指标/错误/步骤/日志/持久化统计；`dispose` 超时与完成输出结构化日志。
- **入口与桥接线**：`src/index.ts` 将宿主 `ctx.logger` 作为 `logSink` 注入，启动记录 `gateway_started`、结束记录 `gateway_stopped`，各事件 `catch` 统一调用 `recordError`，桥错误回调接为 `http_errors_total` 与 warn/error 日志；`registerBridge` 失败回调 `onRouteError`。
- **审计脱敏**：`AuditLog.sanitize` 与 `cloneEvent` 对自由文本统一 `redactText(v, 80)`，查询/导出/恢复均经过脱敏；保持 32 键上限与原型/敏感键过滤。
- **持久化失败观测**：`StateStore` 新增 `onWriteFailed(failures)` 回调，写失败重排程后触发核心错误登记。
- **版本与清单**：`package.json`、`dsh-plugin.json`、`API_VERSION`、`GatewayCore.VERSION` 统一 `1.27.0`；`dsh-plugin.json` 增加 diagnostics 路由声明；`scripts/verify-real.mjs` 期望版本同步；桥路由注册 14 条（13 exact + 1 prefix）、逻辑路由 20 条。

### Fixed

- **死配置未接通**：`metrics.stepBufferSize` 与 `metrics.churnWarnPer20Steps` 此前仅为配置字段无实际行为，现分别驱动 `StepBuffer` 缓冲上限与抖动阈值。
- **日志限流静默丢弃**：跨窗口时保留上一窗口被抑制条数并在下一条输出附带 `suppressed=N`，不再静默丢失计数。
- **未知桥异常可追踪**：非 `BridgeError` 异常记录 `http_bridge` 作用域错误与请求 ID，不再只返回通用 500。

### Security

- 日志、错误摘要、诊断快照与审计 detail 全链路脱敏本机绝对路径、Bearer/Basic 令牌及敏感键值；事件名/字段键白名单并去除控制字符，防日志注入。
- 诊断端点仅输出脱敏摘要与计数，不含原始错误对象、堆栈、工具 schema、配置原文或 `agentId` 原文；未知桥异常只返回固定 500 文案 `GW-E-604`。
- 日志限流 + 环形缓冲 + 错误表 32 组上限 + 字段/长度上限，防止日志风暴与内存滥用；宿主 logger 抛错被隔离，不影响主流程。

## [1.26.0] - 2026-12-23

v1.26 性能、安全与优雅退出加固迭代（`feature/v1.26-performance-security`）：解决 v1.25 `dispose()` 无上限等待在慢盘/挂起任务时可能拖过宿主 10s 桌面更新优雅退出窗口的问题，并系统优化持久化写放大、批量可用性刷新、缓存与审计热路径、HTTP 序列化与安全响应头。`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界，零运行时依赖、不依赖宿主新 API。

### Added

- **关闭预算**：`GatewayCoreOptions.disposeBudgetMs`（默认 4000ms，clamp 20..8000）与 `settleWithin(promise, ms)`（unref 定时器、超时返回而不抛错）；`dispose()` 阶段一在途任务最多等待 50% 预算，阶段二并行 `flushUsage()` 与 `stateStore.flush()` 共享剩余预算；超时记 `dispose_pending_timeout_total / dispose_flush_timeout_total / dispose_timeout_total`，观测 `dispose_ms`；`stateLoaded=false` 时禁止覆写磁盘状态。
- **池缓存合并导出**：`poolCacheTimer` 50ms 定时合并 `exportCache()`，dispose 时清理并强制导出。
- **持久化观测**：`GatewayStatus.gateway.persistence`（及客户端类型）新增可选 `writes / writeFailures / coalesced / lastWriteMs / bytes`；`StateStore.stats()` 返回统计。
- **测试与文档**：新增 `test/v126.test.ts` 10 条；新增研究文档 `docs/网关端规范/22-性能安全与优雅退出加固研究.md`，文档集 31 篇同步至 v1.26。

### Changed

- **StateStore 重写加固**：会话快照按忽略 `updatedAt` 的内容指纹去重（仅时间戳变化刷新内存 TTL，不标记脏/不写整文件）；`flush()` 单飞合并并发脏状态并统计 `coalesced`，写失败保留脏并重调度；自适应防抖 `clamp(max(base, lastWriteMs*3), 50, 5000)`；写盘不再重读解析主文件，以 `mainKnownValid` 决定是否轮转 `.bak`；`load()` 单飞；启动清理 10 分钟前 `.gateway-state.<pid>.<rand>.tmp`；临时文件 `wx` 独占创建；备份目标若为符号链接/非普通文件先移除。
- **池与缓存性能**：`reportAvailabilityBatch` 以 `batchDepth` 抑制中间刷新，批次结束/批量撤销各只刷新一次，消除 O(N²) 快照重建；未归属可用性缓冲上限改为 `max(1024, records.size*2)`；`loadCache` 校验 `derived/tokens` 类型并先按快照规模扩容；`rebuild` 在新增记录前预扩容并按记录集合更新后 `rescheduleCache()`；`TtlLruCache.stats(maxScan)` 热路径限扫 32 条，`buildSnapshot` 使用 `stats(32)`。
- **HTTP 与审计**：`sendOk` GET 自动 ETag 路径单次序列化，非 GET 响应体单次 stringify；所有响应新增 `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'`、`Cross-Origin-Opener-Policy: same-origin`、`X-Permitted-Cross-Domain-Policies: none`；`AuditLog.query()` 按 `revision` 缓存分面并返回克隆。
- **版本**：`package.json`、`dsh-plugin.json`、`API_VERSION`、`GatewayCore.VERSION` 统一升至 `1.26.0`；`scripts/verify-real.mjs` 期望版本同步。

### Fixed

- **校验和与清洗顺序缺陷**：先对原始 `raw.data` 校验 checksum，再执行 `sanitizeSessionSnapshot` 白名单投影与 `sanitizeAuditEvent` 截断，避免超长审计 detail 被截断后误判文件损坏；`sanitizeAuditEvent` 新增 32 键上限并过滤 `__proto__ / constructor / prototype` 及敏感路径键。
- **大工具池缓存恢复淘汰**：修复持久化池缓存恢复后首次 `rebuild` 以旧 `records.size=0` 调用 `rescheduleCache()` 将 >512 工具缓存缩容淘汰的问题。
- **DSH 桌面更新优雅退出超时风险**：dispose 总耗时有界（默认 ≤4s），不再因在途任务或慢盘 fsync 拖过宿主 10s 宽限期而出现 `shutdown acknowledged false` / `graceful deadline exceeded true`。

### Security

- 状态文件/备份/临时文件全链路拒绝符号链接与非普通文件；临时文件用 `wx` 独占创建，写失败即删，启动清理 10 分钟前残留临时文件；读取 Buffer 长度二次复核 ≤ 8 MiB。
- 审计 `detail` 限制 32 键 × 80 字符，过滤 `__proto__ / constructor / prototype` 及敏感路径键；池缓存加载校验结构并限制 derived/tokens 条数。
- HTTP 所有响应新增严格 CSP（`default-src 'none'; frame-ancestors 'none'; base-uri 'none'`）、`Cross-Origin-Opener-Policy: same-origin` 与 `X-Permitted-Cross-Domain-Policies: none`。

## [1.25.0] - 2026-12-23

v1.25 动态容量与持久化缓存迭代（`feature/v1.25-dynamic-capacity-persistence`）：消除工具池与工具相关列表的固定容量上限，改为“默认不限 + 正数软下限动态扩容 + 高安全护栏”；新增 `<DSH_HOME>/tool-gateway/gateway-state.json` 原子持久化与 TTL-LRU 缓存，持久化会话快照、池缓存与审计事件，支持冷恢复与热重载。`engines.dsh` 保持 `>=0.2.3-alpha.2` 且不设上界，全部新增逻辑不依赖宿主新 API，保持零运行时依赖。

### Added

- **工具池无截断动态容量**：`maxPoolTools` 默认改为 `0`（不限，范围 0–100000）；正数仅作软容量，工具数超出时自动扩容（`capacity=max(cfg,N)`、`capacityExpanded=true`），`rebuild` 不再 `slice` 裁剪工具，`overflow` 恒为 0、`overflowNames` 保持兼容空数组；`shared/limits.ts` 新增 `effectivePoolCapacity` 与 `effectivePinnedLimit / effectiveDeniedLimit / effectiveScopeToolsLimit / effectiveSessionDeniedLimit / effectiveProfileTextBytesLimit`。
- **TTL-LRU 缓存子系统**：新增 `src/shared/lru.ts`（O(1) 均摊 `Map` LRU + TTL + `resize/entries/stats`）；工具池派生元数据与 token 估算缓存由无界 `Map` 迁移为容量随池规模动态调整的 TTL-LRU，导出/加载缓存快照，`status.pool.cache` 暴露命中/未命中/过期/淘汰/容量。
- **状态持久化 `StateStore`**：新增 `src/storage/state-store.ts`，单文件 `gateway-state.json`（schemaVersion 1）+ `.bak` + canonical SHA-256 校验和 + 临时文件/fsync/rename 原子写 + 8 MiB 护栏 + 防抖写链 + 非符号链接检查；支持主文件损坏回退 `.bak` 与 reset 降级；保存会话快照、池缓存与审计事件，支持 TTL 与最大快照数裁剪。
- **配置 `persistence`**：新增 `{enabled,cacheEnabled,auditEnabled,sessionTtlHours,maxSessionSnapshots,flushDebounceMs}`（默认 `true,true,true,168,512,400`）；`enabled=false` 退回纯内存模式；Schema 与 `normalizeConfig` 校验范围并纳入配置白名单。
- **冷恢复与热重载**：`SessionRuntime.restoreChecked/restoredFromDisk`；`GatewayCore.init()` 先加载持久化再初始化工作空间；`onAgentCreated/onPreStep` 按 `agentId` 恢复会话 active/denied/deactivated/manual/feedback/queue/workspace/steps/计数等状态，恢复后首步预置并集保留已解锁工具并继续对账；`dispose()` 强制 flush 池缓存与状态文件；会话内存淘汰与容量上限解耦。
- **契约与界面**：`GatewayStatus.gateway.persistence`、`pool.capacity/capacityExpanded/cache`、`sessions[].restored`；总览页“池容量”显示 `∞` 或动态容量（扩容 `+`）；`dsh-plugin.json` 数据写权限说明同步 `gateway-state.json`；新增研究文档 `docs/网关端规范/21-动态容量与持久化缓存研究.md` 并同步文档集 30 篇、`scripts/check-release.mjs` 运行时数据隔离扫描覆盖 `gateway-state*.json`。

### Changed

- 工具相关容量从固定值改为动态/安全护栏：`SESSION_MAX_DENIED=4096`、`PROFILE_MAX_PINNED=4096`、`PROFILE_MAX_DENIED=4096`、`PROFILE_MAX_SUPPRESSED=512`、`SCOPE_MAX_PLUGINS=512`、`SCOPE_MAX_TOOLS=4096`；`maxSessions` 上限 1024、工作空间档案上限 256、存储上限 4 MiB、档案文本 256 KiB；反馈队列上限 `max(64,N)`；`gateway_tools.tools` 移除每次 2000 项截断（仅校验合法名并去重）；活跃 Agent 跟踪取消 64 截断，由 disposed 事件清理。
- `GatewayCore` 版本 `VERSION`、`API_VERSION`、`package.json`、`dsh-plugin.json` 统一升至 `1.25.0`；`docs/doc-manifest.json` `setVersion=1.25`。
- `AuditLog` 支持 `restore/allEvents/onChange`，持久化采用按需 provider，避免每次写入复制整表；审计恢复按当前留存策略收敛并按 `ts|kind|actor|tool|reasonCode` 去重。

### Fixed

- **容量上限导致的功能边界**：300+ 工具宿主不再出现工具池被裁剪至 500、会话禁用上限 64 被顶回、反馈队列/批量激活/隐藏调用列表被截断、工作空间 pinned/denied/scope 固定上限过小等容量缺口。
- **重启/热重载状态丢失**：插件 dispose 重载或会话内存淘汰后，活跃/禁用/手工解锁/反馈队列/工作空间绑定与审计历史可从磁盘恢复，避免解锁工具丢失与重复探索；主文件损坏可回退 `.bak` 并暴露 `degraded` 状态。
- **陈旧缓存**：派生元数据缓存携带同义词/标签/描述签名，失配即重算；token 缓存以 `defDigest` 为稳定键，工具定义变更自动失效。

### Security

- 状态文件仅写插件数据目录，拒绝符号链接/非普通文件/超限文件（8 MiB），目录/文件尽量 0700/0600；SHA-256 校验和 + `.bak` 防截断/损坏；快照加载做工具名正则、类型、长度、有限性白名单校验，审计事件字段白名单并过滤敏感键；不保存工作区原始路径与工具参数。
- 不接入任何强制宿主新 API，不引入运行时依赖；`persistence.enabled=false` 时不读写状态文件；读写失败均 fail-soft，不阻塞会话主流程。

### Verification

- `pnpm run gate`：通过（141 文件格式化、92 文件 lint 0 警告、`compat:check` 通过且 floor `>=0.2.3-alpha.2` 无上界、`selfcheck` 1.25.0 通过、双 TS 工程类型检查、22 测试文件 258 条全部通过、覆盖率 Stmts 89.37% / Branch 82.83% / Funcs 91.90% / Lines 93.80%、`client.js` 320.0 KB / 320 KB、`docs:check` 30 篇 0 warning、`release:check` 54 闭包文件并更新 SHA256SUMS）。
- 沙箱 `pnpm run e2e:sandbox`：35/35 通过；真实 DSH 0.3.0-rc.4 隔离 profile 下 `policy=progressive admission=open baseTokens=1041 saved=11407`，配置热更新/持久化/重启保持通过，profile patch 含 `persistence` 默认配置（`sessionTtlHours=168`、`maxSessionSnapshots=512`、`flushDebounceMs=400`）。
- 真机 `pnpm run verify:real`：34/34 通过；版本/API `1.25.0/1.25.0`，`degraded=false`，`admissionPolicy=open`、`baseTokens=1091`、`saved=11419`，池 38 工具、插件目录 18 组（244 条目录项），配置经官方 configEditor 热更新/持久化通过。
- A/B 冒烟 `pnpm run eval:ab -- --runs=1 --sets=minimal`：28/28 通过；工具 token cl100k 7926→1677（-78.85%），请求 token 31071→13489（-56.59%），自适应发现/激活/执行与未激活拦截闭环通过。

## [1.24.0] - 2026-12-23

v1.24 去硬预算与开放准入迭代（`feature/DSH-34-open-admission-minimal-injection`）：依据文档 20 的事故复盘，取消默认工具数量与 token 预算对工具准入的硬限制，改为“最小初始注入 + 开放准入 + 需求驱动自动放行”，修复真实 `cordis` 310 工具会话 11 槽位占满后的 `BLOCKED_BY_MAX_ACTIVE` 死锁、宿主强制可见工具被误判为 `PRESET_SCOPE_BLOCKED`、恢复会话首请求短暂泄漏全量工具三类缺口。`engines.dsh` 保持 `>=0.2.3-alpha.2` 且不设上界，全部新增宿主接口可选、只读、fail-soft。

### Added

- **开放准入策略**：`Config` 新增 `admissionPolicy: 'open' | 'legacy-cap'`（默认 `open`），`src/config.ts` 导出 `isOpenAdmission(cfg)`；`open` 模式 `Eligible(x) ⇒ activate(x)` 成功/幂等，不产生 `BLOCKED_BY_MAX_ACTIVE` / `BLOCKED_BY_TOKEN_BUDGET`，预算字段降级为观测；`legacy-cap` 显式保留 v1.23 硬上限语义供兼容回归。
- **最小官方只读核心注入**：`src/pool/derive.ts` 新增 `pickOfficialCoreAutoBase`，基于宿主插件目录 `origin === 'official'` 动态标记（`PoolRegistry.setOfficialPlugins` / `ToolRecord.official`），按 read/file/search/media 角色去重选择最多 4 个只读核心（read 1、image-read 1、file-search 2），排除 write/shell/destructive/web/agent 等标签；不维护静态工具名表，不注入第三方 search/web/read 兜底。
- **需求驱动自动放行**：隐藏调用反馈队列上限提升至 64，下一步精确放行被阻塞的工具并写入 `feedbackActivated`，不扩展同标签/同插件工具；任务文本关键词/标签候选在 `open` 下只生成 `candidateHint` 建议，不写入 `activeSet`；频率晋升仅 `legacy-cap` 保留。
- **`gateway_tools deactivate` 与状态口径**：新增 `deactivate` 动作与 `DEACTIVATED` / `ALREADY_INACTIVE` / `INTERNAL_PROTECTED` 结果码，释放的槽位本会话不自动回填、显式 `activate` 可撤销；`activate` 支持最多 2000 个工具/次；状态新增 `admissionPolicy`、`budgetEnforced`、`modelVisibleCount`、`hostExemptVisibleCount/Names`、`activationSources{base,manual,feedback}`，`activeCount`/`visibleCount` 与模型可见口径拆分。
- **宿主豁免与首步预置修复**：`refreshHostExemptNames` 直接采集宿主仍可见但不在期望可见集的工具（覆盖异步/未入池的 `cua_run_code`）；`open` 会话在 `agent/created` 后与首步前提前施加 restrict，首步预置包含 `base ∪ pinnedEff ∪ internalNames` 并排除 `deactivated`，避免恢复会话首请求全量泄漏。
- **界面与文档**：总览页新增准入徽标、开放准入观测模式（无红色超预算阻断）、模型可见/宿主豁免与激活来源；会话页新增“模型可见与宿主豁免”卡片；配置页新增 `admissionPolicy` 选择并将兼容预算字段折叠到 `<details>`；中英文 i18n 同步；文档 20 从研究稿转为实现基线并同步 01/03/04/11/12/13/14/18/19/20 与 `docs/README.md`。

### Changed

- `GatewayCore` 版本 `VERSION`、`API_VERSION`、`package.json`、`dsh-plugin.json` 统一升至 `1.24.0`；`docs/doc-manifest.json` `setVersion=1.24`。
- 默认 `open` 下 `effectiveToolBudget` / `effectiveTokenBudget` 为 0，`overBudget` 恒为 false，`TOKEN_WARN` 不再产生；工作空间视图仅在 `legacy-cap` 计算 `WORKSPACE_PINNED_OVER_BUDGET`。
- `workspace/view.ts` 配置签名纳入 `admissionPolicy`，热切换该字段会使相关视图重建；`onAgentPresetSelected` 首步前重置同时清空 `deactivated` / `manualActivated` / `feedbackActivated`。

### Fixed

- **会话死锁**：修复真实 `cordis` 310 工具会话基础集 7 + 动态预算 11 被长文本关键词与隐藏反馈占满后，`pwsh/write/edit/apply_patch/glob/grep/subagent/workflow` 全部 `BLOCKED_BY_MAX_ACTIVE` 且无 `deactivate` 可释放的死锁。
- **宿主豁免误判**：修复 `cua_run_code` 等宿主 own/include 强制可见工具因尚未入池在 guard 中返回 `PRESET_SCOPE_BLOCKED` 的问题；用户/工作空间禁止仍优先返回 `USER_DENIED`/`WORKSPACE_DENIED`。
- **恢复会话泄漏**：修复会话恢复或工具清单热变化时首个 `request/header` 短暂暴露全量工具（真实取证 313 工具）的问题。
- **长文本噪音注入**：修复任务文本包含 `github`、`知识库`、`git`、`测试`、`发布` 等词时自动注入 `mcp__github__*`、`dsh_kb_*`、`gitkb_*`、`env_*`、`runtime_*` 等无关工具的问题。

### Security

- 开放准入不放宽任何安全边界：`denied` / 工作空间 `denied` / `scope` / `PRESET_SCOPE_BLOCKED` / `UNAVAILABLE` / `MANUAL_ONLY` / `NOT_REGISTERED` 仍优先于激活；内部入口 `gateway_tools` / `gateway_status` 禁止 `deactivate`（`INTERNAL_PROTECTED`）；`deactivate` 仅释放本会话激活并记录 `discovery_deactivate` 审计；官方核心选择仅依据宿主目录动态来源，不信任工具自报名称或描述。

### Verification

- `pnpm run gate`：通过（137 文件格式化、89 文件 lint 0 警告、双 TS 工程类型检查、21 测试文件 253 条、覆盖率 Stmts 90.33% / Branch 83.67% / Funcs 92.98% / Lines 94.37%、`client.js` 319.2 KB / 320 KB、29 篇文档 0 warning、`release:check` 52 闭包文件）。
- 沙箱 `pnpm run e2e:sandbox`：35/35 通过；真实 DSH 0.3.0-rc.4 临时 `DSH_HOME` 下 `admissionPolicy=open`、`baseTokenEstimate=1043`、`estimatedTokenSaved=11407`，配置热更新/持久化/重启保持通过。
- 真机 `pnpm run verify:real`：34/34 通过；版本/API `1.24.0`，`admissionPolicy=open`、`baseTokenEstimate=1093`、`estimatedTokenSaved=11419`，插件目录 17 官方 + 1 已安装；真实探针确认官方核心命中 `read/read_image/glob/grep`（`baseCandidate=true`），最小基础集 5 个工具。
- A/B 冒烟 `pnpm run eval:ab -- --runs=1 --sets=minimal`：28/28 通过；工具 token 7926→1681（cl100k，-78.79%），请求 token 31071→13492（-56.58%），自适应发现/激活/执行与未激活拦截闭环通过。

## [1.23.0] - 2026-12-23

v1.23 预设作用域闭环迭代（`feature/DSH-33-preset-scope-closure`）：复核 v1.22 预设感知工作集全链路，修复作用域外工具经活跃集对账/反馈队列/关键词自动解锁旁路、真实 PTC 投影因根工具误判且 `run_code` 被全局基础集隐藏、首步前预设切换残留晋升与计数、`agentPresets` 服务晚就绪与 Symbol ScopeKey 兼容、总览预算口径仍静态五类缺口，并同步配置页/会话页/总览页与文档集。`engines.dsh` 保持 `>=0.2.3-alpha.2` 且不设上界，新增宿主调用全部可选、只读、fail-soft。

### Added

- **预设作用域全链路约束**：`src/policy/decide.ts` 新增 `inUniverse`，seed 合并前过滤；活跃集对账移除作用域外工具并记录 `preset_reconcile`；`feedbackQueue` 作用域外返回 `PRESET_SCOPE_BLOCKED` 终态且不保留；`scoreCandidates` 传入 `presetUniverse`，`src/policy/keywords.ts` 新增 `ScoreOptions.presetUniverse` 跳过作用域外工具，阻断关键词自动解锁。
- **PTC 投影直通模式**：`GatewayCore.isPtcProjection(entry)` 仅看预设专属工具（排除内部入口、根作用域 `team_task_*`、宿主豁免），优先使用 `hostPresetTools` 映射、映射为空回退快照；`markPtcBypass` 记录 `preset_ptc_bypass_total` 与 `preset_ptc_bypass` 审计；`runPreStep` 每步只读记录 `activeSet=宿主可见已注册工具`、清空 base/promoted/queue/有效预算并记 `ptc_bypass_steps_total`；`primeSessionRestriction`/`runPreStep`/`applyVisibility` 跳过或撤销 restrict；guard 放行程序内原生绑定但保留 `USER_DENIED`/`WORKSPACE_DENIED`/`WORKSPACE_SCOPE_BLOCKED`；`isDiscoverableInSession` 仅允许 `activeSet`，`gateway_tools activate` 返回 `PTC_BYPASS`；`status.session.ptcBypass` 与总览/会话徽标同步。
- **宿主服务动态探测与健壮性**：`src/index.ts` 改为 `getAgentPresets()` 每次动态重探测并监听 `host.inject(['agentPresets'], ...)` 触发重新采集；`src/host/tool-scopes.ts` `acquireScope` 键放宽为任意非空 ScopeKey（对象/Symbol），预设 id 安全字符集 ≤64、采集上限 64，仅 `composedPreset`/`presetForSession` 的形态也可解析。
- **配置/契约/UI**：`ReasonType` 新增 `preset_reconcile`、`GatewayStatus['session']`/客户端 `SessionView` 新增 `ptcBypass`、客户端原因标签新增 `preset_reconcile` 与 `PTC_BYPASS`；总览预算改用有效动态预算并新增动态/固定徽标、有效上限与静态硬上限说明、动态常驻数与功能开关徽标；会话页预设徽标显示作用域工具数与 PTC 直通态；配置页新增三项内联说明；中英文 i18n 同步。
- **测试与文档**：新增 `test/v123.test.ts` 6 条；新增 `docs/网关端规范/19-预设作用域闭环与PTC直通.md`（共 28 篇），同步 01/03/04/08/11/12/13/14/15/16/17/18 号文档、`doc-manifest.json`、`docs/README.md` 与根 README。

### Changed

- `onAgentPresetSelected` 首步前切换时清空 `ptcBypass`、`callCounts`、`promotedTools`、有效预算与 `overBudget`；关闭 `presetAwareEnabled` 时已直通 PTC 会话保持直通避免热切误裁剪；首步后忽略切换。
- `AgentPresetsFace.acquireScope` 键类型改为 `unknown`；`resolveAgentPresets` 可用条件改为 `(list ∧ acquireScope) ∨ composedPreset ∨ presetForSession`。
- 版本统一升至 `1.23.0`（`package.json`/`dsh-plugin.json`/`API_VERSION`/`VERSION`/`EXPECTED_VERSION`/`test/core.test.ts`）；文档清单版本升至 `1.23`。

### Fixed

- **作用域外旁路（G-1）**：活跃集对账、反馈队列、候选打分、关键词自动解锁全链路受 `presetUniverse` 约束，避免作用域外工具被关键词解锁或残留 active 后走 guard 快速放行。
- **PTC 投影误判与 `run_code` 隐藏（G-2）**：真实宿主 PTC 会话含 `team_task_*` 根工具时仍能识别；识别后不再因 `U=null` 回退全局自动基础集而隐藏 `run_code`。
- **预设切换状态残留（G-3）**：旧预设的晋升集、调用计数与有效预算不再跨预设残留。
- **宿主服务生命周期与兼容（G-4）**：仅提供 `composedPreset`/`presetForSession` 的宿主可解析预设；晚就绪/热替换的 `agentPresets` 服务自动重探测采集；Symbol ScopeKey 不再被丢弃。
- **总览预算口径（G-5）**：总览预算仪表优先采用 `session.budgetTools/budgetTokens`，展示动态有效上限与静态硬上限差异。

### Security

- 全链路作用域封锁堵住作用域外工具经关键词/活跃集残留旁路；PTC 直通保留用户/工作空间显式禁止与 custom 范围限制，discovery 仅返回当前可见工具，activate 拒绝修改状态。
- 宿主预设接口继续只读、可选、try/catch fail-soft；采集上限 64 预设、预设 id 安全字符集校验；预设映射缺失回退快照，两者皆无保守不过滤；不写宿主预设文件，不提高宿主版本下界。

### Verification

- 单测：20 个测试文件 239 条全部通过（含 `test/v123.test.ts` 6 条）；覆盖率 Stmts 90.41% / Branch 83.76% / Funcs 92.97% / Lines 94.38%；`pnpm run gate` 全绿（135 文件格式、88 文件 lint 0 warning、compat `>=0.2.3-alpha.2` 无上界、selfcheck 22 项、双 tsconfig typecheck、build、pack:check 6 组、docs:check 28 篇 0 warning、release:check 52 个闭包文件并重算 `SHA256SUMS`）；`lib/index.js` 375.75 KB（gzip 103.22 KB）、`lib/contracts.js` 0.14 KB、`client.js` 310.9 KB（≤320 KB）。
- 先沙箱后真机：沙箱 `pnpm run e2e:sandbox` **35/35**（默认 progressive、`baseTokens=1296`、`saved=11103`、动态目录 18 插件/1 已安装、`agentPresets`/`workspaceRegistry` 就绪）；真机 `pnpm run verify:real` **34/34**（DSH 0.3.0-rc.4、`1.23.0/1.23.0`、`degraded=false`、`baseTokens=1119`、`saved=11342`、工具池 38、`/pool/plugins total=244 installed=1`、`/workspaces {supported:true,synced:0}`）。
- 真实宿主预设 A/B 冒烟（`--sets=minimal --arms=baseline,progressive --runs=1`）：`ANIC_EVAL_PRESET=standard` 首请求 35/8 工具（`cl100k` 7926/1820，-77.04%）、请求总 token 31071/13899（-55.27%），21/21 通过；`ANIC_EVAL_PRESET=minimal` 首请求 5/3 工具（`cl100k` 1273/1174，-7.78%），21/21 通过；`ANIC_EVAL_PRESET=ptc` 两臂均只暴露 `run_code`（1/1 工具、`cl100k` 889/889、请求 token 27987/28131、稳态指纹一致、无 `gateway_tools` 注入、合成工具不可见），17/17 通过，证明 PTC 直通不裁剪 `run_code` 且不越权注入。
- `docs/check-docs.mjs`：28 篇 0 warning。

## [1.22.0] - 2026-12-23

v1.22 预设感知迭代（`feature/DSH-32-preset-aware-dynamic-budget`）：基于 DSH 官方 `agentPresets` API 实测结果，让网关继承会话 Agent Preset 的真实工具作用域来配置最小工具集、发现候选与守卫边界；支持会话内工具按调用频率阈值动态晋升常驻；以当前基础集体量计算动态有效预算并保持静态上限；同步契约、配置页/会话页 UI、文档集与评估探针。`engines.dsh` 保持 `>=0.2.3-alpha.2` 且不设上界，新增宿主 API 全部可选只读、fail-soft。

### Added

- **预设作用域采集与解析**：`src/host/tool-scopes.ts` 采集每个预设作用域工具名与根作用域工具（`presetTools`/`rootTools`），新增 `resolveAgentPresetId`（`composedPreset` → `presetForSession` → 对象字段，64 字符安全集校验）；`src/index.ts` 监听 `agent-preset/selected` 并在首步前切换时重置会话限制。
- **会话预设作用域算子**：`GatewayCore.setHostPresetTools`、`refreshSessionPreset`、`captureSessionUniverse`、`sessionUniverseFor`、`isInSessionUniverse`、`onAgentPresetSelected`；作用域 `U(s)` 合并预快照、预设映射、根工具、宿主豁免与内部入口；`chat` 无核心时 `pickPresetAutoBase` 回退最多 3 个 search/web/read 只读工具；仅暴露 `run_code` 的 PTC 投影判定为不裁剪；解析缺失时保守不过滤。
- **调用频率晋升**：`dynamicBaseEnabled`（默认 true）与 `promoteAfterCalls`（默认 3，2–50）；会话内可见调用计数（128 LRU、单计数 ≤1e6），达阈值且作用域内、非 manual-only 的工具进入 `promotedTools`（≤16），下一步合并 `baseSet`（内部 → 显式 → hint → 晋升 → autoBase），审计 `dynamic_promote`、指标 `dynamic_base_promoted_total`。
- **动态预算模型**：新增 `src/policy/budget.ts`（`computeEffectiveBudget`、`tokensOfNames`）：`N_eff=min(maxActiveTools, max(1,|B|)+max(4,ceil(|B|·r)))`、`T_eff=min(maxActiveTokens, tokens(B)+max(1200,ceil(tokens(B)·r)))`，`r=dynamicBudgetReserveRatio`（默认 0.5）；关闭开关退化静态；PTC `relax` 叠加 `min(200,2N)`/`min(100000,floor(1.5T))`；自动解锁、`activate` 与状态投影共用。
- **配置/契约/UI**：新增 `presetAwareEnabled`、`dynamicBaseEnabled`、`promoteAfterCalls`、`dynamicBudgetEnabled`、`dynamicBudgetReserveRatio`（配置默认值、allowed keys、normalize 校验、Schemastery、配置页数值项）；`PRESET_SCOPE_BLOCKED` 阻塞/激活码；`status.session` 与客户端 `SessionView` 新增预设/预算/晋升可选字段；会话页新增预设 Badge、预算 Badge 与“动态常驻（调用频率晋升）”卡片；中英文 i18n 同步。
- **评估探针与测试**：`eval/probe-plugin/index.js` 与 `scripts/eval-ab.mjs` 支持 `ANIC_EVAL_PRESET`；新增 `test/v122.test.ts` 8 条；新增 `docs/网关端规范/18-预设感知工作集与动态预算.md`（共 27 篇）。

### Changed

- `resolveBase` 支持 `{ universe, promoted }`，显式/hint/晋升/autoBase/allowEmptyBase 兜底均受会话作用域约束；合并顺序加入晋升层并排除 manual-only；`decideStep`、`primeSessionRestriction`、`explain`、`poolEntries`、`handleGatewayTools` 全面使用作用域与有效预算。
- `SessionRuntime` 新增 `presetId`、`presetScopeNames`、`universeKnown`、`callCounts`；`SessionState`/`SessionStatePatch`/`StepContext` 新增晋升与有效预算字段；`computeVisible` 将宿主动态可见工具并入会话作用域。
- 版本统一升至 `1.22.0`（`package.json`/`dsh-plugin.json`/`API_VERSION`/`VERSION`/`EXPECTED_VERSION`/测试断言）；文档清单同步 27 篇。

### Fixed

- **pre-step 前预设可见性**：`onAgentCreated` 在首步前解析预设并捕获会话作用域，`primeSessionRestriction` 首步即按预设感知基础集设置可见性，避免预设外工具在首请求暴露。
- **首步前预设切换**：`agent-preset/selected` 在首步前切换到新预设时撤销旧 restrict、清空快照/base/active 并重新预置；首步后预设切换保持锁定，防止中途扩大可见集。
- **作用域外探测与诱导解锁**：发现 search/list/status、activate、guard 统一过滤作用域外工具并返回 `PRESET_SCOPE_BLOCKED`，避免诱导解锁不可见工具或探测其他预设工具面。

### Security

- 频率晋升仅限 `progressive`、作用域内、已注册、非 `manualOnly`、未被用户/工作空间禁止且非宿主的工具，晋升仅写入会话内存（≤16），不持久化配置。
- 宿主预设接口全部可选只读并 try/catch；预设映射采集上限 64 预设 × 512 工具，会话作用域为单调合集避免 restrict 后回读缩小导致误删；失败时保守回退全局旧行为。
- 评估探针继续只在隔离临时 `DSH_HOME`/profile 运行，不写用户真实数据。

### Verification

- 单测：19 个测试文件 233 条全部通过（含 `test/v122.test.ts` 8 条）；覆盖率 Stmts 89.94% / Branch 83.33% / Funcs 92.8% / Lines 93.85%；`pnpm run gate` 全绿（133 文件格式、87 文件 lint 0 warning、compat `>=0.2.3-alpha.2` 无上界、selfcheck 22 项、双 tsconfig typecheck、build、pack:check 6 组、docs:check 27 篇 0 warning、release:check 52 个闭包文件并重算 `SHA256SUMS`）；`lib/index.js` 369.86 KB（gzip 101.98 KB）、`lib/contracts.js` 0.14 KB、`client.js` 302.7 KB（≤320 KB）。
- 先沙箱后真机：沙箱 `pnpm run e2e:sandbox` 35/35（默认 progressive、`baseTokens=1296`、`saved=11103`、动态目录 18 插件/1 已安装）；真机 `pnpm run verify:real` **34/34**（DSH 0.3.0-rc.4、`1.22.0/1.22.0`、`degraded=false`、`baseTokens=1119`、`saved=11342`、工具池 38、`/pool/plugins total=244 installed=1`、`/workspaces {supported:true,synced:0}`）。
- 真实宿主预设 A/B 冒烟（`--sets=minimal --arms=baseline,progressive --runs=1`）：`ANIC_EVAL_PRESET=minimal` 首请求 5/3 工具（`cl100k` 1273/1174，-7.8%）、工作流 2/4 请求且全部成功；`ANIC_EVAL_PRESET=standard` 首请求 35/8 工具（`cl100k` 7926/1820，-77.0%）、请求总 token 31071/13899（-55.3%）、稳态 7 工具、工作流全部成功；两组 21/21 检查通过，progressive 搜索命中/激活接受/守卫拦截均生效。
- `docs/check-docs.mjs`：27 篇 0 warning。

## [1.21.0] - 2026-12-22

v1.21 评估驱动迭代（`feature/DSH-31-install-ab-eval`）：构建可复现的真实 DSH 宿主 A/B 评估台（未安装基线 / 安装并默认 progressive / 安装并显式 pass-through），量化工具暴露、schema token、发现/激活闭环、隐藏调用拦截与时延；修复评估暴露的三个核心缺口——首请求因 `agent/created` 未预置 restrict 仍暴露全量工具，宿主自有层工具（如 `cua_run_code`）未识别导致守卫/E-03 误判，以及受限回读集合导致的 `tools/change` → 重施 deny → 再采集反馈回环——并消除 `web_fetch` 异步就绪造成的可见性震荡。`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界。

### Added

- **真实宿主 A/B 评估台**：`eval/probe-plugin/`（零宿主包 import 的隔离探针：合成 `anic_eval_echo`/`anic_eval_read` 工具 + 确定性假 LLM adapter + 按 `agentPresets.resolve/mount` 挂载默认 `standard` preset 驱动真实 `ctx.agents` 会话）与 `scripts/eval-ab.mjs`（`pnpm run eval:ab`）。每次 run 使用独立临时 `DSH_HOME` 与临时 profile；`minimal` 集与 `realistic` 集（自动探测并链接本机真实 8 个第三方插件）；输出 raw JSON、`summary.json`、`summary.md`；token 同时报告网关启发式与真实 `tiktoken cl100k_base`。
- **评估场景与断言**：四轮 exposure（首请求指标 + 第 3–4 轮稳态指纹）、`adaptive-task`（中性提示经 `gateway_tools search/activate` 发现并执行隐藏工具）、`direct-call-guard`（假模型强调未激活工具验证拦截）；完整矩阵 `minimal,realistic × baseline,progressive,pass-through × 3 runs` 共 `156/156` 条检查全部通过。
- **v1.21 回归测试**：新增 `test/v121.test.ts` 5 条，覆盖 `agent/created` 同步预置基础 restrict、pass-through 作用域工具保留可见、等 deny 幂等跳过与池收缩 deny 保持、E-03 校验忽略宿主豁免与未观测工具、历史作用域工具抖动不触发全集键变化。
- **评估报告文档**：新增网关端规范 `17-安装对比评估报告.md`，记录实验设计、可复现命令、真实宿主数据、边界与结论。

### Changed

- **首步可见性预置（`GatewayCore.primeSessionRestriction`）**：`agent/created` 时同步按当前池 base ∪ 内部入口与工作空间视图调用 `restrict` 并同步 `activeSet`/`baseSet`，使新会话第一次模型请求即处于渐进披露可见集；失败仅计数不抛错，首步 pre-step 仍为权威重算。pass-through 与 observe-only 不预置。
- **宿主作用域/自有层工具口径**：`computeVisible`/`hostUniverseKey` 合并活跃 Agent 的 `ctx.tools.getAll()` 名称；`refreshHostExemptNames` 记录施加 deny 后仍可见的 own/include 工具并在 progressive 下守卫放行（用户/工作空间禁止与 manual 仍生效，`deny` 策略仍阻断未纳管）；pass-through 将作用域内未纳管工具加入可见集以避免被新 deny 误隐藏。
- **E-03 校验保守化**：`SessionRuntime` 新增 `observedHostNames` 与 `hostExemptNames`；仅对首次观测到的宿主可见快照判定缺失、只对非豁免隐藏项判定泄漏，消除宿主自有层/未注册池项导致的每步 `apply_mismatch` 重试。
- **restrict 幂等与防回环**：`SessionRuntime` 新增 `seenHostNames` 与 `appliedDenyKey`；`computeVisible` 将历史已观测宿主/池工具名并入全集，避免工具池因 restrict 后可见性收缩丢失工具导致 deny 抖动；`applyVisibility` 在 deny 列表等价时跳过重复调用宿主 `restrict`（只刷新只读快照与全集键）。`hostUniverseKey` 排除 host-exempt 名，阻断“重施 restrict → tools/change → 收集池 → 重施”的反馈环。
- **文档与版本**：`package.json`/`dsh-plugin.json`/`API_VERSION`/`VERSION`/`EXPECTED_VERSION` 升至 `1.21.0`；25 篇既有文档与清单同步 `v1.21` 并新增评估报告（共 26 篇）。

### Fixed

- **首请求渐进披露失效**：DSH agent loop 在 `agent/pre-step` 前已 `ToolStep.capture`，旧实现只在 pre-step 施加 restrict，导致每个新会话首请求仍暴露全量工具（真实 minimal 35 工具 / realistic 83 工具）；预置后首请求即降至基础集（minimal 8 / realistic 10→稳态 8），单轮问答也获得 token 收益。
- **宿主可见但被网关误拦截**：宿主 own 层工具（如 `cua_run_code`）此前未识别为 host-exempt，progressive 下被 guard/E-03 误判；现记录为 `hostExemptNames` 并放行（宿主可见的 `include` 继承层工具如 `web_fetch` 仍由 pre-step 补入 deny 隐藏），同时补充回归测试。
- **真实宿主验证脚本版本同步**：`scripts/verify-real.mjs` 断言与 `test/core.test.ts` 版本断言更新至 `1.21.0`。
- **restrict 反馈回环导致宿主可见工具抖动**：真实宿主评估中发现工具池采集活跃 Agent 作用域可见性时，隐藏 `web_fetch` 会使池短暂丢失该工具，继而触发 `onHostToolsChanged` 以不含它的 deny 重施，宿主 `tools/change` 再触发采集形成每步震荡；通过 `seenHostNames` + `appliedDenyKey` 幂等 + 全集键排除 host-exempt 修复，实测 `minimal/progressive` 4 轮请求稳态指纹稳定（`stable=true`）。

### Security

- **作用域默认拒绝不被削弱**：新 deny 全集包含 Agent 作用域工具；用户显式 `deny`、工作空间禁用/范围外与 `manualOnly` 优先于 host-exempt 放行；`deny` 策略继续阻断未纳管工具。
- **评估隔离**：探针与 A/B 脚本只在临时 `DSH_HOME`/临时 profile 运行，不写用户真实 `~/.dsh`；探针零宿主包 import，假模型确定性响应、不访问网络与用户文件。
- **fail-soft**：预置与豁免采集异常被吞并计数（`restrict_prime_failed_total`），不阻断 `agent/created`；池为空或宿主缺少 `restrict` 时安全降级。

### Verification

- 单测：18 个测试文件 225 条全部通过（含 `test/v121.test.ts` 5 条）；覆盖率 Stmts 90.66% / Branch 83.91% / Funcs 92.75% / Lines 94.39%。
- `pnpm run gate` 全绿：130 文件格式通过、85 文件 lint 0 error/0 warning、`compat:check`（floor `>=0.2.3-alpha.2` 无上界）、`selfcheck` 22 项、双 tsconfig typecheck、build、`pack:check` 6 组、`docs:check` 26 篇 0 warning、`release:check` 51 个闭包文件并重算 `SHA256SUMS`；`lib/index.js` 351.05 KB、`client.js` 299.3 KB（≤320 KB）。
- 先沙箱后真机：沙箱 `pnpm run e2e:sandbox` **35/35**（默认 progressive、`baseTokens=1296`、`saved=11103`、动态目录 18 插件/1 已安装、配置持久化/热重载/重启保持）；真机 `pnpm run verify:real` **34/34**（DSH 0.3.0-rc.4、`1.21.0/1.21.0`、`degraded=false`、`baseTokens=1119`、`saved=11342`、工具池 38、`self={origin:'installed',version:'1.21.0',tools:2}`、`/pool/plugins total=244 installed=1`、`/workspaces {supported:true,synced:0}`）。
- 真实宿主安装 A/B 评估（`minimal,realistic × baseline,progressive,pass-through × 3 runs`，`156/156` 检查通过）：`minimal` 首请求工具 35/8/35、`cl100k` 7926/1820/7926（progressive -77.0%）、请求总 token 31071/13899/31071（-55.3%）、稳态 35/7/35 工具（`cl100k` 7926/1765/7926）、工作流请求 2/4/2、工作流工具 token 累计（启发式）21944/10418/21944（-52.5%）；`realistic` 首请求 83/10/84、`cl100k` 16785/2447/16850（-85.4%）、请求总 token 69621/33879/69875（-51.3%）、稳态 83/8/84 工具（`cl100k` 16785/2326/16850）、工作流请求 2/4/2、工具 token 累计 41930/12609/41930（-69.9%）；3 次运行第 3–4 轮稳态指纹全部稳定，工作流全部成功，progressive 搜索命中/激活接受均 3/3，`guardEcho` baseline/pass=1、progressive=0；结果与复现命令见 `docs/网关端规范/17-安装对比评估报告.md`。

## [1.20.0] - 2026-12-22

v1.20 功能迭代（`feature/DSH-30-v120-progressive-disclosure`）：围绕本插件“动态获取 DSH 宿主工具、按需加载、渐进式披露（减少无用工具注入的 token 浪费）”的核心定位，将 `unmanagedPolicy` 默认值切换为 `progressive`，为无 manifest 的真实宿主工具补齐动态推断、autoBase 只读核心与 `gateway_tools` 搜索/激活闭环；统一 camelCase 工具名契约、宿主工具变化重施 restrict、token 节省观测与界面展示；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，新增宿主能力均可选、fail-soft。

### Added

- **渐进披露默认策略**：`unmanagedPolicy` 新增 `progressive` 并设为默认值（`pass-through`/`deny` 仍可显式选择）；新增 `discoveryToolEnabled`（默认 `true`）与 `autoBaseEnabled`（默认 `true`）；`cordis.patch.yml` 与 `dsh-plugin.json` 同步默认值。
- **未纳管工具动态推断（`src/pool/derive.ts`）**：`deriveUnmanagedTags`（宿主显式标签 ∪ 同义词命中，≤8，不推断 `destructive`）、`deriveDescriptionKeywords`（英文/数字及 2–8 字中文片段，≤12）、`inferUnmanagedRisky`（仅名称高风险词元或宿主 `destructive`，不扫描述）、`autoBaseScore`/`pickAutoBase`（`read=3/file=2/search=1`，排除 `write/shell/destructive`，≤6）；池快照缓存推断结果并在同义词表/声明变化时刷新。
- **基础常驻集增强**：内部入口工具（`gateway_status`/`gateway_tools`）进入 base 且豁免 `maxBaseTools`；`progressive && autoBaseEnabled` 且显式/提示 base 均为空时自动常驻只读发现核心；`allowEmptyBase=false` 兜底跳过 `isManualOnly` 高危工具。
- **`gateway_tools` 内部发现入口（`src/index.ts` + `src/gateway/core.ts`）**：仅在 `progressive && discoveryToolEnabled` 注册；`search`（同义词展开 + 名称/词元/标签/关键词/描述打分，默认 8/上限 20，描述截断 180，返回 `total`/`truncated`）、`list`（默认 20/上限 50）、`activate`（1–8 个工具名，大小写不敏感唯一匹配，逐项状态枚举）、`status`；排除内部/不可用/会话禁用/工作空间禁用/scope 外工具；成功激活立即重施可见性；审计 `discovery_activate` 与指标 `discovery_activate_total{result}`；`public` 包装捕获全部异常返回 `INTERNAL_ERROR`。
- **输出预算器（`src/shared/tool-render.ts`）**：`renderJsonBounded(value, 4000)` 保证输出始终为合法 JSON 且 ≤4000 字符，`items` 二分裁剪并标注 `truncated:true, rendered:N`，其他结构退化为 `OUTPUT_TRUNCATED` 最小信封。
- **统一工具名/文本共享模块**：新增 `src/shared/tool-name.ts`（`TOOL_NAME_RE=/^[a-z][A-Za-z0-9_.-]{0,63}$/`、`isValidToolName`、camelCase/snake_case/kebab/点分拆词）与 `src/shared/text-match.ts`（`normalizeText`/`termHit`），替换路由与工作空间模块中分散的重复正则。
- **可观测字段与类型**：`GatewayStatus.gateway.unmanagedPolicy`、`pool.baseTokenEstimate/estimatedTokenSaved/deferLoading`、`SessionView.visibleCount/visibleTokens/tokenSavedRatio`、`PoolEntry.inferred`、`WorkspaceDetailTool.inferred`；新增 `UnmanagedPolicy`、`GatewayToolSearchItem`、`GatewayToolActivationItem`、`GatewayToolsResult` 契约类型。
- **界面增量**：总览新增策略 Badge、常驻 token 估算、预计节省（数值+百分比）与 `deferLoading`；配置页支持 `progressive` 选项与 `discoveryToolEnabled`/`autoBaseEnabled` 开关及说明；工具池/工作空间未纳管工具显示“动态托管”及推断说明；会话显示可见数/token 节省比例 Badge；中英文 i18n 同步。
- **测试**：新增 `test/v120.test.ts` 14 条；`test/entry.test.ts` 增加 `gateway_tools` schema/注册/热切换/注销用例；`test/bridge.test.ts` 增加 camelCase 解锁路径参数用例。

### Changed

- **关键词与解锁策略**：`keywords.ts` 显式/反引号提取支持 camelCase；新增 `nameToken` 信号（0.75，仅无显式/用户名命中且名称词元 ≥3 非泛词）；`progressive` 未纳管工具可参与 `rules+keywords` 打分与反馈队列；`UNMANAGED` 仅用于非 progressive；`manual`/`autoUnlock=false` 走 `isAutoUnlockEligible` 判定。
- **可见集与宿主变化**：`computeVisible`/`hostUniverseKey` 纳入全集与 overflow 变化；`applyVisibility`/`tryProbeDegraded` 记录 `appliedUniverseKey`；`tools/change` 后对已施加 restrict 的活跃会话立即重施 deny 集（`restrict_reapplied_total`/`restrict_reapply_failed_total`），按 universeKey 去重防回环；`disabled`/observe-only 立即 dispose 恢复观察态。
- **progressive 隐藏调用口径**：未激活未纳管普通工具返回 `NOT_ACTIVE` 并进入反馈队列，risky 返回 `MANUAL_ONLY`，`deny` 策略返回 `UNMANAGED`；内部入口工具不因 `deny` 策略被移除，但仍受可用性/用户禁止/工作空间禁止/scope 约束；overflow 在 progressive 下保持 fail-closed（不可见、不搜索、不激活、guard `NOT_REGISTERED`）。
- **版本与元数据**：`package.json`/`dsh-plugin.json`/`API_VERSION`/`VERSION` 统一升至 `1.20.0`；`dsh-plugin.json` 更新描述、`x-display` 与 `x-tool-namespaces`（含 `gateway_tools` 及注册条件）；`locale/{zh,en}.json`、`cordis.patch.yml` 同步；25 篇文档与 `docs/doc-manifest.json`（`setVersion=1.20`）同步。
- **工作空间本地预览**：客户端 `computePreview` 直接采用服务端 `WorkspaceDetailTool.baseCandidate` 再叠加可用性/范围/禁止筛选，消除 progressive 下本地与服务端预览漂移。

### Fixed

- **旧默认策略渐进披露失效**：真实宿主绝大多数工具无 manifest，旧默认 `pass-through` 令 `restrict` 几乎不生效；切换 `progressive` 默认后实测真机 `baseTokens=1119`、`estimatedTokenSaved=11342`，沙箱 `baseTokens=1296`、`saved=11103`。
- **camelCase 工具名被拒**：旧正则拒绝 `analyzeImage` 等真实宿主工具名且拆词失败；统一共享正则与拆词后，桥解锁/配置词表/工作空间/策略全链路接受。
- **宿主工具变化可见窗口**：`tools/change` 后新工具可能短暂绕过 restrict；现由 `onHostToolsChanged()` 立即重施并去重。
- **deny 策略与内部入口矛盾**：`deny` 热切对账不再移除内部入口工具，避免 activeSet 移除但 visibleSet 仍可见的口径矛盾；用户显式禁用内部工具仍生效。
- **空 base 兜底暴露高危工具**：`allowEmptyBase=false` 兜底跳过 `isManualOnly` 未纳管工具。
- **旧 JSON 截断产生非法输出**：`JSON.stringify(...).slice(0,4000)` 改为 `renderJsonBounded` 合法二分裁剪或 `OUTPUT_TRUNCATED` 信封。
- **disabled/observe-only 残留 restrict**：`applyVisibility` 在禁用/观察态立即 dispose 并清除 `appliedUniverseKey`，避免手动操作重新施加 restrict。

### Security

- **最小权限发现面**：`gateway_tools` 仅返回有界工具元数据与激活结果，不执行宿主工具、不读取文件/凭证/会话正文；仍受 `enabled`、用户禁止、工作空间禁止、scope、可用性与预算约束。
- **注入与资源约束**：`search` 描述截断 180/上限 20、`list` 上限 50、`activate` 上限 8、`query`/`tools` 严格类型校验与 `additionalProperties:false`；输出经 `renderJsonBounded` 限制 ≤4000 字符合法 JSON，防超大或破坏格式输出；审计 tools 截断 120 字符。
- **风险误判防护**：不从同义词推断 `destructive`；未纳管风险仅看宿主显式 `destructive` 或工具名高风险词元，不扫描描述正文；risky 工具仅允许手动激活，不被消息意图自动解锁。
- **失败关闭与边界**：overflow 工具 fail-closed；`deny` 豁免仅限于受开关控制的内部入口；`handleGatewayTools` 捕获异常返回结构化错误不向宿主抛错；disabled/observe-only 立即恢复观察态不残留 restrict；新增宿主能力缺失时 fail-soft，不限制宿主版本上界。
- **兼容迁移安全**：已保存的显式 `unmanagedPolicy: pass-through` 保持原值，不静默改写用户配置；发布说明提示可在面板切至 `progressive`。

### Verification

- 单测：**17 个测试文件 220 条通过**；覆盖率 Stmts 90.76% / Branch 84.34% / Funcs 92.41% / Lines 94.37%；`pnpm run gate` 全绿（check/lint 0 warning、compat、selfcheck、typecheck、coverage、build、pack:check、docs:check 25 篇、release:check）；`client.js` 299.3 KB（≤320 KB）。
- **先沙箱后真机**：`pnpm run e2e:sandbox` **35/35** 通过（`policy=progressive baseTokens=1296 saved=11103`、配置新默认项与持久化、动态目录 18 插件/1 已安装）；随后 `pnpm run verify:real` **34/34** 通过（`1.20.0/1.20.0`、`baseTokens=1119 saved=11342`、工具池 38 个含 `gateway_status`+`gateway_tools`、`self={origin:'installed',version:'1.20.0',tools:2}`、`gateway_tools` `inferred=true`）。
- 真实宿主隔离 UI 探针 **13/13** 通过：6 标签/v1.20.0、89 工具 0 未归属、`gateway_tools` 动态托管、搜索/筛选/20 组、4 s 静默 0 mutation、480 px 无溢出、总览渐进披露/常驻 token 1739/预计节省 22213 · 93%、配置页新字段与说明、无控制台错误。

## [1.19.0] - 2026-12-22

v1.19 功能迭代（`feature/DSH-29-v119-dynamic-plugin-pool`）：工具池改为按 DSH 宿主实际安装的插件动态获取与分类收纳，**不内置插件/工具静态清单**；补齐动态插件目录、工具池插件元数据接口与界面、服务晚就绪生命周期、真实宿主归属算法升级与全链路测试/文档；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，所有新增宿主能力均为可选、只读、fail-soft。

### Added

- **动态宿主插件目录**：新增 `src/host/plugin-catalog.ts`，只读观察宿主可选服务 `pluginInventory.list()` / `pluginManager.listBundles({})` / `loader.entries()` 构建 `HostPluginCatalog`（每来源 3000 ms deadline、记录 ≤600、标题/描述/版本/预设上限、图标 data URL 白名单 ≤24 KB、跳过 group/broken preset/`cordis:*`/非包名、不输出 `bundle.source` 本地路径、官方仅凭 `@deepseek-ai/` 或 `bundle.official===true`、`installed` 仅对非官方已安装 bundle 为真）；导出 `sanitizeHostPluginCatalog` 在核心与桥输出二次校验。
- **插件池元数据契约与接口**：`src/contracts.ts` 新增 `LocalizedPluginText`/`PoolPluginPhase`/`PoolPluginOrigin`/`PoolPluginInfo`/`PoolPluginsEnvelope`；`ToolGatewayService.poolPlugins?(agentId?)` 可选方法；`GET /api/tool-gateway/pool/plugins`（位于 `/pool` 前，支持 `session` 查询，服务缺失 503 `GW-E-604`）；`dsh-plugin.json` 声明新路由（19 条逻辑路由 / 14 条注册）并更新权限说明。
- **工具池插件化界面**：`src/client/pool-groups.ts` 扩展 `buildPoolGroups(entries, plugins)` 与 `filterPoolEntries(entries, plugins, { q, state, pluginKey })`；`Pool.ts` 并发读取 `/pool` 与 `/pool/plugins`（目录失败静默降级），新增插件筛选下拉、标题/包名搜索、目录汇总与可见 `目录来源`、组头图标/monogram、本地化标题、包名、版本胶囊、官方/第三方/运行时/预设徽标、禁用/失败徽标与描述；空徽标隐藏、数量胶囊不换行、480 px 响应式与 460 px 组内滚动保持。
- **测试与脚本**：新增 `test/v119.test.ts` 15 条（目录采集/sanitize/降级、工具归属正反例与真实宿主误归属回归）；`test/entry.test.ts` 增晚就绪服务回归 1 条；`scripts/e2e-sandbox.mjs` 与 `scripts/verify-real.mjs` 增 `/pool/plugins` 动态目录断言。

### Changed

- **移除静态归属表**：`src/host/plugin-owners.ts` 删除静态插件-工具映射，改为多阶段动态推导（effect 标签尾部精确工具名 → 源码定义字面量 → 注册式命名 helper → 多词源码标识符/反引号引用 → 描述片段 → 包名/工具名前缀评分 → 唯一剩余注册槽位兜底）；`GENERIC_PACKAGE_TOKENS` 仅保留 `{tool,plugin}`，复数归一、`dsh-tool-*` 显式 tool 段优先，多候选冲突/不足保持未归属不猜测；`src/host/tool-scopes.ts` 的 `inferToolPluginId` 仅保留显式 `pluginId`。
- **服务晚就绪生命周期**：`src/index.ts` 每次采集动态 `resolveHostCatalogSources(host)`；新增可选 `host.inject(['pluginInventory'] / ['pluginManager'], cb)` 在服务就绪/替换时触发重采；始终通过 `onSafe` 订阅 `plugin-manager/changed`；目录内容签名（不含 `capturedAt`）与工具定义 JSON 签名去重；所有宿主访问 fail-soft。
- **版本与文档**：包版本/`dsh-plugin.json`/`API_VERSION`/`client` 版本升至 `1.19.0`；`docs/doc-manifest.json` `setVersion=1.19`，25 篇文档与根 README/README.en/CHANGELOG 同步动态目录、无静态表归属算法、契约与验证结果。

### Fixed

- **真实宿主启动采集时序缺口**：隔离 UI 探针暴露网关启动时 `pluginManager` 未就绪导致 `hostInstalled=0`、第三方落回 `runtime`、缺失版本/图标与 0 工具已安装插件；动态解析 + `ctx.inject` + 事件订阅修复后真实 UI 探针恢复 `supported=true sources=[loader,pluginInventory,bundles] total=252/active=242/installed=9`、`dsh-better-sidebar` 入目录、`@yyfather/dsh-token-vault` 显示 `v1.0.5`/图标/`installed`，真机 `/pool/plugins` 返回 `total=244 installed=1 self=1.19.0`。
- **目录来源可发现性**：`目录来源` 从仅 `title` 提示改为目录条可见文本（可换行）；组头数量胶囊 `white-space: nowrap` 防换行；空徽标容器隐藏。
- **清单路由声明**：`dsh-plugin.json` 补齐 `tool-gateway.pool.plugins` 声明与 `pluginInventory`/`pluginManager` 只读观察说明，并恢复清晰格式。

### Verification

- 单测：**16 个测试文件 205 条通过**（Stmts 90.75% / Branch 84.49% / Funcs 91.93% / Lines 94.23%）；`pnpm run gate` 全绿（格式/lint 0 warning、compat、selfcheck、typecheck、coverage、build、pack:check、docs:check 25 篇、release:check）。
- **先沙箱后真机**：`pnpm run e2e:sandbox` **33/33** 通过（新增 `/pool/plugins` 动态目录信封 `supported=true plugins=18 installed=1`、无本地路径）；随后 `pnpm run verify:real` **31/31** 通过（新增动态元数据断言 `total=244 installed=1 self={origin:'installed',version:'1.19.0',tools:1}`）。
- 真实宿主隔离 UI 探针 **9/9** 通过（`v1.19.0`、252 目录/242 活跃/9 已安装、20 组、87 工具 0 未归属、搜索/插件筛选、4 s 静默 0 mutation、480 px 无横向溢出、无控制台错误）；干净归属探针 **84/84** 工具、0 未归属。

### Security

- **只读宿主边界**：目录采集仅观察可选 `pluginInventory`/`pluginManager`/`loader`，不执行插件源码、不调用工具、不写宿主配置或磁盘；不暴露 `bundle.source` 等本地路径，沙箱/真机/UI 探针断言响应序列化无 `C:\Users`/`/Users/`。
- **不可信元数据净化与资源约束**：标题/描述/版本经控制字符剔除与长度截断；图标仅允许 `data:image/(png|jpeg|jpg|gif|webp|svg+xml);base64,...` 且 ≤24 KB；记录 ≤600、presets ≤8、每来源 3000 ms deadline + fail-soft；客户端无危险 HTML 注入路径，发布扫描禁止动态代码模式；无新增运行时依赖。
- **路由与归属防误判**：`/pool/plugins` 沿用本地同源/桌面标记/限流/会话参数校验（缺失服务 503 `GW-E-604`）；官方仅凭 `@deepseek-ai/` `moduleName` 或 `bundle.official===true`，第三方 `dsh-*` 不冒充官方；工具归属证据冲突保持未归属不猜测。

## [1.18.0] - 2026-12-22

v1.18 功能迭代（`feature/DSH-28-v118-flicker-owner-ui`）：针对“界面闪烁、GitHub 信息卡片完善、第三方 DSH 插件工具不能收纳”三项反馈完成修复与增强；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，所有新增宿主读取均为可选、只读、fail-soft。

### Added

- **运行时第三方插件工具归属**：新增 `src/host/plugin-owners.ts`（`normalizePluginId`、`containsIdentifier`、`buildPluginOwnerCandidates`、`attributeToolOwners`、`resolveHostOwnershipSources`、`resolveHostToolOwners`），只读读取宿主 `loader.entries()`、`registry.values()`、`fiber.getEffects()` / `runtime.callback` / `entry.moduleNamespace`，按五级优先级（effect 标签精确匹配 → 源码精确标识符 → 描述独特片段 → 包名 token 前缀 → 唯一剩余注册槽位）推导无显式 `pluginId` 且不在官方目录的工具归属；归一化官方 scope 剥离、第三方保留 `@scope/pkg`，结果有界（600k 语料/600 标签/400 候选）且异常安全降级。
- **GitHub 信息卡片增强**：顶栏卡片展示 `dsh-plugin-anicgate` 主标题、`GitHub · xuanyuanchumo` 副标题、动态版本胶囊（`data-github-version`，来自 `gateway.version`）、GitHub 图标底板与外链箭头；`title` 标注 MIT，`aria-label` 含当前版本（`gateway.github.ariaVersion`），保留 `noopener noreferrer`，≤480px 隐藏副标题、`prefers-reduced-motion` 禁用过渡。
- **面板静默同步与签名去重**：`app.ts` 状态轮询改为静默（不切换刷新按钮 busy、`statusSigRef` 签名不变不替换状态）、仅手动刷新进入 busy、新增 `PAGE_SYNC_MS = 15_000` 低频页面同步与回前台静默同步；六个页面组件改为 `memo` 导出并加入响应 JSON 签名去重；`react.ts` 导出 `memo`；工作空间详情已有当前数据时静默刷新且不覆盖脏草稿/冲突态。
- **测试**：新增 `test/v118.test.ts` 10 条用例（插件 ID 归一化、标识符边界、对象+uid 去重与循环 effect 防护、自身/非包名跳过与资源上限、五级归属与并列消歧、唯一残槽回退、可选服务容错、`collectHostToolDefs` 集成优先级、面板轮询/GitHub 卡片静态不变量）。

### Changed

- `src/host/tool-scopes.ts` 保留宿主显式 `pluginId` 到 `explicitPluginId`；仅对非显式、非 `SHIPPED_TOOL_OWNERS` 的未知工具应用动态归属；官方映射查询改用 `Object.prototype.hasOwnProperty.call`；`src/pool/pool.ts` 的 `HostToolDef` 新增内部可选 `explicitPluginId`（不写池记录/不对外）。
- `src/index.ts` 解析 `resolveHostOwnershipSources(host)` 并传入 `collectHostToolDefs`；`src/client/i18n/dict.ts` 更新 zh/en GitHub 文案并新增 `gateway.github.ariaVersion`；`src/client/ui.ts` 增强 `.tg-github-card` 样式并新增 `ExternalLinkIcon`。
- 版本同步至 `1.18.0`：`package.json`、`dsh-plugin.json`、`src/contracts.ts API_VERSION`、`src/gateway/core.ts VERSION`、`scripts/verify-real.mjs EXPECTED_VERSION`、`test/bridge.test.ts`；文档集 25 篇同步 v1.18（`docs/doc-manifest.json` `setVersion=1.18`），新增 FR-18/AC-18 与动态归属算法/数据结构/安全/UX 规范。

### Fixed

- 修复真实宿主隔离 UI 探针定位的界面闪烁：此前每 2s 轮询调用 `setRefreshing(true/false)` 与 `setTick`，导致刷新按钮文案/禁用状态切换及总览/工作空间/工具池/审计/配置页整页重渲染与表单属性抖动；现后台轮询静默、状态与各页面响应签名去重、15s 低频同步、稳定回调与 `memo` 隔离。
- 修复第三方插件工具归为未归属的问题：真实 DSH 0.3.0-rc.4 隔离 profile 加载 7 个真实第三方插件后，`/pool` 84 个工具全部归属（`pluginId=null` 为 0；`dsh-free-search:11`、`dsh-mcp-connector:25`、`@yyfather/dsh-token-vault:7`、`dsh-plugin-dev-kb:2` 等）；期间修复 loader 根 fiber 与 registry 包装对象 `uid` 相同导致注册计数翻倍、源码语料提前触顶漏归属的问题（按对象 + `uid` 去重、namespace 只收录一次、effect 树节点去重防环）。

### Security

- 动态归属只读访问可选宿主服务与 fiber 元数据，不调用注册/修改/执行接口、不读取凭证或会话正文；源码仅按文本匹配，不 eval/动态 import；所有上限截断与独立 `try/catch` 避免大插件或异常结构拖慢/打断池重建；官方静态归属与显式 `pluginId` 永不覆盖，歧义保留 `null`；GitHub 卡片固定仓库外链并带 `noopener noreferrer`。

### Verification

- 单测：15 个测试文件 188 条通过（新增 `test/v118.test.ts` 10 条）；`pnpm run gate` 通过（格式/lint 0 warning、compat、selfcheck 22 项、typecheck、覆盖率 Stmts 90.71% / Branch 84.06% / Funcs 91.07% / Lines 93.94%、build、pack:check 6 组、docs:check 25 篇 0 warning、release:check 46 个闭包文件）。
- 真机动态归属探针：DSH 0.3.0-rc.4 隔离临时 profile + 7 个第三方插件，`POOL_COUNT 84`、`BY_PLUGIN` 无 `NULL`（0 未归属）；UI 探针会话中宿主延迟加载官方 `@deepseek-ai/dsh-cua` 的 `cua_run_code`，已加入静态映射 `dsh-cua`，最终 `/pool` 87 工具、0 个 `pluginId=null`。
- 沙箱（先）：`pnpm run e2e:sandbox` 32/32 通过；真机（后）：`pnpm run verify:real` 30/30 通过（version/apiVersion=1.18.0）；真实宿主隔离无头 Chrome UI 探针 12/12 通过（自动轮询刷新按钮恒为“刷新”且未禁用、配置页 5.2s DOM mutation=0 且焦点/输入值保留、手动刷新 busy 后恢复、GitHub 信息卡片与 480px 响应式、第三方插件分组与搜索、零控制台错误）。
- 文档集：25 篇文档全部同步 v1.18（`docs/doc-manifest.json` `setVersion=1.18`、状态行与变更记录更新；新增 FR-18/AC-18 与动态归属算法/数据结构/安全/UX 规范）。

## [1.17.0] - 2026-12-21

v1.17 功能迭代（`feature/DSH-27-pool-groups-host-workspaces-audit-ui`）：围绕用户 5 项需求补齐工具池插件分组、宿主工作区只读同步、审计服务端查询/统计/导出、GitHub 入口卡片与全界面打磨；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，新增宿主能力全部 fail-soft。

### Added

- **工具池按插件分组**：新增纯函数 `client/pool-groups.ts`（`buildPoolGroups`），按 `pluginId` 稳定分组、未归属工具独立成组排最后；工具池页支持组折叠/展开、全部展开/收起、组内表格 460px 滚动、按“组”分页避免拆散同组；服务端 `/status` 增加 `pool.plugins` 分组统计。
- **DSH 宿主工作区同步**：新增 `host/workspace-source.ts`，只读投影 `workspaceRegistry.list()`（id/path/title/时间/会话数，去重清洗、异常降级）；`WorkspaceManager` 按规范路径合并宿主工作区为未配置/已配置条目并注入 `hostWorkspace`，会话数取观察值与宿主值最大值，宿主变化按需重建索引并保持稳定 revision；`/workspaces` 返回 `{workspaces, hostSync}`，`/status` 暴露 `hostSupported/hostSynced`，面板列表/详情/总览显示宿主徽标与同步状态。
- **宿主作用域工具采集与插件归属**：新增 `host/tool-scopes.ts`，合并根作用域 ∪ `agentPresets.acquireScope` ∪ 活跃 Agent 的 `tools.getAll(scope)` 结果（同名去重、单 scope 失败计数不抛错、lease 必定释放），并按显式 `pluginId` → 官方 tool-catalog 映射 → 动态前缀推断归属；修复真实宿主根作用域仅见 5 个全局工具的问题。
- **审计服务端能力**：`AuditLog` 新增 `query()`（kind 前缀/边界、tool/actor/workspace/reasonCode 大小写不敏感精确、q 全文、since/until、order、limit 1..500、offset ≤1e6、克隆隔离、stats 与 facets）与 `exportAudit()`（JSON/CSV，最多 5000 条并标记 truncated）；新增 `GET /audit/query` 与 `GET /audit/export`；`/audit` 保持数组契约并兼容旧服务回退。
- **审计页完善**：改为服务端过滤（200ms 防抖）、分页、5 项统计卡、分面下拉/datalist、时间范围（15m/1h/24h/7d/30d）、刷新/清空、CSV/JSON 导出下载、事件详情面板与全字段原始脱敏 JSON。
- **顶部 GitHub 入口卡片**：面板头部新增指向 `https://github.com/xuanyuanchumo/dsh-plugin-anicgate` 的跳转卡片（`noopener noreferrer`），480px 下隐藏仓库名保留图标，36px 触控高度。
- **全界面打磨**：总览增加插件分组与宿主同步行；工作空间显示宿主徽标/会话数；会话页显示工作区来源与同步 revision；中英文 i18n 键完全对齐；所有新增字号规则配对行高。

### Changed

- 路由注册由 10 条（9 exact + 1 prefix）扩展为 12 条（11 exact + 1 prefix），覆盖 18 条逻辑路由。
- `detectCapabilities` 新增 `agentPresets`、`workspaceRegistry` 可选能力探测；`dsh-plugin.json` 增补 2 条路由声明与宿主只读说明。

### Fixed

- 修复真实宿主下根作用域采集只能看到全局工具、`pluginId` 全部为空的问题：改为根 ∪ 预设 scope ∪ 活跃 Agent 合并采集并推断归属，单 scope 失败不影响其他作用域。
- 修复审计 `kind` 前缀过滤在带 `.`/`_` 命名空间边界时的匹配语义，并修复工具定义函数式 `guidance` 未被调用解析的问题。

### Security

- CSV 导出对 `= + - @`（含前导空白/制表/回车）单元格加 `'` 前缀并遵循 RFC 4180 引号转义，防止电子表格公式注入；导出有界（≤5000 条），仍只含脱敏字段。
- 宿主工作区与宿主工具作用域均为只读访问；单 scope 读取失败/服务缺失时降级为空，不阻塞网关主流程；不读取会话正文、不写入宿主记录。

### Verification

- 单测：14 个测试文件 178 条通过（新增 `test/v117.test.ts` 19 条；含可选服务 getter 抛错时 `ctx.get` 回退与 Pool 归属刷新用例）；`pnpm run gate` 全通过（含覆盖率、构建、包面与发布闭包校验）。
- 沙箱：`pnpm run e2e:sandbox` 32/32 通过（新增宿主作用域能力、`hostSync`、pool 归属、`/audit/query`、`/audit/export` 检查）。
- 真机：`pnpm run verify:real` 30/30 通过；隔离真实宿主 DSH 0.3.0-rc.4 实测 `capabilities.agentPresets=true/workspaceRegistry=true`，`/pool` 收录 37 个工具并推断 18 个插件分组（此前根作用域仅 5 个工具且 `pluginId` 全空）。
- UI 探针：真实宿主隔离 profile + 无头 Chrome `anic-v117-probe.mjs` 26/26 通过（GitHub 卡片安全属性与 480px 行为、20 个插件组折叠/展开与 460px 组内滚动、宿主工作区徽标/详情、审计 5 统计卡/服务端过滤/详情/CSV 导出、总览新增行、720/480 无横向溢出与 36px 触控目标、零控制台错误）。
- 全部通过后合并 `main`、推送 `v1.17.0` tag 并确认 GitHub Actions CI/Release 双平台成功；npm 发布仍受账号认证阻塞（与 v1.16.2 相同）。

## [1.16.2] - 2026-12-21

v1.16 发布包面补丁版本（`fix/icon-svg-eol-checksum`）：修复 `icon.svg` 在 Windows 工作区因历史遗留 CRLF 导致 `SHA256SUMS` 与 Linux 检出不一致的问题，使 `Release` 工作流的 `git diff --exit-code -- SHA256SUMS` 在 ubuntu-latest 通过；不改变运行时行为、HTTP 契约或 `engines.dsh` 兼容范围（仍为 `>=0.2.3-alpha.2` 无上界）。

### Fixed

- **跨平台校验和可复现**：`.gitattributes` 显式声明 `*.svg text eol=lf`，将 `icon.svg` 工作副本刷新为 LF（与仓库 blob 及 Linux 检出字节一致，SHA-256 `e7a27a50…`），`SHA256SUMS` 重算后 43 个闭包文件在 Windows/Linux 哈希一致；此前 `v1.16.1` 的 `SHA256SUMS` 记录的是 Windows CRLF 哈希 `9138956c…`，导致 `Release` 在 `Verify gates` 后的 `git diff --exit-code -- SHA256SUMS` 失败。
- **版本同步**：`package.json`、`dsh-plugin.json`、`src/contracts.ts API_VERSION`、`src/gateway/core.ts VERSION`、`scripts/verify-real.mjs EXPECTED_VERSION` 与测试断言升至 `1.16.2`；文档集 `06`/`09`/`16` 的当前版本与发布示例同步为 `1.16.2`（文档 minor 基线仍为 v1.16）。

### Added

- 无运行时新增能力（发布包面补丁版本）。

### Changed

- 发布校验流程保持既有 `Release` 工作流：`pnpm run gate` 后执行 `git diff --exit-code -- SHA256SUMS`，要求提交的 `SHA256SUMS` 与 Linux 现场重建一致；本次通过 `.gitattributes` + 刷新工作副本来满足，不放松门禁。

### Security

- 无安全策略变更；校验和跨平台一致提升发布产物完整性与可复现性。

### Verification

- `pnpm run gate` 全绿（13 文件 159 条、selfcheck 22 项、release closure 43 文件）；沙箱 26/26、真机 23/23（版本 1.16.2）；GitHub Actions PR/`main` CI 与 `v1.16.2` Release 工作流双平台全绿。

## [1.16.1] - 2026-12-21

v1.16 补丁版本（`fix/linux-ci-path-portability`）：修复 Linux（ubuntu-latest）CI 下的跨平台测试断言，使 `CI` 与标签驱动的 `Release` 工作流在 Ubuntu 与 Windows 双平台全绿；不改变运行时行为、HTTP 契约或 `engines.dsh` 兼容范围（仍为 `>=0.2.3-alpha.2` 无上界）。

### Fixed

- **Linux CI 跨平台测试**：`test/workspace.test.ts` 的 `DSH_HOME` 存储目录断言改用 `path.join('C:\\dsh', 'tool-gateway')` 计算期望，兼容 POSIX 上 `join` 产生 `C:\dsh/tool-gateway` 的真实行为；绝对路径用例改用平台原生绝对路径（Windows `C:\abs\dir` / POSIX `/abs/dir`），不再把 Windows 盘符绝对路径假设套到 Linux。此前 Ubuntu job 在 Gate 阶段失败，Windows job 通过。
- **版本同步**：`package.json`、`dsh-plugin.json`、`src/contracts.ts API_VERSION`、`src/gateway/core.ts VERSION`、`scripts/verify-real.mjs EXPECTED_VERSION` 与测试断言升至 `1.16.1`；文档集版本仍为 v1.16（minor 基线），发布示例与验证记录同步 1.16.1。

### Verification

- `pnpm run gate` 全绿（13 文件 159 条、覆盖率 lines 90.48% / branches 83.45% / functions 90.34% / statements 93.82%，selfcheck 22 项，release closure 43 文件）。
- GitHub Actions：PR 分支 `verify (ubuntu-latest)` 与 `verify (windows-latest)` 均通过；`main` 合并后 CI（run `50803004722`）双平台通过。
- 注：`v1.16.1` 标签触发的 Release 工作流暴露了下一项跨平台包面问题——Windows 工作区遗留 CRLF 的 `icon.svg` 使 `SHA256SUMS` 在 Linux 重新生成时与提交值不一致；该问题在 `v1.16.2` 修复（见上）。

### Changed

- 文档集 `06` 验收记录、`09` 工程示例与 `16` 发布清单中的当前包版本同步为 `1.16.1`，其余 v1.16 功能基线不变。

### Security

- 无安全策略变更；本轮仅修正测试断言与版本/文档同步。

### Added

- 无运行时新增能力（补丁版本）。

## [1.16.0] - 2026-12-21

配置持久化与发布成熟度迭代版本（`feature/DSH-26-config-persistence-and-release-maturity`）：面板保存的配置在真实宿主上经官方可选 `ctx.configEditor.edit()` 持久化到 profile patch 并由 Loader 触发热重载，旧宿主/歧义回退运行时热更新且诚实提示；配置修订号跨热重载延续防止旧窗口误命中；补齐 500 工具性能基准、包面文件、自检门禁与 CI/Release/Publish 工作流；保持 `engines.dsh: ">=0.2.3-alpha.2"` 无上界与协议向后兼容，`API_VERSION` 升至 `1.16.0`。

### Added

- **官方配置持久化适配器**：新增 `src/host/config-editor.ts`（`createHostConfigPersistence(host)`）——能力探测 `ctx.get('configEditor', false)` / direct property；`entries()` 解析 own `fiber.entry` 优先、否则按 `options.name/id === 'dsh-plugin-anicgate'` 唯一匹配（多实例歧义返回不可用）；`persist()` 串行队列 + 规范化配置防御克隆，调用 `editor.edit(entry, () => raw)` 持久化完整 raw config 并触发官方热重载；成功 `{supported:true,persisted:true}`，失败/不可用 `{supported:true|false,persisted:false,reason:'failed'|'unavailable'}`，日志只记 sanitized error name。
- **桥契约增量**：`ConfigPersistenceInfo/Result`、`ConfigEnvelope/ConfigUpdateResult.persistence?`；`GET /config` 增 `persistence:{supported}`；`PUT /config` 为 async，成功响应附 `persistence`，持久化成功时过滤 `WORKSPACE_STORE_DIR_RESTART_REQUIRED`；provider 抛错转 `failed` 且不回显原始错误；`src/bridge/service.ts` 的 `GatewayServiceFace.updateConfig` 支持 Promise。
- **配置修订连续性**：`GatewayCoreOptions.initialConfigRevision` + `src/index.ts` 模块级 `configRevisionSeed`，官方热重载后新实例延续上一修订号，旧窗口 `If-Match` 仍 409；进程完全重启后从 1 开始。
- **配置页 UX**：`supported===false` 显示 `tg-banner--info` 运行时提示；保存按 `persisted` 显示成功/持久化失败/仅运行时 toast；持久化成功重新拉取新实例 `revision` 与配置；`dict.ts` 新增中英文案 `gateway.config.runtimeOnly`/`runtimeOnlyToast`/`persistFailedToast`。
- **测试**：`test/config-editor.test.ts` 7 条、`test/performance.test.ts` 1 条（500 工具 rebuild avg 11.79 ms / p95 17.4 ms、去重 step avg 3.52 ms / p95 4.31 ms；阈值 rebuild p95 < 250 ms、step p95 < 100 ms）、`test/bridge.test.ts` +1（persistence 成功/失败/抛错/无 provider）、`test/core.test.ts` +1（`initialConfigRevision`）、`test/conventions.test.ts` +1；共 **13 文件 159 条**，行覆盖 90.48%。
- **包面与供应链**：新增 `LICENSE`（MIT 2026 xuanyuanchumo）、`NOTICE`、`README.en.md`（Features/Installation/Configuration/Development/Compatibility/Docs/Related Plugins/AI Generation Notice/License）、`.gitattributes`、`.editorconfig`、`scripts/selfcheck.mjs`（22 项自检）与 `.github/workflows/{ci,release,publish}.yml`（actions 固定 SHA、Node 24 + pnpm 11.20、最小权限、concurrency、timeout；publish 受 `vars.NPM_PUBLISH_ENABLED` 或 `workflow_dispatch` 控制，`NPM_TK` 仅非空时配置，支持 npm OIDC 可信发布）。`package.json` `files` 纳入 `README.en.md`/`LICENSE`/`NOTICE`；`gate` 增 `selfcheck` 并使用 `test:coverage`。
- **验证**：沙箱 E2E 由 20 项扩至 **26 项**（新增持久化能力探测、PUT 持久化、热重载后修订连续、patch 落盘 `debounceMs: 321`、二次热重载保持、重启后保持）；真机 `verify:real` 由 22 项扩至 **23 项**（`persistence.supported=true` 与 `persisted=true` 断言）；无头 Chrome 真实宿主 UI 探针 27/27（版本 `1.16.0`）。

### Changed

- **版本同步**：`package.json`、`dsh-plugin.json`、`src/contracts.ts API_VERSION`、`src/gateway/core.ts VERSION`、`scripts/verify-real.mjs EXPECTED_VERSION` 与测试断言统一升至 `1.16.0`；`dsh-plugin.json` 更新 `web.routes` reason（官方 configEditor 持久化、不直接读写 profile）与 `x-host-compat.runtime` 可选服务列表（补 `configEditor`）。
- **文档集**：25 篇规范、`docs/doc-manifest.json`（setVersion 1.16）、`docs/README.md`、根 `README.md`、`README.en.md`、`CHANGELOG.md` 同步 v1.16；新增 GW-FR-031/AC-19/GW-NFR-025/US-12/GW-T-528、A20/AL-17、SEC-23、L-24、R-44、UX-T-17 与 08 §2.9/§2.10 实证。
- **门禁与产物**：`pnpm run gate` = `check → compat:check → selfcheck → typecheck → test:coverage → build → pack:check → docs:check → release:check`；`lib/index.js` 239,960 B（234.3 KB）、`lib/contracts.js` 136 B、`client.js` 240,510 B（234.9 KB，≤320 KB）；发布闭包新增 `README.en.md`/`LICENSE`/`NOTICE` 并重算 `SHA256SUMS`。

### Fixed

- **配置重启丢失**：面板保存原先仅内存热更新，重启后恢复默认；v1.16 在支持 `configEditor` 的宿主上写入 profile patch 并由官方热重载，完全重启后仍保持；旧宿主缺失能力时明确提示“仅本次运行生效”，不伪造持久化成功。
- **热重载修订号重置竞争**：官方热重载会重建实例使 `configRevision` 回到 1，旧窗口携带 `If-Match: 1` 可能覆盖新配置；v1.16 通过模块级种子延续修订号，沙箱/真机实测旧 `If-Match` 仍被 409 `GW-E-605` 拒绝。
- **错误信息泄露面**：持久化异常不进入 HTTP 响应体或日志细节（仅 `reason` 白名单 + sanitized error name），不泄露 profile 路径/堆栈。

### Security

- **不私写 profile**：配置持久化只调用官方可选 `configEditor.edit()`（由 Cordis Loader 校验并协调 profile patch），不直接拼接路径或写 `cordis.patch.yml`；能力缺失/多实例歧义回退运行时热更新（SEC-23、L-24）。
- **写入隔离与并发**：内存更新失败（400/409/500）不触发持久化；持久化队列严格串行且传入防御克隆，失败不否定已生效内存配置且不伪报成功。
- **发布供应链**：CI/Release/Publish 工作流固定 action commit SHA、显式最小权限（publish 仅 `id-token: write` + contents read）、concurrency 取消旧运行、timeout 限制；`selfcheck` 静态校验并由 `gate` 强制执行。

## [1.15.0] - 2026-12-21

面板滚动、分页与跨页连通迭代版本（`feature/DSH-25-panel-scroll-pagination`）：针对真实宿主固定视口高度导致长内容被裁切、工具池/审计信息截断与列表过长难以定位的问题，修复面板独立滚动容器，新增统一客户端分页组件与纯函数、表格容器横向滚动与长文本换行，并补齐六标签快捷入口与工具池↔审计预筛选联动；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与协议向后兼容，`API_VERSION` 升至 `1.15.0`。

### Added

- **分页纯函数与组件**：新增 `src/client/pagination.ts`（`PAGE_SIZES=[20,50,100]`、`DEFAULT_PAGE_SIZE=20`、`MAX_PAGE_SIZE=500`、`normalizePageSize`、`pageCountOf`、`clampPage`、`paginate`、`pageWindow`）与 `ui.ts#Pagination`（摘要、每页条数选择、首页/上一页/5 页窗口/下一页/末页、`aria-label` 与 `aria-current="page"`、空数据不渲染）；`test/pagination.test.ts` 新增 7 条边界/空态/越界/全量无遗漏单测。
- **跨页连通**：总览五张卡片增加快捷入口（编辑配置/查看工具池/管理工作空间/查看当前会话/查看审计）；工具池卡片头增加“工作空间策略/查看审计事件”、行内增加“审计”并预筛选审计工具、无会话时一键绑定默认会话；审计页增加“前往工具池/清空筛选”；当前会话与工作空间页互跳到工具池和会话；`app.ts` 增加 `goTab`/`openAudit(tool?)`/`auditSeed` 与 `onNavigate`/`onPickSession` 回调。
- **i18n 与静态契约**：中英文同步新增分页/快捷入口/清空筛选等键；`conventions.test.ts` 扩展为 5 条，扫描客户端禁止 `localeCompare`，锁定 `.tg-root` 滚动规则、分页接线、跨页导航与 `.tg-pager*`/长文本换行/表格最小宽度 CSS。

### Changed

- **面板独立纵向滚动容器**：`.tg-root` 增加 `flex:1 1 auto; align-self:stretch; height:100%; max-height:100%; min-height:0; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain; scrollbar-gutter:stable; scrollbar-width:thin`，解决真实宿主 `.mP3x-q_centerCol`/`.mP3x-q_frame` 固定 1000px 且 `overflow:hidden` 时配置页/工具池内容被裁切、滚轮无效的问题；六标签宽度保持恒等（1440px 视口均 1160px）。
- **工具池分页与展示**：移除“加载更多”累积渲染与 `shown` 状态，改为对客户端全部 ≤500 行过滤/排序后的 20 条/页分页；搜索/状态筛选/每页条数变化回第 1 页，数据变化页码自动收敛；排序改为 UTF-16 码元比较（同步修复 `Config.ts` 的 `localeCompare`）。
- **审计分页与展示**：拉取上限由 200 提至 500；kind 服务端过滤（250ms 防抖）与 tool 客户端精确过滤后分页；时间显示完整 `toLocaleString()` 日期时间；长详情保留完整 `title` 并用 `.tg-cell-wrap` 换行；过滤/页大小变化回第 1 页、清空筛选重置过滤。
- **响应式与文档**：≤720px 分页按钮与每页条数选择均 ≥36px 触控高度，≤480px 分页条纵排；表格最小宽度 720px 在 `.tg-table-wrap` 内横向滚动（区域可聚焦、`role="region"`、焦点环、`overscroll-behavior-x:contain`），避免窄屏逐字换行/截断。25 篇文档、`docs/doc-manifest.json`、根 `README.md` 与 `CHANGELOG.md` 同步 v1.15。

### Fixed

- **长内容被宿主裁切且无法滚动**：`.tg-root` 无自身滚动导致配置页 `scrollHeight=2003` 超出视口的内容不可达；v1.15 后真实宿主滚轮实测 `scrollTop=420`，工具池注入长内容后 `scrollTop=380`。
- **信息截断与逐字换行**：徽标改为可换行 `overflow-wrap:anywhere` 不再硬截断；`.tg-kv-v` 长值可换行；审计长详情 `.tg-cell-wrap`/`title` 全量展示；480px 下表格保持 720px 最小宽度并在容器内横向滚动，不再被挤成逐字换行。
- **只过滤已加载行**：工具池/审计搜索过滤作用于全部已拉取数据并重置分页，不再受“仅过滤已加载行”限制；`gateway.action.loadMore` 不再被 UI 使用。
- **跨页断点**：Overview 卡片原为纯展示、工具池与审计/工作空间孤立、无会话时无从选择；v1.15 全部补齐联动入口与一键绑定。

### Security

- **无新增攻击面**：分页/过滤/排序全部在客户端基于既有 `GET /pool`、`GET /audit` 脱敏响应计算，不新增 HTTP 路由、请求参数或服务端查询面；`pageSize` 经 `normalizePageSize` 仅接受 20/50/100，页码经 `clampPage` 钳制，空列表返回安全默认值（SEC-22）。
- **安全渲染**：新增筛选值、工具名、长详情仅作为 React 文本节点与 `title` 属性输出，无 `dangerouslySetInnerHTML`/HTML 拼接；排序无 locale 依赖；滚动与分页 CSS/组件不引入外部资源或依赖。

## [1.14.0] - 2026-12-21

官方 API、展示元数据与面板主题契约对齐版本（`feature/DSH-24-audit-v114`）：对照 `dsh-plugin-dev-kb`、`dsh-plugin-git-dev-kb` 与真实 DSH 0.3.0-rc.4 随包官方文档/类型，补齐插件展示资源、宿主 `meta.stylesheets` 样式通道、`ToolErrorInfo`/`ToolGuard` 结构化拒绝与事件监听器防抛；修复面板沿用已不存在的旧主题变量导致暗色主题失效的问题；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与协议向后兼容，`API_VERSION` 升至 `1.14.0`。

### Added

- **官方展示元数据**：新增 `locale/en.json`、`locale/zh.json`（`meta.title`/`meta.description`）与自包含 36×36 透明底 `icon.svg`；`exports` 增加 `./locale/*.json`、`./icon`，`files` 纳入发布包。
- **静态契约校验**：`pack-check.mjs` 校验 locale JSON（无零宽字符/BOM、必填标题描述、可选 detail 边界）、SVG 安全约束（无 script/style/外链/事件属性/实体，≤256 KiB）与图标格式魔数；`check-dsh-compat.mjs` 要求展示导出键；`check-release.mjs` 将三份资源纳入发布闭包。
- **回归测试**：新增主题/样式/meta 静态规范测试与 locale 订阅即时刷新测试，共 **10 文件 140 条**全部通过。

### Changed

- **客户端样式交付**：`client.js` 通过 `ModuleLoader` 的 `meta: () => ({ stylesheets: { 'src/client/ui.ts': { text: () => PANEL_CSS } } })` 向宿主 `DocumentStyles` 交付 CSS，移除 `ensureStyles()` 与手工 `<style>` DOM；样式随插件卸载/热更新自动替换。
- **主题语义 token 迁移**：面板 CSS 全部迁移到宿主 0.3 官方 `--dsw-alias-*`、`--dsw-radius-*`、`--dsw-elevation-*` 变量，支持明暗主题；采用 0.5px 中性描边、状态/虚线 1px、圆角刻度（控件 R12/紧凑 R8/卡片 R20/对话框 R28）、胶囊 `corner-shape: round`、`@media (hover: hover)` 包裹 hover、`prefers-reduced-motion` 降级、移动端触控高度与响应式断点。
- **语言切换即时刷新**：`i18n/dict.ts` 增加订阅与版本计数，App 订阅后语言/宿主翻译器变化立即重渲染全部 slot 文案。
- **结构化拒绝**：`tools/pre-execute` 与 `tools.guard` 的隐藏调用拒绝统一附带 `info: { name: 'GatewayHiddenToolError', code }`（补齐宿主 `ToolErrorInfo.name` 必填字段）；`tools.guard` 返回 `{ reason, info }` 对象而非裸字符串。
- **监听器健壮性**：`tools/change` 与 `agent/disposed` 回调增加同步 try/catch 防抛（宿主 0.3 监听器抛错会触发贡献回滚/AggregateError），新增 `tools_change_error_total` 指标；移除未使用的私有 `hostVersion` 字段与对应文件读取逻辑。
- **文档集**：全部 25 篇规范、`docs/doc-manifest.json`、`docs/README.md`、根 `README.md` 同步 v1.14；补充展示元数据、meta 样式、主题 token 与 0.3 官方 API 实证。

### Fixed

- **暗色主题与回退色失效**：旧样式引用的 `--dsw-text-1`/`--dsw-surface-1`/`--dsw-border-1`/`--dsw-color-accent`/`--dsw-radius-m|s` 在 DSH 0.3 宿主中不存在，导致组件始终落到硬编码浅色回退值；v1.14 全部替换为存在的官方语义 token。
- **样式热更新残留**：移除手工 `<style id="dsh-plugin-anicgate-panel-style">` 注入后，客户端模块热更新/卸载不再留下旧 CSS。
- **结构化错误身份不完整**：原 `pre-execute` 拒绝 `info` 仅含 `code` 缺少 `name`，不符合 dsh-tools 0.3 `ToolErrorInfo` 契约；v1.14 由 `hiddenToolDenial()` 统一生成。

### Security

- **样式注入面收敛**：浏览器端不再拼接或注入 `<style>` 到 `document.head`，CSS 仅作为模块静态元数据交给宿主统一管理；`ui.ts` 不再包含 `document.createElement`。
- **展示资源供应链校验**：图标与 locale 在打包/发布门禁中做静态安全校验（禁止脚本、外链、实体与事件属性；图标 ≤256 KiB；locale 禁止隐藏零宽字符与 BOM），避免插件管理页未激活渲染阶段引入主动内容。
- **监听器不外抛**：`tools/change`、`agent/disposed`、`session/event` 及既有 safe 包装的事件/钩子异常均被捕获并计数，不因插件错误回滚宿主编排或中断事件派发。

## [1.13.0] - 2026-12-21

审计迭代与边界加固版本（`feature/DSH-23-audit-v113`）：结合 `docs/` 25 篇规范、DSH 宿主能力与源码复核，修复 `next-session` 放宽冻结不完整、配置热更新/工作空间写操作到下一步前的权限空窗、`workspaceOverBudget` 滞留、工具注销后陈旧 `denied` 遮蔽重新注册、宿主无 `tools/change` 时轮询兜底缺失与 `session/event` 未订阅等缺口；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与协议向后兼容，`API_VERSION` 升至 `1.13.0`。

### Added

- **回归与属性测试**：新增 `test/property.test.ts`（fast-check）覆盖路径规范化幂等/根锚点、关键词评分确定性/有界排序、工作空间有效视图合并不变式；`core.test.ts` +3、`policy.test.ts` +1，共 **10 文件 138 条**全部通过。
- **可观测指标**：`pool_poll_total`、`workspace_root_change_events_total`、`workspace_root_change_unmatched_total`、`workspace_root_change_refreshed_total`、`session_event_error_total`。
- **会话运行时字段**：`SessionRuntime.frozenView`/`frozenAvailable`/`workspaceRootPending`，`WorkspaceView` 导出 `mergeDeferredWorkspaceView`。

### Changed

- **工作空间生效时机（P-07/U-12）**：`runPreStep` 以 `frozenView` + `mergeDeferredWorkspaceView(frozen, current, frozenAvailable, pool, cfg)` 合成每步有效视图——收紧（新增 `denied`、缩小 scope、删除档案/恢复 inherit）立即对账，放宽（解除旧 `denied`、扩大 scope、新增 `pinned`）对旧会话继续阻塞到新会话；`applyMode='immediate'` 仍下一步合并新增项；`decideStep`、`applyVisibility`、半开探测、隐藏调用兜底、`unlock`/`explain`/`status` 共用同一有效视图。
- **预算状态**：`workspaceOverBudget` 每步按有效视图重算，预算回调/放宽后自动清除。
- **工具池**：`runPreStep` 在宿主无 `tools/change` 或事件尚未到达（`toolsChangeSeen=false`）时执行 50 ms 节流轮询 `pollPoolIfDue()`；`index.ts` 收到首个 `tools/change` 后调用 `noteToolsChange()` 关闭轮询。
- **事件接入**：`src/index.ts` 订阅 `session/event`（safe 包装），`core.onSessionEvent` 仅处理 `workspace-root/change` 并置 `workspaceRootPending` 提示位，下一步消费计数；每步仍直读 `workingDirectory.get/host` 或 `session.header.cwd`，不维护 `wsCache`。

### Fixed

- **权限空窗**：`GatewayCore.onConfigApplied` 不再清空 `views`、不再因任意 workspace 配置变化解冻快照或清空 `workspaceOverBudget`；`putWorkspace`/`deleteWorkspace`/`actWorkspaceSuggestion` 成功后不再 `views.clear()`，避免热更新/管理写到下一步前隐藏调用绕过工作空间限制。
- **工具注销状态清理**：`decideStep` 在 `needResolve` 时从 `state.denied` 清理不在 `pool.names ∪ pool.overflowNames` 中的已注销工具（保留 `maxPoolTools` 溢出工具），重新注册不再被陈旧禁用静默屏蔽。
- **文档集**：全部 25 篇规范、`docs/doc-manifest.json`、`docs/README.md`、根 `README.md` 同步 v1.13；修正 12 A11/A12/A14 与 08 中 `wsCache`/`realpath`/`factSource` 等过时描述，并同步 10 文件 138 条、产物体积（`lib/index.js` 230.9 KB / 236,405 B，`client.js` 212.6 KB / 217,676 B，`lib/contracts.js` 136 B）。

### Security

- **消除热更新/管理写权限空窗**：配置应用与 `PUT/DELETE` 工作空间、建议操作保留现有有效视图与冻结快照，下一步 pre-step 再按新策略合并；兜底/解释/状态使用同一有效视图，隐藏调用在重算前仍受旧视图约束。
- **放宽延迟防绕过**：`next-session` 下解除旧 `denied`、扩大 scope、新增 pinned 不再对旧会话即时生效；所有旧会话中原本因 scope/denied 阻塞的工具继续阻塞至新会话。
- **事件安全**：`session/event` 与 `tools/change` 回调均 safe 包装，异常仅计数不向宿主事件派发抛错；工具注销清理 `state.denied` 时保留 `pool.overflowNames`，防止被 `maxPoolTools` 溢出的工具丢失禁用态。

## [1.12.0] - 2026-12-21

审计迭代与边界加固版本（`feature/DSH-22-audit-v112`）：复核 `docs/` 25 篇规范、宿主能力与源码，修复工作空间幽灵观察项与 DELETE 误报 404、存储锁异常路径忙等、`maxPoolTools` 热缩容存量滞留与溢出可见性泄漏、配置词表静默截断与校验缺口、会话手动禁用上限误耦合；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与协议向后兼容，`API_VERSION` 升至 `1.12.0`。

### Added

- **契约增量**：`WorkspaceResult.summary?: WorkspaceSummary`（`src/contracts.ts` 与桥侧结构类型同步）；DELETE 工作空间在无活跃观察会话时返回删除前摘要，HTTP 200 + `WorkspaceSummary`，有活跃会话仍返回详情。
- **回归测试**：新增 7 条单测（总计 9 文件 131 条）并扩展配置校验断言，覆盖空观察项清理与 DELETE 摘要契约、锁路径目录占位退避超时、池缩容裁剪与扩容补回、手动禁用上限固定 64、池缩容旧溢出可见性与桥 DELETE summary 响应。

### Changed

- **工具池**：`rebuild` 按 `registrationOrder` 与宿主定义顺序统一裁剪至 `maxPoolTools`，热调低立即删除超限既有记录并纳入 `overflow`，热调高按宿主顺序补回（被淘汰记录需插件重新声明）；`visibleSetOf` 仅将 `pass-through` 且通过禁用/范围过滤的溢出名加入可见集，旧 `activeSet` 中溢出工具不再绕过 `unmanagedPolicy='deny'`/手动禁止/范围过滤。
- **工作空间生命周期**：`releaseSessionAt` / `releaseSession` 在会话集合为空时一律移除观察项，仅未配置键消失时触发索引重建；`deleteWorkspace` 删除前清理同键空观察项并在提交失败时恢复，彻底消除删除后复活的幽灵工作空间。
- **会话手动禁用**：`deny()` 上限改用共享常量 `SESSION_MAX_DENIED=64`，不再受 `workspace.maxDeniedTools` 配置影响。

### Fixed

- **面板宽度一致（v1.12 修订）**：`.tg-root` 显式 `width: 100%; min-width: 0`。宿主 `main` 插槽经 `display: contents` 将面板根节点作为 `mainPanel`（flex 容器）的直接 flex item，原先 `width:auto` + `margin:0 auto` 会按各标签页内容 intrinsic 宽度收缩（总览 1160px、工作空间仅 758px 并居中偏移）；修复后各标签页统一填满可用宽度并保持 1200px 上限。
- **存储锁**：`acquireLock` 每轮检查 deadline，陈旧锁使用 `lstat` 判定后仅 `unlink` 锁路径（不递归目录），`lstat`/`unlink` 异常统一进入 25 ms 退避直至返回 `lock-timeout`，修复锁路径被旧目录占位或权限不足时的无界忙等与事件循环阻塞。
- **文档集**：全部 25 篇规范、`docs/doc-manifest.json`、`docs/README.md`、根 `README.md` 同步 v1.12 基线、131 条单测与产物体积（`lib/index.js` 225.9 KB / 231,309 B，`client.js` 212.6 KB / 217,676 B，`lib/contracts.js` 136 B）。

### Security

- **配置校验**：`pickKeywordMap` 支持键正则、最小词长与词正则校验，`synonyms`/`toolKeywords` 超过 `maxWords` 直接报错回退而非静默截断；`toolKeywords` 词长下限 2、上限 24，键须匹配工具名规范；`workspace.storeDir` 拒绝控制字符。

## [1.11.0] - 2026-12-21

审计迭代与边界加固版本（`feature/DSH-21-audit-v111`）：结合 `docs/` 25 篇规范、DSH 宿主能力与源码逐项核查，修复满容量工具池整批替换溢出、目录切换观察项泄漏、PTC 放宽预算口径、档案删除快照滞留、远程 host 缺 cwd 错绑、初始化失败不可重试、ETag 缓存竞态等缺口；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与协议向后兼容，`API_VERSION` 升至 `1.11.0`。

### Added

- **契约增量**：`WorkspaceDetailTool.unlockPolicy?: 'auto' | 'manual'`，面板本地预览据此精确排除 `manual` hint 常驻候选（与后端 `resolveBase` 同构）。
- **回归测试**：新增 8 条单测（总计 9 文件 124 条），覆盖池整批替换/关键词重算/归属切换、目录切换解绑与索引一致、PTC 有效预算 `overBudget`、档案删除快照清理、远程 host 缺 cwd、无关配置热更新、初始化失败重试、详情 `unlockPolicy` 与显式 `baseTools` 排除自动拉取、客户端 304 在途清缓存重取。

### Changed

- **工具池**：`rebuild` 先确定有效定义集合并剔除陈旧记录，再核算 `maxPoolTools` 容量，整批工具替换不再被旧记录占用容量而误判溢出；`rebuild` 对既有记录按当前配置重算关键词（修复 `maxPoolTools` 与 `toolKeywords` 同时热更新时旧关键词滞留）；`declare` 归属切换到新插件（含 unmanaged 纳管）时清零旧归属的可用性上报。
- **PTC 预算口径**：`decideStep` 的 `overBudget` 按有效预算（放宽后的工具/Token 上限）判定并忽略 PTC 放宽下的名义 `workspaceOverBudget`；`GatewayStatus.session.overBudget` 直接投影最近一步结果，与解锁准入一致。
- **工作空间观察与快照**：`WorkspaceManager.resolveFact` 接收 `previousKey`，目录切换或失效时先释放旧观察项，避免 `sessionCount` 泄漏与索引重排后的陈旧索引；档案删除后已存在会话下一步同步清空 `pinnedSnapshot`/`workspaceOverBudget` 并更新 `workspaceRevision`；无关配置热更新不再误清 `workspaceOverBudget`；`resolveBase` 自动拉取资格排除显式 `config.baseTools`。

### Fixed

- 修复满容量池整批工具替换时新旧记录同时占用容量判定，导致所有新工具进入 overflow 的问题。
- 修复会话切换目录后旧未配置工作空间仍保留 `sessionCount`（直至会话销毁）及索引可能陈旧的问题。
- 修复 PTC `relax` 会话已按放宽预算放行却仍被报告 `overBudget` 的状态口径冲突，以及档案删除后旧 pinned/预算标记永久滞留的问题。
- 修复 `workingDirectory.host(session)` 已选中远程宿主但缺少 `cwd` 时回退本地 `svc.get`/header，导致本地路径被错绑到远程 hostId 的问题。
- 修复工作空间初始化失败后 `core.init()` 永久缓存已解决 promise 而不再重试的问题。
- 修复自动拉取建议生命周期提交失败后仍继续晋升并把旧建议写回的问题。
- 修复客户端 GET 在途期间写请求清空缓存、迟到 304 仍返回旧数据的问题；GET 缓存增加 64 条上限。
- 修复存储锁文件写入失败后句柄/锁文件遗留、用量文件写入失败遗留临时文件、用量晋升 7 日窗口计入未来日期的问题。

### Security

- 档案校验收紧：`denied[].source` 仅允许 `manual`（或省略）、`since`/建议 `calls/sessions/at` 必须为有限非负数、工具名严格遵守名称正则；用量文件工具键与晋升记录按正则校验，避免损坏/伪造文件绕过校验。
- 存储锁改用 `lstat` 检测陈旧锁，锁文件创建后写元数据失败时关闭句柄并清理；用量目录与文件继续强制 `0700/0600` 权限。
- 客户端 GET 写后读一致性修正与缓存条目上限，避免长会话下内存无界增长及旧数据回放。

## [1.10.0] - 2026-12-21

审计加固与体验闭环版本（`feature/DSH-20-reliability-ux`）：结合 `docs/` 全部 25 篇文档、DSH 宿主 `working-directory`/生命周期/桥能力与社区插件分层实践，补齐冷启动就绪、自动拉取建议生命周期原子提交、未激活隐藏调用判定与反馈队列、工作空间原始配置回显与本地预览同构、存储符号链接防护、池快照不可变与高水位回收、dispose 静默等待及响应式/可访问性细节；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与协议向后兼容，`API_VERSION` 升至 `1.10.0`（仅可选字段/枚举增量）。

### Added

- **契约增量**：`WorkspaceDetail.saved`（已保存原始 scope/pinned/denied，inherit 模式也回显保留配置）、`PoolEntry.deniedBy`（`user | workspace`）、`BlockCode.NOT_ACTIVE`、`ToolGatewayService.ready?()`、`GatewayHostContext.effect` 支持异步清理、`AutoPullOutcome.refreshed/pruned`（仅非空出现）。
- **服务就绪预热**：`GatewayCore.ready()` 预加载工作空间存储与能力探测；桥 `work()` 在分发前 `await service.ready?.()`（失败吞错），解决冷启动 `/workspaces`、`/status`、`/preview` 读到空存储；插件入口 setup 预热并把清理改为 `async` 等待 `core.dispose()`。
- **建议生命周期闭环（A15）**：`WorkspaceUsageTracker.evaluate` 先按当前窗口刷新已有建议 calls/sessions，剔除工具删除/范围收紧/denied/pinned/manual/suppressed/低于阈值项，再填充新建议至 32 上限；`withSuggestionChanges` 原子应用新增/刷新/剔除且不改 `revision`；`withDismissSuggestion` 清理过期抑制并限制 ≤128；manager 单次 `commitProfiles` 原子提交，失败不改内存、不虚报计数；新增审计 `auto_pull_suggestions_refreshed`/`auto_pull_suggestions_pruned`、指标 `workspace_init_failed_total`/`pre_step_error_total`/`agent_created_error_total`/`usage_flush_failed_total`、审计 `workspace_init_failed`。
- **隐藏调用判定**：`hiddenCallVerdict` 对已注册但未激活的纳管工具返回 `NOT_ACTIVE`（入反馈队列并在 reason 中区分是否入队）；未注册/池溢出在 pass-through 下放行但手动/工作空间禁止与范围仍拦截；manual deny 清理反馈队列；`undeny` 对工作空间 denied 返回 `GW-E-307`，非禁用项幂等无审计；`poolEntries` 标注 `deniedBy`。
- **远程项目发现**：`readWorkspaceFact` 读取 `workingDirectory.host(session)` 的 `{id,cwd}`，远程 host 项目以 `cwd` 为 key 并携带 `hostId`，回退 `get(session)` 与 session header。
- **存储与池加固**：工作空间存储/用量文件 `lstat` 拒绝符号链接与非普通文件；`PoolRegistry` 快照克隆并冻结记录/关键词/标签/可用性/清单（旧快照不可变），未纳管宿主标签清空同步，回收无归属 `tool:*` 高水位桶；`storeDir` 首次解析冻结（热改需重启，保留告警）。
- **测试与工程约束**：新增 `test/conventions.test.ts` 静态扫描浏览器侧 Node 内建/宿主私有包/危险 DOM sink、运行时未声明宿主包导入及 `shared/` 零依赖；补充 17 条单测覆盖就绪预热、Content-Type 后缀拒绝、加密 socket 默认端口、NOT_ACTIVE/反馈队列、工作空间 denied undeny、host.cwd、dispose 幂等、建议刷新/剔除/抑制上限、符号链接存储与池快照/高水位。

### Changed

- **工作空间面板**：`draftFromDetail` 优先使用 `detail.saved`，不丢失冲突/不可用/范围外条目及 inherit 保留配置；`computePreview` 对齐后端 `composeWorkspaceView`+`resolveBase`（denied 排除、显式 baseTools 顺序、hint 候选排序与手工/破坏性过滤、截断与 `allowEmptyBase=false` 兜底、预算与 eligible 计数）；scope chips 展示草稿中未匹配项并可移除，三列表受共享上限（64/128/64）约束；虚拟列表增加 `followFocus`，鼠标滚动不再被 `focusIdx=0` 锁死；保存/删除/建议操作使用同步 ref 锁防重复提交；`maxPinned`/`maxDenied` 上限对齐共享常量。
- **工具池面板**：Explain 请求使用 AbortController 并在关闭/切换会话/卸载时失效；抽屉操作对 workspace denied 隐藏 unlock/undeny，行内按钮按 `deniedBy` 区分；`undeny` 确认文案补齐；操作按钮加同步防重入锁。
- **配置与总览面板**：数字输入改为原始字符串草稿 + blur 归一化/校验（修复受控 number 无法输入小数/清空），`savingRef` 真正同步锁；基础工具上限 100 与计数提示；配置加载失败可重试；总览刷新失败显示错误与重试；样式注入按 `<style>` 引用计数且 cleanup 幂等，补充 `:focus-visible` 与小屏适配。
- **桥与宿主健壮性**：无端口 Host 按 socket 加密状态取默认端口 443/80；`readJsonBody` 错误/中止监听前移避免提前返回后未处理事件；Content-Type 仅接受 `application/json`（可带参数）；`onAgentCreated` 监听异常隔离；dispose 幂等并等待在途任务静默与用量落盘。

### Fixed

- 修复冷启动首个桥请求读到空存储、插件卸载清理未等待异步落盘与在途任务的问题。
- 修复已有自动拉取建议计数陈旧、前提失效后残留，以及 auto 模式因候选排序不完整而漏晋升的问题。
- 修复未激活纳管工具被笼统报 `NOT_REGISTERED`、反馈队列混入禁止/不可用/范围外工具的问题。
- 修复工作空间面板丢失原始配置、本地预览计数与后端不一致、滚动虚拟列表空白、保存/建议按钮同 tick 重复提交、scope 未匹配项不可见的问题。
- 修复工具池抽屉关闭后迟到响应重新打开、workspace denied 仍展示 undeny、取消禁用确认文案错误的问题。
- 修复多挂载点或重复卸载误删注入样式、符号链接存储文件可被读取/替换、池旧快照被后续上报原地修改的问题。

### Security

- 存储层 `lstat` 拒绝符号链接与特殊文件，避免本地链接把读取或原子替换引向工作区目录外；`suppressed`/scope/会话 denied 等集合使用共享硬上限防止档案超出校验边界。
- 桥层加密默认端口感知与严格 JSON Content-Type 校验，减少反向代理/TLS 终止场景下的同源误判与宽松媒体类型解析。
- 面板侧对 workspace denied 不再提供无效解锁/取消禁用入口，降低误操作与误导性提示；scope 与 number 表单在提交前统一归一化与范围校验。

## [1.9.0] - 2026-12-20

可靠性与体验深化版本（`feature/DSH-19-reliability-ux`）：围绕并发写一致、存储与输入硬边界、池序与指纹稳定、自动常驻闲置回收、同源端口安全、状态工具热切换及配置/工作空间页面 UX 修复多项缺口；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与协议向后兼容，`API_VERSION` 升至 `1.9.0`（仅可选字段/告警增量）。

### Added

- **自动拉取闲置降级（A15）**：`workspace.autoPull.idleDemoteDays` 真正生效——会话结束评估时，仅对 `source='auto'` 且已满期、近 N 个自然日零调用的常驻工具降级（`WorkspaceUsageTracker.idleAutoDemote`/`withIdleDemoted`）；manual/adopted 永不自动移除；新增审计 `auto_pull_demoted` 与指标 `auto_pull_demoted_total`；`WorkspaceDetail.autoPull.effective.idleDemoteDays` 暴露生效值。
- **状态与配置契约增量**：`GatewayStatus.gateway.effectiveMode`（`dispatch-proxy` 仅保留配置值，当前按 `scope-restrict` 执行并显式报告）、`GatewayStatus.pool.overflowNames`、`ConfigUpdateResult.warnings`（`workspace.storeDir` 热变更返回 `WORKSPACE_STORE_DIR_RESTART_REQUIRED` 并写 `config_restart_required` 审计，面板 toast 提示）。
- **状态工具热切换**：`core.onConfigUpdated` 订阅钩子；`statusToolEnabled` 在运行时动态注册/注销 `gateway_status` 并刷新工具池，插件卸载时兜底注销。
- **面板体验与无障碍**：配置页脏草稿保护（轮询不再覆盖未保存编辑，服务端 revision 变化显示非破坏性提示与重载按钮，Ctrl+S 使用真实 ref 守卫）；工作空间页 150ms 去抖调用 `POST /workspaces/:idx/preview`（`apiPreviewWorkspace`，不清空 GET 缓存、失败回退本地 `computePreview`）；Modal/Drawer 共用 `useDialogFocus`（Tab 焦点陷阱、Escape、焦点恢复、`aria-labelledby`）；`App` 增加 `aria-live` 状态播报与 `.tg-sr-only`；补充 720px/480px 响应式样式与统一 `:focus-visible`。
- **测试**：新增 14 条单测（8 文件 102 条），覆盖池增量登记序与 `overflowNames`、scope 标识符正则/`isTightening`、存储 1 MiB/128 上限与加载回退、用量窗口 off-by-one/7 日限频/闲置降级、并发同 `If-Match` 串行化、`dispatch-proxy` 有效模式、storeDir 告警、降级多步稳定与半开恢复、guard 原因顺序、`auto_pull_demoted_total`、`gateway_status` 热切换、协议感知同源端口/IPv6 与严格工具名。

### Changed

- **池与缓存指纹**：`PoolRegistry.rebuild` 增量重建从现有最大 `registrationOrder + 1` 追加新工具，消除新工具插回 0 造成的池序抖动；降级/应用失败期间的策略 diff/`changed` 改基于逻辑 `activeSet`，并回滚 `fingerprintChanges`/`cacheHitStreak`，半开探测恢复后提交新 `appliedFingerprint`/`appliedNames`；`dispatch-proxy` 与 `scope-restrict` 均按有效模式 `scope-restrict` 执行与比较。
- **用量窗口数学模型**：`window()` 改为 `span=max(1,floor(windowDays))`、`startDay=dayKey(now-(span-1)*DAY_MS)`、忽略未来日；`promotions7d` 滚动 7 日（今日+前 6 日）；`flush` 保留 `now-(keep-1)*DAY_MS` 之后数据；usage 文件加载限 4 MiB/普通文件，写盘 `0700/0600` 权限。
- **输入与存储边界**：`validatePatch` 对 `allowPlugins`/`allowTools`/`allowTags`/`pinned`/`denied` 实施正则与上限校验；`isTightening` 补判 `inherit → custom + restrict`；`isValidProfile` 严格校验 scope 数组、pinned/denied/suppressed/suggestions 上限与字段类型；存储加载/写入硬上限 `MAX_STORE_BYTES=1 MiB`、`MAX_PROFILES=128`，主文件超限回退 `.bak`，写盘 `store-too-large`/`too-many-profiles` 映射为 `GW-E-309`。
- **并发与生命周期**：`WorkspaceManager` 引入 `mutationChain` 串行化 `putWorkspace`/`deleteWorkspace`/`actWorkspaceSuggestion`/`evaluateAutoPull`；`observe()` 已存在 key 仅更新会话索引不重建全部条目；`evaluateAutoPull` 返回 `{suggestions,promoted,demoted}`；配置/工作空间/总览页展示有效模式与溢出名单。
- **桥与文档**：`bridge/routes.ts` 工具名正则与池/配置统一为 `/^[a-z][a-z0-9_.-]{0,63}$/`；`ConfigUpdateResult.warnings` 经 PUT `/config` 透传；版本元数据升至 1.9.0（`package.json`、`dsh-plugin.json`、`API_VERSION`、`VERSION`、`verify-real.mjs` 断言）；25 篇文档同步 v1.9 状态、快照与追溯矩阵。

### Fixed

- 修复配置页 2s 轮询无条件覆盖未保存草稿与快捷键守卫引用失效的问题。
- 修复工作空间页本地预览与服务端 `projectPreview` 漂移、未使用 `POST /workspaces/:idx/preview` 的问题。
- 修复降级/应用失败期间每步重复判定 `changed`、重复写 `active_set_changed` 审计、指纹计数漂移，以及探测恢复后 `appliedFingerprint` 永久滞留旧值。
- 修复 `PoolRegistry` 增量重建导致新工具池序抖动；修复 `UsageTracker` 窗口与 7 日限频多算 1 天；修复 `dispatch-proxy` 配置下每步重复施加约束；修复 `hiddenCallVerdict` 中 `UNMANAGED` 先于 `SUSPENDED` 的顺序偏差。
- 修复 `Drawer` 缺少 Tab 焦点陷阱、Modal/Drawer 缺少 `aria-labelledby`、主面板缺少状态播报的问题；修复 `statusToolEnabled` 热更新后不动态注册/注销 `gateway_status`。

### Security

- 存储层：`workspaces.json`/`.bak`/usage 文件大小与档案数硬上限、严格档案字段校验、锁文件 `wx`+`0600`、目录 `0700` 与文件 `0600`（POSIX best-effort），防止超大/畸形存储导致内存与磁盘滥用。
- 桥层：同源校验改为协议感知的“主机名 + 有效端口”精确比较（`Host: localhost:80` 不再与 `https://localhost` 误判同源，支持 IPv6 方括号与端口 1..65535 校验）；工具名严格小写正则，拒绝大写/冒号/控制符输入。
- 并发一致性：同一 `If-Match` 的并发工作空间写/删/建议操作严格串行，仅一个成功、其余返回 `GW-E-609` 冲突；配置 revision 与写队列保持原子提交。
- 宿主兼容：`engines.dsh` 与 `x-host-compat` 保持开放上界；新增能力均为可选探测/可选字段，旧宿主与旧客户端可降级运行。

## [1.8.0] - 2026-12-20

审计加固版本（`feature/DSH-18-audit-hardening`）：围绕策略闭环、工作空间边界、宿主能力观测、桥安全与配置一致性修复 16 项缺口；保持 `engines.dsh: ">=0.2.3-alpha.2"` 不设上界与 HTTP/服务/存储兼容，新增第 16 条逻辑路由 `POST /api/tool-gateway/workspaces/:idx/preview`。

### Added

- **工作空间预览路由**：`POST /api/tool-gateway/workspaces/:idx/preview`（`previewWorkspace?` 可选服务方法；未知空间 404 `GW-E-612`、非法 patch 400 `GW-E-610`、未实现 503 `GW-E-604`）；`dsh-plugin.json` `x-routes` 增至 16 条。
- **宿主能力观测**：`readToolDefs` 只读解析 `ToolDefinition.guidance`（字符串或 `text(available)` 函数，截断 8000 字符，异常标 `guidanceUnreadable`）与 `deferLoading`；`defDigest` 与 `estimateToolTokens` 计入可读 `guidance`；首见指标 `defer_loading_observed`、`guidance_unmeasured_total`，`capabilities.deferLoading` 随真实观测置位。
- **策略观测与审计**：新增 `ReasonType='unmanaged_reconcile'`、指标 `empty_base_fallback_total`、`unmanaged_reconciled_total`；池快照新增 `overflowNames`；`dispose()` 追加 `gateway_disposed` 审计事件；`gateway_status` 支持带 `agent` 的 ToolRunContext 返回对应会话状态。
- **配置单一事实来源**：新增零依赖 `src/shared/limits.ts`（`PROFILE_MAX_PINNED=64`、`PROFILE_MAX_DENIED=256`、`CONFIG_LIMITS`），服务端校验、`client/pages/Config.ts`、`client/pages/Workspaces.ts` 共用。
- **测试**：新增 15 条单测（8 文件 88 条），覆盖切换重置、反馈暂态保留、未纳管对账、base 过滤排序与回退、guidance/deferLoading 观测、池溢出可见性、`gateway_disposed`、会话感知、并发 init、flush 重试、桥热禁用、Host 归一化、错误信封 `errors`、preview 全分支与手动解锁后 `appliedNames` 同步。

### Changed

- **策略算法（P-08/U-01/U-02/A3）**：工作空间切换时丢弃旧空间会话解锁集（仅保留新 `pinnedSnapshot ∪ baseSet`，记 `workspace_switch`），custom 模式移出范围外 `suspended`；`unmanagedPolicy=deny` 时从 active 移出未纳管工具并在隐藏调用判定返回 `UNMANAGED`；`feedbackQueue` 仅对 `STEP_CAP`/`BLOCKED_BY_MAX_ACTIVE`/`BLOCKED_BY_TOKEN_BUDGET` 暂态阻断保留候选；`resolveBase` 改为显式配置顺序优先、hinted 过滤 `destructive`/`manual`/未纳管且按 `pluginId→name` 排序、不可用进 `suspended`、空 base 回退 `P_av` 并置 warn `EMPTY_BASE_FALLBACK`。
- **池与可见性**：池溢出工具名单进入快照并在 `pass-through` 下保持可见、`deny` 下拦截；`maxPoolTools` 热调大时立即 `rebuild` 吸收；`appliedNames`/`appliedFingerprint` 在手动解锁后同步；`keywords` 契约注释对齐 1～8。
- **错误信封与面板**：`sendError` 支持可选 `errors?: string[]`（仅 601/610，≤30 条×120 字符，不回显输入值）；配置页 400 时把前 3 条字段路径拼入提示；配置页范围改用 `CONFIG_LIMITS` 并标注 `maxDeniedTools` “生效 ≤256”、`idleDemoteDays` “预留”；工作空间页上限按有效上限显示。
- **文档与工程**：版本元数据升至 1.8.0（`package.json`、`dsh-plugin.json`、`API_VERSION`、`VERSION`、`verify-real.mjs` 断言）；25 篇文档同步 v1.8 状态、快照数字、算法与追溯矩阵；`vite.config.ts` `fmt.ignorePatterns` 忽略 `lib/dist/coverage/.tmp/node_modules`；`tsconfig.client.json` 纳入 `src/shared`。

### Fixed

- 修复工作空间切换后旧空间解锁工具滞留 active（P-08）与 `unmanagedPolicy` 热切换为 `deny` 后未纳管工具仍可调用（U-01）。
- 修复反馈解锁候选因上限/预算暂态阻断被提前丢弃（U-02）与 `resolveBase` 未过滤 destructive/manual/未纳管 hint、依赖注册序、空集无回退（A3）。
- 修复 `denied` 档案实际被截断为 200（契约与文档约定 256）；修复池溢出工具在 `pass-through` 下不可见、`maxPoolTools` 动态调大不生效。
- 修复 `WorkspaceManager.init()` 并发调用重复加载导致丢写、`UsageTracker.flush()` 失败后 `dirty` 丢失不再重试、手动解锁后 `appliedNames` 未同步。
- 修复 `bridge.enabled=false` 热调整不生效、同源 Host 大小写/默认端口误判、配置范围服务端与客户端字面量漂移、`gateway_status` 忽略调用方 agent。

### Security

- 桥热禁用即时返回 503 `GW-E-604`（无需重启）；同源校验对 Host 小写化并去除 `:80`/`:443` 默认端口后再比较，避免大小写/默认端口绕过或误拒。
- 错误信封 `errors` 只回传服务端校验字段路径（过滤非字符串、截断 ≤30 条×120 字符），不回显用户输入值；前端仅展示前 3 条。
- 池溢出工具在 `unmanagedPolicy` 下可见性与 `deny`/范围约束保持一致；`unmanagedPolicy=deny` 对未纳管工具做 next-step 对账并双层拒绝，防止降级绕过。
- `guidance`/`deferLoading` 只读观测，不依赖、不改写宿主工具定义，旧宿主字段缺失容错，维持宿主版本无上界兼容。

## [1.7.0] - 2026-12-20

单包重构版本（`feature/DSH-17-single-package`）：将原 `packages/gateway` + `packages/client` 双包合并为单包 `dsh-plugin-anicgate`，符合 DSH 生态单包插件分层与官方包面规范；对外 HTTP API、服务契约与数据目录保持兼容。

### Added

- **单包工程布局**：根 `package.json`（`dsh-plugin-anicgate@1.7.0`，非 private，同时声明 `dsh.bundle.patch` 与 `dsh.client`）、根 `dsh-plugin.json`（0.15，单 id/name，`facets.host` + `facets.client`，4 项权限、`x-components`、`x-tool-namespaces`、15 条 `x-routes`）、根单层单条 `cordis.patch.yml`、根 `tsconfig.json` / `tsconfig.build.json` / `tsconfig.client.json`、根 `vite.config.ts` / `vite.client.config.mjs`、根 `src/`、`test/`、`scripts/`；移除 `packages/` 与 `pnpm-workspace.yaml`。
- **嵌套桥配置**：根 `Config` 新增 `bridge` 子树（`src/bridge/config.ts` 定义 `BridgeConfig` / `DEFAULT_BRIDGE_CONFIG` / `BRIDGE_LIMITS` / `normalizeBridgeConfig`）；`createBridge` 支持 `getConfig` 动态同步 `maxBodyBytes`、`timeoutMs`、读写限流；`src/config.ts` 严格校验 `pickBridge` 未知键/类型/范围。
- **单包装配助手**：新增 `src/bridge/mount.ts`（`mountBridge` 仅探测 `webServer`、调用 `createBridge`，不导出到包入口）；`src/bridge/service.ts` 保留单包服务适配面。
- **测试与脚本**：新增 `test/client-entry.test.ts` 与动态 bridge 配置测试，单测共 8 文件 73 条；`pack-check.mjs` 增加无 `packages/`/workspace、根单层单条 patch、嵌套 bridge 字段、单包入口四件套与体积检查；`check-dsh-compat.mjs` 全面改为单包断言；`e2e-sandbox.mjs`、`verify-real.mjs` 改为单包 `link:` 安装与嵌套 `bridge` 配置断言。

### Changed

- **入口合并**：根 `src/index.ts` 同时装配网关核心与内嵌 HTTP 桥，仍只导出 Loader 四件套 `name`/`inject`/`Config`/`apply`，`inject = ['tools']`；全部资源登记进唯一 `ctx.effect` 统一清理；`webServer` 缺失或 `bridge.enabled=false` 或挂载异常只 `logger.warn` 并丢弃 UI，不影响网关策略。
- **浏览器侧迁移**：`src/client/**` 迁至根 `src/client/`；`client.js` 加载器 id 与全局名改为 `dsh-plugin-anicgate` / `__DSH_PLUGIN_ANICGATE__`（体积 180.0 KB / 184,344 B）；保留 HTTP 前缀 `/api/tool-gateway/*`、locale namespace `dsh.tool-gateway`、`gateway_status` 与 `<DSH_HOME>/tool-gateway` 数据目录。
- **构建链调整**：根 `vp pack` 产出 `lib/index.js`（约 194.1 KB / 198,797 B）+ `lib/contracts.js`（135 B），`tsc -p tsconfig.build.json` 独立发射 `.d.ts`；浏览器构建改用 `node_modules/vite-plus/bin/vp build`，移除直接依赖 `vite` 与 `@vitejs/plugin-react`（解决 `vite-plus@1.9.0` 与 `vite@8.4.4` core 版本冲突）。
- **版本联动**：`package.json`、`dsh-plugin.json`、`API_VERSION`、`VERSION`、`docs/doc-manifest.json`（`setVersion: "1.7"`）与 25 篇文档统一升至 v1.7；`cordis.patch.yml` 默认配置改为单行 + 嵌套 `bridge`。
- **文档集 v1.7**：更新 docs/README、网关端 00/02/04/05/06/08/09/10/12/13/14/15/16 与插件端相关版本口径；新增网关端 09 单包布局/根脚本/两 tsconfig/嵌套 bridge 规范与 10 §3.2 单包迁移表；README 改为单包安装与配置示例。

### Fixed

- 修复 `vite-plus` 内置 core 与单独安装 `vite` 版本不一致导致 `vp pack` 失败的问题（移除 `vite`/`@vitejs/plugin-react`，统一走 `vite-plus` 自带 build）。
- 修复原双包模式下 `cordis.patch.yml` 需维护两条同名插件条目与安装顺序、类型/脚本/测试分散多包的问题。
- 修正 `dsh-plugin.json` 中 `x-components.entry`、展示名与 `serverName` 为单包 `dsh-plugin-anicgate`，并补齐 `web.routes` 权限与 `facets.client`。
- 修正文档中旧路径（`packages/gateway`、`packages/client`）、旧双包测试数与产物体积等过期口径。

### Security

- 桥配置改为嵌套 `config.bridge` 并由 `pickBridge` 严格校验未知键/类型/范围，避免旧顶层桥键误配绕过或与内核配置冲突；`bridge.enabled=false` 可显式关闭 HTTP 面板面。
- 单包 `exports` 仅保留官方标准键（`.`、`./types`、`./client`、`./package.json`），入口仅导出 Loader 四件套；`peerDependenciesMeta` 全部标记 optional，产物扫描无宿主包/React 残留。
- `pack-check`/`check-dsh-compat`/`check-release` 增加单包布局、单层单条 patch、嵌套 bridge 字段、`dsh.bundle`+`dsh.client` 同包声明与 HMR 全量清理断言。

## [1.6.0] - 2026-12-20

官方/社区知识库对齐版本（`feature/DSH-16-kb-alignment`）：以 `dsh-plugin-dev-kb`（2026-12-13 快照 `bb6cdc38`）与 `dsh-plugin-git-dev-kb` 为基线，收紧插件包面、依赖与客户端组件/测试规范。

### Added

- **入口/HMR 安全测试**：`packages/gateway/test/entry.test.ts`（入口导出面、4 个监听器/`toolGateway` 服务/`gateway_status` 注册 dispose 清理）与 `packages/client/test/entry.test.ts`（入口导出面、10 条路由反注册、slot 组件两次激活引用稳定）。
- **门禁增强**：`pack-check.mjs` 校验 `exports` 仅含官方标准键，并通过动态 `import` 构建产物断言 gateway/client 入口运行时导出恰为 `['Config','apply','inject','name']`、无 `default`；`check-dsh-compat.mjs` 增加与 node-semver 等价的预发布感知 `satisfiesPeer`、peer/devDependencies 双声明校验、client `react === ^19.3.1` 与 gateway 无 react 校验。
- **文档集 v1.6**：25 篇文档同步 1.6 基线；网关端 08 新增 §2.10 官方/社区知识库证据与 V24 入口四件套实测；插件端 06 新增 §1.7 包面与导出纪律检查项（33～38）；09 新增 DSH-28～31、RE-17；10 新增 §3.1 消费方迁移表与 L-18/L-19；15 新增 SEC-16；16 新增包面发布规则。

### Changed

- **函数入口导出面收口**：`packages/gateway/src/index.ts` 与 `packages/client/src/index.ts` 移除 `export default` 与全部内部类/函数/测试便利 re-export，仅导出 Loader 四件套 + `Config` 接口/Schema；包版本与 `ToolGatewayService.apiVersion` 升至 `1.6.0`。
- **标准 `exports` 键**：网关将自造 `./contracts` 迁移为官方标准 `./types`（映射 `lib/contracts.js/.d.ts`）；客户端 `./client` 改为 `{ "default": "./client.js" }`；文档/README 类型导入同步为 `dsh-tool-gateway/types`。
- **peer 依赖**：与宿主共享的 peer 使用显式预发布元组范围（`cordis >=4.0.0 || >=4.2.0-0`、`dsh-tools >=0.2.3-alpha.2 || >=0.3.0-0`、`schemastery >=3.18.5 || >=3.20.0-0`、`react ^19.3.1`）并同步声明在 devDependencies；客户端统一 React 19（dev 类型 `@types/react@^19.3`），移除 React 18 兼容/双类型门禁口径。
- **slot 稳定组件**：`packages/client/src/client/main.ts` 将图标与主面板提升为模块级 `GatewayPanellistIcon` / `GatewayMainPanel`，避免激活时新建组件类型导致 React 卸载重挂。
- **测试与门禁口径**：单测增至 8 文件 72 条（gateway 49 + client 23）；`client.js` 体积 180.1 KB（预算 ≤320 KB）；发布闭包 36 文件不再含 `./contracts` 导出入口说明。

### Fixed

- 修复 `./contracts` 非标准导出键、入口默认导出/测试便利值泄漏与 slot 组件身份不稳定等与官方插件规范偏差问题。
- 修复 v1.5 文档中 React 18/19 双口径残留、测试数量/产物体积/V 清单版本引用过期问题。

### Security

- 入口收窄与标准 `exports` 键减少意外内部 API 暴露面；SEC-16 覆盖包面/供应链审计（入口导出键、标准键、peer 双声明、React 19、产物扫描、slot 稳定身份与 HMR 清理）。

## [1.5.0] - 2026-12-20

加固迭代版本（`feat/v1.5-hardening`）：全量审计 v1.4 实现与文档口径，修复策略/工作空间/宿主适配/桥接闭环缺口。

### Added

- **策略与步进幂等**：`deriveStepKey` 优先取 `payload.stepKey`，否则 `${turn}:${step}`（截断 64）；重复步直接返回空补丁并带 `DUPLICATE_STEP` 告警，计 `pre_step_duplicate_total`。
- **适配器降级半开探测**：`adapter_degraded`（`GW-E-201`）/`adapter_restored` 审计、`adapter_degraded_total`、`adapter_restored_total`、`probe_total{result=ok|fail}`；退避 60s 起指数增长至 600s，到期后惰性重试 `restrict` 并恢复会话约束。
- **E-03 回读校验**：`verifyAppliedSet` 在下一次 `pre-step` 基于 `tools.getAll()` 保守比对可见/隐藏集合，计 `apply_mismatch_total`/`apply_mismatch_retry_total`，审计 `apply_mismatch`（`GW-E-204`）；首次重试一次、再次失败进入降级。
- **工作空间用量 v2**：`workspace-usage.json` schema 2 改为 `day → workspaceKeyHash → tool → {calls, sessions}`，按工作空间隔离统计与自动拉取评估；`sessionHash` 仅落 16 位不可逆摘要；`window()` 支持空间过滤；`flush` 默认 16 天留存。
- **工具池可用性缓冲与校验**：`plugin.id`/`tags` 正则校验与净化（`TAGS_DROPPED` 告警、去重截 5）；可用性上报 500ms 待定队列绑定声明；声明新版本重置该插件高水位并清旧可用性；宿主标签与纳管工具标签分离保护；快照签名纳入标签。
- **工作空间模式 UI**：面板新增「自定义 / 继承默认」切换与说明；inherit 下矩阵只读并隐藏范围/自动拉取控件，预览忽略 pinned/denied/scope 且按可用性过滤。
- **桥接读写分离限流**：新增配置 `readRatePerSec`/`readRateBurst`（默认 50/100，钳制 1..1000 / 1..2000），读写各自独立令牌桶，统一 429 `GW-E-607` + `Retry-After`。

### Changed

- `ToolGatewayService.apiVersion` 升至 `1.5.0`；文档集、包与清单版本同步升至 1.5.0。
- `onConfigApplied(workspaceChanged, modeChanged)`：配置应用后清视图缓存、置 `needBaseResolve`、重挂 hook；工作空间变化解冻快照；模式变化/关闭/observe-only 立即释放全部会话限制并将半开探测时间归零。
- `status()` 汇总 `workspace.degraded` 与适配器降级（首部 `degraded`/`degradedReason`/`degradedRetryInMs`）。
- 面板 `Workspaces.ts`：修复 `dirtyRef`/`saveRef` 闭包滞后（`useR` 同步）与保存中切换空间竞态（`selectedRef` + 保存互斥）；inherit 模式跳过 pinned/denied 上限校验。
- PTC `relax` 文档对齐实现：放宽 `activeBudget = min(200, maxActiveTools×2)` 与 `tokenBudget = min(100000, maxActiveTokens×1.5)`，阈值与冷却不变。

### Fixed

- **`decideStep` 工作空间禁止回写 bug**：`patch.denied` 不再并入 `view.denied`，仅回写 `state.denied`；放宽/移除工作空间禁止后可正确恢复。
- 工作空间禁止对账原因由 `manual_deny` 改为 `workspace_reconcile`；反馈队列按硬规则原因区分 `USER_DENIED`/`WORKSPACE_DENIED`，并仅对纳管/可用/非 manual/autoUnlock 开启/非 denied/范围外工具入队。
- `applyVisibility` 返回成功标志，失败时回滚 `applied*`（不提交新指纹），`restrictionActive` 与 `verifyPending` 状态按结果维护。
- `readHostVisibleNames` / `hiddenCallVerdict` 原因优先级对齐 03 §3.1：`NOT_REGISTERED→UNAVAILABLE→USER_DENIED→WORKSPACE_DENIED→SCOPE→SUSPENDED→MANUAL_ONLY`。
- 工作空间存储：persist 备份前先校验主文件，主文件损坏时不再覆盖可用 `.bak`；`validatePatch` 拒绝显示名与列表项中的控制字符；移除 `pinned` 复制死代码。
- 配置读取：`pickStringArray`/`pickKeywordMap` 任一校验失败回退 fallback 基线，避免构造期保留非法数组。
- 请求体读取增加 `close` 事件兜底（未完成且未结束时返回 `GW-E-601`）；配置 hook 异常计 `config_apply_hook_failed_total`；`dispose` 以 `disposed` 清理会话避免误计淘汰。

### Security

- 读请求纳入令牌桶限流，防止读放大滥用；读写桶独立互不饿死。
- 工作空间显示名/范围项拒绝控制字符，避免日志/终端注入与文件名异常。
- 插件 id/版本/标签校验与宿主标签防污染，非法标签丢弃并告警。
- 存储写入 fail-safe：损坏主文件不覆盖最后可用备份；用量与会话标识仅落不可逆哈希前缀。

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
