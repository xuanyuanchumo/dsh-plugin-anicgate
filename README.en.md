# dsh-plugin-anicgate (ANIC Gate Tool Gateway)

> Single-package DeepSeek Harness (DSH) plugin: workspace-scoped minimal tool sets, progressive disclosure, dynamic filtering and cache-first visibility control, with a bundled React operations panel and host-side HTTP bridge.
>
> Compatibility: `engines.dsh: ">=0.2.3-alpha.2"` with **no upper bound**; latest contract re-checked against the official docs/types shipped with real DSH 0.4.0-rc.2 while keeping 0.3.0-rc.5 and older 0.2 baseline compatibility; verified on real DSH 0.4.0-rc.2 through v1.44.1 (v1.43.0 and earlier on 0.3.0-rc.5). All optional host services degrade fail-soft.

[中文 README](./README.md) · [Documentation set](./docs/README.md) · [Changelog](./CHANGELOG.md)

## v1.44 closed-loop reconciliation and workflow UX

v1.44 (`feature/v1.44-workflow-ux-closure`, `API_VERSION=1.44.0`) closes the remaining reconciliation and workflow gaps: `decideStep` no longer short-circuits kept `removed` tools that were dynamically or manually unlocked, so they still go through workspace deny/scope, unregister, availability, unmanaged deny and preset-universe reconciliation, and `manualActivated` is cleaned with the same rules and written back atomically; the minimal-toolset solver now matches `unmanagedPolicy=deny` (`UNMANAGED_DENIED` for inherited candidates, `SESSION_ADD_UNMANAGED` conflict for explicit adds); `putSessionToolset` immediately calls `reapplyAfterManual` so the host `restrict` drops removed tools without waiting for the next pre-step. The overview gains a 5-step closed-loop workflow guide (config → workspaces → session → pool → audit/diagnostics with live badges, direct actions and one-click session binding), the session tab embeds the shared minimal-toolset editor plus actionable global-view empty states and an audit shortcut, and the client fixes wrong button variants/legacy `tg-btn-primary`, stale drawer loading text, the misplaced config idle hint and missing CSS for card actions/check rows/empty text/modal message/toast text plus the workflow grid.

- **Tests & docs**: 10 new tests in `test/v144.test.ts` (55 files / 404 cases total, Stmts 88.89% / Branch 82.75% / Funcs 91.48% / Lines 93.17%); new doc 40, 49 docs total (gateway 00–40), version `1.44.0`; gate green, sandbox 39/39, real-machine 37/37 and isolated-profile headless Chrome UI probe 7/7 (1440/480).
- **v1.44.1 release patch**: v1.44.0's Release workflow failed because `SHA256SUMS` still held stale hashes for the two READMEs (final README edits landed after the last `release:check`), so no GitHub Release was created; the `v1.44.0` tag stays untouched, `SHA256SUMS` is recomputed after README/CHANGELOG/docs are final and the package is re-cut as `v1.44.1`, functionally equivalent to v1.44.0.

## v1.43.1 DSH 0.4.0-rc.2 baseline re-check

v1.43.1 re-checks the current real runtime DSH 0.4.0-rc.2: the official bundled types/docs still expose `ToolExecution.agent`, the `tools/pre-execute` waterfall, `ctx.tools.guard()` (evaluated after extensible pre-execute policy) and scoped `restrict`; the v1.42/v1.43 fixes need no code changes. Real-machine integration checks pass 37/37 on 0.4.0-rc.2, and the real desktop profile is pinned to `1.43.1` (`v1.43.0` tag remains the previous baseline).

- **Tests & docs**: 54 test files / 394 cases; 48 docs (gateway 00–39) synced to v1.43.1 status/changelog; gate green, sandbox 39/39 and real-machine 37/37 on 0.4.0-rc.2.

## v1.43 minimal toolset × dynamic release closure and editor isolation

v1.43 (`feature/v1.43-session-override-ux`, `API_VERSION=1.43.0`) closes the interaction between per-session minimal toolsets and v1.41 immediate dynamic release: `removed` only removes a tool from the minimal resident base set and no longer blocks on-demand dynamic unlock or manual unlock; unlocked tools stay active across subsequent pre-steps and workspace switches. Explicit PUT removals clear stale `activeSet`/`feedbackActivated`/`manualActivated`/`feedbackQueue` entries and `deny()` clears manual activation; persisted session-toolset validation rejects overlapping `added`/`removed`; the client editor isolates detail/error/loading and save write-backs by the current `ref`, and header entries update the remembered main session only when the user opens the drawer; `hiddenCallVerdict` short-circuits already-active tools and skips host visible-tool reads for PTC, reducing hot-path host main-thread overhead.

- **Tests & docs**: 5 new tests in `test/v143.test.ts` (54 files / 394 cases total); new doc 39, 48 docs total (gateway 00–39), version `1.43.0`; gate green, sandbox 39/39 and real-machine 37/37 passed.

## v1.42 multi-session concurrency safety and host re-entrancy isolation

v1.42 (`feature/v1.42-multisession-safety`, `API_VERSION=1.42.0`) hardens simultaneous multi-session use against conflicts and DSH host/renderer crash risk: the root plugin context now registers a single `tools/pre-execute` listener and routes each call by the official `ToolExecution.agent`, removing duplicate global listeners that caused cross-session misjudgement and preemption. Per-agent guard/pre-execute callbacks verify agent ownership as defense in depth; v1.41 immediate release after the first `NOT_ACTIVE` now updates in-memory activation synchronously and schedules host `restrict` in a coalesced microtask instead of mutating the host synchronously inside its callback stack; adapter and global callbacks isolate internal errors with metrics/logging, default fail-open, return structured `INTERNAL_ERROR` denials when `failMode=closed`, and keep `next()` errors propagating to the host; the plugin-level listener has an explicit disposer for clean hot-reload/HMR.

- **Tests & docs**: 5 new tests in `test/v142.test.ts` (53 files / 389 cases total); new doc 38, 47 docs total (gateway 00–38), version `1.42.0`; gate green, sandbox 39/39 and real-machine 37/37 passed.

## v1.41 immediate release after first NOT_ACTIVE and dynamic quota expansion

v1.41 (`feature/v1.41-feedback-quota`, `API_VERSION=1.41.0`) keeps the first hidden-call `NOT_ACTIVE` while releasing eligible tools inside the same guard: once feedback is recorded, the tool is marked `activeSet/feedbackActivated`, host restrictions are updated synchronously and the session entry is persisted, so parallel/retried calls and later steps succeed without waiting for the next pre-step. Snapshot-restored `feedbackQueue` entries are validated and released on the first call, workspace switches preserve `feedbackActivated` within the new workspace bounds, and explicitly `deactivated` tools never re-enter candidates. `baseTools`, dynamic promotion, call-count and feedback-queue limits now share a dynamic model (configured value as soft lower bound, demand/pool-size expansion, 4096 hard guardrail), so explicit `baseTools` are no longer truncated by the default 24. Unseen sessions project host root-scope plugin tools (`timeline_*`/`gitkb_*`) into the session universe with `inSessionUniverse`, allowing per-session custom `added` within workspace `scope/denied` hard bounds; test fixtures align `restrict` with the host's official intersection semantics.

- **Tests & docs**: 7 new tests in `test/v141.test.ts` (52 files / 384 cases total); new doc 37, 46 docs total (gateway 00–37), version `1.41.0`; gate green, sandbox 39/39 and real-machine 37/37 passed.

## v1.40 session header entry, current-session drawer and session panel section

v1.40 (`feature/v1.40-session-drawer`, `API_VERSION=1.40.0`) adds the `tool-gateway` entry to the conversation session header utilities following the official DSH 0.3 client slot contracts: clicking opens an independent drawer for the current session only (portal to `document.body`, focus trap, Escape close, focus restore) without switching the main panel; the drawer reuses the shared minimal-toolset editor with workspace, preset and runtime summary. It also adds a `conversation.session.panel.section` section (returns null to hide the title when empty), main-panel current-session positioning via host `useSessions` (`retainedBy.mainView`) and an in-memory opaque ref tracker with fallback to all sessions, plus 30s TTL, single-flight and visibility pause for session detail loading.

- **Tests & docs**: 7 new tests in `test/v140.test.ts` (51 files / 377 cases total); new doc 36, 45 docs total (gateway 00–36), version `1.40.0`.

## v1.39 per-session minimal toolset customization and persistence

v1.39 (`feature/v1.39-session-toolset`, `API_VERSION=1.39.0`) closes the per-session customization loop on top of the inherited preset official toolset: an independent `session-toolsets.json` delta store (checksum, backup fallback, atomic writes, 512-key LRU), `If-Match` optimistic-lock `PUT /session/:ref/toolset`, hot re-evaluation in step decisions with immediate removal for live sessions, and a workspace "Sessions & minimal toolset" editor with zh/en copy. Workspace `scope/denied` stays a hard upper bound and internal entries cannot be removed; `mode=inherit` causes zero behavioral drift.

- **Tests & docs**: 5 new tests in `test/v139.test.ts` (50 files / 370 cases total); new doc 35, 44 docs total (gateway 00–35), version `1.39.0`.

## v1.38 session identity, host workspace v3 sync and minimal-toolset solver

v1.38 (`feature/v1.38-session-identity`, `API_VERSION=1.38.0`) introduces an opaque stable `sessionRef` (`sr_<first 16 hex of sha256>`; raw sessionId/cwd/title/path never exposed) and upgrades host workspace sync to the v3 entity (`defaultEnvironmentId` resolved through `workspaceRegistry.environments.mainDirectory()`, legacy `path` fallback, ordered `getSessionHeaders()` members filtering `subagent`/`side`). Workspace members now merge host-ordered sessions with gateway-observed sessions, and runtime observation/release/auto-pull all use the stable `agentId` instead of temporary `sN`. A pure minimal-toolset solver covers inherited defaults (`resolveBase`), workspace `scope`/`denied` hard upper bounds, internal-tool protection and explicit conflict codes. New read-only routes: `GET /api/tool-gateway/workspaces/:idx/sessions` (paginated members) and `GET /api/tool-gateway/session/:ref` (inherited-default detail; custom overrides land in v1.39). `GatewayStatus` session entries add optional `sessionRef`. New `test/v138.test.ts` (9 tests); total 49 test files / 365 tests; new doc 34, 43 docs synced to v1.38.

## v1.37 seventh-round test/script large-file governance and shared host harness

Remaining >500-line test and evaluation scripts are split along scenario and responsibility boundaries: ten oversized test files (workspace 1682, bridge 1290, core 1242, v119 966, policy 855, v117 769, v124 657, v129 637, v120 572, entry 501 lines) become 20 scenario test files plus 10 single-source `test/helpers/*-fixture.ts` fixtures with explicit `afterEach(cleanupTmpDirs)`; `e2e-sandbox.mjs` (520→375) and `verify-real.mjs` (525→397) share `scripts/lib/host-harness.mjs` (170); `eval-ab.mjs` (857→304) splits into `eval-ab-metrics.mjs` (259) and `eval-ab-runtime.mjs` (307); `eval/probe-plugin/index.js` (556→427) extracts pure request-summary helpers into `lib/request-summary.js` (134). New `test/v137.test.ts` adds 12 guardrail, host-event-bridge and probe-summary tests; all repository TS/TSX/JS/MJS files are now ≤ 500 lines with 48 test files / 356 tests.

## v1.36 sixth-round core/workspace/pool/entry large-file layered split

All remaining >500-line source files are split along domain and responsibility boundaries: the gateway core (2932→118) becomes a ten-file single-inheritance chain (`core-helpers` plus `core-base` through `core-service`); `Workspaces.ts` (994→475) extracts the action factory `workspaces/actions.ts` and a hook-free editor view `workspaces/editor.ts`; the workspace manager (919→250) splits into `manager-base`/`manager-view`; the pool registry (861→156) splits into `pool-base`/`pool-rebuild`/`pool-declare`; and `index.ts` (650→18) becomes the Cordis four-piece shell with `plugin-schema`/`plugin-apply`/`plugin-host`/`plugin-internal-tools`. Public exports, contracts, policy semantics and cleanup ordering are unchanged, and every `src` TS/TSX file is now ≤ 500 lines. New `test/v136.test.ts` (7 tests) locks the line ceiling, inheritance chains, compatibility re-exports, entry shell and version consistency; existing static tests aggregate the new modules.

## v1.35 fifth-round Pool page responsibility split and pure-model/presentation extraction

The Pool page (`Pool.ts`, 854→474 lines) is split along domain boundaries: pure badge/origin mapping and plugin-text localization move to `pool/model.ts`, row and plugin-group presentation to `pool/parts.ts`, and filter toolbar/catalog bar/group controls/session prompt to `pool/toolbar.ts`. The container keeps fetching, polling, focus management, confirm dialog and explain drawer state machines with zero DOM/i18n/callback drift. New `test/v135.test.ts` (5 tests) adds line ceilings, composition/no-duplicate checks, version consistency and pure-model cases.

## v1.34 fourth-round panel page responsibility split and presentation-domain extraction

- **Audit page**: `pages/audit/model.ts` holds time ranges/actors, `Filters`/`FilterKey`, `filterParams`/`eventDetailText`/`formatTime`/`formatIso`; `pages/audit/filter-bar.ts` holds `AuditStats`/`AuditFilterBar` presentational components; `Audit.ts` shrinks 623 -> 360 lines keeping fetch/export/pagination/expand state machine.
- **Config page**: `pages/config/form.ts` holds `ConfigForm` field renderers, base-tool multi-select and grouped form; `Config.ts` shrinks 685 -> 268 lines keeping draft/If-Match save/conflict reload/persistence fallback/save bar.
- **Overview page**: `pages/overview/view.ts` holds `CAP_KEYS`/derived metrics/capability, pool and workspace cards; `pages/overview/budget.ts` holds `BudgetCard`/`StabilityCard`; `Overview.ts` shrinks 596 -> 57 lines keeping config fetch and degraded retry hooks only.
- **Guards**: new `test/v134.test.ts` (5 tests) covers line ceilings for 8 files, page composition/no duplicate implementation, version sync `1.34.0`, `filterParams` boundaries and audit enums/detail/time formatting; `v129` source assertions aggregate `config/form.ts`; new research doc 30, 39 docs synced to v1.34.

## v1.33 third-round common-standard file-size governance and cross-layer re-splitting

- **Bridge route domains**: `src/bridge/route-types.ts`/`route-parsers.ts`/`route-workspaces.ts` hold path constants, method/context/reply types and `BridgeError`, request parameter parsers and workspaces prefix dispatch; `route-table.ts` shrinks 524 -> 250 lines with compatibility re-exports.
- **Derive word-table data domain**: `src/pool/derive-data.ts` holds `STOPWORDS`/`RISKY_TERMS`; `pool/derive.ts` shrinks 524 -> 349 lines with inference/scoring algorithms unchanged.
- **Config three-layer split**: `src/config/types.ts` holds config type contracts, `config/validate.ts` holds key checks, pickers and workspace/bridge section validation; `config.ts` shrinks 895 -> 432 lines and keeps `normalizeConfig`/`exportConfig` with type re-exports.
- **Usage pure model domain**: `src/workspace/usage-model.ts` holds day/hash keys, suppress backoff, auto-pull eligibility and outcome types, `UsageRow`/`sanitizeRow`; `usage.ts` shrinks 511 -> 405 lines and keeps `WorkspaceUsageTracker` with `export *` re-exports.
- **Host owner types/collector split**: `src/host/owner-types.ts` and `host/owner-collect.ts` hold read-only host shapes, plugin ID normalization, comment stripping, fiber evidence collection and candidate aggregation; `plugin-owners.ts` shrinks 668 -> 442 lines and keeps ownership matching with compatibility re-exports.
- **Guards**: new `test/v133.test.ts` (7 tests) covers line ceilings, compatibility re-exports, version sync and bridge parser/derive tables/config validation/usage model/owner collector behavior; new research doc 29 and 38 docs synced to v1.33.

## v1.32 common-standard file-size governance and domain re-splitting

- **Workspace patch pure domain**: `src/workspace/patch.ts` holds `cloneScope`/`validatePatch`/`applyWorkspacePatch`/`isProfileTooLarge`/`isTightening`; `workspace/view.ts` shrinks 642 -> 375 lines and re-exports the patch API.
- **Panel presentation data domains**: `src/client/panel-css.ts` holds `PANEL_CSS`; `src/client/icons.ts` holds `GatewayIcon`/`ExternalLinkIcon`/`GithubIcon`; `client/ui.ts` shrinks 760 -> 495 lines with compatibility re-exports.
- **State codec pure domain**: `src/storage/state-codec.ts` holds snapshot/state interfaces plus `sessionToSnapshot`/`isValidSessionSnapshot`/`sanitizeSessionSnapshot`/`parseStateFile`/`checksumOf`/`snapshotDigest`; `state-store.ts` shrinks 734 -> 377 lines while `StateStore` keeps atomic writes, debounce and cleanup state machine unchanged.
- **Host plugin catalog normalize pure domain**: `src/host/plugin-catalog-normalize.ts` holds catalog caps, localized text/icon sanitization, inventory/bundles/loader aggregation, catalog sanitize and empty catalog; `plugin-catalog.ts` shrinks 631 -> 224 lines and keeps service resolution/timeout collection.
- **Contracts split by domain**: `src/contracts.ts` shrinks 768 -> 11 lines as a barrel over `contracts/core.ts`/`workspace.ts`/`gateway.ts`/`pool.ts`/`audit-config.ts`/`diagnostics.ts` (`API_VERSION` lives in diagnostics); cross-domain imports are `import type` only.
- **HTTP route table pure domain**: `src/bridge/route-table.ts` holds path constants, context/reply types, parameter parsing, workspaces prefix dispatch and `EXACT_GROUPS`/`EXACT_BY_PATH`; `bridge/routes.ts` shrinks 865 -> 372 lines and keeps `createBridge`/`registerBridge`/`bridgeRoutes` with compatibility re-exports.
- **Guards**: new `test/v132.test.ts` (9 tests) covers line ceilings, duplicate-implementation removal, compatibility re-exports, version sync and patch/state-codec/plugin-catalog/route-table/ui/contracts behavior; new research doc 28 and 37 docs synced to v1.32.

## v1.31 second-round file splitting and pure data/validation domains

- **Config defaults domain**: `src/config/defaults.ts` now holds `DEFAULT_SYNONYMS` and default config (`DEFAULT_WORKSPACE`/`DEFAULT_PERSISTENCE`/`DEFAULT_CONFIG`); `src/config.ts` shrinks 1172 -> 898 lines and re-exports the defaults.
- **Pool validation domain**: `src/pool/tool-def.ts` holds manifest/availability validation, `normalizeKeyword`, `buildKeywords` and `HostToolDef`; `src/pool/pool.ts` shrinks 1023 -> 861 lines and re-exports the validation API.
- **i18n data domain**: `messages.zh.ts` / `messages.en.ts` hold the zh/en message tables; `dict.ts` shrinks 1003 -> 84 lines and keeps the locale runtime.
- **Gateway visible-set domain**: `src/gateway/visible-set.ts` holds `computeVisibleSet`/`mergeVisibleNames`/`addPassThroughScopeVisible`/`buildHostUniverseKey`/`buildDenyKey`/`readHostVisibleNamesFromTools`; `src/gateway/core.ts` shrinks 3009 -> 2932 lines with thin delegates and unchanged state writes/side effects.
- **Panel layering**: `workspaces/matrix-row.ts` holds the tri-state `MatrixRow` component (`Workspaces.ts` 1115 -> 994 lines); `pages/config/model.ts` holds draft path helpers, `NUM_SPECS` and `normalizeNumberDraft` (`Config.ts` 913 -> 686 lines).
- **Host ownership evidence domain**: `src/host/owner-evidence.ts` holds identifier/registration/label/literal/backtick evidence and prefix scoring pure functions; `plugin-owners.ts` shrinks 843 -> 669 lines and keeps 4 compatibility re-exports.
- **Guards**: new `test/v131.test.ts` (10 tests) covers line ceilings, duplicate-implementation removal, compatibility re-exports, version sync and pure-domain behavior; 3 static dictionary assertions now aggregate the three i18n files; new research doc 27 and 36 docs synced to v1.31.

## v1.30 gateway core modularization and file-size governance

- **Pure domain extraction**: `src/gateway/core.ts` shrinks from 3705 to 3009 lines by extracting seven stateless modules: `preset-scope.ts` (preset awareness, preset official toolset derivation, PTC projection, session universe), `hidden-verdict.ts` (hidden-call block verdict), `explain.ts` (tool explain projection), `discover.ts` (discovery search/list and text sanitization), `tools-command.ts` (`gateway_tools` action orchestration interface), `pool-view.ts` (pool entries/plugins projection) and `status-builder.ts` (status projection). Side effects (feedback queue, metrics, audit, persistence) stay in `GatewayCore`; block-code precedence and G-15 root-scope exclusion are unchanged.
- **Panel layering**: `src/client/pages/Workspaces.ts` shrinks from 1507 to about 1120 lines by extracting `workspaces/model.ts` (draft/limits/isomorphic preview/diff/grouping pure model), `workspaces/list-bar.ts` (workspace list toolbar) and `workspaces/scope-editor.ts` (scope fold editor); virtual scrolling, keyboard navigation, 150ms debounced server preview and local fallback are unchanged.
- **Guards & tests**: new `test/v130.test.ts` (8 tests) covers split boundaries, line-count ceilings, version consistency, extracted pure behavior and workspace model; 27 test files / 301 tests pass, `e2e:sandbox` 39/39 and `verify:real` 37/37 on real DSH 0.3.0-rc.5 (`1.30.0/1.30.0`); new research doc 26 and 35 docs synced to v1.30.

## v1.27 unified logging and error observability

- **Structured logging**: `src/shared/logger.ts` provides debug/info/warn/error levels, sanitized bounded fields, fixed-window throttling (60s / 20 entries by default) with cross-window suppressed counts, and a 200-entry ring buffer. info/debug forward to the host logger only when `audit.logToHost` is enabled; warn/error always attempt forwarding with fallbacks; sink failures never break gateway flows.
- **Unified redaction**: `src/shared/redact.ts` masks Bearer/Basic tokens, token/secret/password/api_key/authorization/cookie pairs and Windows/UNC/POSIX absolute paths as `<redacted>`/`<path>`; audit free text is redacted on write, query, export and restore while preserving the 80-char truncation contract.
- **Error registry & diagnostics**: `GatewayCore.recordError(scope, err, code?)` aggregates up to 32 sanitized summaries with `errors_total{scope}` metrics and throttled logs; `status.gateway.errors` returns the latest 5; new `GET /api/tool-gateway/diagnostics` exposes metrics, errors, step summaries, logs and persistence stats (503 `GW-E-604` when unavailable); all HTTP responses carry `x-request-id`; unexpected bridge errors return fixed 500 `GW-E-604` and are recorded.
- **Step summaries & churn**: `src/metrics/steps.ts` tracks changes over a rolling 20-step window and emits metric/audit/log warnings when `churnWarnPer20Steps` is exceeded with a 20-step cooldown; `stepBufferSize` and `churnWarnPer20Steps` are now wired.
- **Lifecycle & bridge**: startup logs `gateway_started`, shutdown timeouts log `dispose_pending_timeout/dispose_flush_timeout`, completion logs `dispose_complete/gateway_stopped`; entry catches call `recordError`; bridge `onHttpError/onRouteError` feed metrics and logs; 14 route registrations (13 exact + 1 prefix) / 20 logical routes.
- **Tests & docs**: new `test/v127.test.ts` (9 tests); new research doc `23-统一日志与错误观测体系研究.md`; 32 docs updated to v1.27.

## v1.26 performance, security and graceful-shutdown hardening

- **Shutdown budget**: `GatewayCore.dispose()` defaults to a 4000ms total budget (`disposeBudgetMs`, 20..8000ms): pending tasks get at most half, usage/state flushes run in parallel within the remaining budget, and timeouts are counted before returning, so the plugin finishes inside the host's 10s graceful-shutdown window and sends `shutdown-complete`.
- **StateStore hardening**: session snapshots dedupe by content digest (timestamp-only updates skip disk writes), `flush()` is single-flight with adaptive debounce (50–5000ms), writes no longer re-read the main file, SHA-256 is verified on raw data before sanitization, temp files use exclusive `wx` creation and stale cleanup, backup targets reject symlinks, and nothing is written before initial load; `persistence` status exposes write counters.
- **Hot-path batching**: `reportAvailabilityBatch` refreshes once per batch instead of O(N²), unowned availability buffer is dynamic (`max(1024, records*2)`), pool cache loads resize before restore and validate shape, bounded LRU stats scan, and audit facets are cached per revision.
- **HTTP**: GET auto-ETag serializes once; all responses add strict CSP, COOP and cross-domain policy headers; audit detail keys are capped at 32 with prototype/sensitive-key filtering.

## v1.25 dynamic capacity and persistent cache

- **No hard pool cap**: `maxPoolTools` defaults to `0` (unlimited); a positive value is a soft floor that auto-expands with the host tool count, and valid tools are never truncated (`overflow` is always 0). Session deny lists, feedback queue, `gateway_tools.tools`, workspace pinned/denied/scope lists, live-agent tracking and profile/store limits grow with pool size and keep high safety guardrails.
- **TTL-LRU cache**: O(1) amortized `Map` LRU with TTL for derived pool metadata and token estimates, sized dynamically from pool size, serializable across restarts, with hit/eviction/expiry stats in status.
- **Persistent state & cold restore**: `<DSH_HOME>/tool-gateway/gateway-state.json` (+ `.bak`, SHA-256 checksum, atomic write, 8 MiB guard) stores session snapshots, pool cache and audit events. Active/denied/manual/feedback/queue/workspace state is restored by `agentId` after dispose, hot reload or restart; a corrupt main file falls back to the backup.
- **Configurable**: `persistence: { enabled, cacheEnabled, auditEnabled, sessionTtlHours, maxSessionSnapshots, flushDebounceMs }` (defaults `true,true,true,168,512,400`); `enabled=false` keeps everything in memory. The overview shows pool capacity (`∞` or expanded capacity) and persistence state.

## Features

- **Workspace-scoped minimal tool sets**: three-state per-workspace tool matrix (allowed / pinned / denied), scope narrowing and auto-pull suggestions; new sessions start from `pinned ∪ base ∩ available ∩ allowed`.
- **Progressive disclosure + dynamic filtering (v1.20 default)**: `unmanagedPolicy: progressive` is the default: only a small always-on base (internal entry tools + read-only discovery core) is exposed on the first step, while unmanaged host tools get inferred tags/keywords/risk and are discoverable via `gateway_tools` (`search`/`list`/`activate`/`status`); intent hits auto-unlock inferred tags, risky tools stay manual-only, and hidden calls are blocked twice (`tools/pre-execute` early reject + `guard` final reject, DSH 0.3 compatible).
- **Cache-first visibility**: stable fingerprints over visible tool sets and schemas avoid needless host changes and protect provider prefix-cache hits.
- **Workspace isolation**: policies, auto-pull settings and usage counters live under `<DSH_HOME>/tool-gateway/` with atomic writes, `.bak` recovery, checksums and a single-writer queue.
- **Operations panel**: six tabs (Overview / Workspaces / Pool / Session / Audit / Config) with independent vertical scrolling, client-side pagination (20/50/100, default 20), cross-tab navigation, UTF-16 deterministic ordering and official `--dsw-alias-*` theme tokens via `ModuleLoader meta.stylesheets`. Locale (`locale/zh.json`, `locale/en.json`) and a self-contained 36×36 icon are exposed through official display metadata.
- **Persistent config (v1.16)**: on hosts exposing `ctx.configEditor`, panel saves are written through the official config editor to the profile patch and hot-reloaded by DSH Loader; older hosts fall back to runtime-only updates with an explicit UI hint and toast.
- **Plugin-grouped tool pool (v1.17)**: tools are grouped by inferred `pluginId` with collapsible groups, 460px in-group scrolling and group-level pagination; the real-host collector merges root, `agentPresets.acquireScope` and live agent tool scopes (fail-soft, leases always disposed).
- **Host workspace sync (v1.17)**: read-only projection of `workspaceRegistry.list()` merged by canonical path with local workspace profiles; `/workspaces` returns `{workspaces, hostSync}` and host badges appear in the panel.
- **Audit query & export (v1.17)**: server-side `/audit/query` (filters, facets, stats, pagination) and `/audit/export` (bounded JSON/CSV up to 5000 rows with RFC 4180 escaping and spreadsheet formula-injection protection), plus a GitHub repository card in the panel header.
- **Flicker-free panel & GitHub info card (v1.18)**: 2s status polling is silent (no refresh-button busy toggle, state replaced only when JSON signature changes), page data uses 15s low-frequency sync with response signature dedupe, memoized pages and stable callbacks; the header GitHub card shows project name, author, dynamic version chip, external-link arrow and responsive/reduced-motion behavior.
- **Progressive disclosure & on-demand discovery (v1.20)**: `unmanagedPolicy` defaults to `progressive` (with `pass-through`/`deny` still selectable; explicit saved `pass-through` configs are preserved). `src/pool/derive.ts` infers tags (≤8, never infers `destructive` from synonyms), keywords (≤12) and risk (only host `destructive` tag or high-risk action tokens in the name, never description scanning); with no explicit/hinted base it auto-selects up to 6 read-only discovery-core tools (`read`/`file`/`search`, excluding `write`/`shell`/`destructive`), while internal entry tools sit in base without consuming `maxBaseTools`. In `progressive && discoveryToolEnabled` mode the gateway registers `gateway_tools` (`search`/`list`/`activate`/`status`) with strict argument validation, case-insensitive unique matching, per-item activation statuses, denied/unavailable/out-of-scope filtering, `discovery_activate` audit + metrics, and `renderJsonBounded` legal-JSON output ≤4000 chars. Tool names follow `^[a-z][A-Za-z0-9_.-]{0,63}$` (camelCase supported); `hostUniverseKey`/`tools/change` reapply `restrict` immediately with dedupe, disabled/observe-only disposes cleanly, and overflow tools remain fail-closed. Status/pool/session expose `unmanagedPolicy`, `baseTokenEstimate`, `estimatedTokenSaved`, `deferLoading`, `visibleTokens`, `tokenSavedRatio`; the Overview/Config/Pool/Workspaces/Session pages surface policy badge, token savings, new toggles and "Auto-managed" labels.
- **Install-vs-baseline A/B evaluation & first-step progressive disclosure (v1.21)**: `eval/probe-plugin/` + `scripts/eval-ab.mjs` (`pnpm run eval:ab`) run a real DSH 0.3.0-rc.4 host in isolated temporary `DSH_HOME`/profiles across three arms (`baseline`, default `progressive`, explicit `pass-through`), two sets (`minimal`, `realistic` with 8 real third-party plugins) and repeatable `--runs`; metrics cover first-request/settled tool count, schema tokens (heuristic + real `tiktoken cl100k_base`), request tokens, fingerprint stability, discovery/activation/execution workflow, direct-call guard and startup latency. Measured 3-run medians: `minimal` first-request tools 35→8, `cl100k` 7926→1820 (-77.0%), request tokens 31071→13899 (-55.3%), settled 7 tools (`cl100k` 1765); `realistic` 83→10, `cl100k` 16785→2447 (-85.4%), request tokens 69621→33879 (-51.3%), settled 8 tools (`cl100k` 2326); explicit `pass-through` stays close to baseline; workflow requests 2→4, cumulative workflow tool tokens -52.5% (`minimal`) / -69.9% (`realistic`), direct-call guard `baseline/pass=1` vs `progressive=0`; full matrix 156/156 checks passed. `primeSessionRestriction` applies `restrict` synchronously at `agent/created` before the first request capture; `hostExemptNames`/`observedHostNames` exempt host own-layer tools (e.g. `cua_run_code`) from guard/E-03 false positives; `seenHostNames` + `appliedDenyKey` idempotence + `hostUniverseKey` exempt filtering eliminate the `tools/change`→re-deny feedback loop and visibility oscillation for async `web_fetch`.
- **Preset-aware working set & dynamic budget (v1.22)**: the gateway reads the session's real Agent Preset scope via optional read-only `agentPresets.composedPreset` / `presetForSession` and listens to `agent-preset/selected` (resetting pre-step switches, locking post-step ones). Session universe `U(s) = pre-snapshot ∪ preset tool map ∪ root tools ∪ host-exempt ∪ internal entries` constrains `resolveBase({ universe, promoted })`, discovery and guard; `pickPresetAutoBase` falls back to up to 3 search/web/read tools for `chat`-like presets without read/file core, a `run_code`-only PTC projection disables pruning, and unresolved presets conservatively skip filtering. Out-of-scope search/activate/hidden calls return `PRESET_SCOPE_BLOCKED`. `dynamicBaseEnabled` + `promoteAfterCalls` (default 3) promotes frequently called in-scope tools into per-session `promotedTools` (≤16, LRY call counters ≤128/1e6, audit `dynamic_promote`, metric `dynamic_base_promoted_total`). `src/policy/budget.ts` derives effective budgets `N_eff=min(maxActiveTools, max(1,|B|)+max(4,ceil(|B|·r)))`, `T_eff=min(maxActiveTokens, tokens(B)+max(1200,ceil(tokens(B)·r)))` with `r=dynamicBudgetReserveRatio` (0.5) and PTC relax caps; static ceilings always hold. Config page adds 5 fields; Session page adds preset/budget badges and a dynamic-promotion card; new docs `18-预设感知工作集与动态预算.md` (27 docs total). Verified: 19 test files / 233 tests, gate green, sandbox 35/35, real-host 34/34, and preset A/B smoke (`minimal` 5/3 first-request tools; `standard` 35/8, `cl100k` 7926/1820 -77.0%, request tokens 31071/13899 -55.3%).
- **Open admission & deadlock elimination (v1.24)**: default `admissionPolicy: 'open'` removes tool-count and token hard caps from activation; budgets become observation-only (`budgetEnforced=false`, `effectiveToolBudget/effectiveTokenBudget=0`, `overBudget=false`); explicit `legacy-cap` preserves the old compatibility semantics. The initial base contains only `gateway_tools` plus up to 4 official read-only core tools selected dynamically from host plugin catalog `origin === 'official'` by role (read 1, image-read 1, file-search 2; no static tool-name list, no third-party search/web/read fallback). Long-text candidates only produce `candidateHint`; hidden calls admit exact blocked tools on the next step (queue ≤64, no sibling/plugin broadening); new `gateway_tools deactivate` releases session slots (`INTERNAL_PROTECTED` for internal entries, no auto-refill, explicit `activate` revives); `activate` accepts up to 2000 names. `refreshHostExemptNames` collects host own/include tools even when not yet in the pool (fixing `cua_run_code` → `PRESET_SCOPE_BLOCKED`), and open sessions prime restrict at `agent/created` and before the first step with `base ∪ pinnedEff ∪ internalNames` minus deactivated (fixing restored-session 313-tool leakage). Status adds `admissionPolicy`, `budgetEnforced`, `modelVisibleCount`, `hostExemptVisibleCount/Names`, `activationSources`; Overview/Session/Config pages add open-admission badges, observation view, host-exempt card and collapsible legacy budget fields. Verified: 21 test files / 253 tests (including `test/v124.test.ts` T-1..T-10).
- **Preset scope closure & PTC bypass (v1.23)**: `decideStep` enforces `presetUniverse` across seed filtering, active-set reconcile (`preset_reconcile`), feedback queue (`PRESET_SCOPE_BLOCKED`), candidate scoring and keyword auto-unlock. `isPtcProjection` inspects preset-exclusive tools only (excluding root `team_task_*`, internal entries and host-exempt tools), prefers `hostPresetTools` and falls back to the pre-restrict snapshot; PTC sessions enter a bypass mode with no restrict/guard pruning so `run_code` and program-bound native tools stay available, while explicit user/workspace denials remain enforced, discovery is limited to the visible active set and `gateway_tools activate` returns `PTC_BYPASS`. Pre-step preset switches clear promoted tools, call counters, effective budgets and bypass flags; `resolveAgentPresets` accepts id-only faces, `apply` re-resolves `agentPresets` dynamically and listens to service injection, ScopeKeys accept objects or Symbols and preset ids are validated with a 64-preset cap. Overview/Session/Config pages surface dynamic effective budgets, PTC state and inline hints; docs add `19-预设作用域闭环与PTC直通.md` (28 docs total). Verified: 20 test files / 239 tests, coverage 90.41% Stmts / 83.76% Branch / 92.97% Funcs / 94.38% Lines, gate green (docs 28, 52 closure files), sandbox 35/35, real-host 34/34 (`1.23.0/1.23.0`), and preset A/B smoke: `standard` 35→8 tools (`cl100k` 7926→1820, -77.04%; request tokens 31071→13899, -55.27%, 21/21), `minimal` 5→3 (21/21), `ptc` both arms expose only `run_code` (1/1 tool, 17/17); `client.js` 310.9 KB (≤320 KB).
- **Dynamic host plugin catalog & plugin-aware tool pool (v1.19)**: `src/host/plugin-catalog.ts` builds a read-only catalog from optional host `pluginInventory.list()`, `pluginManager.listBundles({})` and `loader.entries()` (no static plugin/tool list; per-source 3s deadline, fail-soft, hard limits, icon data-URL allowlist, no local path leakage). `src/index.ts` re-resolves sources per collection and uses `ctx.inject` + `plugin-manager/changed` so late-ready host services refresh metadata without flicker. `src/host/plugin-owners.ts` drops the static map and resolves ownership from label/literal/helper/backtick/description/prefix-score evidence, leaving conflicts unowned (84/84 in clean probe, 0 unowned in real UI host). `GET /api/tool-gateway/pool/plugins` returns envelope counts and per-plugin tool metadata; the Pool page shows catalog summary + visible sources, group icons/titles/packages/versions/origin badges/descriptions and a plugin filter plus metadata search.
- **Runtime third-party plugin attribution (v1.18, superseded by v1.19 dynamic algorithm)**: `src/host/plugin-owners.ts` reads optional host loader/registry/fiber effects/source to attribute tools without explicit `pluginId` (bounded corpora/labels/candidates, fail-soft).
- **Security boundary**: loopback + same-origin + desktop-marker guarded HTTP bridge, strict JSON content type, token-bucket write rate limit, body/timeout limits, uniform error envelope, symlink-safe workspace store (`0700/0600` on POSIX), word-list bounds and structured `ToolErrorInfo` rejections.

## Installation (DSH Desktop)

``bash

# From GitHub main

dsh plugin --profile desktop add github:xuanyuanchumo/dsh-plugin-anicgate

# Local development (link to repository root)

dsh plugin --profile desktop add link:<repo-root>
``

Restart DSH Desktop after installation; a **工具网关 / Tool Gateway** entry appears in the sidebar. Data is stored under `<DSH_HOME or ~/.dsh>/tool-gateway`.

## Configuration

The root `cordis.patch.yml` row has one plugin row with nested `config.bridge`. Profile or later patches replace the `config` block as a whole (no deep merge). Runtime edits through the panel `PUT /config` use optimistic concurrency (`If-Match`), and on hosts with `ctx.configEditor` are persisted back to the profile patch via the official host API.

- `bridge` fields: `enabled`, `maxBodyBytes`, `timeoutMs`, `writeRatePerSec`, `writeRateBurst`, `readRatePerSec`, `readRateBurst`.
- v1.20 policy fields: `unmanagedPolicy` defaults to `progressive` (`pass-through`/`deny` selectable); `discoveryToolEnabled` defaults to `true` (registers `gateway_tools` only in progressive mode); `autoBaseEnabled` defaults to `true`. Explicit saved `unmanagedPolicy: pass-through` configs keep their value; switch in the Config page.
- Disable the panel with `bridge.enabled: false`; gateway policy continues to run.

## Development & Verification

`bash
pnpm install
pnpm run gate            # check → compat:check → selfcheck → typecheck → test:coverage → build → pack:check → docs:check → release:check
pnpm run e2e:sandbox     # real DSH host + isolated temp DSH_HOME sandbox E2E (35 checks)
pnpm run verify:real     # real-machine integration (34 checks, isolated profile; never touches ~/.dsh data)
pnpm run eval:ab -- --sets=minimal,realistic --arms=baseline,progressive,pass-through --runs=3 --out=.tmp/eval-v121-final3
`

v1.21 baseline: 18 test files / 225 tests, coverage Stmts 90.66% / Branch 83.91% / Funcs 92.75% / Lines 94.39%, `gate` green (130 formatted files, 85 lint files 0 warnings, 26 docs 0 warnings, 51 closure files with recomputed `SHA256SUMS`), sandbox E2E 35/35 (`policy=progressive baseTokens=1296 saved=11103`), real-host integration 34/34 (`1.21.0/1.21.0`, `baseTokens=1119 saved=11342`, pool 38, `self.version=1.21.0 tools=2`), install A/B evaluation 156/156 checks, `client.js` 299.3 KB (≤ 320 KB), 26 docs synced to v1.21. v1.20 baseline retained for reference: 17 test files / 220 tests, coverage Stmts 90.76% / Branch 84.34% / Funcs 92.41% / Lines 94.37%, isolated real-host UI probe 13/13, 25 docs synced to v1.20.

Requires Node ≥ 24.11.0 and pnpm 11.x. Stack: TypeScript 7, Vite+ (`vp` 1.9 / Vite 8.4 / Vitest 5.1 / Oxlint / Oxfmt), React 19 (host-provided).

## Compatibility

- `engines.dsh: ">=0.2.3-alpha.2"` — lower bound only, no upper bound. Unknown future hosts are assumed installable and degrade at runtime when optional services (webServer, workingDirectory, roots, slots, locale, configEditor) are absent.
- Shared host dependencies are optional peers with synchronized `devDependencies`.
- Manifest: `dsh-plugin.json` 0.15 format with `x-host-compat.policy: "open-ended"`.

## Documentation

- [Docs overview (Chinese, full set)](./docs/README.md)
- [Gateway specification set (17 documents)](./docs/网关端规范/00-文档索引.md)
- [Plugin specification set (7 documents)](./docs/插件端规范/00-文档索引.md)
- [Changelog](./CHANGELOG.md)

## Related Plugins

- [dsh-plugin-git-dev-kb](https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb) — team Git/GitHub engineering knowledge base and read-only pre-checks for DSH.

## AI Generation Notice

Portions of this project (code, tests and documentation) were produced or refined with AI coding assistance under human review and are validated by the automated gates, sandbox E2E and real-host checks described above.

## License

MIT © [xuanyuanchumo](https://github.com/xuanyuanchumo). See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
