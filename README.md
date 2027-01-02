# dsh-plugin-anicgate（ANIC Gate 工具网关）

> 单包 DSH 插件：**工作空间最小工具集 + 渐进披露 + 动态筛选 + 缓存优先**，并内置只读优先的 React 运维面板与宿主侧 HTTP 桥。
>
> 官方宿主基线：`@deepseek-ai/dsh-tools` / `dsh-agent` / `dsh-llm` 0.3.0-rc.2 类型核查，并以真实 DSH 0.4.0-rc.2 随包官方文档/类型复核最新契约（同时保留 0.3.0-rc.5 及更早 0.2.3-alpha.2 最低声明兼容），最低声明 `engines.dsh: ">=0.2.3-alpha.2"`（不设宿主版本上界）；v1.4/v1.7～v1.44.1 已在真实 DSH 0.4.0-rc.2 桌面宿主完成沙箱与真机验证（v1.43.0 及之前基于 0.3.0-rc.5）。

## 特性

- **最小工具集**：按工作空间（目录派生规范键）维护三态工具矩阵（允许 / 常驻 pinned / 禁止 denied）、scope 收窄与自动拉取建议；新会话以 seed 集（pinned ∪ base ∩ 可用 ∩ 可允许）启动。
- **开放准入与无死锁（v1.24 默认）**：`admissionPolicy: 'open'` 下激活不受工具数量与 token 上限阻断，预算字段仅作观测；启动基础集只包含 `gateway_tools`、会话所用 Agent 预设的官方工具集（v1.29）与官方插件目录中最多 4 个只读核心（read 1 / image 1 / file-search 2，不维护静态名单），任务文本长词只给建议不注入；隐藏调用反馈精确放行、新增 `deactivate` 释放工具；宿主 own/include 强制可见工具自动纳入豁免，首步前提前 restrict 防止恢复会话泄漏全量工具。需兼容旧上限时可显式设 `legacy-cap`。
- **预设官方工具集最小常驻（v1.29 默认）**：在 `presetAwareEnabled` 与 `presetToolsetBaseEnabled`（默认 `true`）开启时，动态使用宿主 `agentPresets.acquireScope(presetId)` 采集的预设官方工具集（`standard`/`cordis` 31 个、`minimal` 2 个，不含内部入口）作为会话最小常驻集，不占 `maxBaseTools` 配额、不受 manual-only 启发式限制（解决 `pwsh` 等高频预设工具首调 `NOT_ACTIVE`）；映射晚到首步前重预置；根作用域第三方/社区插件仍由 `gateway_tools` 按需发现/激活；`legacy-cap`/`pass-through`/开关关闭回退官方只读核心。
- **渐进披露 + 动态筛选（v1.20 默认启用）**：默认 `unmanagedPolicy: progressive`——首步只暴露常驻基础集（含内部入口工具与只读发现核心），未纳管工具动态推断标签/关键词/风险并通过 `gateway_tools` 按需 `search`/`list`/`activate`；消息意图命中推断标签可自动解锁，高危工具仅手动激活；隐藏工具经 `tools/pre-execute` 早拒 + `guard` 终拒双层拦截（0.3 兼容），宿主 `tools/change` 后立即重施 restrict 防可见窗口。
- **缓存优先**：对可见工具集合与 schema 做稳定指纹，减少无意义变更以命中模型提供方前缀缓存；工具调用触发解锁时按策略延迟/合并。
- **工作空间隔离**：工作空间策略、自动拉取与用量统计保存在 `<DSH_HOME>/tool-gateway/`（原子写 + `.bak` + 校验和 + 单写队列），默认不触碰宿主其他数据；v1.17 起只读同步 DSH 宿主 `workspaceRegistry.list()` 工作区（标题/会话数/时间，未配置也可见，按规范路径与本地档案合并）。
- **工具池按插件分组（v1.19 动态目录版）**：按 `pluginId`（显式优先 + 宿主插件目录实时元数据 + 无静态表运行时动态归属）分组折叠收纳，未归属组排最后；v1.19 起网关只读采集宿主 `pluginInventory` / `pluginManager` / `loader` 动态构建插件目录（不内置静态清单、超时/上限/图标白名单/fail-soft、不泄漏本地路径、处理服务晚就绪），组头展示图标/本地化标题/包名/版本/来源徽标/描述并支持插件筛选与标题/包名搜索；工具实测 7 个第三方插件 84 个工具 0 未归属；组内表格 460px 独立滚动、按“插件组”分页不拆散同组；真实宿主下通过 `agentPresets.acquireScope` 与活跃 Agent 作用域合并采集根作用域之外的内置工具。
- **面板稳定与 GitHub 信息卡片（v1.18）**：2s 后台状态轮询完全静默（不切刷新按钮忙碌态、状态签名不变不更新），页面数据 15s 低频同步 + 响应签名去重 + `memo`/稳定回调，解决切换总览/工作空间等页面时的界面闪烁与表单属性抖动；顶栏 GitHub 卡片展示项目名、`GitHub · xuanyuanchumo`、动态版本胶囊、外链箭头并适配 480px 与减弱动效。
- **审计服务端闭环**：`/audit/query` 提供 kind/tool/actor/workspace/reasonCode/q/时间范围过滤、排序、分页、统计与分面；`/audit/export` 支持 JSON/CSV（≤5000 条、truncated 标记、RFC 4180 转义与公式注入防护）；面板提供统计卡、筛选、事件详情与导出下载。
- **运维面板**：七标签（Overview / Workspaces / Pool / Session / Audit / Diagnostics / Config，v1.28 新增诊断页），支持策略矩阵、预览、乐观锁保存（`If-Match`）、审计与只读解释；面板失败仅丢 UI，不影响网关策略。`.tg-root` 为独立纵向滚动容器（适配宿主固定视口高度，长内容不被裁切）；工具池/审计统一客户端分页（默认 20 条/页，可选 20/50/100，页码窗口 + 首末页 + 摘要，搜索/筛选/改页大小自动回第 1 页）；表格最小宽度 720px，窄屏在容器内横向滚动且可聚焦，长详情换行并保留 `title` 全文；总览五卡片快捷入口、工具池↔审计按工具预筛选、会话/工作空间互跳与无会话一键绑定。样式经宿主 `ModuleLoader meta.stylesheets` 安装并只使用官方语义 token（明暗主题自适应、0.5px 中性描边、hover 媒体守卫、减动效与移动端触控尺寸）；语言切换即时重渲染；插件管理页展示 `locale/en.json`、`locale/zh.json` 与 36×36 透明底 `icon.svg`。
- **安全边界**：HTTP 桥仅本机回环 + 同源 + 桌面标记校验（加密 socket 默认端口感知与严格 JSON Content-Type）；写路由令牌桶限流；请求体上限、超时、统一错误码信封与可选字段路径 `errors`；`bridge.enabled=false` 热禁用即时 503；工作空间存储默认 4 MiB / 256 档案（按池规模动态放宽列表上限并保留 4096 项安全护栏）、状态文件 8 MiB + 校验和 + `.bak`、`lstat` 拒绝符号链接与非普通文件、POSIX `0700/0600` 权限；GET 304 在途缓存失效时无条件重取（v1.11）；词表超量/非法键/控制字符拒绝（v1.12）；配置/工作空间热更新保留有效视图、`frozenView` 延迟放宽与每步重算超预算（v1.13）；隐藏调用统一返回结构化 `ToolErrorInfo`（`name=GatewayHiddenToolError` + `code`），宿主事件监听器全量防抛（v1.14）。

## v1.44 全链路闭环对账与前端工作流体验优化摘要

v1.44（`feature/v1.44-workflow-ux-closure`，`API_VERSION=1.44.0`）对全链路闭环与前端工作流做收口：`decideStep` 修复 `removed` 动态/手工解锁保留分支的 `continue` 短路，保留项继续接受工作空间禁止/scope、注销、不可用挂起、未纳管 `deny` 与预设域对账，`manualActivated` 同步清理并按需原子写回；最小工具集求解器对齐 `unmanagedPolicy=deny`（未纳管继承候选 `UNMANAGED_DENIED`、额外添加冲突 `SESSION_ADD_UNMANAGED`）；`putSessionToolset` 保存后立即 `reapplyAfterManual` 收紧宿主 restrict，不等下一步。前端新增总览「闭环工作流」5 步导览（配置→工作空间→当前会话→工具池→审计/诊断，实时状态+直达动作+未选会话一键绑定）、当前会话页内嵌「会话最小工具集」编辑器与全局视图可操作空态、查看审计入口；修复会话工具集按钮 `kind` 误用与 `tg-btn-primary` 失效类、抽屉加载完成仍显示加载中、配置页空闲提示误用「正常」，补齐 `tg-card-actions`/`tg-check-row`/`tg-empty-text`/`tg-modal-message`/`tg-toast-text` 与工作流栅格样式。

- **测试与文档**：新增 `test/v144.test.ts` 10 条（全量 55 文件 404 条，Stmts 88.89% / Branch 82.75% / Funcs 91.48% / Lines 93.17%）；新增文档 40 号，文档集 49 篇（网关端 00～40），版本统一 `1.44.0`；门禁全绿、沙箱 39/39、真机 37/37、隔离 profile 无头 Chrome UI 探针 7/7（1440/480）。
- **v1.44.1 发布补丁**：v1.44.0 的 Release 工作流因 `SHA256SUMS` 中两份 README 哈希滞后（最终 README 修订发生在末次 `release:check` 之后）失败且未创建 GitHub Release；`v1.44.0` 标签保留不动，在 README / CHANGELOG / 文档定稿后重算 `SHA256SUMS` 并以 `v1.44.1` 重新出包，功能与 v1.44.0 等价。

## v1.43.1 DSH 0.4.0-rc.2 基线复核摘要

v1.43.1 复核当前真实运行时 DSH 0.4.0-rc.2：官方类型/文档仍提供 `ToolExecution.agent`、`tools/pre-execute` waterfall、`ctx.tools.guard()`（在扩展 pre-execute 策略之后执行）与作用域 `restrict` 契约，本插件 v1.43.0 的 v1.42/v1.43 修复无需代码变更；真实主机 37/37 集成检查在 0.4.0-rc.2 上通过，真实桌面 profile 已安装 `1.43.1`（`v1.43.0` 标签保留作为前一基线）。

- **测试与文档**：全量 54 测试文件 394 条；文档集 48 篇（网关端 00～39）同步 v1.43.1 状态行与变更记录；门禁全绿、沙箱 39/39、真机 37/37（0.4.0-rc.2）。

## v1.43 会话最小工具集与动态放行闭环及编辑隔离摘要

v1.43（`feature/v1.43-session-override-ux`，`API_VERSION=1.43.0`）收口会话最小工具集与 v1.41 动态即时放行的组合语义：`removed` 只移出最小常驻基础集，不阻断模型按需动态解锁或用户手工解锁，解锁后的工具跨 pre-step 与目录切换稳定保留；PUT 显式移出工具同步清理 `activeSet/feedbackActivated/manualActivated/feedbackQueue`，`deny()` 同步清理手工激活；持久化文件校验拒绝 `added/removed` 交集；客户端编辑器按当前 `ref` 隔离详情/错误/加载与保存回写，标题栏入口仅在用户打开抽屉时更新最近主会话；`hiddenCallVerdict` 对已激活工具直通且 PTC 跳过宿主回读，降低宿主主线程工具调用热路径开销。

- **测试与文档**：新增 `test/v143.test.ts` 5 条，全量 54 测试文件 394 条；新增文档 39 号，文档集 48 篇（网关端 00～39），版本统一 `1.43.0`；门禁全绿、沙箱 39/39、真机 37/37。

## v1.42 多会话并发安全与宿主重入隔离摘要

v1.42（`feature/v1.42-multisession-safety`，`API_VERSION=1.42.0`）修复多会话同时使用插件导致冲突与 DSH 宿主/渲染器崩溃风险：根插件 `ctx` 只订阅一次 `tools/pre-execute`，按官方 `ToolExecution.agent` 路由到真实会话；消除每会话重复注册全局监听造成的跨会话误判/抢占。每个 Agent 的 guard/pre-execute 增加归属校验做纵深隔离；v1.41 首次 `NOT_ACTIVE` 即时放行改为同步更新内存激活态、微任务同 tick 合并刷新宿主 `restrict`，不在宿主回调栈内同步 mutation；adapter 与全局回调捕获内部异常并计数记错，默认 fail-open、`failMode=closed` 时返回结构化 `INTERNAL_ERROR` 拒绝，`next()` 错误保持宿主传播；插件级监听 disposer 显式释放保障热重载/HMR 无残留。

- **测试与文档**：新增 `test/v142.test.ts` 5 条，全量 53 测试文件 389 条；新增文档 38 号，文档集 47 篇（网关端 00～38），版本统一 `1.42.0`；门禁全绿、沙箱 39/39、真机 37/37。

## v1.41 首次 NOT_ACTIVE 后即时放行与动态配额扩展摘要

v1.41（`feature/v1.41-feedback-quota`，`API_VERSION=1.41.0`）解决用户反馈的「首次隐藏调用 `NOT_ACTIVE` 可接受，但后续不能频繁 `NOT_ACTIVE`」与动态配额扩展：首次隐藏调用仍返回 `NOT_ACTIVE`，满足自动解锁条件的工具在当次守卫内即时写入 `activeSet/feedbackActivated`、同步宿主 restrict 并持久化，同一步并行/重试与后续步骤直接放行；旧快照残留 `feedbackQueue` 首调即校验释放；目录切换保留仍符合新工作空间约束的 `feedbackActivated`；显式 `deactivated` 不再进入候选。`baseTools`/动态晋升/调用计数/反馈队列统一为「配置作软下限、按需求或池规模自动扩容、4096 最终护栏」模型，显式 `baseTools` 不再被默认 24 截断。未运行会话投影宿主根级插件工具（`timeline_*`/`gitkb_*` 等）并新增 `inSessionUniverse`，会话自定义可在工作空间 `scope/denied` 硬上界内增量添加；夹具 `restrict` 对齐宿主官方交集语义。

- **测试与文档**：新增 `test/v141.test.ts` 7 条，全量 52 测试文件 384 条；新增文档 37 号，文档集 46 篇（网关端 00～37），版本统一 `1.41.0`；门禁全绿、沙箱 39/39、真机 37/37。

## v1.40 会话栏入口、当前会话独立抽屉与会话面板分区摘要

v1.40（`feature/v1.40-session-drawer`，`API_VERSION=1.40.0`）依据 DSH 0.3 官方客户端 slot 契约新增会话标题栏 `tool-gateway` 入口：点击仅在当前会话弹出独立抽屉（portal 到 `document.body`、焦点陷阱、Escape 关闭与焦点恢复），不切换主面板；抽屉复用共享最小工具集编辑器并展示工作空间/预设/运行状态。同步新增会话面板 `conversation.session.panel.section` 分区（无数据返回 null 隐藏标题）、主面板通过宿主 `useSessions`（`retainedBy.mainView`）与内存不透明 ref 跟踪定位当前会话并回退全部会话，`apiGet` 支持 30s TTL 与 single-flight/可见性暂停。

- **测试与文档**：新增 `test/v140.test.ts` 7 条，全量 51 测试文件 377 条；新增文档 36 号，文档集 45 篇（网关端 00～36），版本统一 `1.40.0`。

## v1.39 会话级最小工具集自定义配置与持久化摘要

v1.39（`feature/v1.39-session-toolset`，`API_VERSION=1.39.0`）在继承会话预设官方工具集默认之上闭环逐会话自定义：独立 `session-toolsets.json` 持久化 delta（校验和/备份回退/原子写/512 键 LRU）、`If-Match` 乐观锁 `PUT /session/:ref/toolset`、步进决策热生效与在途会话即时剔除、工作空间「会话与最小工具集」编辑器及中英文文案。工作空间 `scope/denied` 恒为硬上界且内部入口不可移除，默认 `mode=inherit` 零行为漂移。

- **测试与文档**：新增 `test/v139.test.ts` 5 条，全量 51 测试文件 377 条；新增文档 35 号，文档集 45 篇（网关端 00～36），版本统一 `1.39.0`。

## v1.38 会话身份、宿主工作空间 v3 同步与最小工具集求解摘要

v1.38（`feature/v1.38-session-identity`，`API_VERSION=1.38.0`）补齐稳定不透明会话引用 `sessionRef`（`sr_<sha256 前 16 hex>`，不暴露原始 sessionId/cwd/标题/路径）、宿主工作空间 v3 主目录解析（`defaultEnvironmentId` + `workspaceRegistry.environments.mainDirectory()`，兼容旧 `path`）与 `getSessionHeaders()` 有序成员过滤（排除 `subagent`/`side`）；工作空间会话成员改为宿主成员 + 仅观测并集，运行期观察/释放/自动拉取统一使用稳定 `agentId`；新增最小工具集求解器（继承默认 `resolveBase` + 工作空间 `scope/denied` 硬上界 + 内部工具保护 + 冲突码），以及只读路由 `GET /workspaces/:idx/sessions`（分页）与 `GET /session/:ref`（会话详情，v1.38 恒为继承默认）；`GatewayStatus` 会话摘要增加可选 `sessionRef`。

- **测试与文档**：新增 `test/v138.test.ts` 9 条，全量 51 测试文件 377 条；新增文档 34 号，文档集 45 篇（网关端 00～36），版本统一 `1.38.0`。

## v1.37 第七批测试/脚本大文件治理与脚本宿主夹具复用摘要

v1.37（`feature/v1.37-test-scripts-split`，`API_VERSION=1.37.0`）完成第七批全仓代码治理：10 个超长测试（workspace 1682、bridge 1290、core 1242、v119 966、policy 855、v117 769、v124 657、v129 637、v120 572、entry 501 行）按场景拆为 20 个测试文件 + 10 个 `test/helpers/*-fixture.ts` 单源夹具并显式注册 `afterEach(cleanupTmpDirs)`；`e2e-sandbox.mjs`（520→375）与 `verify-real.mjs`（525→397）共享 `scripts/lib/host-harness.mjs`（170）消除重复宿主夹具；`eval-ab.mjs`（857→304）拆 `eval-ab-metrics.mjs`（259）与 `eval-ab-runtime.mjs`（307）；`eval/probe-plugin/index.js`（556→427）抽纯函数请求摘要模块 `lib/request-summary.js`（134）；新增 `test/v137.test.ts` 12 条护栏/事件桥/探针测试，全仓 TS/TSX/JS/MJS ≤ 500 行。

- **护栏与测试**：新增 `test/v137.test.ts` 12 条（全仓 ≤500 行扫描、拆分/夹具契约、脚本 harness 复用、eval/probe 边界、请求摘要确定性、宿主事件桥注册/防抖/错误隔离/pre-step 分支、`extractAgent`、版本 1.37.0 同步）；原 344 条用例断言语义不变，合计 48 文件 356 条。
- **文档与版本**：新增文档 33 号，文档集 42 篇（网关端 00～33），版本统一 `1.37.0`。

## v1.36 第六批核心/工作空间/工具池/入口大文件分层拆分摘要

v1.36（`feature/v1.36-file-split`，`API_VERSION=1.36.0`）治理 `src/` 剩余 5 个 >500 行文件：`gateway/core.ts`（2932→118）按领域拆为 10 文件单继承链（`core-helpers` + `core-base`～`core-service`），`pages/Workspaces.ts`（994→475）抽动作工厂 `workspaces/actions.ts` 与无 hooks 编辑器视图 `workspaces/editor.ts`，`workspace/manager.ts`（919→250）拆 `manager-base`/`manager-view`，`pool/pool.ts`（861→156）拆 `pool-base`/`pool-rebuild`/`pool-declare`，`index.ts`（650→18）壳化为 Cordis 四件套并拆 `plugin-schema`/`plugin-apply`/`plugin-host`/`plugin-internal-tools`；公开导出/契约/策略语义/清理顺序零漂移，`src/` 全量 TS/TSX ≤ 500 行。

- **护栏与测试**：新增 `test/v136.test.ts` 7 条（src 全量 ≤500 行扫描、core 继承链/兼容再导出、Workspaces 动作/无 hooks 编辑器/页面组合、manager/pool 分层与导出、入口壳与插件职责隔离、版本 1.36.0 一致性）；既有 `v129/v130/v131/conventions` 静态断言按新模块聚合适配。
- **文档与版本**：新增文档 32 号，文档集 41 篇（网关端 00～32），版本统一 `1.36.0`。

## v1.35 第五批工具池页面职责拆分与纯模型展示域抽离摘要

v1.35（`feature/v1.35-file-split`，`API_VERSION=1.35.0`）继续收敛工具池页面 `Pool.ts`（854→474）：纯模型（状态/来源徽章映射、插件文案本地化）抽至 `pool/model.ts`，行与插件分组展示抽至 `pool/parts.ts`，筛选工具条/目录栏/分组控制/无会话提示抽至 `pool/toolbar.ts`；容器保留取数/轮询/焦点/确认弹窗/解释抽屉状态机，DOM/i18n/回调语义零漂移。

- **护栏与测试**：新增 `test/v135.test.ts` 5 条（4 文件行数上限与导出组件、Pool 去重复实现与组合、版本 `1.35.0` 一致性、状态/来源映射、文案本地化回退）。
- **文档与版本**：文档集 40 篇（网关端 00～31），版本统一 `1.35.0`。

## v1.34 第四批面板页面职责拆分与展示域抽离摘要

v1.34（`feature/v1.34-file-split`，`API_VERSION=1.34.0`）继续沿领域/职责边界收敛 3 个 500～700 行面板页面，页面容器、纯模型、派生视图与展示卡片分层，DOM/i18n/状态机/请求与清理行为零漂移；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 无上界、零新增运行时依赖。

- **审计页**：`pages/audit/model.ts` 承载时间范围/演员/过滤参数/事件格式化纯模型，`pages/audit/filter-bar.ts` 承载 `AuditStats`/`AuditFilterBar` 展示组件；`Audit.ts` 623 → 360 行保留取数/导出/分页/展开状态机。
- **配置页**：`pages/config/form.ts` 承载 `ConfigForm` 字段渲染器、常驻集多选与分组表单；`Config.ts` 685 → 268 行保留草稿/If-Match 保存/冲突重载/持久化降级/保存栏。
- **总览页**：`pages/overview/view.ts` 承载 `CAP_KEYS`/派生指标/能力·池·工作空间卡片，`pages/overview/budget.ts` 承载 `BudgetCard`/`StabilityCard`；`Overview.ts` 596 → 57 行仅保留配置拉取与降级重试 hooks。
- **护栏与测试**：新增 `test/v134.test.ts` 5 条（8 文件行数上限、页面组合与去重复实现、版本 `1.34.0` 一致性、`filterParams` 过滤边界、审计枚举/详情/时间格式化）；`v129` Config 源码断言聚合 `config/form.ts`；新增研究文档 30 号，文档集 39 篇同步至 v1.34，详见 `docs/网关端规范/30-第四批面板页面职责拆分与展示域抽离研究.md`。

## v1.33 第三批常见标准行数治理与跨层再拆分摘要

v1.33（`feature/v1.33-file-split`，`API_VERSION=1.33.0`）围绕「单文件代码行数需符合常见开发标准——沿着清晰的领域边界和职责边界进行拆分」，对 5 个 500～900 行核心文件做跨层再拆分，公开导出通过兼容再导出保留，运行时行为、策略语义与配置/状态契约不变；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 无上界、零运行时依赖、无新增宿主 API。

- **桥接路由三域**：`src/bridge/route-types.ts`/`route-parsers.ts`/`route-workspaces.ts` 承载常量/类型/错误、参数解析与 workspaces 前缀分发；`route-table.ts` 524 → 250 行并兼容再导出。
- **推断词表数据域**：`src/pool/derive-data.ts` 承载 `STOPWORDS`/`RISKY_TERMS`；`pool/derive.ts` 524 → 349 行，推断/打分算法不变。
- **配置三层分离**：`src/config/types.ts` 承载配置类型契约、`config/validate.ts` 承载键检查/拾取器/workspace 与 bridge 分节校验；`config.ts` 895 → 432 行保留 `normalizeConfig`/`exportConfig` 与类型再导出。
- **使用统计纯模型域**：`src/workspace/usage-model.ts` 承载日键/哈希/退避、自动拉取资格与结果类型、`UsageRow`/`sanitizeRow`；`usage.ts` 511 → 405 行保留 `WorkspaceUsageTracker` 并再导出。
- **宿主归属类型/采集分离**：`src/host/owner-types.ts` 与 `host/owner-collect.ts` 承载宿主只读形状、插件 ID 归一化、注释剥离、fiber 证据采集与候选聚合；`plugin-owners.ts` 668 → 442 行保留归属匹配算法与兼容再导出。
- **护栏与测试**：新增 `test/v133.test.ts` 7 条（行数上限、兼容再导出、版本一致性、桥接解析/词表推断/配置校验/usage 模型/归属采集行为）；新增研究文档 29 号，文档集 38 篇同步至 v1.33，详见 `docs/网关端规范/29-第三批常见标准行数治理与跨层再拆分研究.md`。

## v1.32 常见标准行数治理与领域再拆分摘要

v1.32（`feature/v1.32-file-split`，`API_VERSION=1.32.0`）围绕「单文件代码行数需符合常见开发标准——沿着清晰的领域边界和职责边界进行拆分」，第三批对 6 个 630～870 行核心文件按领域边界拆分，公开导出通过兼容再导出保留，运行时行为、策略语义与配置/状态契约不变；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 无上界、零运行时依赖、无新增宿主 API。

- **工作空间 patch 纯域**：`src/workspace/patch.ts` 承载 `cloneScope`/`validatePatch`/`applyWorkspacePatch`/`isProfileTooLarge`/`isTightening`；`workspace/view.ts` 642 → 375 行并再导出 patch API。
- **面板展示数据域**：`src/client/panel-css.ts` 承载 `PANEL_CSS`，`src/client/icons.ts` 承载 `GatewayIcon`/`ExternalLinkIcon`/`GithubIcon`；`client/ui.ts` 760 → 495 行并兼容再导出。
- **状态编解码纯域**：`src/storage/state-codec.ts` 承载快照/状态接口与 `sessionToSnapshot`/`isValidSessionSnapshot`/`sanitizeSessionSnapshot`/`parseStateFile`/`checksumOf`/`snapshotDigest`；`state-store.ts` 734 → 377 行，`StateStore` 写盘/防抖/清理状态机不变。
- **宿主插件目录规范化纯域**：`src/host/plugin-catalog-normalize.ts` 承载目录上限、文本/图标清洗、三类快照聚合、目录 sanitize 与空目录构造；`plugin-catalog.ts` 631 → 224 行并保留服务解析/超时采集。
- **契约按领域分区**：`src/contracts.ts` 768 → 11 行 barrel，拆为 `contracts/core.ts`/`workspace.ts`/`gateway.ts`/`pool.ts`/`audit-config.ts`/`diagnostics.ts`（`API_VERSION` 位于 diagnostics）；跨域只用 `import type`。
- **HTTP 路由表纯域**：`src/bridge/route-table.ts` 承载路径常量、上下文/响应类型、参数解析、workspaces 前缀分发与 `EXACT_GROUPS`/`EXACT_BY_PATH`；`bridge/routes.ts` 865 → 372 行，保留 `createBridge`/`registerBridge`/`bridgeRoutes` 与兼容再导出。
- **护栏与测试**：新增 `test/v132.test.ts` 9 条（行数上限、重复实现清理、兼容再导出、版本一致性、patch/state-codec/plugin-catalog/route-table/ui/contracts 行为）；新增研究文档 28 号，文档集 37 篇同步至 v1.32，详见 `docs/网关端规范/28-常见标准行数治理与领域再拆分研究.md`。

## v1.31 第二批单文件拆分与数据/校验域抽离摘要

v1.31（`feature/v1.31-file-split`，`API_VERSION=1.31.0`）延续「单文件代码行数——沿着清晰的领域边界和职责边界进行拆分」，第二批抽离 8 个领域文件，公开导出通过兼容再导出保留，运行时行为、策略语义与配置/状态契约不变；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 无上界、零运行时依赖、无新增宿主 API。

- **配置数据域**：`src/config/defaults.ts` 承载 `DEFAULT_SYNONYMS`、`DEFAULT_WORKSPACE`、`DEFAULT_PERSISTENCE`、`DEFAULT_CONFIG`；`src/config.ts` 1172 → 898 行并再导出默认值。
- **工具池校验域**：`src/pool/tool-def.ts` 承载 `validateManifest`/`validateAvailability`/`normalizeKeyword`/`buildKeywords` 与 `HostToolDef`；`src/pool/pool.ts` 1023 → 861 行并再导出校验 API。
- **国际化数据域**：`src/client/i18n/messages.zh.ts` / `messages.en.ts` 承载中英文案表，`dict.ts` 1003 → 84 行仅保留 `MESSAGES` 聚合与 locale 运行时。
- **网关可见集域**：`src/gateway/visible-set.ts` 承载 `computeVisibleSet`/`mergeVisibleNames`/`addPassThroughScopeVisible`/`buildHostUniverseKey`/`buildDenyKey`/`readHostVisibleNamesFromTools`；`src/gateway/core.ts` 3009 → 2932 行，5 个私有方法改为薄委托，状态写入仍留在核心。
- **面板层**：`src/client/pages/workspaces/matrix-row.ts` 承载三态矩阵行 `MatrixRow`（`Workspaces.ts` 1115 → 994 行）；`src/client/pages/config/model.ts` 承载草稿路径工具、`NUM_SPECS` 与 `normalizeNumberDraft`（`Config.ts` 913 → 686 行）。
- **宿主归属证据域**：`src/host/owner-evidence.ts` 承载标识符/注册式命名/标签/定义字面量/反引号证据与前缀打分，`plugin-owners.ts` 843 → 669 行并保留 4 个兼容再导出。
- **护栏与测试**：新增 `test/v131.test.ts` 10 条（行数上限、重复实现清理、兼容再导出、版本一致性、visible-set/defaults/tool-def/词典/配置模型行为）；3 处词典静态断言改为聚合读取三文件；新增研究文档 27 号，文档集 36 篇同步至 v1.31，详见 `docs/网关端规范/27-大文件持续拆分与数据校验域抽离研究.md`。

## v1.30 网关核心模块化与文件行数治理摘要

v1.30（`feature/v1.30-core-modularization`，`API_VERSION=1.30.0`）按领域边界与职责边界拆分超大单文件，公开 API、策略语义、配置/状态契约与运行时行为保持不变；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，零运行时依赖，不依赖宿主新 API。

- **网关核心纯函数域拆分**：`src/gateway/core.ts` 从 3705 行降至 3009 行，抽出 7 个无状态模块——`preset-scope.ts`（预设感知/预设官方工具集推导/PTC 投影/universe）、`hidden-verdict.ts`（隐藏调用阻断判定）、`explain.ts`（工具解释投影）、`discover.ts`（发现搜索/列表与文本净化）、`tools-command.ts`（`gateway_tools` 五类 action 编排接口）、`pool-view.ts`（池条目/插件投影）、`status-builder.ts`（状态投影）；队列入队、指标、审计、持久化等副作用仍集中在 `GatewayCore`，阻断码优先级与 G-15 根作用域剔除逻辑保持一致。
- **面板工作空间页分层**：`src/client/pages/Workspaces.ts` 从 1507 行降至约 1120 行，抽出 `workspaces/model.ts`（草稿/限制/本地同构预览/差异/分组纯模型）、`workspaces/list-bar.ts`（列表工具条）、`workspaces/scope-editor.ts`（scope 折叠编辑区）；虚拟滚动、键盘导航、150ms 去抖服务端预览与本地回退语义不变。
- **行数护栏与测试**：新增 `test/v130.test.ts` 8 条（拆分边界与行数上限、版本一致性、抽取纯函数行为、工作空间纯模型）；27 个测试文件 301 条用例全部通过，`e2e:sandbox` 39/39、`verify:real` 37/37（真实 DSH 0.3.0-rc.5，版本 `1.30.0/1.30.0`）；新增研究文档 26 号，文档集 35 篇同步至 v1.30，详见 `docs/网关端规范/26-网关核心模块化与文件行数治理研究.md`。

## v1.29 预设官方工具集最小常驻集摘要

v1.29（`feature/v1.29-preset-toolset-base`，`API_VERSION=1.29.0`）解决「当前会话使用 Agent 预设时，预设包含的工具（含频繁调用的 `pwsh`）不在最小可见集、被守卫报 `NOT_ACTIVE`」问题；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，零运行时依赖，不依赖宿主新 API。

- **动态预设官方工具集常驻**：在 `open` 准入 ∧ `progressive` ∧ `presetAwareEnabled` ∧ 新开关 `presetToolsetBaseEnabled`（默认 `true`）下，将宿主 `agentPresets.acquireScope(presetId)` 采集的 `hostPresetTools[presetId]` 去除内部入口后并入 `baseSet`（紧随内部入口之后、保持宿主顺序）；不占 `maxBaseTools` 配额、不受 manual-only 启发式限制（`pwsh`/`job_kill` 等），不可用进 `suspended`，尊重 universe/`deactivate`/`denied`/工作空间 `custom`；非预设工具（根作用域第三方/社区插件、MCP、CUA own/include 等）保持现有动态发现/激活与隐藏调用反馈方案。
- **首步重预置与回退**：`setHostPresetTools` 对 `steps===0` 且映射变化的会话撤旧 restrict 并按新映射重预置（指标 `preset_toolset_reprime_total`），`steps>0` 仅标 `needBaseResolve` 下一步增量生效；无映射且根作用域未采集时保守为空，根已采集时用「预快照 − 根作用域 − 宿主豁免 − 内部入口」近似；`chat` 映射为空数组时仅内部入口；`legacy-cap`/`pass-through`/`deny`/开关关闭回退官方只读核心。
- **观测与面板**：`status.session` 新增 `presetToolsetCount`/`presetToolsetApplied`/`presetToolsetBaseCount`（PTC 直通不标 applied）；会话页绿色徽标「官方工具集常驻 {count}/{total}」；配置页新增 `presetToolsetBaseEnabled` 开关与内联说明（中英 i18n 各补 3 键）；`explain` 与 `poolEntries` 的 `baseCandidate` 纳入预设层；`dsh-plugin.json` 描述勘正为「七标签」。
- **测试与文档**：新增 `test/v129.test.ts` 10 条（最小/标准/晚到映射/预快照/旧快照/deny/deactivate/根作用域插件剔除/面板静态绑定），既有 `v124` 预设夹具同步；新增研究文档 `25-预设官方工具集最小常驻集研究.md`，文档集 34 篇同步至 v1.29；`e2e:sandbox`/`verify:real` 脚本新增配置默认值与面板产物绑定检查。

## v1.28 持久化热启停与诊断面板闭环摘要

v1.28（`feature/v1.28-persistence-lifecycle-diagnostics-ui`，`API_VERSION=1.28.0`）修复持久化运行期热切换与可观测 UI 闭环缺口；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，零运行时依赖，不依赖宿主新 API。

- **持久化热启停状态机**：启动时禁用持久化、运行期经 `PUT /config` 启用时按需加载磁盘状态（单飞 Promise，`ready()`/`dispose()` 等待在途加载）；启用→禁用先 `flush()` 一次再停写；`persistence.loaded` 仅在真正加载尝试后为 `true`；`cacheEnabled`/`auditEnabled` 热开启即时生效，`auditEnabled=false` 时保留加载到的历史审计快照，热开启时与内存审计合并恢复。
- **活跃会话内存优先**：热启用时对现存会话置 `restoreChecked=true` 并立即标记待落盘，磁盘旧快照不再回盖在途会话状态；仅加载完成后新建会话按快照恢复。
- **配置范围单一事实来源**：`CONFIG_LIMITS.persistence`（`sessionTtlHours 1..720`、`maxSessionSnapshots 16..4096`、`flushDebounceMs 50..5000`）同时驱动服务端校验与面板配置页「持久化」分组（3 开关 + 3 数值项）。
- **诊断与观测页**：新增「诊断」标签页消费 `GET /api/tool-gateway/diagnostics`——日志统计/最近日志（级别筛选、共享分页、抑制标注）、错误聚合、最近 20 步摘要、持久化写盘统计、指标计数器（最多 24 项）；内容签名去重 + `AbortController` 取消 + 首错重试/陈旧快照提示；中英双语与纯令牌响应式样式。
- **测试与文档**：新增 `test/v128.test.ts` 6 条；新增研究文档 `24-持久化热启停与诊断面板闭环研究.md`，文档集 33 篇同步至 v1.28；沙箱/真机脚本新增面板产物诊断绑定检查。
- **客户端产物压缩**：v1.27 的 `client.js` 已贴满 320 KB 体积预算，v1.28 将面板构建切换为 `minify: 'oxc'` 并跳过格式化展开（`vite.config.ts` fmt 忽略生成物），`client.js` 从 344.7 KB 降至 **181.4 KB**（gzip 49.5 KB），预算护栏维持 320 KB 不变。

## v1.27 统一日志与错误观测体系摘要

v1.27（`feature/v1.27-logging-observability`，`API_VERSION=1.27.0`）补齐日志与错误观测缺口；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，零运行时依赖，不依赖宿主新 API。

- **统一日志**：`src/shared/logger.ts` 提供 debug/info/warn/error、字段白名单与长度上限、固定窗口限流（默认 60s/20 条）与跨窗口抑制计数、200 条环形缓冲；info/debug 受 `audit.logToHost` 控制转发宿主 logger，warn/error 始终尝试转发并逐级回退；宿主 sink 抛错不影响主流程。
- **统一脱敏**：`src/shared/redact.ts` 将 Bearer/Basic 令牌、token/secret/password/api_key/authorization/cookie 键值、Windows/UNC/POSIX 绝对路径替换为 `<redacted>`/`<path>`；审计 detail 字符串（写入、查询、导出、恢复）统一经 `redactText` 脱敏，保持 80 字符截断兼容。
- **错误登记与诊断**：`GatewayCore.recordError(scope, err, code?)` 聚合最多 32 组脱敏摘要并输出 `errors_total{scope}` 与限流日志；`status.gateway.errors` 返回最近 5 组；新增 `GET /api/tool-gateway/diagnostics` 暴露指标、错误、步骤摘要、日志与持久化统计（缺失可选方法返回 503 `GW-E-604`）；所有 HTTP 响应携带 `x-request-id`，桥未知异常统一 500 固定文案并登记。
- **步骤摘要与抖动告警**：`src/metrics/steps.ts` 滚动 20 步统计变更次数，超过 `churnWarnPer20Steps` 且满足 20 步冷却时触发指标/审计/日志告警；`stepBufferSize/churnWarnPer20Steps` 两项死配置接通。
- **生命周期与桥**：启动记录 `gateway_started`，关闭超时记录 `dispose_pending_timeout/dispose_flush_timeout`，结束记录 `dispose_complete/gateway_stopped`；入口各事件 catch 统一 `recordError`；桥 `onHttpError/onRouteError` 接入指标与日志；路由注册 14 条（13 exact + 1 prefix）/逻辑路由 20 条。
- **测试与文档**：新增 `test/v127.test.ts` 9 条；新增研究文档 `23-统一日志与错误观测体系研究.md`，文档集 32 篇同步至 v1.27。

## v1.26 性能、安全与优雅退出加固摘要

v1.26（`feature/v1.26-performance-security`，`API_VERSION=1.26.0`）针对 DSH 桌面更新的 `Host did not complete graceful task teardown` 风险与热路径性能、持久化完整性、HTTP 状态安全做加固；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，零运行时依赖，不依赖宿主新 API。

- **优雅退出预算**：`GatewayCore.dispose()` 默认 4000ms 总预算（可经 `disposeBudgetMs` 配置 20..8000ms）：在途任务最多等待 50% 预算，使用统计与状态写盘并行共享剩余预算，超时记录 `dispose_*_timeout_total` 与 `dispose_ms` 后放行；所有定时器 `unref` 并清理，确保宿主 10s 优雅退出窗口内回发 `shutdown-complete`。
- **StateStore 加固**：会话快照按内容指纹去重（仅 `updatedAt` 变化不写盘）、`flush()` 单飞合并并发脏状态并反馈写耗时到自适应防抖（50–5000ms）、写盘不再重读解析主文件校验、先校验原始数据 SHA-256 后白名单清洗、临时文件 `wx` 独占与陈旧清理、备份目标拒绝符号链接、未加载完成不覆写磁盘；`persistence` 状态新增写盘统计。
- **热路径批处理**：`reportAvailabilityBatch` 批量上报/撤销各只刷新一次，消除 O(N²) 快照重建；未归属可用性缓冲动态上限 `max(1024, records.size×2)`；池缓存加载先扩容再恢复并校验结构；`TtlLruCache.stats(32)` 限制热路径扫描；审计分面按 revision 缓存。
- **HTTP 安全与序列化**：GET 自动 ETag 单次序列化复用响应体；所有响应新增严格 CSP、COOP、`X-Permitted-Cross-Domain-Policies: none`；审计 detail 限 32 键并过滤原型/敏感键。
- 新增 `test/v126.test.ts` 10 条，全量 23 文件 268 条通过；文档集 31 篇同步至 1.26（研究文档 22）。

## v1.25 动态容量与持久化缓存摘要

v1.25（`feature/v1.25-dynamic-capacity-persistence`，`API_VERSION=1.25.0`）消除插件自身容量上限与状态易失问题；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，零运行时依赖，新增逻辑不依赖宿主新 API。

- **工具池不设硬上限**：`maxPoolTools` 默认 `0`（不限），正数仅作软容量并在工具数超出时自动扩容；`rebuild` 不裁剪任何合法工具，`overflow` 恒为 0。会话禁用、反馈队列、`gateway_tools.tools`、工作空间 pinned/denied/scope、活跃 Agent 跟踪、档案数量/存储均改为按池规模动态扩容并保留高安全护栏（4096 项 / 256 KiB 档案 / 4 MiB 存储 / 8 MiB 状态文件）。
- **TTL-LRU 缓存**：`src/shared/lru.ts`（O(1) 均摊 LRU + TTL）；工具池派生元数据与 token 估算缓存按池规模动态定容、可序列化恢复，状态暴露命中/淘汰/过期统计。
- **状态持久化与冷恢复**：`<DSH_HOME>/tool-gateway/gateway-state.json`（+ `.bak`，SHA-256 校验和，原子写，8 MiB 护栏）保存会话快照、池缓存与审计事件；插件 dispose/热重载/重启后按 `agentId` 恢复活跃、禁用、手工解锁、反馈队列、工作空间绑定等状态，主文件损坏自动回退备份。
- **可配置**：`persistence: { enabled, cacheEnabled, auditEnabled, sessionTtlHours, maxSessionSnapshots, flushDebounceMs }`（默认 `true,true,true,168,512,400`）；`enabled=false` 退回纯内存模式。总览页展示池容量（`∞` 或动态容量 `+`）与持久化状态。

## v1.24 去硬预算与开放准入摘要

v1.24（`feature/DSH-34-open-admission-minimal-injection`，`API_VERSION` 升至 `1.24.0`）依据文档 20 落地“最小初始注入 + 开放准入 + 需求驱动自动放行”，修复 310 工具 `cordis` 会话 11 槽位占满后 `BLOCKED_BY_MAX_ACTIVE` 死锁、宿主豁免工具误判 `PRESET_SCOPE_BLOCKED`、恢复会话首请求泄漏全量工具三类事故；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，新增宿主调用全部可选只读、fail-soft。

- **开放准入（默认）**：`admissionPolicy: 'open' | 'legacy-cap'`；`open` 下 `Eligible(x) ⇒ activate(x)` 成功/幂等，无 `BLOCKED_BY_MAX_ACTIVE` / `BLOCKED_BY_TOKEN_BUDGET`；`effectiveToolBudget`/`effectiveTokenBudget` 为 0、`overBudget=false`、`budgetEnforced=false`；`legacy-cap` 保留旧硬上限语义供兼容回归。
- **最小官方只读核心**：依据宿主插件目录 `origin === 'official'` 动态识别官方工具，按 read/file/search/media 角色去重选最多 4 个只读核心，排除 write/shell/destructive/web/agent 等标签；不内置静态工具名表，不注入第三方 search/web/read 兜底。
- **需求驱动反馈与释放**：反馈队列上限 64，隐藏调用下一步精确放行精确工具而不扩展同标签/同插件；`gateway_tools deactivate` 释放本会话槽位（内部入口 `INTERNAL_PROTECTED`，释放后本会话不自动回填，显式 `activate` 可撤销）；`activate` 单次支持最多 2000 项。
- **宿主豁免与首步预置**：`refreshHostExemptNames` 直接采集宿主仍可见的 own/include 工具（含未入池的 `cua_run_code`）；`open` 会话在 `agent/created` 后与首步前提前 restrict，预置 `base ∪ pinnedEff ∪ internalNames` 并排除 `deactivated`，修复恢复会话首请求 313 工具泄漏。
- **契约与界面**：状态新增 `admissionPolicy`、`budgetEnforced`、`modelVisibleCount`、`hostExemptVisibleCount/Names`、`activationSources{base,manual,feedback}`；总览页新增准入徽标、开放准入观测模式与激活来源，会话页新增“模型可见与宿主豁免”卡片，配置页新增 `admissionPolicy` 选择并折叠兼容预算字段；文档 20 转为实现基线并同步至 29 篇文档。
- **测试与文档**：新增 `test/v124.test.ts` 14 条覆盖 T-1～T-10 与策略不变量；全量 21 个测试文件 253 条通过。

## v1.23 预设作用域闭环与 PTC 直通摘要

v1.23（`feature/DSH-33-preset-scope-closure`，`API_VERSION` 升至 `1.23.0`）对 v1.22 预设感知工作集做全链路复核并修复五类缺口；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，新增宿主调用全部可选只读、fail-soft：

- **作用域全链路闭环**：`decideStep` 的 seed 过滤、活跃集对账（`preset_reconcile`）、反馈队列（`PRESET_SCOPE_BLOCKED`）与 `scoreCandidates` 候选过滤/关键词自动解锁全部受 `presetUniverse` 约束，堵住作用域外工具旁路解锁。
- **PTC 投影直通**：投影判定只看预设专属工具（排除根作用域 `team_task_*`、内部入口、宿主豁免），优先使用 `hostPresetTools` 映射、为空回退快照；直通会话不施加 restrict/guard 裁剪并保留 `run_code` 与程序内原生绑定，同时保留用户/工作空间显式禁止、discovery 仅限当前可见工具、`activate` 返回 `PTC_BYPASS`；关闭 `presetAwareEnabled` 时已直通会话保持直通。
- **切换清理与宿主兼容**：首步前预设切换清空晋升集、调用计数、有效预算与直通标记；`resolveAgentPresets` 接受 `composedPreset`/`presetForSession` 单独形态，`apply` 动态重探测并监听 `agentPresets` 注入，ScopeKey 接受对象/Symbol，预设 id 安全校验且采集上限 64。
- **界面与文档**：总览页使用有效动态预算并新增动态/固定徽标、静态硬上限与功能开关徽标；会话页显示作用域工具数与 PTC 直通徽标/说明；配置页新增三项内联说明；新增 `19-预设作用域闭环与PTC直通.md`，文档集共 28 篇同步 v1.23。
- **质量与验证（先沙箱后真机）**：20 个测试文件 239 条单测通过（含 `test/v123.test.ts` 6 条）；覆盖率 Stmts 90.41% / Branch 83.76% / Funcs 92.97% / Lines 94.38%；`pnpm run gate` 全绿（135 文件格式、88 文件 lint 0 warning、compat/selfcheck 22 项、双 tsconfig typecheck、build、pack:check 6 组、docs:check 28 篇 0 warning、52 个发布闭包文件并重算 `SHA256SUMS`）；先沙箱 `e2e:sandbox` **35/35**，后真机 `verify:real` **34/34**（DSH 0.3.0-rc.4、`1.23.0/1.23.0`、`degraded=false`、`baseTokens=1119`、`saved=11342`、工具池 38、`/pool/plugins total=244 installed=1`）；真实宿主预设冒烟：`standard` 35→8 工具（`cl100k` 7926→1820，-77.04%；请求总 token 31071→13899，-55.27%，21/21）、`minimal` 5→3（`cl100k` 1273→1174，-7.78%，21/21）、`ptc` 两臂均只暴露 `run_code`（1/1 工具、`cl100k` 889/889、稳态指纹一致、无 `gateway_tools`/合成工具注入，17/17）；`client.js` 310.9 KB（≤320 KB）。

## v1.22 预设感知工作集与动态预算摘要

v1.22（`feature/DSH-32-preset-aware-dynamic-budget`，`API_VERSION` 升至 `1.22.0`）让网关继承会话 Agent Preset 的真实工具作用域来配置最小工具集、发现范围与守卫边界，并引入调用频率晋升与动态预算；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，新增宿主 `agentPresets` API 全部可选只读、fail-soft：

- **宿主预设实测**：DSH 0.3.0-rc.4 内置 `standard`/`cordis` 各 31 工具、`minimal` 2（`pwsh`、`read_image`）、`chat` 0（无搜索 provider 时）、`ptc` 1（`run_code` 程序入口投影）、root 4（`team_task_*`）；只读调用 `composedPreset`/`presetForSession`，监听 `agent-preset/selected` 并在首步前切换时重置限制。
- **预设作用域与最小工具集**：`U(s) = 预快照 ∪ 预设映射 ∪ 根工具 ∪ 宿主豁免 ∪ 内部入口`；`resolveBase({ universe, promoted })` 所有候选受 `U(s)` 约束；`chat` 无 read/file 核心时 `pickPresetAutoBase` 回退最多 3 个 search/web/read 只读工具；仅暴露 `run_code` 的 PTC 投影判定为不裁剪；解析缺失时保守不过滤；作用域外搜索/激活/隐藏调用返回 `PRESET_SCOPE_BLOCKED`。
- **调用频率晋升**：`dynamicBaseEnabled=true`、`promoteAfterCalls=3`（2–50）；会话内可见调用计数（128 LRU、单计数 ≤1e6），达阈值且作用域内、非 manual-only 的工具进入 `promotedTools`（≤16），下一步合并 `baseSet`（内部 → 显式 → hint → 晋升 → autoBase），审计 `dynamic_promote`、指标 `dynamic_base_promoted_total`。
- **动态预算**：`src/policy/budget.ts` 计算 `N_eff=min(maxActiveTools, max(1,|B|)+max(4,ceil(|B|·r)))`、`T_eff=min(maxActiveTokens, tokens(B)+max(1200,ceil(tokens(B)·r)))`，`r=dynamicBudgetReserveRatio=0.5`；关闭开关退化静态；PTC `relax` 叠加 `min(200,2N)`/`min(100000,floor(1.5T))`；自动解锁、`activate` 与状态投影共用。
- **配置/契约/UI**：新增 `presetAwareEnabled`、`dynamicBaseEnabled`、`promoteAfterCalls`、`dynamicBudgetEnabled`、`dynamicBudgetReserveRatio`（配置校验、Schemastery、`cordis.patch.yml`、配置页）；`status.session`/`SessionView` 新增预设与预算/晋升可选字段；会话页新增预设 Badge、预算 Badge 与“动态常驻（调用频率晋升）”卡片；中英文 i18n 与阻塞码同步；新增 `18-预设感知工作集与动态预算.md`，文档集共 27 篇。
- **质量与验证（先沙箱后真机）**：19 个测试文件 233 条单测通过（新增 `test/v122.test.ts` 8 条）；覆盖率 Stmts 89.94% / Branch 83.33% / Funcs 92.8% / Lines 93.85%；`pnpm run gate` 全绿（133 文件格式、87 文件 lint 0 warning、compat/selfcheck 22 项、27 篇 docs 0 warning、52 个发布闭包文件并重算 `SHA256SUMS`）；先沙箱 `e2e:sandbox` **35/35**（`policy=progressive baseTokens=1296 saved=11103`），后真机 `verify:real` **34/34**（`1.22.0/1.22.0`、`degraded=false`、`baseTokens=1119`、`saved=11342`、工具池 38、`self.version=1.22.0 tools=2`）；真实宿主预设 A/B 冒烟：`minimal` 首请求 5/3 工具（`cl100k` 1273/1174）、`standard` 35/8（`7926/1820`，-77.0%）、请求总 token `31071/13899`（-55.3%），两组 21/21 检查通过；`client.js` 302.7 KB（≤320 KB）。

## v1.21 安装对比评估与首步渐进披露摘要

v1.21（`feature/DSH-31-install-ab-eval`，`API_VERSION` 升至 `1.21.0`）在真实 DSH 0.3.0-rc.4 宿主中建立可复现的“安装 vs 未安装”三臂 A/B 评估台，并修复评估暴露的渐进披露与宿主作用域缺口；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界：

- **评估台与场景**：`eval/probe-plugin/`（零宿主包 import 探针 + 合成工具 + 确定性假 LLM adapter）与 `scripts/eval-ab.mjs`（`pnpm run eval:ab`）；每次 run 新建隔离 `DSH_HOME`/profile，按 `baseline`（未安装）/`progressive`（安装默认）/`pass-through`（安装显式关闭）三臂与 `minimal`/`realistic`（8 个真实第三方插件）两集运行四轮 exposure、中性提示 `adaptive-task` 与 `direct-call-guard`；token 同时以启发式与真实 `tiktoken cl100k_base` 统计，输出 raw/summary 并自动断言。
- **真实对比结果（3 次重复中位数）**：`minimal` 首请求工具 `35→8`（-77.1%）、schema `cl100k_base` `7926→1820`（-77.0%）、首请求总 token `31071→13899`（-55.3%），稳态 7 工具 / `cl100k` `1765`；`realistic` 首请求工具 `83→10`（-88.0%）、`cl100k` `16785→2447`（-85.4%）、总 token `69621→33879`（-51.3%），稳态 8 工具 / `cl100k` `2326`；显式 `pass-through` 与 baseline 基本一致（`minimal` 35/7926/31071，`realistic` 84/16850/69875，差异仅来自宿主异步工具就绪），证明收益来自 progressive 策略而非安装本身。工作流请求 `2→4`，工作流工具 token 累计（启发式）`minimal` `21944→10418`（-52.5%）、`realistic` `41930→12609`（-69.9%）；未激活直调执行 `guardEcho`：baseline/pass=1、progressive=0。完整矩阵 **156/156** 检查通过，3 次运行第 3–4 轮稳态指纹均稳定。
- **评估驱动修复**：`primeSessionRestriction` 在 `agent/created`（preset 挂载完成、首步捕获前）同步施加 restrict 并同步 `baseSet/activeSet`（首请求即缩减，失败只计数不抛错）；`hostExemptNames` 识别宿主 own 层工具（如 `cua_run_code`）并在 progressive 守卫放行、`observedHostNames` 使 E-03 仅对首次观测快照判缺失；`seenHostNames` 累积历史全集、`appliedDenyKey` 幂等跳过相同 deny、`hostUniverseKey` 过滤 exempt，消除 `web_fetch` 异步就绪引发的 `tools/change`→重施 deny 反馈回环与约 2 秒周期震荡。`web_fetch` 等继承层 include 工具在 pre-step 后隐藏，`deny` 策略对未纳管工具的阻断不变。
- **质量与验证（先沙箱后真机）**：18 个测试文件 225 条单测通过（新增 `test/v121.test.ts` 5 条）；覆盖率 Stmts 90.66% / Branch 83.91% / Funcs 92.75% / Lines 94.39%；`pnpm run gate` 全绿（130 文件格式、85 文件 lint 0 warning、26 篇 docs 0 warning、51 个发布闭包文件并重算 `SHA256SUMS`）；先沙箱 `e2e:sandbox` **35/35**（`policy=progressive baseTokens=1296 saved=11103`），后真机 `verify:real` **34/34**（`1.21.0/1.21.0`、`degraded=false`、`baseTokens=1119`、`saved=11342`、工具池 38、`self.version=1.21.0 tools=2`）；`client.js` 299.3 KB（≤320 KB）；新增 17 号评估报告并纳入 manifest，26 篇文档同步 v1.21。

## v1.20 渐进式披露与按需发现摘要

v1.20（`feature/DSH-30-v120-progressive-disclosure`，`API_VERSION` 升至 `1.20.0`）围绕“动态获取 DSH 宿主工具、按需加载、渐进式披露（减少无用工具注入的 token 浪费）”补齐默认闭环，`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界：

- **默认渐进披露**：`unmanagedPolicy` 新增 `progressive` 并成为默认值，保留 `pass-through`/`deny` 显式回退；已显式保存 `pass-through` 的旧配置保持原值。新增 `discoveryToolEnabled`（默认 `true`）与 `autoBaseEnabled`（默认 `true`）。
- **动态推断与 autoBase**：`src/pool/derive.ts` 为未纳管工具推断标签（≤8，不推断 `destructive`）、关键词（≤12）与风险（仅宿主显式 `destructive` 或名称高风险词元）；无显式/提示 base 时自动常驻只读发现核心（`read`/`file`/`search`，排除 `write`/`shell`/`destructive`，≤6，内部入口豁免 `maxBaseTools`）；`allowEmptyBase=false` 兜底跳过 `isManualOnly`。
- **`gateway_tools` 发现入口**：`progressive && discoveryToolEnabled` 时注册（`search`/`list`/`activate`/`status`），严格参数校验、大小写不敏感唯一匹配、逐项激活状态机、排除内部/不可用/已禁止/作用域外工具；输出经 `renderJsonBounded` 保证合法 JSON ≤4000；审计 `discovery_activate` 与指标 `discovery_activate_total{result}`。
- **命名契约与宿主变化**：统一 `TOOL_NAME_RE=/^[a-z][A-Za-z0-9_.-]{0,63}$/` 与 camelCase 拆词；`hostUniverseKey` 重施 restrict、`tools/change` 去重防回环、disabled/observe-only 立即恢复、overflow fail-closed。
- **可观测与界面**：总览显示策略 Badge、常驻 token 估算、预计节省（数值+百分比）与 `deferLoading`；会话显示可见数与节省比例；工具池/工作空间未纳管工具显示“动态托管”；工作空间本地预览采用服务端 `baseCandidate`。
- **质量与验证（先沙箱后真机）**：17 个测试文件 220 条单测（覆盖率 Stmts 90.76% / Branch 84.34% / Funcs 92.41% / Lines 94.37%）；`pnpm run gate` 全绿；沙箱 `e2e:sandbox` **35/35**（`policy=progressive baseTokens=1296 saved=11103`）；真机 `verify:real` **34/34**（`baseTokens=1119 saved=11342`、`self={origin:'installed',version:'1.20.0',tools:2}`）；真实宿主隔离 UI 探针 **13/13**（89 工具 0 未归属、`gateway_tools` 动态托管、总览预计节省 `22213 · 93%`、4 s 静默 0 mutation、480 px 无溢出、无控制台错误）；`client.js` 299.3 KB（≤320 KB）；25 篇文档同步 v1.20。

## v1.19 动态宿主插件目录与工具池插件化摘要

v1.19（`feature/DSH-29-v119-dynamic-plugin-pool`，`API_VERSION` 升至 `1.19.0`）落实“工具池根据 DSH 宿主安装的插件动态获取与分类收纳、不内置插件/工具静态清单”，`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，所有新增宿主能力均为可选只读增量：

- **动态宿主插件目录**：新增 `src/host/plugin-catalog.ts`，只读采集 `pluginInventory.list()` / `pluginManager.listBundles({})` / `loader.entries()`，合并本地化 title/description/icon/version/enabled/phase/origin/installed/presets；每来源 3000 ms deadline + fail-soft，记录 ≤600、文本/版本/预设与 24 KB 白名单图标上限，剔除 `bundle.source` 等本地路径；`sanitizeHostPluginCatalog` 在核心与桥输出二次约束。
- **服务晚就绪生命周期**：真实宿主 UI 探针发现网关 apply 同步期 `pluginManager` 可能未就绪导致 `installed=0`；修复为每次采集动态解析服务，新增 `ctx.inject(['pluginInventory'|'pluginManager'], cb)` 就绪/替换回调，始终安全订阅 `plugin-manager/changed`，目录与工具定义按内容签名去重，真实 UI 宿主恢复 `supported=true / 252 目录 / 242 活跃 / 9 已安装`。
- **无静态表动态归属**：`src/host/plugin-owners.ts` 移除静态映射表，按 effect 标签尾部、源码定义字面量、注册式 helper、反引号引用、描述片段、包名/前缀评分与唯一注册槽位多阶段推导，多候选冲突保持未归属；干净探针 84/84 工具准确归属，UI 宿主 87 工具 0 未归属。
- **`/pool/plugins` 与工具池 UI**：核心新增 `poolPlugins(agentId?)`，桥新增 `GET /api/tool-gateway/pool/plugins`（19 条逻辑路由 / 14 条注册，`dsh-plugin.json` 已声明），返回目录计数、未归属数与每个插件的 toolCount/availableCount/managedCount；面板目录条显示汇总与可见 `目录来源`，组头展示图标/monogram、本地化标题、包名、版本胶囊、官方/第三方/运行时/预设徽标、禁用/失败徽标与描述；新增插件筛选、标题/包名搜索、无效筛选自动恢复、空徽标隐藏、数量胶囊不换行、480 px 无溢出。
- **质量与验证（先沙箱后真机）**：16 个测试文件 205 条单测；`pnpm run gate` 全绿；沙箱 `e2e:sandbox` **33/33**；真机 `verify:real` **31/31**（`/pool/plugins` 动态解析 `total=244 installed=1 self={origin:'installed',version:'1.19.0',tools:1}`）；真实宿主隔离 UI 探针 **9/9**（252 目录/242 活跃/9 已安装、20 组、87 工具 0 未归属、搜索/筛选、4s 静默 0 mutation、480 px 无溢出、无控制台错误）；`client.js` 295.0 KB（≤320 KB）；25 篇文档同步 v1.19。

## v1.18 界面稳定性、GitHub 信息卡片与第三方工具归属摘要

v1.18（`feature/DSH-28-v118-flicker-owner-ui`，`API_VERSION` 升至 `1.18.0`）针对“界面闪烁、GitHub 信息卡片完善、第三方 DSH 插件工具不能收纳”三项反馈迭代；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，所有新增宿主读取均 fail-soft：

- **消除界面闪烁**：真实宿主隔离 UI 探针定位到 2s 轮询每轮 `setRefreshing(true/false)` 与 `setTick` 导致按钮文案/禁用切换及整页重渲染；现改为后台轮询静默、状态 JSON 签名去重、仅手动刷新进入 busy、15s 低频页面同步、六页面 `memo` + 稳定回调 + 响应签名去重；工作空间详情已有内容时静默刷新且不覆盖未保存草稿。
- **第三方插件工具收纳**：新增 `src/host/plugin-owners.ts`，只读读取宿主 loader/registry/fiber effects/源码，按“宿主显式 pluginId → 官方静态目录 → effect 标签 → 源码精确标识符 → 描述片段 → 包名 token 前缀 → 唯一剩余注册槽位”五级推导归属；按对象和 `uid` 去重 fiber、同 namespace 只收录一次（修复注册计数翻倍与语料触顶漏归属）；真实宿主隔离 profile 加载 7 个第三方插件（含 Web UI 延迟加载的官方 `dsh-cua`）时 `/pool` 87 个工具、`pluginId=null` 为 0。
- **GitHub 信息卡片**：展示 `dsh-plugin-anicgate` 主标题、`GitHub · xuanyuanchumo` 副标题、动态版本胶囊（`data-github-version`）、图标底板与外链箭头；`title` 标注 MIT、`aria-label` 含版本，`rel="noopener noreferrer"`，≤480px 隐藏副标题、`prefers-reduced-motion` 关闭过渡。
- **质量与兼容**：新增 `test/v118.test.ts` 10 条（归一化/标识符边界/去重/资源上限/五级归属/槽位回退/容错/集成优先级/UI 静态不变量）；全部新增宿主服务均可选，缺失或结构变化回落静态归属，不限制宿主版本上界。

## v1.17 工具池分组、宿主工作区同步与审计完善摘要

v1.17（`feature/DSH-27-pool-groups-host-workspaces-audit-ui`，`API_VERSION` 升至 `1.17.0`）围绕工具池收纳、宿主工作区同步、审计闭环、全界面打磨与 GitHub 入口卡片交付：

- **工具池按插件分类收纳**：插件分组/折叠/全部展开收起、组内滚动、按组摘要分页；搜索与状态筛选变化时自动复位折叠与页码，保留 Explain 抽屉、确认弹窗及键盘操作。
- **宿主工作区只读同步**：`workspaceRegistry.list()` 投影（失败/缺失 fail-soft），宿主工作区并入工作空间索引并保留 `hostWorkspace` 元数据；`/workspaces` 返回 `{workspaces, hostSync}`，列表/详情/总览显示宿主徽标与同步状态。
- **审计增强**：服务端过滤/分页/统计/分面/详情/CSV+JSON 导出；`/audit` 保持旧数组契约并兼容旧服务；CSV 导出阻断公式注入。
- **全界面与入口**：五项页面响应式与暗色样式打磨、会话页显示工作区来源与同步 revision、中英文 i18n 对齐；顶栏新增 GitHub 仓库跳转卡片（`noopener noreferrer`，480px 下保留图标）。
- **兼容与验证**：`engines.dsh` 维持 `>=0.2.3-alpha.2` 不设上界；`agentPresets`、`workspaceRegistry` 均为可选能力；新增 `test/v117.test.ts` 19 条（总 14 文件 178 条）；门禁、沙箱、真机与 UI 探针按“先沙箱后真机”顺序执行。

## v1.16 配置持久化与发布成熟度迭代摘要

v1.16（`feature/DSH-26-config-persistence-and-release-maturity`）在 v1.15 面板迭代基础上补齐配置持久化闭环与可持续发布面（`API_VERSION` 升至 `1.16.0`，仅新增可选字段，宿主版本上界保持开放）：

- **官方配置持久化与热重载**：面板保存成功后经宿主可选 `ctx.configEditor.edit(entry, change)` 将完整规范化配置持久化到 profile `cordis.patch.yml`，由 Cordis Loader 校验并触发热重载；完全重启同 profile 后配置仍保持。`GET /config` 返回 `persistence.supported`，`PUT /config` 返回 `{supported,persisted,reason?}`；旧宿主/多实例歧义回退运行时热更新（`reason='unavailable'`）并在配置页显示 `tg-banner--info` 提示，写入/校验失败隔离为 `reason='failed'` 且不回显路径或堆栈；持久化成功时过滤 `WORKSPACE_STORE_DIR_RESTART_REQUIRED`。
- **修订号跨热重载连续**：`GatewayCoreOptions.initialConfigRevision` + `src/index.ts` 模块级 `configRevisionSeed` 让新实例延续已提交修订号，旧窗口携带热重载前 `If-Match` 保存仍得到 409 `GW-E-605`，不会因修订号重置为 1 而覆盖新配置。
- **性能与质量**：新增 `test/config-editor.test.ts` 7 条、`test/performance.test.ts`（500 工具 rebuild avg 11.79 ms / p95 17.4 ms、去重 step avg 3.52 ms / p95 4.31 ms，阈值 rebuild p95 < 250 ms、step p95 < 100 ms）、`bridge.test.ts` +1、`core.test.ts` +1、`conventions.test.ts` +1；共 **13 文件 159 条**，行覆盖 90.48% / 分支 83.45%。
- **包面与发布**：新增 `LICENSE`（MIT）、`NOTICE`、`README.en.md`、`.gitattributes`、`.editorconfig`、`scripts/selfcheck.mjs`（22 项自检）与 `.github/workflows/{ci,release,publish}.yml`（actions 固定 SHA、Node 24 + pnpm 11.20、最小权限/concurrency/timeout、publish 开关与 OIDC 可信发布）；`gate` 为 `check → compat:check → selfcheck → typecheck → test:coverage → build → pack:check → docs:check → release:check`。
- **验证**：先沙箱后真机——沙箱 E2E **26/26**（新增持久化/热重载/修订连续/patch 落盘 `debounceMs: 321`/二次热重载保持/重启保持），真机 `verify:real` **23/23**（新增 `persistence.supported=true` 与 `persisted=true` 断言），无头 Chrome 真实宿主 UI 探针 **27/27**（版本 `1.16.0`）；`lib/index.js` 234.3 KB（239,960 B）、`client.js` 234.9 KB（240,510 B ≤ 320 KB）；25 篇文档同步 v1.16。

## v1.15 面板滚动、分页与连通迭代摘要

v1.15（`feature/DSH-25-panel-scroll-pagination`）针对发布后反馈的三项面板问题完成闭环（`API_VERSION` 升至 `1.15.0`，无协议字段增删、无新增 HTTP 路由，宿主版本上界保持开放）：

- **信息不再被裁切**：真实宿主 `.mP3x-q_centerCol`/`.mP3x-q_frame` 固定 1000px 高且 `overflow:hidden`，`.tg-root` 新增 `flex:1 1 auto; height:100%; max-height:100%; min-height:0; overflow-y:auto; overscroll-behavior:contain; scrollbar-gutter:stable`，在 1440×1000 真实宿主中实测配置页（`scrollHeight=2003`）滚轮 `scrollTop=420`、工具池注入长内容后 `scrollTop=380`；各标签宽度恒为 1160px。
- **信息完整展示**：审计时间改为完整日期时间；长详情单元格 `.tg-cell-wrap` 换行并保留完整 `title`（320 字符压力样例无溢出）；徽标与键值长文本允许换行不再硬截断；表格 `min-width:720px` 在 `.tg-table-wrap` 内横向滚动（`role="region"` + `tabIndex=0` + 焦点环），480px 下不再逐字换行或撑破页面。
- **统一分页**：新增 `src/client/pagination.ts` 纯函数与 `Pagination` 组件（默认 20、20/50/100、5 页窗口、首页/上一页/下一页/末页、摘要、`aria-current="page"`）；工具池移除“加载更多”改为全量 ≤500 行过滤后分页，审计上限提至 500 并分页；搜索/筛选/改页大小自动回第 1 页，数据缩容页码自动收敛。
- **功能连通度**：总览五张卡片快捷入口（配置/工具池/工作空间/会话/审计）；工具池标题与行内直达审计并预筛选工具、无会话一键绑定默认会话、直达工作空间策略；审计页可清空筛选/前往工具池；当前会话与工作空间页可互跳；排序统一 UTF-16 码元比较并静态禁止 `localeCompare`。
- **质量**：11 文件 148 条单测全过（`pagination.test.ts` 7 条 + `conventions.test.ts` 5 条静态契约）、65 文件 lint 0 error/0 warning、`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.15.0`）、无头 Chrome 真实宿主 UI 探针 27/27（滚动/分页/连通/720·480/暗色）；docs 25 篇同步 v1.15。

## v1.14 审计迭代摘要

v1.14（`feature/DSH-24-audit-v114`）对照 `dsh-plugin-dev-kb`、`dsh-plugin-git-dev-kb` 与真实 DSH 0.3.0-rc.4 随包官方文档/类型，完成宿主 API、展示元数据与面板主题契约对齐（`API_VERSION` 升至 `1.14.0`，无协议字段删除）：

- **官方展示元数据**：新增 `locale/en.json`、`locale/zh.json`（`meta.title/description`）与自包含 36×36 透明底 `icon.svg`；`exports` 增加 `./locale/*.json`、`./icon`，`files` 纳入发布包，`pack:check`/`compat:check`/`release:check` 静态校验 SVG 安全约束、locale 文本与发布闭包。
- **样式交付与主题修复**：面板样式改由 `client.js` 的 `meta.stylesheets` 交给宿主统一安装/卸载（随热更新替换），不再手工写 `<style>` DOM；修复旧版 `--dsw-text-*`/`--dsw-surface-*` 等不存在变量导致的暗色主题与回退色问题，统一迁移到 `--dsw-alias-*`、`--dsw-radius-*`、`--dsw-elevation-*` 语义 token。
- **宿主 API 契约**：`tools/pre-execute` 与 `tools.guard` 拒绝统一返回 `{ reason, info: { name, code } }`（补齐宿主 0.3 `ToolErrorInfo.name` 必填字段）；`tools/change` 与 `agent/disposed` 回调增加同步防抛包装，避免监听器异常触发宿主回滚贡献；移除未使用的死字段 `hostVersion`。
- **交互与质量**：App 订阅语言变化即时重渲染全部 slot 文案；10 文件 140 条单测全过（新增 2 条：主题/样式/meta 静态契约与 locale 订阅）、`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.14.0`）；docs 25 篇同步 v1.14。

## v1.13 审计迭代摘要

v1.13（`feature/DSH-23-audit-v113`）在保持 `engines.dsh` 无上界与协议向后兼容的前提下，完成以下闭环巩固（`API_VERSION` 升至 `1.13.0`，无字段增删）：

- **工作空间生效时机**：`frozenView` + `mergeDeferredWorkspaceView` 补齐 next-session 语义——解除 denied、扩大 scope、新增 pinned 对旧会话延迟到新会话；收紧（新增 denied、scope 缩小、删除档案/恢复 inherit）下一步即时对账，PTC/预算/兜底/解释共用同一有效视图。
- **权限空窗修复**：配置热更新与 `PUT/DELETE /workspaces/:idx`、建议操作不再清空会话有效视图、解冻快照或清空 `workspaceOverBudget`；`workspaceOverBudget` 每步按有效视图重算，回到预算内自动清除。
- **工具池与工具注销**：宿主无 `tools/change` 或事件尚未到达时每步 50 ms 节流轮询池快照（观测到事件后关闭）；池版本变化时清理已注销工具的用户 `denied`（保留 `maxPoolTools` 溢出工具）。
- **宿主事件接入**：`src/index.ts` 订阅 `session/event`（safe 包装）并消费 `workspace-root/change` 提示位；每步仍直读 `workingDirectory.get/host` 或 `session.header.cwd` 兜底，不维护 `wsCache`。
- **质量**：10 文件 138 条单测全过（新增 7 条，含 `test/property.test.ts` fast-check 属性测试）、`vp check` 0 error / 0 warning、`typecheck` 双 tsconfig、`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.13.0`）；docs 25 篇同步 v1.13。

## 单包结构（v1.16）

| 路径                                                                                                   | 说明                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                                                                                         | 单包 Cordis 入口：仅导出 Loader 四件套 `name`/`inject`/`Config`/`apply`；统一装配网关内核、HTTP 桥与官方可选配置持久化，单次 `ctx.effect` 清理          |
| `src/config.ts`                                                                                        | Schemastery 根配置（`enabled`/`mode`/`workspace`/嵌套 `bridge` 等）与严格校验                                                                           |
| `src/contracts.ts`                                                                                     | 公共契约类型（经 `exports["./types"]` → `dsh-plugin-anicgate/types` 导出，含 `ConfigPersistence*`）                                                     |
| `src/policy/` `pool/` `session/` `workspace/` `cache/` `host/` `explain/` `gateway/` `metrics/` `api/` | 网关内核（与 React/DOM 解耦；`host/config-editor.ts` 为 v1.16 官方 configEditor 持久化适配器）                                                          |
| `src/bridge/`                                                                                          | 同包宿主侧 HTTP 桥（`/api/tool-gateway/*`：10 条注册 / 16 条逻辑路由，`/config` 回报 `persistence`）                                                    |
| `src/shared/limits.ts`                                                                                 | 配置范围与实体上限单一事实来源（服务端校验与客户端表单共用，零依赖）                                                                                    |
| `src/client/`                                                                                          | React 19 操作面板（纯 `.ts` + `h()`，`pagination.ts` 分页纯函数，`meta.stylesheets` 自包含样式，构建为根 `client.js`）                                  |
| `locale/` `icon.svg`                                                                                   | 官方展示元数据：中英文标题/描述（不激活即可展示）与 36×36 透明底单主题图标（`exports["./icon"]`）                                                       |
| `lib/`                                                                                                 | 构建产物：`index.js`（234.3 KB / 239,960 B） / `index.d.ts` / `contracts.js`（136 B） / `contracts.d.ts`                                                |
| `client.js`                                                                                            | 浏览器面板产物：自包含 IIFE（`__DSH_PLUGIN_ANICGATE__`，234.9 KB / 240,510 B，含 `meta.stylesheets`）                                                   |
| `test/`                                                                                                | 13 文件 159 条单测（网关内核 + 面板桥 + 单包入口 / HMR / slot / v1.10～v1.16 可靠性、配置持久化与 500 工具性能基准 / 分页纯函数 / fast-check 属性测试） |
| `scripts/`                                                                                             | 构建、发布面、兼容性、自检（`selfcheck.mjs`）、文档、发布闭包、沙箱与真机验证脚本                                                                       |
| `.github/workflows/`                                                                                   | CI / Release / Publish 工作流（SHA 固定 actions、Node 24 + pnpm 11.20、最小权限、OIDC 可信发布）                                                        |
| `README.en.md` `LICENSE` `NOTICE`                                                                      | 英文说明、MIT 许可证与版权声明                                                                                                                          |

导出面（仅官方标准键）：

`jsonc
{
  ".": { "types": "./lib/index.d.ts", "default": "./lib/index.js" },
  "./types": { "types": "./lib/contracts.d.ts", "default": "./lib/contracts.js" },
  "./client": { "default": "./client.js" },
  "./locale/*.json": "./locale/*.json",
  "./icon": "./icon.svg",
  "./package.json": "./package.json",
}
`

## 安装（DSH 桌面端）

尚未发布到 npm 时，可从 GitHub 分支安装：

``bash

# 单包（v1.16 分支；合入 main 后可省略 #branch）

dsh plugin --profile desktop add github:xuanyuanchumo/dsh-plugin-anicgate#feature/DSH-26-config-persistence-and-release-maturity

# 本地开发（link 安装，参数为仓库根路径）

dsh plugin --profile desktop add link:<仓库根路径>
``

> 安装后重启 DSH 桌面端即可在侧栏看到「工具网关」入口。单包同时声明 `dsh.bundle.patch` 与 `dsh.client`，一条命令完成 profile layer 安装；数据目录为 `<DSH_HOME 或 ~/.dsh>/tool-gateway`。

## 配置

根 `cordis.patch.yml` 为单层单条，桥配置嵌套在 `config.bridge`：

``yaml

- insert:
  - id: dsh-plugin-anicgate
    name: dsh-plugin-anicgate
    config:
    enabled: true
    mode: scope-restrict
    unmanagedPolicy: progressive
    discoveryToolEnabled: true
    autoBaseEnabled: true
    bridge:
    enabled: true
    maxBodyBytes: 262144
    timeoutMs: 60000
    ``

- profile 或后层 patch 对同一 `id` 的 `config` 是**整块替换**（非深合并）；运行时修改建议走面板 `PUT /config`（带 `If-Match` 乐观锁）。v1.16 起保存成功后经宿主官方可选 `ctx.configEditor.edit()` 持久化到 profile patch 并触发热重载，重启后仍生效；旧宿主无该能力时回退仅运行时热更新，面板会显示“仅本次运行生效”提示。
- `bridge` 支持 7 个字段：`enabled`、`maxBodyBytes`、`timeoutMs`、`writeRatePerSec`、`writeRateBurst`、`readRatePerSec`、`readRateBurst`；缺省按默认值补齐，非法值拒绝保存。
- v1.20 策略字段：`unmanagedPolicy` 默认 `progressive`（可选 `pass-through`/`deny`）；`discoveryToolEnabled` 默认 `true`，仅 `progressive` 下注册 `gateway_tools`；`autoBaseEnabled` 默认 `true`。已保存的显式 `unmanagedPolicy: pass-through` 保持原值，可在面板配置页切换。
- 关闭面板：设置 `bridge.enabled: false`（只丢 UI，网关策略照常执行）。

## 开发与验证

`bash
pnpm install
pnpm run gate            # check → compat:check → selfcheck → typecheck → test:coverage → build → pack:check → docs:check → release:check
pnpm run e2e:sandbox     # 真实 DSH 宿主 + 临时 DSH_HOME 沙箱 E2E（35 项，含 progressive 默认/配置持久化/热重载）
pnpm run verify:real     # 真机集成验证（34 项；不触碰真实 ~/.dsh 工作空间数据）
`

技术栈：TypeScript 7 + Vite+（`vp` 1.9，内置 Vite 8.4 / Vitest 5.1.2 / Oxlint / Oxfmt）+ React 19（宿主注入，不打包）+ 单包工程（无 workspace）。需要 Node ≥ 24.11.0、pnpm 11.x。

## 文档

- [English README](./README.en.md)
- [文档总览（两套规范导航与术语表）](./docs/README.md)
- [网关端规范（需求、架构、策略、契约、数学模型、测试、安全、发布等 17 篇）](./docs/网关端规范/00-文档索引.md)
- [插件端规范（工具声明契约、可用性自检、定义精简、标签提示、合规清单 7 篇）](./docs/插件端规范/00-文档索引.md)
- [变更记录](./CHANGELOG.md)

## 兼容性

- `engines.dsh: ">=0.2.3-alpha.2"`，仅设下限、不限制宿主上界；未知未来宿主按能力探测与会话级降级运行。
- 与宿主共享的依赖全部声明为可选 peer 并同步到 `devDependencies`：`@deepseek-ai/cordis`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery` 使用稳定下界 + 已验证预发布线；`react` 固定 `^19.3.1`（DSH 0.2.3-alpha.2 起宿主统一提供 React 19）。
- 社区清单 `dsh-plugin.json` 为 0.15 格式（`manifestVersion`、`facets.host` + `facets.client`、4 项最小权限、`x-host-compat.policy = "open-ended"`）。
- 官方展示元数据（`./locale/*.json`、`./icon`）与客户端 `meta.stylesheets` 均属于 0.2.x 可选增量，最低声明 0.2.3-alpha.2 已支持（meta 样式自 0.2.2-rc.2 起）；不读取宿主私有包，不依赖宿主具体版本上界。

## License

MIT © [xuanyuanchumo](https://github.com/xuanyuanchumo)
