# DSH 工具网关（dsh-plugin-anicgate）文档集

> 状态：v1.44 基线　|　读者：插件开发者、网关开发者、评审者　|　校验：`node docs/check-docs.mjs`
>
> 仓库：<https://github.com/xuanyuanchumo/dsh-plugin-anicgate>　|　作者：[@xuanyuanchumo](https://github.com/xuanyuanchumo)　|　许可：MIT

本目录包含两套配套文档：

- **[插件端规范](./插件端规范/00-文档索引.md)**：面向所有注册工具的提供方插件（业务插件、MCP 桥插件、技能插件）。定义插件如何声明工具（含可选 `keywords`）、如何自检可用性、如何控制工具定义体积、如何提供标签与提示。
- **[网关端规范](./网关端规范/00-文档索引.md)**：面向 `dsh-plugin-anicgate` 的设计者、开发者和评审者。定义需求、架构、核心策略、数学模型、数据结构与算法、契约、测试验收、面板交互、安全威胁模型、发布运维与兼容策略。

两套文档共同描述同一套方案：**渐进披露 + 动态筛选 + 缓存优先**。宿主基线为 `dsh-tools` / `dsh-agent` / `dsh-llm` **0.3.0-rc.2 类型核查**，并以真实 DSH 0.3.0-rc.4 随包官方文档补齐 0.3 契约（同时保留 0.2.3-alpha.2 最低声明兼容，宿主版本上界保持开放），并在 **真实 DSH 0.3.0-rc.4 桌面宿主**完成 v1.4/v1.7～v1.20 安装/加载/路由/真机集成验证（v1.17 起工具池经官方 `agentPresets.acquireScope` 与活跃 Agent 作用域合并采集并推断插件归属，工作空间只读同步 `workspaceRegistry.list()`，审计提供 `/audit/query` 与 `/audit/export`；v1.19 移除静态插件归属表并新增只读宿主插件目录 `/pool/plugins`，工具池组头展示宿主提供的标题/包名/版本/图标/来源徽标并支持插件筛选；v1.20 将默认未纳管策略升级为 progressive 并新增 gateway_tools 按需发现/激活与 token 节省观测；真实宿主隔离 UI 探针 13/13、沙箱 35/35、真机 34/34，见 [08 §2.9/§6](./网关端规范/08-宿主能力基线与实证.md)）。

## 1. 一页看懂方案

核心分工一句话：

> 插件回答“我有什么、我现在能不能用”；网关回答“本轮要不要发给模型”。

```text
┌────────────────── 提供方插件 ──────────────────┐
│  ctx.tools.register(tool)   ← 宿主原生注册      │
│  gateway.declare(manifest)  ← 声明标签/提示/关键词│
│  gateway.reportAvailability(...) ← 自检可用性   │
└───────────────────────┬────────────────────────┘
                        │ 声明 + 可用性（revision 高水位，按 pluginId）
                        ▼
┌────────────────── dsh-plugin-anicgate ───────────┐
│  全局池 globalPool（注册序 + defDigest）         │
│  工作空间 workspace（目录→规范键；pinned/denied/scope）│
│  基础常驻集 baseSet + 工作空间 seed ── 初始化会话 │
│  动态筛选 → 增量候选 candidateSet（有界）        │
│  渐进解锁 → 会话可见集 activeSet（默认只增）    │
│  指纹 fingerprint → 缓存优先                    │
│  宿主适配层 HostAdapter → restrict/pre-execute/guard（双层拒绝）│
│  指标 + 审计 + explain + 熔断 + 半开自愈         │
└───────────────────────┬────────────────────────┘
                        │ 可见工具集合
                        ▼
                   DSH 宿主 / 模型
```

## 2. 目录结构（共 49 篇：本文件 + 插件端 7 篇 + 网关端 41 篇）

```text
docs/
├─ README.md                          ← 本文件（总览、术语、维护约定）
├─ doc-manifest.json                  ← 文档清单（id/path/title/series/version/status/owner/updated/dependsOn）
├─ check-docs.mjs                     ← 零依赖校验：清单完整、无孤立、版本行一致、链接有效、无禁用词
├─ 插件端规范/
│  ├─ 00-文档索引.md
│  ├─ 01-定位与职责边界.md
│  ├─ 02-工具声明契约.md              ← 含 keywords? 字段与校验上限
│  ├─ 03-可用性自检协议.md            ← 含按 pluginId 的 revision 高水位说明
│  ├─ 04-工具定义精简规范.md          ← 含 guidance 成本计入
│  ├─ 05-标签与提示规范.md
│  └─ 06-合规检查清单与示例.md
└─ 网关端规范/
   ├─ 00-文档索引.md
   ├─ 01-需求规格说明.md
   ├─ 02-总体架构设计.md
   ├─ 03-核心策略规范.md
   ├─ 04-契约与接口设计.md
   ├─ 05-开发任务与里程碑.md
   ├─ 06-测试验收与质量规范.md
   ├─ 07-风险兼容与演进.md
   ├─ 08-宿主能力基线与实证.md
   ├─ 09-技术栈与工程规范.md
   ├─ 10-破坏性变更与兼容策略.md
   ├─ 11-数学模型与算法分析.md
   ├─ 12-数据结构与算法实现规范.md
   ├─ 13-需求追溯矩阵.md
   ├─ 14-面板交互与体验规范.md
   ├─ 15-安全威胁模型与隐私规范.md
   ├─ 16-发布与生命周期运维规范.md
   ├─ 17-安装对比评估报告.md
   ├─ 18-预设感知工作集与动态预算.md
   ├─ 19-预设作用域闭环与PTC直通.md
   ├─ 20-去硬预算与无死锁策略研究.md
   ├─ 21-动态容量与持久化缓存研究.md
   ├─ 22-性能安全与优雅退出加固研究.md
   ├─ 23-统一日志与错误观测体系研究.md
   ├─ 24-持久化热启停与诊断面板闭环研究.md
   ├─ 25-预设官方工具集最小常驻集研究.md
   ├─ 26-网关核心模块化与文件行数治理研究.md
   ├─ 27-大文件持续拆分与数据校验域抽离研究.md
   ├─ 28-常见标准行数治理与领域再拆分研究.md
   ├─ 29-第三批常见标准行数治理与跨层再拆分研究.md
   ├─ 30-第四批面板页面职责拆分与展示域抽离研究.md
   ├─ 31-第五批工具池页面职责拆分与纯模型展示域抽离研究.md
   ├─ 32-第六批核心工作空间工具池入口大文件分层拆分研究.md
   ├─ 33-第七批测试脚本大文件治理与脚本宿主夹具复用研究.md
   ├─ 34-会话身份宿主工作空间v3同步与最小工具集求解研究.md
   ├─ 35-会话级最小工具集自定义配置与持久化闭环研究.md
   ├─ 36-会话栏入口当前会话独立抽屉与会话面板分区研究.md
   ├─ 37-首次NOT_ACTIVE后即时放行与动态配额扩展研究.md
   ├─ 38-多会话并发安全与宿主重入隔离研究.md
   ├─ 39-会话最小工具集与动态放行闭环及编辑隔离研究.md
   └─ 40-全链路闭环对账与前端工作流体验优化研究.md
```

> **v1.3 起工作空间最小工具集**（25 篇总数不变）：单包 `src/workspace/`（键规范化、视图合成、自动拉取、持久化）、面板 `src/client/pages/Workspaces.ts` 等页面、6 条 `/api/tool-gateway/workspaces*` 逻辑路由（总计 16 条，注册为 9 exact + 1 prefix）；运行时数据在 `<DSH_HOME 或 ~/.dsh>/tool-gateway/`（非发布物，见 16 §2.3）。入口文档：[网关端 01 §需求（US-11 / GW-FR-023～028）](./网关端规范/01-需求规格说明.md)、[03 §2.3](./网关端规范/03-核心策略规范.md)、[11 §7](./网关端规范/11-数学模型与算法分析.md)、[12 §2.5/§3.4/A11～A17](./网关端规范/12-数据结构与算法实现规范.md)。
>
> **v1.4～v1.6 落地摘要**：完成策略内核、工作空间层、面板 HTTP 桥与 React 面板，修复工作空间禁止/幂等/降级半开探测/用量隔离/读写分离限流等问题；对齐官方/社区知识库：函数入口只导出 Loader 四件套、标准 `./types` 导出、预发布感知 peer 双声明、React 19 单一口径、slot 稳定组件与 HMR 清理测试。详见 [04](./网关端规范/04-契约与接口设计.md)、[08 §2.9](./网关端规范/08-宿主能力基线与实证.md)、[09](./网关端规范/09-技术栈与工程规范.md)、[14 §8.1](./网关端规范/14-面板交互与体验规范.md)、[16](./网关端规范/16-发布与生命周期运维规范.md)。
>
> **v1.7 单包重构**（`feature/DSH-17-single-package`）：将原 `packages/gateway` + `packages/client` 双包合并为单包 **`dsh-plugin-anicgate@1.7.0`**（根 `package.json`、根 `dsh-plugin.json` 0.15、根 `cordis.patch.yml` 单层单条）；根 `src/index.ts` 只导出 Loader 四件套，同一 `ctx.effect` 统一装配网关内核与内嵌 HTTP 桥（`src/bridge/`），`Config` 新增嵌套 `bridge` 子树；浏览器侧静默迁移至 `src/client/`，`client.js`（180.0 KB）全局名 `__DSH_PLUGIN_ANICGATE__`、ModuleLoader id `dsh-plugin-anicgate`；`lib/index.js` 与 `lib/contracts.js` 由同一根构建产出；测试与门禁当时基线见 06 §4.1（后续版本已连续迭代至 102 条）。HTTP 路由前缀、`toolGateway` 服务、`dsh-plugin-anicgate/types`、`gateway_status`、locale namespace `dsh.tool-gateway` 与 `<DSH_HOME>/tool-gateway` 数据目录保持不变。
>
> **v1.8 审计加固**（`feature/DSH-18-audit-hardening`）：`dsh-plugin-anicgate@1.8.0`（API_VERSION `1.8.0`，宿主 `dsh-tools` 上界保持开放）。修复 P0/P1 缺口：工作空间切换重置旧空间解锁集（P-08）、反馈队列暂态阻断项保留至下一步（U-02）、`unmanagedPolicy` 热切 `deny` 对账与 `UNMANAGED` 兜底码（U-01）、`resolveBase` 显式优先 + hint 过滤 `destructive`/`manual`/未纳管并按 `pluginId→name` 排序 + P_av 兜底（A3）、`guidance`/`deferLoading` 观测与摘要/估算纳入、池溢出工具在 pass-through 下可见性一致、`gateway_status` 感知当前会话、`gateway_disposed` 审计、`WorkspaceManager.init` 并发去重、`UsageTracker.flush` 失败重试、桥热禁用即时 503、同源 Host 大小写/默认端口归一化、错误信封可选 `errors`、新增 `POST /workspaces/:idx/preview`（16 条逻辑路由）、配置范围单一来源 `src/shared/limits.ts` 且 denied 有效上限 `min(config, 256)`。测试 8 文件 88/88（v1.8 当时基线）。
>
> **v1.9 可靠性与 UX 深化**（`feature/DSH-19-reliability-ux`）：`dsh-plugin-anicgate@1.9.0`（API_VERSION `1.9.0`，宿主上界保持开放）。工作空间：`idleDemoteDays` 闲置自动降级落地（仅 `source='auto'` 满期零调用，manual/adopted 免疫，审计 `auto_pull_demoted` + 指标 `auto_pull_demoted_total`）、用量窗口/7 日限频修正、`mutationChain` 串行化并发写、存储 1 MiB/128 档案硬上限与 `stat` 守卫/严格校验/`0700/0600` 权限、scope 正则与 `isTightening` 修正；核心：`dispatch-proxy` 有效模式回退 `scope-restrict`（`effectiveMode` 报告，稳态不重施）、降级多步指纹稳定与半开恢复、`SUSPENDED` 先于 `UNMANAGED`、`workspace.storeDir` 热改告警审计、`statusToolEnabled` 热切换、池增量登记序与 `overflowNames`；桥与面板：协议感知同源有效端口 + IPv6/坏端口校验、`warnings` 透传、配置草稿保护/远端变更横幅、工作空间服务端预览 150 ms 去抖、焦点陷阱、`aria-live` 状态播报、响应式 720/480 断点、i18n 5 新键。测试 8 文件 102/102；`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.9.0`）；产物与测试统计见网关端 06/08/09/14。
>
> **v1.10 审计加固**（`feature/DSH-20-reliability-ux`）：`dsh-plugin-anicgate@1.10.0`（API_VERSION `1.10.0`，`engines.dsh` 无上界、`open-ended` 兼容策略保持）。完成 7 组闭环：`GatewayCore.ready()` 预热 + 桥分发前等待 `service.ready?.()`（失败吞错）与异步幂等 `dispose()` 等待在途任务静默/用量落盘；自动拉取建议先刷新已有计数、剔除前提失效项再填充至 32 上限，单次 `commitProfiles` 原子提交（失败不改内存/不虚报，新增 `auto_pull_suggestions_refreshed/pruned` 审计与 `workspace_init_failed`、`pre_step_error_total`、`agent_created_error_total`、`usage_flush_failed_total` 指标）；隐藏调用 `NOT_ACTIVE` 兜底与反馈队列条件收紧（manual deny 移出）、`undeny` 对工作空间硬禁止返回 `GW-E-307`/非禁用幂等无审计、`PoolEntry.deniedBy`；`WorkspaceDetail.saved` 回显原始配置、面板本地预览对齐 `composeWorkspaceView`+`resolveBase`、scope 上限统一 64/128/64 并展示未匹配项、虚拟列表 `followFocus`、保存/建议同步 ref 锁、数字输入原始草稿+归一化与配置/总览重试、池 Explain 可取消与 workspace denied 操作收敛、样式引用计数/`:focus-visible`/小屏适配；存储与用量 `lstat` 拒绝符号链接、池快照克隆冻结/未纳管标签清空同步/高水位回收、`storeDir` 首次解析冻结、`workingDirectory.host(session).cwd` 远程项目发现；新增 `test/conventions.test.ts` 静态规范扫描。测试 9 文件 116/116；`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.10.0`）；产物与测试统计见网关端 06/08/09/14。
>
> **v1.11 审计迭代**（`feature/DSH-21-audit-v111`）：`dsh-plugin-anicgate@1.11.0`（API_VERSION `1.11.0`，`engines.dsh` 无上界、`open-ended` 兼容策略保持，仅非破坏性契约增量）。池：满容量整批替换先剔除陈旧记录再核算容量（修复新工具全部误判溢出）、`maxPoolTools` 与 `toolKeywords` 同改时既有记录重算关键词、工具归属切换新插件时旧可用性上报清零。工作空间：会话目录切换/失效先释放旧观察项（修复 `sessionCount` 泄漏与索引陈旧）、PTC 放宽下 `overBudget` 按有效预算判定且状态接口直接投影、无关配置热更新保留 `workspaceOverBudget`、档案删除清空旧快照/预算并同步 revision、选择远程 host 但缺 `cwd` 时不回退本地路径、`WorkspaceDetailTool.unlockPolicy` 与本地预览精确过滤 manual hint、自动拉取排除显式 `baseTools`。可靠性：初始化失败清缓存可重试、建议生命周期提交失败跳过本轮晋升、存储锁写失败清理与 `lstat`、`isValidProfile`/用量文件严格校验、用量临时文件清理、未来日期排除。面板：GET 304 在途缓存被清空时无条件重取，GET 缓存条目上限 64。测试 9 文件 124/124；`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.11.0`）；产物与测试统计见网关端 06/08/09/14。
>
> **v1.13 审计迭代**（`feature/DSH-23-audit-v113`）：`dsh-plugin-anicgate@1.13.0`（API_VERSION `1.13.0`，`engines.dsh` 无上界、`open-ended` 保持，无字段增删的向后兼容修复）。工作空间：`frozenView` + `mergeDeferredWorkspaceView` 补齐 next-session 放宽延迟（解除 denied/扩大 scope/新增 pinned 延迟到新会话）与收紧即时；配置热更新与 `PUT/DELETE`、建议操作保留有效视图/冻结快照，消除下一步前权限空窗；每步按有效视图重算 `workspaceOverBudget`。工具池：无 `tools/change` 或事件尚未到达时 50 ms 节流轮询兜底，观测后关闭；池版本变化清理已注销工具的用户 `denied`（保留溢出）。事件：`session/event` 订阅 `workspace-root/change`（safe 包装，提示位 + 指标），每步仍直读目录事实。质量：10 文件 138/138（含 `test/property.test.ts` fast-check 属性测试 3 条）；`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.13.0`）；产物与统计见网关端 06/08/09/14。
>
> **v1.14 审计迭代**（`feature/DSH-24-audit-v114`）：`dsh-plugin-anicgate@1.14.0`（API_VERSION `1.14.0`，`engines.dsh` 无上界、`open-ended` 保持，无协议字段删除）。官方展示元数据：`locale/en.json`、`locale/zh.json` 与 36×36 透明底 `icon.svg`，`exports["./locale/*.json"]`、`exports["./icon"]` 纳入发布面与静态安全校验。客户端：样式改由 `ModuleLoader meta.stylesheets` 安装/卸载（移除手工 `<style>` DOM），全部迁移至宿主官方语义 token（修复旧变量不存在导致的暗色主题失效），0.5px 中性描边、`corner-shape: round` 胶囊、hover 媒体守卫、减动效与移动端触控尺寸；App 订阅语言变化即时重渲染。宿主 API：`tools/pre-execute`/`tools.guard` 拒绝统一 `{ reason, info: { name: 'GatewayHiddenToolError', code } }`（补齐 `ToolErrorInfo.name`）；`tools/change`、`agent/disposed` 回调增加同步防抛；移除死字段 `hostVersion`。质量：10 文件 140/140（新增主题/meta 静态契约与 locale 订阅测试），`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.14.0`）。
>
> **v1.15 面板迭代**（`feature/DSH-25-panel-scroll-pagination`）：`dsh-plugin-anicgate@1.15.0`（API_VERSION `1.15.0`，`engines.dsh` 无上界、`open-ended` 保持，无新增 HTTP 路由/协议字段）。滚动与信息完整：`.tg-root` 成为独立纵向滚动容器（真实宿主 `.mP3x-q_centerCol`/`.mP3x-q_frame` 固定高度 + `overflow:hidden` 下配置页 2003px 可滚轮滚动至底部，`scrollTop=420`）；表格 720px 最小宽度在 `.tg-table-wrap` 内横向滚动且可聚焦，长详情换行并保留 `title` 全文，审计时间显示完整日期时间。分页：新增 `src/client/pagination.ts` 纯函数与 `Pagination` 组件（默认 20、20/50/100、窗口页码、首末页、摘要、`aria-current`、空态不渲染），工具池移除“加载更多”改为全量过滤后分页、审计上限 500 并分页，搜索/筛选/改页大小自动回第 1 页、页码越界收敛。连通度：总览五卡片快捷入口、工具池↔审计按工具预筛选/清空、工作空间↔会话互跳、无会话一键绑定默认会话；排序统一 UTF-16 并静态禁止 `localeCompare`。质量：11 文件 148/148（`pagination.test.ts` 7 条、`conventions.test.ts` 5 条）、65 文件 lint 全绿、`gate` 全过、沙箱 20/20、真机 22/22（`version/apiVersion=1.15.0`）、真实宿主 UI 探针 27/27；`client.js` 233.0 KB（238,561 B）。

> **v1.16 配置持久化与发布成熟度**（`feature/DSH-26-config-persistence-and-release-maturity`）：`dsh-plugin-anicgate@1.16.0`（API_VERSION `1.16.0`，`engines.dsh` 无上界、`open-ended` 保持，仅新增可选字段）。配置持久化：新增 `src/host/config-editor.ts` 经官方可选 `ctx.configEditor.edit()` 将完整规范化配置持久化到 profile patch 并触发热重载（own fiber entry 优先、按 `options.name/id` 唯一匹配、多实例歧义返回不可用、串行队列 + 克隆隔离、错误隔离不回显路径）；`GET/PUT /config` 增 `persistence:{supported,persisted,reason?}`，持久化成功时过滤 `WORKSPACE_STORE_DIR_RESTART_REQUIRED`；旧宿主回退运行时热更新并在配置页显示 `tg-banner--info` 提示；模块级 `configRevisionSeed` + `GatewayCoreOptions.initialConfigRevision` 跨热重载延续修订号，旧窗口 `If-Match` 仍 409；配置页持久化 toast 与热重载后重新拉取 revision/config。发布成熟度：`LICENSE`/`NOTICE`/`README.en.md`/`.gitattributes`/`.editorconfig`/`scripts/selfcheck.mjs`（22 项）/`.github/workflows/{ci,release,publish}.yml`（SHA 固定 actions、Node 24 + pnpm 11.20、最小权限/concurrency/timeout、publish 开关与 OIDC 可信发布）；500 工具性能基准（rebuild avg 11.79 ms/p95 17.4 ms、去重 step avg 3.52 ms/p95 4.31 ms）。质量：13 文件 159 条单测（行覆盖 90.48%）、69 文件 lint 全绿、`gate` 全过、先沙箱后真机 26/26 + 23/23、UI 探针 27/27（`version/apiVersion=1.16.0`）、`client.js` 234.9 KB（240,510 B）、发布闭包新增 3 文件共 43 个文件并重算 `SHA256SUMS`；25 篇文档同步 v1.16。

> **v1.17 工具池分组与宿主工作区同步**（`feature/DSH-27-v117-pool-audit-workspaces`）：`dsh-plugin-anicgate@1.17.0`（API_VERSION `1.17.0`，宿主上界开放）。工具池与审计页默认 20 条分页、独立横向滚动容器；工具池按 `pluginId` 分组折叠（组内 460px 滚动、未归属组最后）；工作空间只读同步宿主 `workspaceRegistry`；审计新增服务端 `/audit/query` 分页统计/分面与 `/audit/export` 有界 CSV 导出；顶栏 GitHub 信息卡片与 14 个测试文件 178 条单测。

> **v1.18 界面稳定与运行时归属**（`feature/DSH-28-v118-flicker-owner-ui`）：`dsh-plugin-anicgate@1.18.0`（API_VERSION `1.18.0`，宿主上界开放）。状态轮询静默化（签名不变不覆盖状态、不切刷新 busy）、页面 15s 低频同步与响应签名去重、工作空间详情静默刷新；GitHub 卡片补项目名/作者/动态版本/外链箭头/响应式；`src/host/plugin-owners.ts` 五级只读运行时归属（loader/registry/fiber/effect，uid 去重），真实宿主 84 工具 0 未归属；15 文件 188 条单测、UI 探针 12/12。

> **v1.19 动态宿主插件目录与工具池插件化**（`feature/DSH-29-v119-dynamic-plugin-pool`）：`dsh-plugin-anicgate@1.19.0`（API_VERSION `1.19.0`，`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界，新增能力全部为可选只读增量）。新增 `src/host/plugin-catalog.ts`：从宿主 `pluginInventory.list()` / `pluginManager.listBundles({})` / `loader.entries()` 动态构建目录，合并不内置的本地化标题/描述/图标/版本/启停/阶段/来源/已安装/预设信息，携带超时、记录/文本/图标上限与图标白名单、fail-soft 与无本地路径泄漏；`src/index.ts` 每次采集动态解析服务并用 `ctx.inject(['pluginInventory'|'pluginManager'])` 处理服务晚于网关就绪、始终监听 `plugin-manager/changed`，目录与工具定义均以内容签名去重防闪烁。`src/host/plugin-owners.ts` 彻底移除静态插件归属表，按 effect 标签、源码定义字面量、注册式 helper、反引号引用、描述片段、包名前缀/工具名评分与唯一注册槽位推导，多候选冲突保持未归属；`src/host/tool-scopes.ts` 仅保留显式 `pluginId`。核心新增 `poolPlugins(agentId?)`，桥新增 `GET /api/tool-gateway/pool/plugins`（19 条逻辑路由 / 14 条注册，含 `dsh-plugin.json` 声明），返回目录计数、未归属数与工具数/可用数/纳管数；面板工具池显示目录汇总与来源文本、组头图标/标题/包名/版本/来源徽标/状态/描述与插件筛选，搜索覆盖标题与包名，长内容 460px 滚动与分页保持；480px 无横向溢出、空状态徽标隐藏、数量胶囊不换行。验证：16 文件 205 条单测、`gate` 全绿、先沙箱 `e2e:sandbox` 33/33 后真机 `verify:real` 31/31（含 `/pool/plugins` 动态解析已安装网关插件元数据 total=244/installed=1/self=1.19.0）、真实宿主隔离 UI 探针 9/9（252 目录/242 活跃/9 已安装、20 组、87 工具 0 未归属、筛选/搜索/防闪烁/480px/无错误），`client.js` 295.0 KB（≤320 KB）。25 篇文档全部同步 v1.19。

## 2.1 网关端技术栈速览

网关端采用全栈 TypeScript 单链：**TypeScript 7 + Vite+（`vp`，内置 Vite / Vitest 5.1.2 / Oxlint / Oxfmt）+ React 19（`^19.3.1`，宿主提供，不打包）+ 单包工程**，外加零依赖 Node 脚本（`docs/check-docs.mjs`、`scripts/build-client.mjs`、`scripts/check-release.mjs`、`scripts/check-dsh-compat.mjs`、`scripts/pack-check.mjs`、`scripts/selfcheck.mjs`、`scripts/e2e-sandbox.mjs`、`scripts/verify-real.mjs`）。

单包 `dsh-plugin-anicgate` 内分层：`src/` 策略内核与 `./types` 类型导出、`src/bridge/` 宿主侧面板桥、`src/client/` React 19 面板（构建为根 `client.js` 经宿主 `ModuleLoader` 加载）、根 `src/index.ts` 统一装配与清理；不再保留 `packages/` 与 `pnpm-workspace.yaml`。完整选型、配置样例与规范见 [09-技术栈与工程规范](./网关端规范/09-技术栈与工程规范.md)。

> React 版本口径：按官方 0.2.3-alpha.2 升级说明与 `dsh-recency-guard` 实证，宿主客户端运行时统一为 React 19（dev 类型对齐 `@types/react@^19.3`）；原 0.2.x 早期 18.2 口径不再作为兼容目标，避免维护两套 API 子集（08 §2.5、09 §2、10 L-13）。

## 3. 阅读路径

| 角色            | 建议顺序                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 业务插件开发者  | 插件端 00 → 01 → 02 → 03 → 04 → 05 → 06；再浏览网关端 04 §5（声明接口）与 15 §5（数据脱敏）                                          |
| 网关开发者      | 总览 → 网关端 00 → 08（宿主基线）→ 09（技术栈）→ 10（破坏性变更）→ 01 → 02 → 03 → 04 → 11 → 12 → 05 → 06 → 13；参考 14/15/16         |
| 前端开发者      | 网关端 04 §6.1（C6 路由）→ 14（面板交互，含 §3.5 工作空间页）→ 09 §8（React 规范）→ 15 §4/§6（隐私与存储）→ 08 §2.5（宿主 Web 能力） |
| 评审者 / 架构师 | 网关端 01 → 02 → 03 → 11 → 12 → 13 → 06 → 07 → 08 → 10 → 15 → 16，抽查插件端 01/02/05                                                |
| 只想快速了解    | 本文件 §1 → 插件端 01 §1 → 网关端 03 §1 → 网关端 11 §1                                                                               |

## 4. 术语表（两套文档统一使用）

| 术语                 | 英文 / 标识                            | 定义                                                                                                                                                              |
| -------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工具网关             | gateway / `dsh-plugin-anicgate`        | 独立 DSH 插件，聚合全局工具池并编排每个会话的可见工具集合                                                                                                         |
| 提供方插件           | provider plugin                        | 通过 `ctx.tools.register` 注册工具并向网关声明元信息的插件                                                                                                        |
| 工具声明             | `ToolManifest`                         | 插件发布的标准化工具元信息（标签、提示、可选 `keywords`），不含 schema 本体                                                                                       |
| 关键词               | `keywords?`                            | `ToolManifest` 的可选字段（≤8 项，2～24 字符，小写去重，计入声明 4 KB 上限），用于提升匹配分数，不改变 schemaVersion                                              |
| 可用性自检           | availability                           | 插件对本插件工具是否可用的判断结果                                                                                                                                |
| 修订高水位           | `revision`                             | 按 `pluginId` 维度的单调递增序号；跨工具全局单调，网关据此丢弃乱序的旧声明/旧可用性                                                                               |
| 全局池               | `globalPool`                           | 网关聚合的全部已注册工具及其声明、可用性、体积估算、注册序与 `defDigest`                                                                                          |
| 未纳管工具           | unmanaged tool                         | 没有声明 `ToolManifest` 的工具，按 `unmanagedPolicy` 处理                                                                                                         |
| 基础常驻集           | `baseSet`                              | 会话初始化时即可见的工具名称集合，尽量稳定                                                                                                                        |
| 会话可见集           | `activeSet`                            | 某 Agent 会话当前可见的工具名称集合，默认只增不减                                                                                                                 |
| 增量候选池           | `candidateSet`                         | 本轮动态筛选后允许解锁的候选工具及分数（有界）                                                                                                                    |
| 解锁                 | unlock                                 | 把候选工具加入 `activeSet` 的动作                                                                                                                                 |
| 工具集指纹           | fingerprint                            | 对可见工具集合及其 schema 做稳定规范化后计算的哈希                                                                                                                |
| 缓存优先             | cache-first                            | 优先保持工具列表稳定，以命中模型提供方前缀缓存的策略                                                                                                              |
| 渐进披露             | progressive disclosure                 | 初始只给 `baseSet`，按需解锁增量工具的策略                                                                                                                        |
| 动态筛选             | dynamic filtering                      | 本轮按硬规则与意图信号裁剪候选工具的策略                                                                                                                          |
| 分发代理             | dispatch proxy                         | 只常驻搜索/分发入口，其余工具经入口间接调用的高阶模式（v2.0）                                                                                                     |
| 作用域限制           | scope restriction                      | 宿主 `ctx.tools.restrict()` 对继承层工具施加的 allow/deny 掩码（0.3：`allow` 须为继承层可提供名并排除 `run_code`，`deny` 接受任意名，只能 dispose 撤销）          |
| 宿主适配层           | `HostAdapter`                          | 网关隔离宿主差异的接口层，负责下发可见集、能力探测与 `getAll/schemas` 兼容读取                                                                                    |
| 双层拒绝             | dual-layer deny                        | 隐藏调用的拒绝由 `tools/pre-execute` 早拒（先于审批）+ `guard` 终拒共同完成（0.3 中 `guard` 在审批之后求值）                                                      |
| 解释接口             | `explain`                              | 只读诊断接口：对某会话某工具/某次决策给出分数构成、命中词、命中的规则与被拒原因                                                                                   |
| 会话索引             | `sessions[].index`                     | 面板与 HTTP 使用的不可逆短索引（`s<N>`），替代明文 `agentId`                                                                                                      |
| 半开自愈             | half-open recovery                     | 降级后以 60 s 起步、指数退避、上限 600 s 的探测重试，成功后重新 `apply`                                                                                           |
| React 19 运行时      | React 19 host runtime                  | 宿主经模块表提供的 React 19.3 运行时（官方 0.2.3-alpha.2 起不再支持 React 18）；客户端只通过 `require('react')` 取用且不打包（09 §8 RE-01）                       |
| 作用域               | scope                                  | Agent 作用域；`agent.ctx` 上的服务调用作用于该 Agent                                                                                                              |
| 未作用域             | unscoped                               | 全局插件上下文（非 `agent.ctx`）；0.3 中在此调用 `restrict` 会抛错                                                                                                |
| 工作空间             | workspace（`w<N>`）                    | 由一个会话目录（规范键 `L:<canonical>` / `H:<hostId>:<canonical>`）标识的配置单元；由网关从宿主目录事实派生，未配置时为“继承默认（inherit）”                      |
| 常驻最小工具集       | `pinned`（`P(w)`）                     | 工作空间内新会话 seed 必含的工具（按保存序）；保证首步可用，上限 32；单独增加只对新会话生效                                                                       |
| 允许 / 禁止          | `eligible`（默认）/ `denied`（`D(w)`） | 工作空间内工具三态的另两态：允许 = 保留原有动态筛选与渐进解锁；禁止 = 硬禁止，任何解锁/兜底路径都拒绝（`GW-E-307`）                                               |
| 可允许范围           | `allowed`（`E(w)=scope(w)\D(w)`）      | 工作空间内任何时刻可见集的上界；`scope(w)` 可由 `restrict`+`allowPlugins/allowTools/allowTags` 收窄                                                               |
| seed 集              | `K(w)`                                 | 新会话初始化时允许的集合：`((P(w)∪baseSet)∩可用)∩E(w)`，pinned 在前、base 在后；超预算只告警不裁剪                                                                |
| 继承默认             | inherit                                | 未配置工作空间时的行为，等价于 v1.2：无 pinned/denied、不限制范围                                                                                                 |
| 自动拉取             | auto-pull                              | 按使用统计（窗口内调用次数与会话数）把候选工具建议（`suggest`，默认）或自动（`auto`，每周限频）加入 `pinned` 的机制；默认不拉取 `manual`/`destructive`/范围外工具 |
| 采纳 / 抑制          | accept / suppress                      | 采纳 = 经乐观锁把建议工具写入 `pinned`（仅新会话生效）；抑制 = 忽略建议并进入递增冷却（≤ 4× `cooldownDays`）                                                      |
| 有效工作空间策略状态 | degraded（`backup`/`reset`）           | 策略文件损坏时回退 `.bak` 或重置为 inherit 的告警状态，在 `status` 与面板顶部横幅暴露                                                                             |

## 5. 规范用语约定

- **必须（MUST）**：强制要求。违反即不合规，验收不通过。
- **不得（MUST NOT）**：强制禁止。
- **应该（SHOULD）**：推荐做法。偏离时必须在设计或提交说明中写明理由。
- **可以（MAY）**：可选做法。
- 文中“当前宿主基线”指类型核查版本 `@deepseek-ai/dsh-* 0.3.0-rc.2`；最低声明版本为 `0.2.3-alpha.2`；v1.4 真机实测版本为桌面宿主 `0.3.0-rc.4`；跨版本差异见 [网关端 08-宿主能力基线与实证](./网关端规范/08-宿主能力基线与实证.md) 与 [07 §2](./网关端规范/07-风险兼容与演进.md)。

## 6. 文档维护约定与治理

1. **术语唯一来源**：本文件 §4。新增术语必须先加入本表。
2. **冲突裁决**：插件端规范与网关端契约冲突时，以 [网关端 04-契约与接口设计](./网关端规范/04-契约与接口设计.md) 为准，并同步修订插件端文档；算法行为冲突以 11/12 为准；策略语义以 03 为准（完整优先级见网关端 00 §4）。
3. **证据要求**：宿主 API 结论必须附证据（文件路径 + 符号名），并标注证据等级 A 类型核查 / B 转引实证 / C 真机实测（08 §1.1）。宿主版本变化后，先复核 [网关端 08](./网关端规范/08-宿主能力基线与实证.md)。
4. **元信息约定**：每篇文档首行 H1 与 `doc-manifest.json` 的 `title` 一致；第三行状态行格式为 `> 状态：vX.Y 基线　|　…`；文末“变更记录”表必须包含当前版本行；清单的 `version` 与状态行一致。
5. **链接与禁用词**：文内相对链接必须指向存在的文件；正文不得出现 `TODO`、`TBD`、`待补`、`/tmp/`、盘符绝对路径（同类工程路径引用除外，须写“同类工程”字样）。
6. **变更流程**：改文档 → 升版本（小改 `+0.1`，重写或新增章节 `+1` 的次版本号规则见 13 §3.2）→ 追加变更记录 → 更新 `doc-manifest.json` 的 `version`/`updated`/`dependsOn` → 运行 `node docs/check-docs.mjs` 必须通过。
7. **新增/废弃文档**：在 `doc-manifest.json` 增删条目；`dependsOn` 表达前置关系用于影响面分析；旧文移入归档时在清单标 `status: superseded` 并说明替代者（13 §3.1）。

## 7. 文档状态

| 文档集                            | 版本  | 状态 | 说明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------- | ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 插件端规范（7 篇 + 索引）         | v1.44 | 基线 | 可作为插件开发与评审依据；与网关端 04 v1.30 契约对齐（插件端 `ToolManifest`/自检/精简/标签契约保持不变；声明仍以可选 `keywords` 与稳定工具名/描述为最佳实践；v1.19 宿主插件目录与工具归属推导完全由网关只读宿主服务完成，插件作者无需新增宿主私有字段）；官方 `package-surface` 导出纪律与展示元数据（`./locale/*.json`、`./icon`）纳入合规清单（02/06）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 网关端规范（41 篇：00～40）       | v1.44 | 基线 | 可作为开发排期、编码、验收与发布依据；v1.22 新增预设感知最小工具集、频率晋升与动态预算（18 号文档）；v1.23 完成作用域全链路闭环与 PTC 投影直通（19 号文档）；v1.24 落地去硬预算、开放准入、官方只读核心最小注入、精确反馈放行、`deactivate` 与宿主豁免/首步预置修复（20 号文档）；v1.25 落地无硬上限动态容量、TTL-LRU 缓存与 `gateway-state.json` 原子持久化/冷恢复（21 号文档）；v1.26 落地优雅退出 4s 预算、StateStore 去重/单飞/校验顺序修复、availability 批处理、HTTP 安全头与持久化观测（22 号文档）；v1.27 落地统一结构化日志、脱敏、错误聚合、步骤抖动告警、诊断端点与请求 ID（23 号文档）；v1.28 落地持久化热启停与诊断面板（24 号文档）；v1.29 落地会话预设官方工具集最小常驻集（25 号文档）；v1.30 落地网关核心按领域边界模块化拆分与文件行数治理：`core.ts` 抽 7 个纯函数域、`Workspaces.ts` 抽纯模型与 2 个展示组件，公开契约与行为不变（26 号文档）；v1.31 第二批单文件拆分 config/defaults、pool/tool-def、i18n messages、visible-set、matrix-row、config/model、owner-evidence，兼容再导出与行数护栏（27 号文档）；v1.32 常见标准行数治理：workspace/patch、panel-css/icons、state-codec、plugin-catalog-normalize、contracts 6 领域 barrel、route-table，兼容再导出与行数护栏（28 号文档）；v1.33 第三批常见标准行数治理：bridge route-table 三域、pool/derive-data、config types/validate、workspace/usage-model、host owner-types/owner-collect，兼容再导出与行数护栏（29 号文档）；v1.34 第四批面板页面职责拆分：Audit 模型/过滤条、Config 表单、Overview 视图/预算卡片，页面行为零漂移（30 号文档）；v1.35 第五批工具池页面拆分 pool/model、pool/parts、pool/toolbar（31 号文档）；v1.36 第六批核心/工作空间/工具池/入口大文件分层拆分，src 全量 TS/TSX ≤ 500 行（32 号文档）；v1.37 第七批测试/脚本/评估探针大文件治理与共享宿主夹具，全仓代码 ≤ 500 行（33 号文档）；v1.38 会话身份、宿主工作空间 v3 同步、成员投影与最小工具集求解器基线（34 号文档）；v1.39/v1.40 落地会话级最小工具集覆盖与当前会话独立抽屉（35/36 号文档）；v1.41 落地首次 `NOT_ACTIVE` 后即时放行、动态配额扩展与未运行会话根工具可见域（37 号文档）；v1.42 落地多会话并发安全：插件级唯一全局 `tools/pre-execute` 按 `exec.agent` 路由、跨会话归属隔离、微任务合并 restrict 防宿主回调内同步 mutation、回调异常隔离与 disposer 生命周期（38 号文档）；v1.43 收口会话最小工具集与动态放行闭环、PUT 清理陈旧激活/队列、deny 清理手工激活、持久化交集校验、客户端编辑会话域隔离、标题栏最近主会话来源修正与热路径零宿主回读（39 号文档）；v1.43.1 在真实 DSH 0.4.0-rc.2 复核官方 API 契约与 37/37 真机集成（08 号文档）；v1.44 修复 removed×动态/手工解锁对账短路、求解器未纳管 deny 口径与 PUT 即时收紧，并新增总览闭环工作流、当前会话内嵌最小工具集编辑器与前端缺陷修复（40 号文档）；`engines.dsh` 仍为 `>=0.2.3-alpha.2` 无上界；单测/沙箱/真机结果见 06/17/18/19/20/22/23/25/26 |
| 文档治理（manifest + check-docs） | v1.44 | 基线 | `node docs/check-docs.mjs` 纳入 CI 门禁（09 §11）；当前 49 篇通过；`doc-manifest.json` `setVersion=1.44`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## v1.44 全链路闭环对账与前端工作流体验优化摘要

v1.44（`feature/v1.44-workflow-ux-closure`，`API_VERSION=1.44.0`）对全链路闭环与前端工作流做收口：`decideStep` 修复 `removed` 动态/手工解锁保留分支的 `continue` 短路，保留项继续接受工作空间禁止/scope、注销、不可用挂起、未纳管 `deny` 与预设域对账，`manualActivated` 同步清理并按需原子写回；最小工具集求解器对齐 `unmanagedPolicy=deny`（未纳管继承候选 `UNMANAGED_DENIED`、额外添加冲突 `SESSION_ADD_UNMANAGED`）；`putSessionToolset` 保存后立即 `reapplyAfterManual` 收紧宿主 restrict，不等下一步。前端新增总览「闭环工作流」5 步导览（配置→工作空间→当前会话→工具池→审计/诊断，实时状态+直达动作+未选会话一键绑定）、当前会话页内嵌「会话最小工具集」编辑器与全局视图可操作空态、查看审计入口；修复会话工具集按钮 `kind` 误用与 `tg-btn-primary` 失效类、抽屉加载完成仍显示加载中、配置页空闲提示误用「正常」，补齐 `tg-card-actions`/`tg-check-row`/`tg-empty-text`/`tg-modal-message`/`tg-toast-text` 与工作流栅格样式。

- **测试与文档**：新增 `test/v144.test.ts` 10 条（全量 55 文件 404 条，Stmts 88.89% / Branch 82.75% / Funcs 91.48% / Lines 93.17%）；新增文档 40 号，文档集 49 篇（网关端 00～40），版本统一 `1.44.0`；门禁全绿、沙箱 39/39、真机 37/37、隔离 profile 无头 Chrome UI 探针 7/7（1440/480）。

## v1.43.1 DSH 0.4.0-rc.2 基线复核摘要

v1.43.1 复核当前真实运行时 DSH 0.4.0-rc.2 的随包官方文档/类型契约（`ToolExecution.agent`、`tools/pre-execute` waterfall、`ctx.tools.guard()` 在 extensible pre-execute policy 后执行、作用域 `restrict`），与 v1.42/v1.43 实现依据一致，无需代码变更；隔离 `DSH_HOME` 的真实主机集成验证 37/37 通过，真实桌面 profile 更新为 `1.43.1`，文档集 48 篇同步 `v1.43.1`。

## v1.43 会话最小工具集与动态放行闭环及编辑隔离摘要

v1.43（`feature/v1.43-session-override-ux`，`API_VERSION=1.43.0`）收口会话最小工具集与 v1.41 动态即时放行的组合语义：`removed` 只移出最小常驻基础集，不阻断模型按需动态解锁或用户手工解锁，解锁后的工具跨 pre-step 与目录切换稳定保留；PUT 显式移出工具时同步清理 `activeSet`/`feedbackActivated`/`manualActivated`/`feedbackQueue`，`deny()` 同步清理手工激活；持久化文件校验拒绝 `added`/`removed` 交集；客户端编辑器按当前 `ref` 隔离详情/错误/加载与保存回写，标题栏入口仅在用户打开抽屉时更新最近主会话；`hiddenCallVerdict` 对已激活工具直通且 PTC 跳过宿主回读，降低宿主主线程工具调用热路径开销。

- **测试与文档**：新增 `test/v143.test.ts` 5 条与文档 39 号，文档集 48 篇（网关端 00～39），版本统一 `1.43.0`；全量 54 测试文件 394 条通过。

## v1.42 多会话并发安全与宿主重入隔离摘要

v1.42（`feature/v1.42-multisession-safety`，`API_VERSION=1.42.0`）修复多会话同时使用插件导致冲突与宿主崩溃风险：根插件 `ctx` 改为唯一一次 `tools/pre-execute` 全局监听，按官方 `ToolExecution.agent` 路由到真实会话，消除每会话重复注册全局监听造成的跨会话误判/抢占；guard/pre-execute 校验 Agent 归属做纵深隔离；首次 `NOT_ACTIVE` 即时放行只同步更新内存激活态，`restrict` 改由 `visibility-scheduler` 微任务同 tick 合并刷新，避免宿主回调内同步 mutation 重入；adapter 与全局回调捕获内部异常，默认 fail-open、`failMode=closed` 返回结构化 `INTERNAL_ERROR` 拒绝，`next()` 错误保持宿主传播；显式 disposer 释放全局监听保障热重载/HMR 无残留。

- **测试与文档**：新增 `test/v142.test.ts` 5 条与文档 38 号，文档集 47 篇（网关端 00～38），版本统一 `1.42.0`；全量 53 测试文件 389 条通过。

## v1.41 首次 NOT_ACTIVE 后即时放行与动态配额扩展摘要

v1.41（`feature/v1.41-feedback-quota`，`API_VERSION=1.41.0`）解决首次隐藏调用 `NOT_ACTIVE` 后同一步/重试重复阻断与固定配额截断：首次隐藏调用仍返回 `NOT_ACTIVE`，满足条件的高频工具在当次守卫内即时写入 `activeSet/feedbackActivated`、同步 restrict 并持久化，旧快照残留 `feedbackQueue` 首调即释放，目录切换保留仍受新工作空间约束的 `feedbackActivated`，显式 `deactivated` 不再回流；`baseTools`/晋升/调用计数/反馈队列统一为配置作软下限、按需求或池规模扩容、4096 护栏的动态模型；未运行会话投影宿主根级插件工具（`timeline_*`/`gitkb_*` 等）并新增 `inSessionUniverse`，会话自定义可在工作空间硬上界内增量添加。

- **测试与文档**：新增 `test/v141.test.ts` 7 条（全量 52 文件 384 条）；新增文档 37 号，文档集 46 篇（网关端 00～37），版本统一 `1.41.0`；门禁全绿、沙箱 39/39、真机 37/37；夹具 `restrict` 对齐宿主官方交集语义。

## v1.38 会话身份、宿主工作空间 v3 同步与最小工具集求解摘要

v1.38（`feature/v1.38-session-identity`，`API_VERSION=1.38.0`）补齐稳定不透明会话引用 `sessionRef`、宿主工作空间 v3 读取（`defaultEnvironmentId` + `environments.mainDirectory()` 与旧 `path` 回退）、`getSessionHeaders()` 有序成员过滤、宿主/观测成员并集、稳定 `agentId` 观测键、最小工具集求解器与只读会话路由（`GET /workspaces/:idx/sessions`、`GET /session/:ref`）；`GatewayStatus` 会话字段增加可选 `sessionRef`。

- **测试与版本**：新增 `test/v138.test.ts` 9 条，合计 49 测试文件 365 条；新增文档 34 号，文档集 45 篇（网关端 00～36），版本统一 `1.38.0`。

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

v1.34（`feature/v1.34-file-split`，`API_VERSION=1.34.0`）继续按「单文件代码行数需符合常见开发标准——沿着清晰的领域边界和职责边界进行拆分」收敛 3 个 500～700 行面板页面，页面容器、纯模型、派生视图与展示卡片分层，DOM/i18n/状态机/请求与清理行为零漂移；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零新增运行时依赖：

- **审计页**：`pages/audit/model.ts`（60 行：时间范围/演员枚举、`Filters`/`FilterKey`、`filterParams`/`eventDetailText`/`formatTime`/`formatIso`）、`pages/audit/filter-bar.ts`（235 行：`AuditStats`、`AuditFilterBar` 展示组件）；`Audit.ts` 623 → 360 行保留取数/导出/分页/展开状态机。
- **配置页**：`pages/config/form.ts`（433 行：`ConfigForm` 字段渲染器、常驻集多选与分组表单）；`Config.ts` 685 → 268 行保留草稿/If-Match 保存/冲突重载/持久化降级/保存栏。
- **总览页**：`pages/overview/view.ts`（361 行：`CAP_KEYS`/派生指标/能力·池·工作空间卡片）、`pages/overview/budget.ts`（277 行：`BudgetCard`、`StabilityCard`）；`Overview.ts` 596 → 57 行仅保留配置拉取与降级重试 hooks。
- **护栏与测试**：新增 `test/v134.test.ts` 5 条（8 文件行数上限、原页面去重复实现与组合、版本 `1.34.0` 一致性、`filterParams` 边界、审计枚举/详情/时间格式化）；`v129` 源码断言按 `Config.ts + config/form.ts` 聚合，历史版本断言同步 `1.34.0`；新增研究文档 30 号，文档集 39 篇同步至 v1.34，详见 `docs/网关端规范/30-第四批面板页面职责拆分与展示域抽离研究.md`。

## v1.33 第三批常见标准行数治理与跨层再拆分摘要

v1.33（`feature/v1.33-file-split`，`API_VERSION=1.33.0`）围绕「单文件代码行数需符合常见开发标准——沿着清晰的领域边界和职责边界进行拆分」，对 5 个 500～900 行核心文件做跨层再拆分，公开导出以兼容再导出保留，运行时行为、策略语义与配置/状态契约不变；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零运行时依赖、无新增宿主 API/路由/配置项/定时器/监听器：

- **桥接路由三域**：`src/bridge/route-types.ts`（67 行）、`route-parsers.ts`（115 行）、`route-workspaces.ts`（144 行）承载常量/类型/错误、请求参数解析与 workspaces 前缀分发；`route-table.ts` 524 → 250 行并兼容再导出。
- **推断词表数据域**：`src/pool/derive-data.ts`（184 行）承载 `STOPWORDS`/`RISKY_TERMS`；`pool/derive.ts` 524 → 349 行，推断/打分算法不变。
- **配置三层分离**：`src/config/types.ts`（89 行）承载 `WorkspaceConfig`/`PersistenceConfig`/`Config`；`config/validate.ts`（399 行）承载白名单键检查、类型拾取器与 workspace/bridge 分节校验；`config.ts` 895 → 432 行保留 `normalizeConfig`/`exportConfig` 与类型再导出。
- **使用统计纯模型域**：`src/workspace/usage-model.ts`（131 行）承载日键/哈希/抑制退避、自动拉取资格与结果类型、`UsageRow`/`sanitizeRow`；`usage.ts` 511 → 405 行保留 `WorkspaceUsageTracker` 状态机并 `export *` 再导出。
- **宿主归属类型/采集分离**：`src/host/owner-types.ts`（63 行）与 `host/owner-collect.ts`（203 行）承载宿主只读形状、插件 ID 归一化、注释剥离、fiber 证据采集与候选聚合；`plugin-owners.ts` 668 → 442 行保留归属匹配算法与兼容再导出。
- **护栏与测试**：新增 `test/v133.test.ts` 7 条（行数上限、兼容再导出、版本一致性、桥接解析/词表推断/配置校验/usage 模型/归属采集行为）；新增研究文档 29 号，文档集 38 篇同步至 v1.33，详见 `docs/网关端规范/29-第三批常见标准行数治理与跨层再拆分研究.md`。

## v1.32 常见标准行数治理与领域再拆分摘要

v1.32（`feature/v1.32-file-split`，`API_VERSION=1.32.0`）围绕「单文件代码行数需符合常见开发标准——沿着清晰的领域边界和职责边界进行拆分」，对 6 个 630～870 行核心文件做第三批域拆分，公开导出以兼容再导出保留，运行时行为、策略语义与配置/状态契约不变；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零运行时依赖、无新增宿主 API/路由/配置项/定时器/监听器：

- **工作空间 patch 纯域**：`src/workspace/patch.ts`（289 行）承载 `cloneScope`/`validatePatch`/`applyWorkspacePatch`/`isProfileTooLarge`/`isTightening`；`workspace/view.ts` 642 → 375 行并再导出 patch API。
- **面板展示数据域**：`src/client/panel-css.ts`（212 行）承载 `PANEL_CSS`，`src/client/icons.ts`（66 行）承载 `GatewayIcon`/`ExternalLinkIcon`/`GithubIcon`；`client/ui.ts` 760 → 495 行并兼容再导出。
- **状态编解码纯域**：`src/storage/state-codec.ts`（400 行）承载快照/状态接口与 `sessionToSnapshot`/`isValidSessionSnapshot`/`sanitizeSessionSnapshot`/`sanitizeAuditEvent`/`sanitizePoolCache`/`snapshotDigest`/`checksumOf`/`parseStateFile`；`state-store.ts` 734 → 377 行，`StateStore` 写盘/防抖/清理状态机不变。
- **宿主插件目录规范化纯域**：`src/host/plugin-catalog-normalize.ts`（436 行）承载目录上限、本地化文本/图标清洗、inventory/bundles/loader 聚合、目录 sanitize 与空目录构造；`plugin-catalog.ts` 631 → 224 行并保留服务解析/超时采集。
- **契约按领域分区**：`src/contracts.ts` 768 → 11 行 barrel，拆为 `contracts/core.ts`（41）、`workspace.ts`（170）、`gateway.ts`（233）、`pool.ts`（55）、`audit-config.ts`（153）、`diagnostics.ts`（128，含 `API_VERSION`）；跨域只用 `import type`。
- **HTTP 路由表纯域**：`src/bridge/route-table.ts`（524 行）承载路径常量、上下文/响应类型、参数解析、workspaces 前缀分发与 `EXACT_GROUPS`/`EXACT_BY_PATH`；`bridge/routes.ts` 865 → 372 行，保留 `createBridge`/`registerBridge`/`bridgeRoutes` 与兼容再导出。
- **护栏与测试**：新增 `test/v132.test.ts` 9 条（行数上限、重复实现清理、兼容再导出、版本一致性、patch/state-codec/plugin-catalog/route-table/ui/contracts 行为）；新增研究文档 28 号，文档集 37 篇同步至 v1.32，详见 `docs/网关端规范/28-常见标准行数治理与领域再拆分研究.md`。

## v1.31 第二批单文件拆分与数据/校验域抽离摘要

v1.31（`feature/v1.31-file-split`，`API_VERSION=1.31.0`）延续「单文件代码行数——沿着清晰的领域边界和职责边界进行拆分」，第二批抽离 8 个领域文件，公开导出以兼容再导出保留，运行时行为不变：

- `src/config.ts` 1172 → 898：`config/defaults.ts` 承载 `DEFAULT_SYNONYMS` 与默认配置（`config.ts` 再导出）。
- `src/pool/pool.ts` 1023 → 861：`pool/tool-def.ts` 承载 manifest/availability 校验、`normalizeKeyword`、`buildKeywords`（`pool.ts` 再导出）。
- `src/client/i18n/dict.ts` 1003 → 84：`messages.zh.ts` / `messages.en.ts` 承载中英文案表，`dict.ts` 保留 locale 运行时。
- `src/gateway/core.ts` 3009 → 2932：`gateway/visible-set.ts` 承载可见集/宿主回读/全集键/deny 指纹纯函数，核心保留状态写入与副作用。
- `src/client/pages/Workspaces.ts` 1115 → 994：`workspaces/matrix-row.ts` 承载三态矩阵行 `MatrixRow` 展示组件。
- `src/client/pages/Config.ts` 913 → 686：`pages/config/model.ts` 承载路径工具、`NUM_SPECS` 与 `normalizeNumberDraft`。
- `src/host/plugin-owners.ts` 843 → 669：`host/owner-evidence.ts` 承载归属证据匹配纯函数。
- 护栏：新增 `test/v131.test.ts` 10 条（行数上限、重复实现清理、兼容再导出、版本一致性、visible-set/defaults/tool-def/词典/配置模型行为）；3 处词典静态断言改为聚合读取三文件。

## v1.30 网关核心模块化与文件行数治理摘要

v1.30（`feature/v1.30-core-modularization`，`API_VERSION=1.30.0`）按领域边界与职责边界拆分超大单文件，公开 API、策略语义、配置/状态契约与运行时行为保持不变；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零运行时依赖。

- **网关核心 7 个纯函数域**：`preset-scope.ts`（预设感知/预设工具集/PTC/universe）、`hidden-verdict.ts`（隐藏调用阻断判定）、`explain.ts`（工具解释）、`discover.ts`（发现搜索/列表）、`tools-command.ts`（`gateway_tools` 动作编排接口）、`pool-view.ts`（池投影）、`status-builder.ts`（状态投影）；副作用（队列入队、指标、审计、持久化）保留在 `GatewayCore`；`core.ts` 3705 → 3009 行。
- **工作空间页分层**：`workspaces/model.ts`（纯模型与本地同构预览）、`workspaces/list-bar.ts`（列表工具条）、`workspaces/scope-editor.ts`（scope 折叠编辑区）；`Workspaces.ts` 1507 → 约 1120 行；虚拟滚动、键盘导航与 150ms 去抖服务端预览语义不变。
- **护栏与验证**：新增 `test/v130.test.ts` 8 条与研究文档 26 号，27 文件 301 用例、`e2e:sandbox` 39/39、`verify:real` 37/37；详见 CHANGELOG [1.30.0] 与 26 号文档 §6。

## v1.29 预设官方工具集最小常驻集摘要

v1.29（`feature/v1.29-preset-toolset-base`，`API_VERSION=1.29.0`）解决「当前会话使用 Agent 预设时，预设包含的工具（含频繁调用的 `pwsh`）不在最小可见集、被守卫报 `NOT_ACTIVE`」问题；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零运行时依赖。

- **动态预设工具集常驻**：在 `open` 准入 ∧ `progressive` ∧ `presetAwareEnabled` ∧ 新开关 `presetToolsetBaseEnabled`（默认 `true`）下，将宿主 `agentPresets.acquireScope` 采集的 `hostPresetTools[presetId]` 剔除内部入口与根作用域 `hostRootTools`（G-15：真实 `acquireScope` 作用域同时返回根级插件工具）后的预设官方工具集作为会话基础常驻集，紧随内部入口之后进入 `baseSet`：不占 `maxBaseTools` 配额、不受 manual-only 启发式限制（`pwsh`/`job_kill` 等），不可用挂起、尊重 universe/deactivate/denied/workspace；根作用域第三方/社区插件保持现有 `gateway_tools` 发现/激活与隐藏调用反馈动态方案。
- **映射晚到与回退闭环**：`setHostPresetTools` 对 `steps===0` 且映射变化会话撤旧 restrict 并首步重预置（`preset_toolset_reprime_total`），`steps>0` 仅标 `needBaseResolve` 增量生效；无映射且根作用域未采集时保守为空，根已知时用「预快照 − 根作用域 − 宿主豁免 − 内部入口」近似；`legacy-cap`/`pass-through`/`deny`/开关关闭回退官方只读核心。
- **观测与面板**：`status.session` 新增 `presetToolsetCount`/`presetToolsetApplied`/`presetToolsetBaseCount`；会话页绿色徽标「官方工具集常驻 x/y」；配置页新增开关与内联说明（中英 i18n）；`explain`/`poolEntries` 的 `baseCandidate` 纳入预设层；`dsh-plugin.json` 描述勘正「七标签」。
- **质量与验证**：新增 `test/v129.test.ts` 10 条、研究文档 25 号，26 文件 293 用例；验证数字见 CHANGELOG [1.29.0] 与 25 号文档 §6。

## v1.28 持久化热启停与诊断面板闭环摘要

v1.28（`feature/v1.28-persistence-lifecycle-diagnostics-ui`，`API_VERSION=1.28.0`）修复持久化运行期热切换与可观测 UI 闭环缺口，不改变准入/发现/可见性策略，`engines.dsh` 保持 `>=0.2.3-alpha.2` 不设上界、零运行时依赖：

- 持久化热启停状态机：禁用→启用按需加载（单飞 Promise），启用→禁用先落盘一次；`persistence.loaded` 仅在加载尝试后为 true；活跃会话内存优先不回盖；`cacheEnabled`/`auditEnabled` 热切换；`auditEnabled=false` 保留磁盘历史审计。
- 配置 SSOT：`CONFIG_LIMITS.persistence` 驱动服务端校验与面板配置页「持久化」分组（3 开关 + 3 数值）。
- 面板诊断页：新增「诊断」标签页消费 `GET /api/tool-gateway/diagnostics`（日志统计/最近日志分页与级别筛选、错误聚合、步骤摘要、持久化写盘、指标计数器）。
- 客户端产物：`client.js` 切换 oxc 压缩，344.7 KB → 181.4 KB（320 KB 预算护栏不变）；新增 `test/v128.test.ts` 6 条、研究文档 24 号，文档集 33 篇同步 v1.28。

## v1.27 统一日志与错误观测摘要

v1.27（`feature/v1.27-logging-observability`，`API_VERSION=1.27.0`）补齐“日志与错误观测体系不完善”缺口；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零运行时依赖、不依赖新宿主 API。详见文档 23。

- 新增 `src/shared/redact.ts`（路径/令牌/敏感键值脱敏）、`src/shared/logger.ts`（debug/info/warn/error、固定窗口限流与抑制结转、200 条环形缓冲、宿主 sink 按级别转发与逐级回退）、`src/metrics/steps.ts`（滚动 20 步摘要与 churn 告警/冷却）。
- `GatewayCore.recordError(scope, err, code?)` 聚合最多 32 组脱敏错误摘要并输出 `errors_total{scope}` 指标与限流日志；`status.gateway.errors` 返回最近 5 组；`diagnostics()` 与新增 `GET /api/tool-gateway/diagnostics` 暴露指标、错误、步骤摘要、日志与持久化统计；HTTP 响应统一携带 `x-request-id`。
- 审计 detail 自由文本经 `redactText` 脱敏（查询/导出/恢复同样清洗）；入口把各事件 `catch` 接入 `recordError`，桥 `onHttpError/onRouteError` 接入指标与日志；`dispose` 超时与完成输出摘要日志；`metrics.stepBufferSize/churnWarnPer20Steps` 死配置接通。
- 路由注册 14 条（13 exact + 1 prefix）、逻辑路由 20 条；新增 `test/v127.test.ts` 9 条；文档集 32 篇（新增 23 号研究文档）。
- 验证结果：门禁全绿（97 文件 lint 0 warning、24 测试文件 277 用例、覆盖率 Stmts 89.03% / Branch 82.59% / Funcs 91.55% / Lines 93.31%、发布闭包 57 文件）；先沙箱 **37/37** 后真机 **36/36**（`1.27.0/1.27.0`、`/diagnostics` 200、`x-request-id` 生效、`degraded=false`）；A/B `minimal` **28/28**（progressive 首请求 35→7 工具、`cl100k` 7926→1677 -78.8%、请求总 token 31071→13489 -56.6%）。

## v1.26 性能、安全与优雅退出加固摘要

v1.26（`feature/v1.26-performance-security`，`API_VERSION=1.26.0`）解决桌面更新优雅退出超时风险，并加固持久化、批处理、缓存与 HTTP 安全；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零运行时依赖。详见文档 22。

- `GatewayCore.dispose()` 引入默认 4000ms 总预算：在途任务最多等待一半预算，使用统计与状态写盘并行共享剩余预算，超时记录指标后放行，确保宿主 10s 优雅退出窗口内回发 `shutdown-complete`；`stateLoaded=false` 不覆写磁盘；池缓存导出 50ms 合并。
- `StateStore` 会话内容指纹去重（仅 `updatedAt` 变化不写盘）、单飞合并写、自适应防抖（50–5000ms）、写盘不再重读解析主文件、先对原始数据校验和再清洗、临时文件 `wx` 独占与陈旧清理、备份目标拒绝符号链接；新增 `writes/writeFailures/coalesced/lastWriteMs/bytes` 观测。
- `reportAvailabilityBatch` 批处理消除 O(N²) 刷新，未归属缓冲动态上限 `max(1024, records.size×2)`；`TtlLruCache.stats(32)` 限制热路径扫描；`AuditLog` 分面缓存按 revision 复用并过滤原型/敏感 detail 键；GET ETag 单次序列化；HTTP 新增 CSP/COOP/X-Permitted-Cross-Domain-Policies 安全头。
- 新增 `test/v126.test.ts` 10 条回归；文档集 31 篇同步至 1.26；版本号统一升至 `1.26.0`。

## v1.25 动态容量与持久化缓存摘要

v1.25（`feature/v1.25-dynamic-capacity-persistence`，`API_VERSION=1.25.0`）消除工具池与工具相关列表固定容量上限，并新增持久化与缓存；`engines.dsh` 保持 `>=0.2.3-alpha.2` 无上界、零运行时依赖。详见文档 21。

- `maxPoolTools` 默认 `0`（不限），正数为软下限并随宿主工具数动态扩容；`rebuild` 不截断，`overflow=0`。会话禁用、反馈队列、`gateway_tools.tools`、工作空间 pinned/denied/scope、活跃 Agent 跟踪、档案数/存储均动态扩容并保留高安全护栏。
- `TtlLruCache` 管理池派生元数据与 token 估算缓存，容量随池规模调整并可序列化恢复。
- `<DSH_HOME>/tool-gateway/gateway-state.json`（`.bak` + SHA-256 + 原子写 + 8 MiB 护栏）持久化会话快照、池缓存与审计；`dispose`/热重载/重启后冷恢复会话状态，损坏自动回退备份。
- 配置新增 `persistence`（默认全开、TTL 168h、最多 512 快照、防抖 400ms）；总览页展示池容量 `∞`/动态容量与持久化状态。

## v1.24 去硬预算与开放准入摘要

v1.24（`feature/DSH-34-open-admission-minimal-injection`，`API_VERSION` 升至 `1.24.0`）依据文档 20 的事故复盘落地“最小初始注入 + 开放准入 + 需求驱动自动放行”，移除默认数量/token 硬预算准入限制，并保持 `engines.dsh` 为 `>=0.2.3-alpha.2` 无上界。

- **开放准入（默认）**：新增 `admissionPolicy: 'open' | 'legacy-cap'`；`open` 下 `Eligible(x) ⇒ activate(x)` 成功/幂等，不再出现 `BLOCKED_BY_MAX_ACTIVE` / `BLOCKED_BY_TOKEN_BUDGET`；预算字段降级为观测（`budgetEnforced=false`、`budgetTools=0`、`overBudget=false`）；旧硬上限语义可通过显式 `legacy-cap` 回归。
- **最小官方只读核心**：基于宿主插件目录 `origin === 'official'` 动态识别官方工具，以 read/file/search/media 角色去重选择最多 4 个只读核心（read 1、image-read 1、file-search 2），排除 write/shell/destructive/web/agent 等；不维护静态工具名表，不注入第三方 search/web/read 兜底。
- **需求驱动放行**：反馈队列上限 64，隐藏调用下一步精确放行精确工具（不扩展同标签/同插件）；长文本关键词只生成 `candidateHint` 建议不写 `activeSet`；新增 `gateway_tools deactivate` 释放本会话槽位（内部入口 `INTERNAL_PROTECTED`，释放后本会话不自动回填）；频率晋升仅 `legacy-cap` 保留。
- **宿主一致性与首步预置**：`refreshHostExemptNames` 采集宿主仍可见的 own/include 工具（如 `cua_run_code`）避免误判 `PRESET_SCOPE_BLOCKED`；`open` 会话在 `agent/created` 后与首步前提前 restrict，预置包含 `base ∪ pinnedEff ∪ internalNames` 并排除 `deactivated`，修复恢复会话首请求短暂泄漏全量工具问题。
- **界面与契约**：状态新增 `admissionPolicy`、`budgetEnforced`、`modelVisibleCount`、`hostExemptVisibleCount/Names`、`activationSources`；总览页开放准入观测模式与来源徽标、会话页宿主豁免卡片、配置页 `admissionPolicy` 选择与折叠兼容预算；中英文 i18n 同步。
- **研究稿落地**：`20-去硬预算与无死锁策略研究.md` 转为实现基线，T-1～T-10 在 `test/v124.test.ts` 中全部覆盖（310 工具长文本、20+ 活跃激活、精确反馈、`cua_run_code` 豁免、首步预置、拒绝优先级、预设回归、500 工具性能与稳定指纹）。

## v1.23 预设作用域闭环与 PTC 直通摘要

v1.23（`feature/DSH-33-preset-scope-closure`，`API_VERSION` 升至 `1.23.0`）对 v1.22 预设感知工作集做全链路复核，修复五类缺口并保持 `engines.dsh` 为 `>=0.2.3-alpha.2` 无上界。

- **作用域全链路闭环**：`decideStep` 的活跃集对账（`preset_reconcile`）、反馈队列（`PRESET_SCOPE_BLOCKED`）、`scoreCandidates` 候选过滤与关键词自动解锁全部受 `presetUniverse` 约束，堵住作用域外工具经关键词或残留活跃集旁路解锁。
- **PTC 投影直通**：投影判定改看预设专属工具（排除根作用域 `team_task_*`、内部入口、宿主豁免），真实含根工具的 PTC 会话可正确识别；进入直通后不施加 restrict/guard 裁剪并保留 `run_code` 与程序内原生绑定，同时保留用户/工作空间显式禁止、discovery 仅限当前可见工具、`activate` 返回 `PTC_BYPASS`；关闭 `presetAwareEnabled` 时已直通会话保持直通。
- **预设切换与宿主兼容**：首步前预设切换清空晋升集、调用计数、有效预算与直通标记；`resolveAgentPresets` 接受 `composedPreset`/`presetForSession` 单独形态，`apply` 动态重探测并监听 `agentPresets` 注入，ScopeKey 接受对象/Symbol，预设 id 安全校验与采集上限 64。
- **界面与文档**：总览页使用有效动态预算并新增动态/固定徽标、静态硬上限与开关徽标；会话页显示作用域工具数与 PTC 直通徽标/说明；配置页新增三项内联说明；新增 `19-预设作用域闭环与PTC直通.md`，文档集共 28 篇同步 v1.23。
- **研究稿补充**：新增 `20-去硬预算与无死锁策略研究.md`，复盘真实 `cordis` 会话 11 个只读工具占满槽位导致 `BLOCKED_BY_MAX_ACTIVE` 的事故，提出取消数量/token 硬预算、开放准入、最小注入、隐藏调用精确反馈与宿主豁免一致性方案；该文档为后续迭代方向研究，不改变 v1.23 运行时行为。

## v1.22 预设感知工作集与动态预算摘要

v1.22（`feature/DSH-32-preset-aware-dynamic-budget`，`API_VERSION` 升至 `1.22.0`）回答并落地“宿主不同 Agent 预设是否自带官方工具、是否继承会话预设配置最小工具集、调用频率超过阈值的工具如何动态进入最小工具集、预算如何动态化”。`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界。

- **宿主预设实测**：隔离沙箱只读 `agentPresets` 显示内置 5 预设——`standard`/`cordis` 各 31 工具，`minimal` 为 `pwsh`/`read_image`，`chat` 无工具（桌面联网搜索由插件注入），`ptc` 仅暴露程序入口 `run_code`（底层工具经程序绑定），根作用域 4 个 `team_task_*` 工具。
- **预设感知工作集**：`agent/created` 捕获 `composedPreset(agent.ctx)`/`presetForSession(agent.session)` 与首次 restrict 前可见工具，并以宿主预设作用域映射与根工具补全 `U(s)`；`resolveBase`、`gateway_tools` 搜索/激活/状态、守卫与 `explain` 均限定在该作用域（`PRESET_SCOPE_BLOCKED`）；chat 类无 read/file 核心时可回退最多 3 个搜索/网页/只读工具；PTC 投影不做裁剪；无法解析时保守回退全局行为。
- **频率晋升与动态预算**：`dynamicBaseEnabled` + `promoteAfterCalls=3` 把会话内高频调用的作用域工具并入 `promotedTools`/`baseSet`（计数表 128、晋升上限 16、不写回配置、manual-only 免疫）；`dynamicBudgetEnabled` + `dynamicBudgetReserveRatio=0.5` 以基础集体量计算有效预算（最小余量 4 工具/1200 tokens，受静态上限约束，PTC 仍可放宽），并接入自动解锁、手动激活与状态投影。
- **界面与文档**：配置页新增 5 字段；会话页新增预设/预算 Badge 与动态常驻卡片；状态字段向后兼容增量；新增 `18-预设感知工作集与动态预算.md`，文档集共 27 篇同步 v1.22。

## v1.21 安装对比评估与首步渐进披露摘要

v1.21（`feature/DSH-31-install-ab-eval`，`API_VERSION` 升至 `1.21.0`）围绕“安装与否的真实对比效果”构建可复现的真实 DSH 宿主 A/B 评估台，并修复评估暴露的渐进披露与宿主作用域缺口。`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界。

- **可复现 A/B 评估台**：`eval/probe-plugin/` 零宿主包 import 探针 + 确定性假 LLM adapter，`scripts/eval-ab.mjs`（`pnpm run eval:ab`）每次 run 新建隔离 `DSH_HOME`/profile；支持 `baseline`（未安装）/ `progressive`（安装默认）/ `pass-through`（安装显式关闭）三臂与 `minimal`/`realistic`（8 个真实第三方插件）两集，`--runs=3` 重复；指标覆盖首请求/稳态工具数、schema token（启发式 + `tiktoken cl100k_base`）、请求总 token、稳态指纹稳定性、发现/激活/执行闭环、直调守卫与启动时延；输出 raw/summary.json/summary.md 并自动断言。
- **真实对比结果（DSH 0.3.0-rc.4，3 次重复中位数）**：`minimal` 首请求工具 `35→8`、schema `cl100k_base` `7926→1820`（-77.0%）、首请求启发式总 token `31071→13899`（-55.3%），稳态 7 工具 / `cl100k` `1765`；`realistic` 首请求工具 `83→10`、`cl100k` `16785→2447`（-85.4%）、总 token `69621→33879`（-51.3%），稳态 8 工具 / `cl100k` `2326`；显式 `pass-through` 与 baseline 基本一致（`minimal` 35/7926、`realistic` 84/16850，差异仅来自宿主异步工具就绪）。工作流请求 `2→4`，工作流工具 token 累计（启发式）`minimal` `21944→10418`（-52.5%）、`realistic` `41930→12609`（-69.9%）；未激活直调执行 `guardEcho`：baseline/pass=1、progressive=0。完整矩阵 `156/156` 检查通过。
- **评估驱动修复**：`primeSessionRestriction` 在 `agent/created` 首步捕获前同步施加 restrict（首请求即缩减）；`hostExemptNames`/`observedHostNames` 识别宿主 own 层工具并消除守卫/E-03 误报；`seenHostNames` + `appliedDenyKey` 幂等 + `hostUniverseKey` 过滤 exempt 消除 `web_fetch` 异步就绪引发的 `tools/change`→重施 deny 反馈回环与约 2 秒周期震荡。
- **质量与验证（先沙箱后真机）**：18 个测试文件 225 条单测通过（新增 `test/v121.test.ts` 5 条）；覆盖率 Stmts 90.66% / Branch 83.91% / Funcs 92.75% / Lines 94.39%；`pnpm run gate` 全绿（130 文件格式、85 文件 lint 0 warning、compat/selfcheck 22 项、typecheck、build、pack:check、docs:check 26 篇 0 warning、release:check 51 个闭包文件）；先沙箱 `e2e:sandbox` **35/35**（`policy=progressive baseTokens=1296 saved=11103`），后真机 `verify:real` **34/34**（`1.21.0/1.21.0`、`baseTokens=1119`、`saved=11342`、工具池 38、`self.version=1.21.0 tools=2`）；`client.js` 299.3 KB（≤320 KB）；新增并纳入 manifest 的 `17-安装对比评估报告.md`，文档集共 26 篇同步 v1.21。

## v1.20 渐进式披露与按需发现摘要

v1.20（`feature/DSH-30-v120-progressive-disclosure`，`API_VERSION` 升至 `1.20.0`）围绕本插件核心定位“动态获取 DSH 宿主工具、按需加载、渐进式披露（避免宿主注入无用工具浪费 token）”补齐默认闭环：将 `unmanagedPolicy` 默认改为 `progressive`，为无 manifest 的真实宿主工具提供动态推断/自动常驻核心/`gateway_tools` 搜索与激活，并统一 camelCase 工具名契约与宿主变化重施机制。`engines.dsh` 仍为 `>=0.2.3-alpha.2` 且不设上界。

- **默认渐进披露**：`unmanagedPolicy` 新增 `progressive` 默认值，保留 `pass-through`/`deny` 显式回退；已显式保存 `pass-through` 的旧配置保持原值。新增 `discoveryToolEnabled`（默认 `true`）与 `autoBaseEnabled`（默认 `true`）。
- **动态推断与 autoBase**：`src/pool/derive.ts` 为未纳管工具动态推断标签（≤8，不推断 `destructive`）、关键词（≤12）与风险（仅名称高风险词元/显式 `destructive`）；无显式/提示 base 时自动常驻只读发现核心（`read`/`file`/`search`，排除 `write`/`shell`/`destructive`，≤6，内部入口豁免 `maxBaseTools`）；`allowEmptyBase=false` 兜底跳过 `isManualOnly`。
- **`gateway_tools` 发现入口**：`progressive && discoveryToolEnabled` 时注册 `gateway_tools`（`search`/`list`/`activate`/`status`），严格参数校验、大小写不敏感唯一匹配、逐项激活状态机、排除内部/不可用/已禁止/作用域外工具；输出经 `renderJsonBounded` 保证合法 JSON ≤4000；审计 `discovery_activate` 与指标 `discovery_activate_total{result}`。
- **命名契约与宿主变化**：统一 `TOOL_NAME_RE=/^[a-z][A-Za-z0-9_.-]{0,63}$/` 与 camelCase 拆词；`hostUniverseKey` 重施 restrict、`tools/change` 去重防回环、disabled/observe-only 立即恢复、overflow fail-closed。
- **可观测与界面**：总览显示策略 Badge、常驻 token 估算、预计节省（数值+百分比）与 `deferLoading`；会话显示可见数与节省比例；工具池/工作空间未纳管工具显示“动态托管”；工作空间本地预览采用服务端 `baseCandidate`。
- **质量与验证（先沙箱后真机）**：17 文件 220 条单测；覆盖率 Stmts 90.76% / Branch 84.34% / Funcs 92.41% / Lines 94.37%；`pnpm run gate` 全绿；沙箱 `e2e:sandbox` **35/35**（`policy=progressive baseTokens=1296 saved=11103`）；真机 `verify:real` **34/34**（`baseTokens=1119 saved=11342`、`self.version=1.20.0 tools=2`）；真实宿主隔离 UI 探针 **13/13**（89 工具 0 未归属、`gateway_tools` 动态托管、总览预计节省 `22213 · 93%`、4 s 静默 0 mutation、480 px 无溢出、无控制台错误）；`client.js` 299.3 KB（≤320 KB）；25 篇文档同步 v1.20。

## 8. 变更记录

| 版本    | 日期       | 说明                                                                                                                                                                                                                                                                                                 |
| ------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1.44   | 2027-01-02 | 收口 v1.44 闭环对账与前端工作流体验：修复 removed×动态/手工解锁对账短路与 manualActivated 清理、求解器未纳管 deny 口径（SESSION_ADD_UNMANAGED/UNMANAGED_DENIED）、PUT 保存即收紧宿主 restrict，新增总览 5 步闭环工作流与当前会话内嵌最小工具集编辑器及多项前端缺陷/样式修复（文档 40）；文档集 49 篇 |
| v1.43.1 | 2026-01-01 | 复核真实 DSH 0.4.0-rc.2 官方契约与能力探测，确认 v1.42/v1.43 修复无需代码变更，隔离 DSH_HOME 真机 37/37 通过；文档集 48 篇同步版本                                                                                                                                                                   |
| v1.43   | 2026-01-01 | 收口会话最小工具集与动态放行闭环、PUT 清理陈旧激活与队列、deny 清理手工激活、持久化交集校验、客户端编辑会话域隔离、标题栏最近主会话来源修正与热路径零宿主回读优化（文档 39）；文档集 48 篇                                                                                                           |
| v1.42   | 2026-12-29 | 同步 v1.42 多会话并发安全：全局单监听按 Agent 路由、跨会话隔离与微任务 restrict 防重入、回调异常隔离与生命周期释放（文档 38）；文档集 47 篇                                                                                                                                                          |
| v1.41   | 2026-12-28 | 同步 v1.41 首次 `NOT_ACTIVE` 后即时放行、动态配额上限扩展与会话可见域闭环（文档 37）；文档集 46 篇                                                                                                                                                                                                   |
| v1.40   | 2026-12-27 | 同步 v1.40 会话栏入口、当前会话独立抽屉、会话面板分区与主面板会话定位；文档集 45 篇                                                                                                                                                                                                                  |
| v1.39   | 2026-12-27 | 同步 v1.39 会话级最小工具集配置、PUT 路由与工作空间会话编辑器；文档集 45 篇                                                                                                                                                                                                                          |
| v1.38   | 2026-12-27 | 同步 v1.38 会话身份、宿主工作空间 v3 同步、成员投影与最小工具集求解器基线（文档 34）：新增不透明 sessionRef、会话只读路由与 9 条测试，全量 51 测试文件 377 用例                                                                                                                                      |
| v1.37   | 2026-12-25 | 同步 v1.37 第七批测试/脚本/评估探针大文件治理与宿主夹具复用基线（文档 33）：全仓代码文件 ≤ 500 行，测试 48 文件 356 用例，新增 12 条护栏与事件桥测试                                                                                                                                                 |
| v1.36   | 2026-12-25 | 同步 v1.36 第六批核心/工作空间/工具池/入口大文件分层拆分基线（文档 32）：src 全量 TS/TSX ≤ 500 行，新增 7 条护栏测试                                                                                                                                                                                 |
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
| v1.24   | 2026-12-23 | 新增 v1.24 去硬预算与开放准入摘要：默认 open 准入、官方只读核心最小注入、隐藏调用精确反馈、deactivate 释放、宿主豁免与首步预置；同步 21 文件 253 条测试基线                                                                                                                                          |
| v1.23   | 2026-12-23 | 预设作用域全链路闭环与 PTC 投影直通                                                                                                                                                                                                                                                                  |

| 版本  | 日期       | 变更                                                                                                                                                                                                                                                                                                                                                                 |
| ----- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1.22 | 2026-12-23 | v1.22 文档集同步：新增 18-预设感知工作集与动态预算，共 27 篇，契约与验证基线同步                                                                                                                                                                                                                                                                                     |
| v1.21 | 2026-12-22 | 新增 v1.21 摘要：真实宿主安装 A/B 评估台（三臂 × 两集 × 3 次、156/156 检查）、首步 restrict 预置、hostExempt/observedHost 守卫与 E-03 保守化、restrict 幂等防回环、18 文件 225 条单测、gate 全绿、先沙箱 35/35 后真机 34/34、26 篇文档与 17 号评估报告                                                                                                               |
| v1.20 | 2026-12-22 | 新增 v1.20 摘要：默认渐进披露、动态推断与 autoBase、`gateway_tools` 发现/激活、camelCase 契约、重施 restrict、token 节省观测与 220 条测试基线                                                                                                                                                                                                                        |
| v1.19 | 2026-12-22 | v1.19 总览同步：动态宿主插件目录（不内置静态清单）、`/pool/plugins`、无静态表动态归属、服务晚就绪生命周期、UI 元数据/筛选/滚动/响应式、先沙箱 33/33 后真机 31/31 与 UI 9/9                                                                                                                                                                                           |
| v1.18 | 2026-12-22 | 同步 v1.18 文档集总览：界面闪烁根因修复与静默轮询、GitHub 信息卡片增强、第三方插件动态归属 0 未归属（188 条测试基线）                                                                                                                                                                                                                                                |
| v1.17 | 2026-12-21 | 同步 v1.17 文档集总览：工具池按插件分组与分页、宿主工作区只读同步、审计服务端查询/统计/导出、GitHub 入口卡片与 178 条测试基线                                                                                                                                                                                                                                        |
| v1.16 | 2026-12-21 | 同步 v1.16 文档集总览：官方 configEditor 配置持久化与热重载、包面与 CI 发布成熟度、500 工具性能基准与 159 条测试基线                                                                                                                                                                                                                                                 |
| v1.14 | 2026-12-21 | 同步 v1.14 审计迭代文档集：官方展示元数据（locale/icon）、ModuleLoader meta 样式通道、主题语义 token 与宿主 API 结构化拒绝对齐                                                                                                                                                                                                                                       |
| v1.15 | 2026-12-21 | 同步 v1.15 面板迭代文档集：独立滚动容器、分页纯函数与组件、工具池/审计客户端分页与表格容器横向滚动、跨标签快捷入口与预筛选联动、UTF-16 排序静态约束；25 篇文档与 `doc-manifest.json` 升级 v1.15                                                                                                                                                                      |
| v1.13 | 2026-12-21 | v1.13 审计迭代文档集同步（10 文件 138 条单测含 fast-check 属性测试；工作空间放宽延迟/收紧即时、配置热更新保视图、工具池 50 ms 轮询兜底与工具注销 denied 清理、session/event 订阅）                                                                                                                                                                                   |
| v1.12 | 2026-12-21 | v1.12 审计迭代：`dsh-plugin-anicgate@1.12.0`（API_VERSION `1.12.0`，宿主上界开放）；工作空间空观察项移除/删除前清理与 DELETE `summary` 契约、存储锁 deadline 与 25 ms 退避（目录占位不忙等）、池缩容按登记序裁剪与旧溢出可见性一致、`synonyms`/`toolKeywords` 严格校验与 `storeDir` 控制字符拒绝、会话手动禁用上限固定 64；9 文件 131 条单测、沙箱 20/20、真机 22/22 |
| v1.11 | 2026-12-21 | v1.11 审计迭代：`dsh-plugin-anicgate@1.11.0`（API_VERSION `1.11.0`，宿主上界开放）；池整批替换/关键词重算/归属切换可用性重置、目录切换解绑、PTC `overBudget` 有效预算、档案删除快照清理、初始化失败重试、远程 host 缺 cwd 防护、`unlockPolicy` 同构、ETag 304 竞态修复；9 文件 124 条单测、沙箱 20/20、真机 22/22                                                    |
| v1.8  | 2026-12-20 | v1.8 审计加固：工作空间切换重置解锁集（P-08）、反馈队列暂态保留（U-02）、未纳管 deny 对账（U-01）、resolveBase 显式优先与 hint 过滤、`guidance`/`deferLoading` 观测、配置范围单一来源、桥热禁用/Host 归一化/错误 `errors`/预览路由（16 条逻辑路由）；同步 88 测试与 v1.8 实测口径                                                                                    |
| v1.9  | 2026-12-20 | v1.9 可靠性与 UX 深化：闲置自动降级、并发写串行、存储硬上限、协议感知同源端口、降级指纹稳定与半开恢复、`statusToolEnabled` 热切换、配置草稿保护/服务端预览去抖/焦点陷阱/aria-live/响应式；同步 102 测试与 25 篇文档 v1.9 口径                                                                                                                                        |
| v1.6  | 2026-12-20 | 官方/社区知识库对齐：入口四件套与标准 `./types` 导出、预发布 peer 双声明（peer + devDependencies）、React 19 统一、slot 稳定组件、HMR 清理与入口测试（8 文件 72 条）、新增 v1.6 落地摘要与 1.6.0 版本口径。                                                                                                                                                          |
| v1.5  | 2026-12-20 | 同步 v1.5 加固基线：工作空间模式语义（inherit 忽略 pinned/denied/scope/auto-pull）、工具池可用性缓冲与宿主标签保护、用量 v2 按工作空间隔离、适配器降级半开探测与 E-03 回读校验、桥接读写分离限流与文档口径对齐。                                                                                                                                                     |
| v1.1  | 2026-12-20 | 目录树增 09/10；新增技术栈速览与网关标准用语；补充维护约定                                                                                                                                                                                                                                                                                                           |
| v1.2  | 2026-12-20 | 目录树扩至 17 篇网关端 + `doc-manifest.json` + `check-docs.mjs`；技术栈改公共子集口径与 0.3.0-rc.2 宿主基线；阅读路径按角色重排并加入 11～16；术语表新增 `keywords`、`revision` 高水位、双层拒绝、`explain`、会话索引、半开自愈、公共子集、未作用域；维护约定升级为治理规则（元信息、链接、禁用词、变更流程、新增/废弃）；状态表同步 v1.2                            |
| v1.3  | 2026-12-20 | 工作空间最小工具集：一页看懂图增工作空间/seed；目录树注记工作空间模块、面板页、5 条新路由与运行时数据目录；阅读路径更新 04 §6.1/14 §3.5；术语表新增 10 个术语（工作空间、pinned、eligible/denied、`E(w)`、seed、inherit、自动拉取、采纳/抑制、degraded）；状态表同步 v1.3（V1～V23、插件端职责边界）                                                                 |
| v1.4  | 2026-12-20 | 落地对齐：状态表升级 v1.4；补 v1.4 实现落地摘要（64 单测、自包含 IIFE 177 KB、沙箱 20/20、真机 22/22）；技术栈速览补全 6 个脚本；面板页路径改为 `pages/Workspaces.ts`；宿主基线补 0.3.0-rc.4 真机实测                                                                                                                                                                |
| v1.7  | 2026-12-20 | 单包重构：统一为 `dsh-plugin-anicgate` 单包（根 `package.json` + `src/` + `client.js`），根入口合并网关核心与内嵌 HTTP 桥，根 `Config` 新增嵌套 `bridge` 子树；工程路径、双包引用、测试与发布口径同步 v1.7。                                                                                                                                                         |
| v1.9  | 2026-12-20 | v1.9 可靠性与体验深化：`dsh-plugin-anicgate@1.9.0`（API_VERSION `1.9.0`，宿主上界开放）；修复并发写、存储边界、池序与指纹稳定、闲置自动降级、同源端口、配置/工作空间页面 UX；8 文件 102 条单测、沙箱 20/20、真机 22/22                                                                                                                                               |
| v1.10 | 2026-12-21 | v1.10 审计加固：`dsh-plugin-anicgate@1.10.0`（API_VERSION `1.10.0`，宿主上界开放）；`ready()` 预热/dispose 静默、建议生命周期原子提交、`NOT_ACTIVE`/反馈队列、`saved`/`deniedBy`、预览同构与面板体验修复、池快照冻结/高水位回收、符号链接拒绝、`host.cwd` 远程发现、静态规范测试；9 文件 124 条单测、沙箱 20/20、真机 22/22                                          |
