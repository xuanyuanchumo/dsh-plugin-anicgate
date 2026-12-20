# dsh-tool-gateway-client

`dsh-tool-gateway` 的宿主侧 HTTP 桥 + 浏览器 React 面板。

- 仓库：<https://github.com/xuanyuanchumo/dsh-plugin-anicgate>　|　作者：[@xuanyuanchumo](https://github.com/xuanyuanchumo)　|　问题反馈：<https://github.com/xuanyuanchumo/dsh-plugin-anicgate/issues>
- 完整文档集：[docs/README.md](../../docs/README.md)

## 组成

- **宿主侧桥**（`src/index.ts`、`src/http.ts`、`src/routes.ts`、`src/service.ts`）
  - 通过 `ctx.get('webServer', false)` 探测宿主 Web 服务；缺失时静默跳过，不影响网关。
  - 路由注册采用单对象 `webServer.register({ kind, path, auth: 'anonymous', handler })`：**9 条 exact + 1 条 `/workspaces` prefix**，覆盖 15 条逻辑路由。
  - 服务通过 `ctx.get('toolGateway', false)` 按请求惰性解析（结构化鸭子类型，不跨包 import 契约）；服务缺失返回 503 `GW-E-604`。
  - 安全：仅 loopback（127.0.0.0/8、::1、::ffff:127.x）；Host 白名单（localhost / 127.x / [::1]）；同源校验（`Sec-Fetch-Site` 同源/无、`Origin` 与 Host 同源或 `dsh-app://app`）；无 Origin 的写请求要求桌面标记头 `x-dsh-tg-desktop: 1`；写路由要求 `Content-Type: application/json`（POST/PUT）、请求体 ≤ `maxBodyBytes`（默认 256 KiB）、令牌桶限流（默认 10/s 突发 20）→ 429 + `Retry-After`；统一安全响应头（nosniff / DENY / no-referrer / same-origin）。
  - 读接口 ETag / `If-None-Match` → 304；修订接口（`/config`、`/workspaces/:idx`）ETag 为 `"<revision>"`，写接口强制 `If-Match`（缺失 400 `GW-E-601`，过期 409 `GW-E-605/609`）。
- **浏览器面板**（`src/client/**`，打包为 `client.js` IIFE）
  - 经 `window.__ModuleLoader__.load({ id: 'dsh-tool-gateway-client', factory(require) })` 注册；React 19（peer `^19.3.1`）由宿主 `require('react')` 注入，bundle **不打包 React**；入口仅导出 Loader 四件套，`exports` 使用标准键（`.`、`./client` 对象形式、`./package.json`）。
  - 注册 `sidebar.panellist`（「工具网关」）与 `main`（key `tool-gateway`）两个 slot；可选消费宿主 `locale` 服务（命名空间 `dsh.tool-gateway`，缺省内置中英字典）。
  - 六个标签页：总览 / 工作空间 / 工具池 / 当前会话 / 审计 / 配置；2s 轮询（页面隐藏暂停、连续失败 3 次退避至 30s）、内存 ETag 缓存 304、无乐观更新、草稿脏检查与 `beforeunload`、工作空间虚拟滚动键盘操作、409 冲突保留草稿、解释抽屉、Toast。
  - 仅使用宿主 `--dsw-*` 主题变量；样式与逻辑失败只丢 UI。

## 路由一览（15 条逻辑路由）

| 方法               | 路径                                               | 说明                                             |
| ------------------ | -------------------------------------------------- | ------------------------------------------------ |
| GET                | `/api/tool-gateway/status?session=s<N>`            | 网关状态与当前会话视图                           |
| GET                | `/api/tool-gateway/sessions`                       | 会话列表                                         |
| GET                | `/api/tool-gateway/pool?limit=&q=&state=&session=` | 工具池条目（服务端上限 500）                     |
| GET                | `/api/tool-gateway/explain?session=s<N>&tool=`     | 工具解释链                                       |
| POST               | `/api/tool-gateway/unlock` · `/deny` · `/undeny`   | 手动动作，body `{ session?, tool }`              |
| GET                | `/api/tool-gateway/audit?limit=&kind=`             | 审计事件（上限 500）                             |
| GET / PUT          | `/api/tool-gateway/config`                         | 配置信封；PUT 需 `If-Match`                      |
| GET                | `/api/tool-gateway/workspaces`                     | 工作空间摘要列表                                 |
| GET / PUT / DELETE | `/api/tool-gateway/workspaces/w<N>`                | 详情 / 补丁 / 恢复继承；PUT/DELETE 需 `If-Match` |
| POST               | `/api/tool-gateway/workspaces/w<N>/suggestions`    | 采纳/忽略自动拉取建议 `{ tool, action }`         |

统一响应信封：成功 `{ ok: true, data }`；失败 `{ ok: false, code, message }`（固定英文文案，不回显输入）。

## 配置

| 键                | 默认     | 约束           | 说明                             |
| ----------------- | -------- | -------------- | -------------------------------- |
| `enabled`         | `true`   | boolean        | 关闭后不注册任何路由             |
| `maxBodyBytes`    | `262144` | 1024 – 4194304 | 请求体上限（413 `GW-E-602`）     |
| `timeoutMs`       | `60000`  | 100 – 120000   | 单请求处理超时（503 `GW-E-604`） |
| `writeRatePerSec` | `10`     | 1 – 1000       | 写请求令牌桶速率                 |
| `writeRateBurst`  | `20`     | 1 – 2000       | 写请求突发容量                   |

## 构建

```bash
pnpm run build   # 根目录：先 vite 生成 IIFE bundle → 包装 ModuleLoader → vp fmt → vp pack + tsc
```

产物：`lib/index.js`（宿主侧桥，ESM，宿主包 external）、`lib/index.d.ts`、`client.js`（浏览器面板，≤ 320 KB 未压缩）。`lib/client-bundle/` 为中间产物，不进入发布闭包。

## 兼容性

- `engines.dsh: >=0.2.3-alpha.2`（只设下限、无上界）；`peerDependencies.react: ^19.3.1` 且同步在 `devDependencies`（宿主 0.2.3-alpha.2 起只提供 React 19，不再支持 React 18；运行时由宿主模块表提供，do not bundle）。
- 已验证宿主：`0.3.0-rc.4`。可选服务（`webServer`、`slots`、`locale`、`toolGateway`）缺失时逐面降级：无 `webServer` 不注册路由；无 `slots` 不挂 UI；无 `locale` 用内置中英字典；无 `toolGateway` 返回 503。

## 开发

```bash
pnpm run typecheck
pnpm run test
pnpm run build && pnpm run pack:check
```
