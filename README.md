# dsh-plugin-anicgate（ANIC Gate 工具网关）

> 单包 DSH 插件：**工作空间最小工具集 + 渐进披露 + 动态筛选 + 缓存优先**，并内置只读优先的 React 运维面板与宿主侧 HTTP 桥。
>
> 官方宿主基线：`@deepseek-ai/dsh-tools` / `dsh-agent` / `dsh-llm` 0.3.0-rc.2 类型核查；最低声明 `engines.dsh: ">=0.2.3-alpha.2"`（不设宿主版本上界）；v1.4/v1.7/v1.8/v1.9/v1.10/v1.11/v1.12 已在真实 DSH 0.3.0-rc.4 桌面宿主完成沙箱与真机验证。

## 特性

- **最小工具集**：按工作空间（目录派生规范键）维护三态工具矩阵（允许 / 常驻 pinned / 禁止 denied）、scope 收窄与自动拉取建议；新会话以 seed 集（pinned ∪ base ∩ 可用 ∩ 可允许）启动。
- **渐进披露 + 动态筛选**：首步只暴露最小集合，按硬规则与意图信号增量解锁候选；隐藏工具经 `tools/pre-execute` 早拒 + `guard` 终拒双层拦截（0.3 兼容）。
- **缓存优先**：对可见工具集合与 schema 做稳定指纹，减少无意义变更以命中模型提供方前缀缓存；工具调用触发解锁时按策略延迟/合并。
- **工作空间隔离**：工作空间策略、自动拉取与用量统计保存在 `<DSH_HOME>/tool-gateway/`（原子写 + `.bak` + 校验和 + 单写队列），默认不触碰宿主其他数据。
- **运维面板**：六标签（Overview / Workspaces / Pool / Session / Audit / Config），支持策略矩阵、预览、乐观锁保存（`If-Match`）、审计与只读解释；面板失败仅丢 UI，不影响网关策略。
- **安全边界**：HTTP 桥仅本机回环 + 同源 + 桌面标记校验（加密 socket 默认端口感知与严格 JSON Content-Type）；写路由令牌桶限流；请求体上限、超时、统一错误码信封与可选字段路径 `errors`；`bridge.enabled=false` 热禁用即时 503；工作空间存储 1 MiB/128 档案硬上限、`lstat` 拒绝符号链接与非普通文件、POSIX `0700/0600` 权限；GET 304 在途缓存失效时无条件重取（v1.11）；词表超量/非法键/控制字符拒绝（v1.12）。

## v1.12 审计迭代摘要

v1.12（`feature/DSH-22-audit-v112`）在保持 `engines.dsh` 无上界与协议向后兼容的前提下，完成以下闭环巩固（`API_VERSION` 升至 `1.12.0`，仅新增可选字段 `WorkspaceResult.summary`）：

- **工作空间生命周期**：切换目录/会话结束时空观察项一律移除，删除档案前清理同键空观察项，避免删除后复活为未配置“幽灵工作空间”；无活跃会话时 DELETE 通过 `WorkspaceResult.summary` 返回已删除档案摘要（HTTP 200 + WorkspaceSummary，不再误报 404）。
- **存储锁健壮性**：锁重试每轮检查 deadline，`lstat`/`unlink` 失败或锁路径被旧目录占位时统一 25 ms 退避直至 `lock-timeout`，修复无界忙等与事件循环阻塞。
- **工具池缩容**：`maxPoolTools` 热调低立即按登记序裁剪既有记录并重算溢出集，调高后按宿主顺序补回；旧 `activeSet` 中的溢出工具在非 `pass-through` 条件下同步移出可见集，与 `hiddenCallVerdict`/宿主 deny 集一致。
- **配置与安全**：`synonyms`/`toolKeywords` 拒绝超量词表（不再静默截断），严格校验键格式、词长与控制字符；`workspace.storeDir` 拒绝控制字符；会话手动禁用上限固定 `SESSION_MAX_DENIED=64`，与 `workspace.maxDeniedTools` 解耦。
- **质量**：9 文件 131 条单测全过（新增 7 条回归与校验断言）、`vp check` 0 error / 0 warning、`typecheck` 双 tsconfig、`gate` 全绿、沙箱 20/20、真机 22/22（`version/apiVersion=1.12.0`）；docs 25 篇同步 v1.12。

## 单包结构（v1.12 审计迭代）

| 路径                                                                                                   | 说明                                                                                                                        |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                                                                                         | 单包 Cordis 入口：仅导出 Loader 四件套 `name`/`inject`/`Config`/`apply`；统一装配网关内核与 HTTP 桥，单次 `ctx.effect` 清理 |
| `src/config.ts`                                                                                        | Schemastery 根配置（`enabled`/`mode`/`workspace`/嵌套 `bridge` 等）与严格校验                                               |
| `src/contracts.ts`                                                                                     | 公共契约类型（经 `exports["./types"]` → `dsh-plugin-anicgate/types` 导出）                                                  |
| `src/policy/` `pool/` `session/` `workspace/` `cache/` `host/` `explain/` `gateway/` `metrics/` `api/` | 网关内核（与 React/DOM 解耦）                                                                                               |
| `src/bridge/`                                                                                          | 同包宿主侧 HTTP 桥（`/api/tool-gateway/*`：10 条注册 / 16 条逻辑路由）                                                      |
| `src/shared/limits.ts`                                                                                 | 配置范围与实体上限单一事实来源（服务端校验与客户端表单共用，零依赖）                                                        |
| `src/client/`                                                                                          | React 19 操作面板（纯 `.ts` + `h()`，构建为根 `client.js`）                                                                 |
| `lib/`                                                                                                 | 构建产物：`index.js`（约 225.9 KB / 231,309 B） / `index.d.ts` / `contracts.js`（136 B） / `contracts.d.ts`                 |
| `client.js`                                                                                            | 浏览器面板产物：自包含 IIFE（`__DSH_PLUGIN_ANICGATE__`，212.6 KB / 217,676 B）                                              |
| `test/`                                                                                                | 9 文件 131 条单测（网关内核 + 面板桥 + 单包入口 / HMR / slot / guidance 观测 / v1.10～v1.12 可靠性与静态规范）              |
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
# 单包（v1.12 分支；合入 main 后可省略 #branch）
dsh plugin --profile desktop add github:xuanyuanchumo/dsh-plugin-anicgate#feature/DSH-22-audit-v112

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
