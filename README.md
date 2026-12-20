# dsh-plugin-anicgate（ANIC Gate 工具网关）

> 单包 DSH 插件：**工作空间最小工具集 + 渐进披露 + 动态筛选 + 缓存优先**，并内置只读优先的 React 运维面板与宿主侧 HTTP 桥。
>
> 官方宿主基线：`@deepseek-ai/dsh-tools` / `dsh-agent` / `dsh-llm` 0.3.0-rc.2 类型核查；最低声明 `engines.dsh: ">=0.2.3-alpha.2"`（不设宿主版本上界）；v1.4/v1.7/v1.8 已在真实 DSH 0.3.0-rc.4 桌面宿主完成沙箱与真机验证。

## 特性

- **最小工具集**：按工作空间（目录派生规范键）维护三态工具矩阵（允许 / 常驻 pinned / 禁止 denied）、scope 收窄与自动拉取建议；新会话以 seed 集（pinned ∪ base ∩ 可用 ∩ 可允许）启动。
- **渐进披露 + 动态筛选**：首步只暴露最小集合，按硬规则与意图信号增量解锁候选；隐藏工具经 `tools/pre-execute` 早拒 + `guard` 终拒双层拦截（0.3 兼容）。
- **缓存优先**：对可见工具集合与 schema 做稳定指纹，减少无意义变更以命中模型提供方前缀缓存；工具调用触发解锁时按策略延迟/合并。
- **工作空间隔离**：工作空间策略、自动拉取与用量统计保存在 `<DSH_HOME>/tool-gateway/`（原子写 + `.bak` + 校验和 + 单写队列），默认不触碰宿主其他数据。
- **运维面板**：六标签（Overview / Workspaces / Pool / Session / Audit / Config），支持策略矩阵、预览、乐观锁保存（`If-Match`）、审计与只读解释；面板失败仅丢 UI，不影响网关策略。
- **安全边界**：HTTP 桥仅本机回环 + 同源 + 桌面标记校验（Host 小写化并去除默认端口后比较）；写路由 Content-Type 校验与令牌桶限流；请求体上限、超时、统一错误码信封与可选字段路径 `errors`；`bridge.enabled=false` 热禁用即时 503。

## v1.8 审计加固摘要

v1.8（`feature/DSH-18-audit-hardening`）在保持 `engines.dsh` 无上界与对外协议向后兼容的前提下，补齐 16 项策略/工作空间/宿主观测/桥安全缺口：

- **策略闭环**：工作空间切换丢弃旧空间解锁集（P-08）；`unmanagedPolicy=deny` 对账未纳管工具（U-01）；反馈队列暂态阻断候选保留到下一步（U-02）；`resolveBase` 显式优先、过滤 `destructive/manual/unmanaged` hint、按 `pluginId→name` 排序、空 base 回退 `P_av` 并记 `EMPTY_BASE_FALLBACK`（A3）。
- **宿主能力观测**：只读解析 `ToolDefinition.guidance`（字符串或函数）计入摘要/token 估算，不可读记 `guidance_unmeasured_total`；`deferLoading` 首见记 `defer_loading_observed` 并置能力位；`gateway_status` 按调用方 `agent` 返回会话状态；`dispose()` 写入 `gateway_disposed` 审计。
- **工作空间与健壮性**：池溢出工具在 `pass-through` 下保持可见、`deny` 下拦截；`denied` 有效上限对齐 256；`WorkspaceManager.init()` 并发安全；`UsageTracker.flush()` 失败保留 `dirty` 重试；新增 `POST /workspaces/:idx/preview` 闭环（第 16 条逻辑路由）。
- **桥与配置面板**：`bridge.enabled` 热生效 503；同源 Host 归一化；错误信封 `errors`（仅字段路径，≤30×120 字符，不回显输入）；`src/shared/limits.ts` 统一服务端与客户端配置范围；面板错误提示/上限标注/预留项标注同步。

## 单包结构（v1.8 加固）

| 路径                                                                                                   | 说明                                                                                                                        |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                                                                                         | 单包 Cordis 入口：仅导出 Loader 四件套 `name`/`inject`/`Config`/`apply`；统一装配网关内核与 HTTP 桥，单次 `ctx.effect` 清理 |
| `src/config.ts`                                                                                        | Schemastery 根配置（`enabled`/`mode`/`workspace`/嵌套 `bridge` 等）与严格校验                                               |
| `src/contracts.ts`                                                                                     | 公共契约类型（经 `exports["./types"]` → `dsh-plugin-anicgate/types` 导出）                                                  |
| `src/policy/` `pool/` `session/` `workspace/` `cache/` `host/` `explain/` `gateway/` `metrics/` `api/` | 网关内核（与 React/DOM 解耦）                                                                                               |
| `src/bridge/`                                                                                          | 同包宿主侧 HTTP 桥（`/api/tool-gateway/*`：10 条注册 / 16 条逻辑路由）                                                      |
| `src/shared/limits.ts`                                                                                 | 配置范围与实体上限单一事实来源（服务端校验与客户端表单共用，零依赖）                                                        |
| `src/client/`                                                                                          | React 19 操作面板（纯 `.ts` + `h()`，构建为根 `client.js`）                                                                 |
| `lib/`                                                                                                 | 构建产物：`index.js`（约 204.3 KB / 209,209 B） / `index.d.ts` / `contracts.js`（135 B） / `contracts.d.ts`                 |
| `client.js`                                                                                            | 浏览器面板产物：自包含 IIFE（`__DSH_PLUGIN_ANICGATE__`，184.9 KB / 189,338 B）                                              |
| `test/`                                                                                                | 8 文件 88 条单测（网关内核 + 面板桥 + 单包入口 / HMR / slot / guidance 观测）                                               |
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
# 单包（v1.8 分支；合入 main 后可省略 #branch）
dsh plugin --profile desktop add github:xuanyuanchumo/dsh-plugin-anicgate#feature/DSH-18-audit-hardening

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
