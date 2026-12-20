# dsh-plugin-anicgate

DSH（DeepSeek Harness / Cordis）工具网关工作区：以「**渐进披露 + 动态筛选 + 缓存优先**」为核心理念，按会话工作空间控制模型可见工具集的独立插件方案。

- 仓库：<https://github.com/xuanyuanchumo/dsh-plugin-anicgate>
- 作者：[@xuanyuanchumo](https://github.com/xuanyuanchumo)
- 许可：MIT

## 包含内容

| 路径                                               | 说明                                                                                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/gateway`](./packages/gateway/README.md) | `dsh-tool-gateway`：策略内核、工具池、工作空间最小工具集、用量统计、宿主适配与契约导出（`./types`）                                                        |
| [`packages/client`](./packages/client/README.md)   | `dsh-tool-gateway-client`：宿主侧 HTTP 桥 + 浏览器 React 19 面板（`client.js` 自包含 IIFE，180.1 KB）                                                      |
| [`docs`](./docs/README.md)                         | 完整规范与设计文档集（25 篇：插件端规范 7 篇 + 网关端规范 17 篇 + 总览），覆盖需求、架构、策略、数学、数据结构与算法、契约、测试、面板交互、安全、发布运维 |
| [`scripts`](./scripts)                             | 零依赖门禁与真实宿主验证脚本（打包、兼容、发布闭包、沙箱 E2E、真机集成）                                                                                   |

## 核心能力

- **工作空间最小工具集**：按项目目录维护 `pinned`（常驻）/ `denied`（禁止）/ `eligible`（可选）三态矩阵与 `scope` 范围；支持自定义与继承默认模式。
- **渐进披露与动态筛选**：新会话仅下发最小 seed，按需通过关键词/标签打分渐进解锁，受工具数与 Token 预算约束。
- **缓存优先**：工具定义指纹驱动池视图缓存，稳定快照避免重复计算；每步决策带解释链。
- **自动拉取**：按工作空间隔离的调用统计（schema v2）产出建议或自动晋升，支持冷却与每周限频。
- **宿主兼容**：`engines.dsh >= 0.2.3-alpha.2` 不设上界；能力探测与 `restrict` / `guard` / `pre-execute` 降级链、半开恢复与 E-03 回读校验。
- **安全面板桥**：仅回环监听、同源/桌面标记头校验、读写分离令牌桶限流、`If-Match` 乐观锁、固定错误信封。
- **官方/社区插件规范对齐（v1.6）**：函数入口仅导出 Loader 四件套（`name`/`inject`/`Config`/`apply`）、标准导出键（`./types`、`./client` 对象形式）、peer 预发布范围与 devDependencies 双声明、React 19（`^19.3.1`）、slot 稳定组件与入口/HMR 清理测试（8 文件 72 条单测）。

## 快速开始

环境要求：Node.js >= 24.11.0、pnpm 11.20.0。

```bash
pnpm install
pnpm run gate            # 格式/lint、兼容守卫、三 tsconfig 类型检查、单测、构建、打包、文档与发布闭包
pnpm run e2e:sandbox     # 真实 DSH 宿主 + 临时 DSH_HOME 沙箱 E2E
pnpm run verify:real     # 真实 DSH 0.3.0-rc.4 桌面宿主集成验证
```

在 DSH profile 中安装（与面板桥一起使用体验最佳）：

```bash
dsh plugin --profile web add dsh-tool-gateway dsh-tool-gateway-client
```

## 文档入口

- [文档集总览](./docs/README.md)
- [插件端规范索引](./docs/插件端规范/00-文档索引.md)
- [网关端规范索引](./docs/网关端规范/00-文档索引.md)

文档集修改后运行 `node docs/check-docs.mjs` 校验清单、版本行、链接与禁用词。
