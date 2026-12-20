# dsh-plugin-anicgate（ANIC Gate 工具网关）

> 单包 DSH 插件：**工作空间最小工具集 + 渐进披露 + 动态筛选 + 缓存优先**，并内置只读优先的 React 运维面板与宿主侧 HTTP 桥。
>
> 官方宿主基线：`@deepseek-ai/dsh-tools` / `dsh-agent` / `dsh-llm` 0.3.0-rc.2 类型核查；最低声明 `engines.dsh: ">=0.2.3-alpha.2"`（不设宿主版本上界）；v1.4/v1.7/v1.8/v1.9 已在真实 DSH 0.3.0-rc.4 桌面宿主完成沙箱与真机验证。

## 特性

- **最小工具集**：按工作空间（目录派生规范键）维护三态工具矩阵（允许 / 常驻 pinned / 禁止 denied）、scope 收窄与自动拉取建议；新会话以 seed 集（pinned ∪ base ∩ 可用 ∩ 可允许）启动。
- **渐进披露 + 动态筛选**：首步只暴露最小集合，按硬规则与意图信号增量解锁候选；隐藏工具经 `tools/pre-execute` 早拒 + `guard` 终拒双层拦截（0.3 兼容）。
- **缓存优先**：对可见工具集合与 schema 做稳定指纹，减少无意义变更以命中模型提供方前缀缓存；工具调用触发解锁时按策略延迟/合并。
- **工作空间隔离**：工作空间策略、自动拉取与用量统计保存在 `<DSH_HOME>/tool-gateway/`（原子写 + `.bak` + 校验和 + 单写队列），默认不触碰宿主其他数据。
- **运维面板**：六标签（Overview / Workspaces / Pool / Session / Audit / Config），支持策略矩阵、预览、乐观锁保存（`If-Match`）、审计与只读解释；面板失败仅丢 UI，不影响网关策略。
- **安全边界**：HTTP 桥仅本机回环 + 同源 + 桌面标记校验（v1.9 协议感知有效端口 + IPv6/坏端口校验）；写路由 Content-Type 校验与令牌桶限流；请求体上限、超时、统一错误码信封与可选字段路径 `errors`；`bridge.enabled=false` 热禁用即时 503；工作空间存储 1 MiB/128 档案硬上限与 POSIX `0700/0600` 权限。

## v1.9 可靠性与 UX 摘要

v1.9（`feature/DSH-19-reliability-ux`）在保持 `engines.dsh` 无上界与对外协议向后兼容的前提下，完成 15 组可靠性与面板体验优化：

- **工作空间闭环**：`idleDemoteDays` 闲置自动降级落地（仅 `source='auto'` 且满期零调用；manual/adopted 免疫；审计 `auto_pull_demoted` + 指标 `auto_pull_demoted_total`）；用量窗口与 7 日限频 off-by-one 修正；`WorkspaceManager` 以 `mutationChain` 串行化全部变更（同 `If-Match` 并发仅一成功其余 `GW-E-609`）；存储 1 MiB/128 档案硬上限、`stat` 守卫回退 `.bak`、逐字段严格校验与 `0700/0600` 权限；scope 正则/上限与 `isTightening` 修正。
- **核心与兼容**：`dispatch-proxy` 保留枚举并按有效模式 `scope-restrict` 执行（`status.gateway.effectiveMode` 显式报告，稳态不重施约束）；适配层降级多步指纹/审计稳定与半开探测成功提交指纹；`hiddenCallVerdict` 顺序对齐 `SUSPENDED` 先于 `UNMANAGED`；配置热改 `workspace.storeDir` 返回 `WORKSPACE_STORE_DIR_RESTART_REQUIRED` 告警并审计；`statusToolEnabled` 支持热切换；池增量 `registrationOrder` 取最大序+1；`pool.overflowNames` 状态输出。
- **桥与面板 UX**：协议感知同源端口比较 + IPv6 方括号/端口范围校验；`PUT /config` 透传 `warnings`；配置页草稿保护（远端变更信息横幅 + 重新载入）、`warnings` toast、`dispatch-proxy` 说明；工作空间页服务端权威预览 150 ms 去抖（失败回退本地）；共用 `useDialogFocus` 焦点陷阱（Tab 循环/Escape/恢复焦点）与 `useId` 标题关联；外壳 `aria-live` 状态播报、模式徽标显示 `mode → effectiveMode`、池超限 `title` 列出忽略工具名；720px/480px 响应式断点与 `:focus-visible` 样式；中英 i18n 5 新键。
- **质量**：8 文件 102 条单测全过、`vp check` 0 error / 0 warning、`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.9.0`）；docs 25 篇同步 v1.9。

## 单包结构（v1.9 可靠性增强）

| 路径                                                                                                   | 说明                                                                                                                        |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                                                                                         | 单包 Cordis 入口：仅导出 Loader 四件套 `name`/`inject`/`Config`/`apply`；统一装配网关内核与 HTTP 桥，单次 `ctx.effect` 清理 |
| `src/config.ts`                                                                                        | Schemastery 根配置（`enabled`/`mode`/`workspace`/嵌套 `bridge` 等）与严格校验                                               |
| `src/contracts.ts`                                                                                     | 公共契约类型（经 `exports["./types"]` → `dsh-plugin-anicgate/types` 导出）                                                  |
| `src/policy/` `pool/` `session/` `workspace/` `cache/` `host/` `explain/` `gateway/` `metrics/` `api/` | 网关内核（与 React/DOM 解耦）                                                                                               |
| `src/bridge/`                                                                                          | 同包宿主侧 HTTP 桥（`/api/tool-gateway/*`：10 条注册 / 16 条逻辑路由）                                                      |
| `src/shared/limits.ts`                                                                                 | 配置范围与实体上限单一事实来源（服务端校验与客户端表单共用，零依赖）                                                        |
| `src/client/`                                                                                          | React 19 操作面板（纯 `.ts` + `h()`，构建为根 `client.js`）                                                                 |
| `lib/`                                                                                                 | 构建产物：`index.js`（约 214.6 KB / 219,739 B） / `index.d.ts` / `contracts.js`（135 B） / `contracts.d.ts`                 |
| `client.js`                                                                                            | 浏览器面板产物：自包含 IIFE（`__DSH_PLUGIN_ANICGATE__`，193.9 KB / 198,506 B）                                              |
| `test/`                                                                                                | 8 文件 102 条单测（网关内核 + 面板桥 + 单包入口 / HMR / slot / guidance 观测 / v1.9 可靠性）                                |
| `scripts/`                                                                                             | 构建、发布面、兼容性、文档、发布闭包、沙箱与真机验证脚本                                                                    |

导出面（仅官方标准键）：

```jsonc
{
  ".": { "types": "./lib/index.d.ts", "default": "./lib/index.js" },
  "./types": { "types": "./lib/contracts.d.ts", "default": "./lib/contracts.js" },
  "./client": { "default": "./client.js" },
  "./package.json": "./package.json",
}
```

## 安装（DSH 桌面端）

尚未发布到 npm 时，可从 GitHub 分支安装：

```bash
# 单包（v1.9 分支；合入 main 后可省略 #branch）
dsh plugin --profile desktop add github:xuanyuanchumo/dsh-plugin-anicgate#feature/DSH-19-reliability-ux

# 本地开发（link 安装，参数为仓库根路径）
dsh plugin --profile desktop add link:<仓库根路径>
```

> 安装后重启 DSH 桌面端即可在侧栏看到「工具网关」入口。单包同时声明 `dsh.bundle.patch` 与 `dsh.client`，一条命令完成 profile layer 安装；数据目录为 `<DSH_HOME 或 ~/.dsh>/tool-gateway`。

## 配置

根 `cordis.patch.yml` 为单层单条，桥配置嵌套在 `config.bridge`：

```yaml
- insert:
    - id: dsh-plugin-anicgate
      name: dsh-plugin-anicgate
      config:
        enabled: true
        mode: scope-restrict
        bridge:
          enabled: true
          maxBodyBytes: 262144
          timeoutMs: 60000
```

- profile 或后层 patch 对同一 `id` 的 `config` 是**整块替换**（非深合并）；运行时修改建议走面板 `PUT /config`（带 `If-Match` 乐观锁）。
- `bridge` 支持 7 个字段：`enabled`、`maxBodyBytes`、`timeoutMs`、`writeRatePerSec`、`writeRateBurst`、`readRatePerSec`、`readRateBurst`；缺省按默认值补齐，非法值拒绝保存。
- 关闭面板：设置 `bridge.enabled: false`（只丢 UI，网关策略照常执行）。

## 开发与验证

```bash
pnpm install
pnpm run gate            # check → compat:check → typecheck → test → build → pack:check → docs:check → release:check
pnpm run e2e:sandbox     # 真实 DSH 宿主 + 临时 DSH_HOME 沙箱 E2E（20 项）
pnpm run verify:real     # 真机集成验证（22 项；不触碰真实 ~/.dsh 工作空间数据）
```

技术栈：TypeScript 7 + Vite+（`vp` 1.9，内置 Vite 8.4 / Vitest 5.1.2 / Oxlint / Oxfmt）+ React 19（宿主注入，不打包）+ 单包工程（无 workspace）。需要 Node ≥ 24.11.0、pnpm 11.x。

## 文档

- [文档总览（两套规范导航与术语表）](./docs/README.md)
- [网关端规范（需求、架构、策略、契约、数学模型、测试、安全、发布等 17 篇）](./docs/网关端规范/00-文档索引.md)
- [插件端规范（工具声明契约、可用性自检、定义精简、标签提示、合规清单 7 篇）](./docs/插件端规范/00-文档索引.md)
- [变更记录](./CHANGELOG.md)

## 兼容性

- `engines.dsh: ">=0.2.3-alpha.2"`，仅设下限、不限制宿主上界；未知未来宿主按能力探测与会话级降级运行。
- 与宿主共享的依赖全部声明为可选 peer 并同步到 `devDependencies`：`@deepseek-ai/cordis`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery` 使用稳定下界 + 已验证预发布线；`react` 固定 `^19.3.1`（DSH 0.2.3-alpha.2 起宿主统一提供 React 19）。
- 社区清单 `dsh-plugin.json` 为 0.15 格式（`manifestVersion`、`facets.host` + `facets.client`、4 项最小权限、`x-host-compat.policy = "open-ended"`）。

## License

MIT © [xuanyuanchumo](https://github.com/xuanyuanchumo)
