import { API_VERSION } from "./contracts.js";
import { promises } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { homedir } from "node:os";
import { performance as performance$1 } from "node:perf_hooks";
import { createHash, randomBytes } from "node:crypto";
import Schema from "@deepseek-ai/schemastery";
// src/shared/sha256.ts
/** 纯 JS SHA-256（UTF-8 输入，hex 输出）——保持 cache/ 零 Node 内置依赖。 */
const K = new Uint32Array([
	0x428a2f98,
	0x71374491,
	0xb5c0fbcf,
	0xe9b5dba5,
	961987163,
	0x59f111f1,
	0x923f82a4,
	0xab1c5ed5,
	0xd807aa98,
	310598401,
	607225278,
	0x550c7dc3,
	0x72be5d74,
	0x80deb1fe,
	0x9bdc06a7,
	0xc19bf174,
	0xe49b69c1,
	0xefbe4786,
	0xfc19dc6,
	604807628,
	770255983,
	0x4a7484aa,
	0x5cb0a9dc,
	0x76f988da,
	0x983e5152,
	0xa831c66d,
	0xb00327c8,
	0xbf597fc7,
	0xc6e00bf3,
	0xd5a79147,
	0x6ca6351,
	338241895,
	666307205,
	773529912,
	0x4d2c6dfc,
	0x53380d13,
	0x650a7354,
	0x766a0abb,
	0x81c2c92e,
	0x92722c85,
	0xa2bfe8a1,
	0xa81a664b,
	0xc24b8b70,
	0xc76c51a3,
	0xd192e819,
	0xd6990624,
	0xf40e3585,
	275423344,
	430227734,
	506948616,
	659060556,
	883997877,
	958139571,
	0x4ed8aa4a,
	0x5b9cca4f,
	0x682e6ff3,
	0x748f82ee,
	0x78a5636f,
	0x84c87814,
	0x8cc70208,
	0x90befffa,
	0xa4506ceb,
	0xbef9a3f7,
	0xc67178f2
]);
function rotr(x, n) {
	return x >>> n | x << 32 - n;
}
function sha256Hex(input) {
	const bytes = new TextEncoder().encode(input);
	const bitLen = bytes.length * 8;
	const paddedLen = bytes.length + 9 + 63 >> 6 << 6;
	const buf = new Uint8Array(paddedLen);
	buf.set(bytes);
	buf[bytes.length] = 128;
	const hi = Math.floor(bitLen / 4294967296);
	const lo = bitLen >>> 0;
	buf[paddedLen - 8] = hi >>> 24 & 255;
	buf[paddedLen - 7] = hi >>> 16 & 255;
	buf[paddedLen - 6] = hi >>> 8 & 255;
	buf[paddedLen - 5] = hi & 255;
	buf[paddedLen - 4] = lo >>> 24 & 255;
	buf[paddedLen - 3] = lo >>> 16 & 255;
	buf[paddedLen - 2] = lo >>> 8 & 255;
	buf[paddedLen - 1] = lo & 255;
	const h = new Uint32Array([
		0x6a09e667,
		0xbb67ae85,
		0x3c6ef372,
		0xa54ff53a,
		0x510e527f,
		0x9b05688c,
		528734635,
		0x5be0cd19
	]);
	const w = /* @__PURE__ */ new Uint32Array(64);
	for (let offset = 0; offset < paddedLen; offset += 64) {
		for (let i = 0; i < 16; i++) {
			const j = offset + i * 4;
			w[i] = (buf[j] << 24 | buf[j + 1] << 16 | buf[j + 2] << 8 | buf[j + 3]) >>> 0;
		}
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ w[i - 15] >>> 3;
			const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ w[i - 2] >>> 10;
			w[i] = w[i - 16] + s0 + w[i - 7] + s1 >>> 0;
		}
		let [a, b, c, d, e, f, g, hh] = [
			h[0],
			h[1],
			h[2],
			h[3],
			h[4],
			h[5],
			h[6],
			h[7]
		];
		for (let i = 0; i < 64; i++) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = e & f ^ ~e & g;
			const temp1 = hh + S1 + ch + K[i] + w[i] >>> 0;
			const temp2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (a & b ^ a & c ^ b & c) >>> 0;
			hh = g;
			g = f;
			f = e;
			e = d + temp1 >>> 0;
			d = c;
			c = b;
			b = a;
			a = temp1 + temp2 >>> 0;
		}
		h[0] = h[0] + a >>> 0;
		h[1] = h[1] + b >>> 0;
		h[2] = h[2] + c >>> 0;
		h[3] = h[3] + d >>> 0;
		h[4] = h[4] + e >>> 0;
		h[5] = h[5] + f >>> 0;
		h[6] = h[6] + g >>> 0;
		h[7] = h[7] + hh >>> 0;
	}
	let out = "";
	for (let i = 0; i < 8; i++) out += h[i].toString(16).padStart(8, "0");
	return out;
}
// src/shared/limits.ts
/**
* 配置范围与实体上限的单一事实来源（v1.25，纯常量、零依赖）。
* - 服务端 `src/config.ts` 校验与客户端 `src/client/pages/Config.ts` 表单 min/max 共用本表，杜绝两端漂移；
* - v1.25：工具相关列表上限改为「动态扩容 + 高安全护栏」：运行期按当前池规模自动扩容（见动态极限函数），
*   常量仅作为存储/内存保护的最终护栏，避免 310+ 工具宿主被 64/128/256 等旧固定上限截断；
* - `PROFILE_MAX_PINNED` / `PROFILE_MAX_DENIED` 仅作为持久化校验的最终护栏，不再直接等于生效上限；
* - v1.41：baseTools / promoted / callCounts / feedbackQueue 统一纳入「配置值作软下限、按需求或池规模
*   自动扩容、4096 最终护栏」模型，避免显式 baseTools 被默认 24 截断及高频工具反馈候选被固定上限拒绝。
*/
const PROFILE_MAX_PINNED = 4096;
const PROFILE_MAX_DENIED = 4096;
const SCOPE_MAX_TOOLS = 4096;
/** 手动禁用集合最终护栏；运行期按当前工具池规模自动扩容。 */
const SESSION_MAX_DENIED = 4096;
const CONFIG_LIMITS = {
	baseToolsMax: 100,
	/** 0 = 不设上限（默认）；正数 = 软容量下限，实际容量自动扩容到当前工具数，永不截断。 */
	maxPoolTools: {
		min: 0,
		max: 1e5
	},
	maxBaseTools: {
		min: 0,
		max: 100
	},
	maxActiveTools: {
		min: 1,
		max: 200
	},
	maxActiveTokens: {
		min: 500,
		max: 1e5
	},
	maxUnlockPerStep: {
		min: 1,
		max: 10
	},
	tokenWarnRatio: {
		min: .5,
		max: 1
	},
	/** v1.22：会话内工具调用次数达到阈值后自动晋升为基础常驻工具。 */
	promoteAfterCalls: {
		min: 2,
		max: 50
	},
	/** v1.22：动态预算相对当前基础集的保留余量比例（工具数次余量至少 4 个、Token 余量至少 1200）。 */
	dynamicBudgetReserveRatio: {
		min: .1,
		max: 2
	},
	autoUnlockThreshold: {
		min: .5,
		max: 1
	},
	unlockCooldownSteps: {
		min: 0,
		max: 10
	},
	debounceMs: {
		min: 50,
		max: 2e3
	},
	maxSessions: {
		min: 8,
		max: 1024
	},
	audit: {
		retentionDays: {
			min: 1,
			max: 90
		},
		maxEntries: {
			min: 100,
			max: 1e4
		}
	},
	metrics: {
		stepBufferSize: {
			min: 100,
			max: 1e4
		},
		churnWarnPer20Steps: {
			min: 1,
			max: 20
		}
	},
	/** v1.28：本地状态持久化范围（服务端校验与面板表单共用单一事实来源）。 */
	persistence: {
		sessionTtlHours: {
			min: 1,
			max: 720
		},
		maxSessionSnapshots: {
			min: 16,
			max: 4096
		},
		flushDebounceMs: {
			min: 50,
			max: 5e3
		}
	},
	workspace: {
		maxWorkspaces: {
			min: 1,
			max: 256
		},
		maxPinnedTools: {
			min: 1,
			max: 1024
		},
		maxDeniedTools: {
			min: 16,
			max: 4096
		},
		autoPull: {
			minCalls: {
				min: 1,
				max: 50
			},
			minSessions: {
				min: 2,
				max: 20
			},
			windowDays: {
				min: 7,
				max: 30
			},
			cooldownDays: {
				min: 1,
				max: 30
			},
			maxPerWeek: {
				min: 0,
				max: 10
			},
			/** 0 表示不启用闲置降级；正数须落在 14..90。 */
			idleDemoteDays: {
				min: 0,
				max: 90,
				minPositive: 14
			}
		}
	}
};
const DYNAMIC_BUDGET_MIN_EXTRA_TOKENS = 1200;
/**
* v1.25 动态容量模型（数学定义见 docs 研究文档）：
*   C(cfg, N) = min(HARD, max(cfg, N))
* 其中 N 为当前已登记工具池规模；配置值仅作为软下限，工具增加时容量单调扩展、永不截断。
*/
function effectivePinnedLimit(configured, poolSize) {
	return Math.min(PROFILE_MAX_PINNED, Math.max(1, configured, poolSize));
}
function effectiveDeniedLimit(configured, poolSize) {
	return Math.min(PROFILE_MAX_DENIED, Math.max(16, configured, poolSize));
}
function effectiveProfileTextBytesLimit() {
	return 262144;
}
function effectiveScopeToolsLimit(poolSize) {
	return Math.max(SCOPE_MAX_TOOLS, poolSize);
}
function effectiveSessionDeniedLimit(poolSize) {
	return Math.max(SESSION_MAX_DENIED, poolSize);
}
const SESSION_TOOL_DETAIL_MAX = 2048;
/** 工具池有效容量：0=不限；正数=软下限，按观测工具数自动扩容；overflow 恒为 0。 */
function effectivePoolCapacity(configured, observed) {
	if (configured <= 0) return null;
	return Math.max(configured, observed);
}
/** v1.41：通用工具相关动态配额最终护栏（防内存/持久化滥用，不是准入预算）。 */
const EFFECTIVE_TOOL_QUOTA_HARD = 4096;
function quotaSize(value) {
	return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
/**
* v1.41 动态配额模型：配置值仅作软下限，容量随当前实际需求单调扩展：
*   E(configured, demand) = min(HARD, max(configured, demand))
* - baseTools：至少容纳用户显式配置的基础工具，避免默认 24 截断用户添加的高频工具；
* - promoted/callCounts/feedbackQueue：随当前工具池规模 N 自动扩容，避免 310+ 工具宿主被旧固定上限截断。
*/
function effectiveBaseToolsLimit(configured, explicitCount) {
	const configuredSize = quotaSize(configured);
	if (configuredSize <= 0) return 0;
	return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(configuredSize, quotaSize(explicitCount)));
}
function effectiveSessionPromotedLimit(poolSize) {
	return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(16, quotaSize(poolSize)));
}
function effectiveSessionCallCountLimit(poolSize) {
	return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(128, quotaSize(poolSize)));
}
function effectiveFeedbackQueueLimit(poolSize) {
	return Math.min(EFFECTIVE_TOOL_QUOTA_HARD, Math.max(64, quotaSize(poolSize)));
}
// src/shared/tool-name.ts
/**
* v1.20：宿主工具名与插件声明的统一命名契约（单一事实来源）。
* - 宿主真实工具名允许 camelCase（例如 `analyzeImage`），旧版仅小写正则会静默丢弃这类工具；
* - 首字符必须为小写 ASCII 字母（宿主/插件命名惯例），后续允许大小写字母/数字/下划线/点/连字符（支持 `analyzeImage`），
*   长度 1..64，避免原型污染键与空白歧义；
* - 展示与检索时大小写保持原样（host registry 区分大小写），仅在匹配时做大小写无关处理。
*/
const TOOL_NAME_RE = /^[a-z][A-Za-z0-9_.-]{0,63}$/;
/**
* 把工具名拆为小写检索词：支持 camelCase、snake_case、kebab-case、点分命名空间。
* 例：`analyzeImage` → ['analyze', 'image']；`vault_list` → ['vault', 'list']。
*/
function toolNameTokens$1(name) {
	const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	for (const raw of spaced.split(/[^A-Za-z0-9]+/)) {
		const tok = raw.toLowerCase();
		if (tok.length < 2 || tok.length > 32 || seen.has(tok)) continue;
		seen.add(tok);
		out.push(tok);
	}
	return out;
}
// src/bridge/config.ts
const DEFAULT_BRIDGE_CONFIG = {
	enabled: true,
	maxBodyBytes: 262144,
	timeoutMs: 6e4,
	writeRatePerSec: 10,
	writeRateBurst: 20,
	readRatePerSec: 50,
	readRateBurst: 100
};
const BRIDGE_LIMITS = {
	maxBodyBytes: {
		min: 1024,
		max: 4194304
	},
	timeoutMs: {
		min: 100,
		max: 12e4
	},
	writeRatePerSec: {
		min: 1,
		max: 1e3
	},
	writeRateBurst: {
		min: 1,
		max: 2e3
	},
	readRatePerSec: {
		min: 1,
		max: 1e3
	},
	readRateBurst: {
		min: 1,
		max: 2e3
	}
};
function clampInt(value, fallback, min, max) {
	const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, Math.floor(n)));
}
/** 配置归一化与边界钳制（用于运行时动态配置与防御性读取，不可信输入）。 */
function normalizeBridgeConfig(raw) {
	const rec = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {};
	return {
		enabled: rec.enabled === void 0 ? DEFAULT_BRIDGE_CONFIG.enabled : rec.enabled !== false,
		maxBodyBytes: clampInt(rec.maxBodyBytes, DEFAULT_BRIDGE_CONFIG.maxBodyBytes, BRIDGE_LIMITS.maxBodyBytes.min, BRIDGE_LIMITS.maxBodyBytes.max),
		timeoutMs: clampInt(rec.timeoutMs, DEFAULT_BRIDGE_CONFIG.timeoutMs, BRIDGE_LIMITS.timeoutMs.min, BRIDGE_LIMITS.timeoutMs.max),
		writeRatePerSec: clampInt(rec.writeRatePerSec, DEFAULT_BRIDGE_CONFIG.writeRatePerSec, BRIDGE_LIMITS.writeRatePerSec.min, BRIDGE_LIMITS.writeRatePerSec.max),
		writeRateBurst: clampInt(rec.writeRateBurst, DEFAULT_BRIDGE_CONFIG.writeRateBurst, BRIDGE_LIMITS.writeRateBurst.min, BRIDGE_LIMITS.writeRateBurst.max),
		readRatePerSec: clampInt(rec.readRatePerSec, DEFAULT_BRIDGE_CONFIG.readRatePerSec, BRIDGE_LIMITS.readRatePerSec.min, BRIDGE_LIMITS.readRatePerSec.max),
		readRateBurst: clampInt(rec.readRateBurst, DEFAULT_BRIDGE_CONFIG.readRateBurst, BRIDGE_LIMITS.readRateBurst.min, BRIDGE_LIMITS.readRateBurst.max)
	};
}
// src/config/defaults.ts
/**
* v1.31：配置默认值与内置同义词数据（从 config.ts 拆分的纯数据/默认值域）。
* 仅依赖类型声明与 bridge 默认配置；normalizeConfig 与校验逻辑仍位于 config.ts。
*/
/** 内置中英同义词表（标签 → 同义词；每项最多 16 词；用于动态推断未纳管工具与消息打分）。 */
const DEFAULT_SYNONYMS = Object.freeze({
	read: [
		"读",
		"读取",
		"查看",
		"浏览",
		"阅读",
		"打开",
		"read",
		"reads",
		"view",
		"open",
		"cat",
		"inspect"
	],
	write: [
		"写",
		"写入",
		"编写",
		"修改",
		"编辑",
		"保存",
		"替换",
		"write",
		"edit",
		"modify",
		"save",
		"patch",
		"update"
	],
	file: [
		"文件",
		"目录",
		"路径",
		"文件夹",
		"file",
		"files",
		"directory",
		"directories",
		"folder",
		"folders",
		"path",
		"paths"
	],
	search: [
		"搜",
		"搜索",
		"查找",
		"检索",
		"匹配",
		"search",
		"searching",
		"find",
		"finds",
		"grep",
		"glob",
		"locate",
		"query"
	],
	git: [
		"版本",
		"提交",
		"分支",
		"差异",
		"git",
		"commit",
		"branch",
		"diff",
		"merge",
		"rebase"
	],
	shell: [
		"终端",
		"命令",
		"执行",
		"运行",
		"脚本",
		"shell",
		"terminal",
		"command",
		"exec",
		"bash",
		"powershell",
		"pwsh",
		"script"
	],
	web: [
		"网页",
		"网络",
		"联网",
		"抓取",
		"浏览",
		"web",
		"http",
		"https",
		"browser",
		"fetch",
		"url",
		"internet"
	],
	env: [
		"环境",
		"变量",
		"配置",
		"env",
		"environment",
		"variable",
		"variables",
		"config",
		"configuration"
	],
	test: [
		"测试",
		"用例",
		"校验",
		"验证",
		"test",
		"tests",
		"testing",
		"vitest",
		"jest",
		"spec",
		"check"
	],
	build: [
		"构建",
		"打包",
		"编译",
		"build",
		"bundle",
		"compile"
	],
	task: [
		"任务",
		"计划",
		"待办",
		"追踪",
		"目标",
		"task",
		"tasks",
		"todo",
		"plan",
		"goal",
		"job",
		"jobs"
	],
	package: [
		"依赖",
		"包管理",
		"安装",
		"package",
		"install",
		"dependency",
		"dependencies",
		"deps",
		"pnpm",
		"npm",
		"yarn"
	],
	agent: [
		"子代理",
		"代理",
		"智能体",
		"协作",
		"团队",
		"agent",
		"agents",
		"subagent",
		"delegate",
		"team",
		"worker",
		"fork"
	],
	schedule: [
		"定时",
		"计划任务",
		"调度",
		"定时器",
		"schedule",
		"cron",
		"timer",
		"reminder",
		"remind"
	],
	media: [
		"图片",
		"图像",
		"视频",
		"音频",
		"截图",
		"照片",
		"image",
		"images",
		"video",
		"audio",
		"screenshot",
		"photo",
		"picture",
		"media",
		"ocr"
	],
	mcp: [
		"连接器",
		"服务",
		"集成",
		"mcp",
		"connector",
		"server",
		"integration"
	],
	skill: [
		"技能",
		"知识",
		"知识库",
		"skill",
		"skills",
		"wiki",
		"knowledge",
		"documentation"
	],
	memory: [
		"记忆",
		"长期记忆",
		"memory",
		"remember",
		"recall",
		"preference",
		"preferences"
	],
	weather: [
		"天气",
		"气温",
		"温度",
		"预报",
		"weather",
		"forecast",
		"temperature",
		"climate"
	],
	secret: [
		"凭证",
		"凭据",
		"密钥",
		"令牌",
		"密码",
		"保险库",
		"vault",
		"token",
		"tokens",
		"secret",
		"secrets",
		"credential",
		"credentials",
		"password"
	],
	code: [
		"代码",
		"脚本",
		"程序",
		"code",
		"script",
		"scripts",
		"program",
		"source",
		"syntax"
	],
	research: [
		"研究",
		"论文",
		"学术",
		"文献",
		"调研",
		"research",
		"scholar",
		"paper",
		"papers",
		"academic"
	],
	destructive: [
		"删除",
		"移除",
		"清空",
		"销毁",
		"重置",
		"覆盖",
		"卸载",
		"吊销",
		"delete",
		"remove",
		"destroy",
		"drop",
		"wipe",
		"truncate",
		"uninstall",
		"revoke"
	]
});
const DEFAULT_WORKSPACE = {
	enabled: true,
	matchMode: "exact",
	storeDir: "",
	maxWorkspaces: 64,
	maxPinnedTools: 32,
	maxDeniedTools: 256,
	applyMode: "next-session",
	autoPull: {
		mode: "suggest",
		minCalls: 3,
		minSessions: 2,
		windowDays: 14,
		cooldownDays: 7,
		maxPerWeek: 3,
		idleDemoteDays: 0
	}
};
const DEFAULT_PERSISTENCE = {
	enabled: true,
	cacheEnabled: true,
	auditEnabled: true,
	sessionTtlHours: 168,
	maxSessionSnapshots: 512,
	flushDebounceMs: 400
};
const DEFAULT_CONFIG = {
	enabled: true,
	mode: "scope-restrict",
	failMode: "open",
	unmanagedPolicy: "progressive",
	admissionPolicy: "open",
	discoveryToolEnabled: true,
	autoBaseEnabled: true,
	presetAwareEnabled: true,
	presetToolsetBaseEnabled: true,
	dynamicBaseEnabled: true,
	promoteAfterCalls: 3,
	dynamicBudgetEnabled: true,
	dynamicBudgetReserveRatio: .5,
	maxPoolTools: 0,
	baseTools: [],
	maxBaseTools: 24,
	allowEmptyBase: true,
	maxActiveTools: 60,
	maxActiveTokens: 12e3,
	maxUnlockPerStep: 3,
	tokenWarnRatio: .8,
	filterEnabled: true,
	filterMode: "rules+keywords",
	autoUnlock: true,
	autoUnlockThreshold: .75,
	unlockCooldownSteps: 2,
	synonyms: DEFAULT_SYNONYMS,
	toolKeywords: {},
	guardEnabled: true,
	fallbackGuard: "pre-execute",
	ptcPolicy: "relax",
	debounceMs: 200,
	maxSessions: 64,
	audit: {
		retentionDays: 7,
		maxEntries: 1e4,
		logToHost: false
	},
	metrics: {
		stepBufferSize: 1e3,
		churnWarnPer20Steps: 6
	},
	statusToolEnabled: false,
	workspace: DEFAULT_WORKSPACE,
	persistence: DEFAULT_PERSISTENCE,
	bridge: DEFAULT_BRIDGE_CONFIG
};
// src/config/validate.ts
/**
* v1.33：配置字段校验/拾取纯域（从 config.ts 拆分）。
* 承载白名单键检查（拒绝 __proto__/constructor/prototype 与未知字段）、基础类型拾取器、
* workspace 与 bridge 分节校验；不读取热更新/持久化状态，不访问宿主。
*/
function isRecord$5(v) {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
function checkKeys(obj, allowed, path, errors) {
	for (const key of Object.keys(obj)) {
		if (key === "__proto__" || key === "constructor" || key === "prototype") {
			errors.push(`${path}: forbidden key`);
			continue;
		}
		if (!allowed.includes(key)) errors.push(`${path}.${key}: unknown field`);
	}
}
function pickBool(v, fb, path, errors) {
	if (v === void 0) return fb;
	if (typeof v !== "boolean") {
		errors.push(`${path}: expected boolean`);
		return fb;
	}
	return v;
}
function pickInt(v, fb, min, max, path, errors) {
	if (v === void 0) return fb;
	if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
		errors.push(`${path}: out of range`);
		return fb;
	}
	return v;
}
function pickEnum(v, fb, allowed, path, errors) {
	if (v === void 0) return fb;
	if (typeof v !== "string" || !allowed.includes(v)) {
		errors.push(`${path}: invalid value`);
		return fb;
	}
	return v;
}
function pickStringArray(v, fb, path, errors, max, pattern) {
	if (v === void 0) return fb;
	if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
		errors.push(`${path}: expected string array`);
		return fb;
	}
	let bad = false;
	if (max !== void 0 && v.length > max) {
		errors.push(`${path}: too many items`);
		bad = true;
	}
	if (pattern && v.some((x) => !pattern.test(x))) {
		errors.push(`${path}: invalid item`);
		bad = true;
	}
	return bad ? fb : v;
}
function pickKeywordMap(v, fb, path, errors, maxKeys, maxWords, keyPattern, minWordLen = 1, wordPattern) {
	if (v === void 0) return fb;
	if (!isRecord$5(v)) {
		errors.push(`${path}: expected object`);
		return fb;
	}
	const out = {};
	const keys = Object.keys(v);
	let hadError = false;
	if (keys.length > maxKeys) {
		errors.push(`${path}: too many keys`);
		hadError = true;
	}
	for (const key of keys.slice(0, maxKeys)) {
		if (key === "__proto__" || key === "constructor" || key === "prototype") {
			errors.push(`${path}: forbidden key`);
			hadError = true;
			continue;
		}
		if (keyPattern && !keyPattern.test(key)) {
			errors.push(`${path}.${key.slice(0, 64)}: invalid key`);
			hadError = true;
			continue;
		}
		const list = v[key];
		if (!Array.isArray(list) || list.some((x) => typeof x !== "string")) {
			errors.push(`${path}.${key}: expected string array`);
			hadError = true;
			continue;
		}
		if (list.length > maxWords) {
			errors.push(`${path}.${key}: too many words`);
			hadError = true;
			continue;
		}
		const words = list;
		if (words.some((w) => w.length < minWordLen || w.length > 24 || /[\u0000-\u001f\u007f]/.test(w) || wordPattern && !wordPattern.test(w))) {
			errors.push(`${path}.${key}: invalid word`);
			hadError = true;
			continue;
		}
		out[key] = words;
	}
	return hadError ? fb : out;
}
function pickWorkspace(v, fb, path, errors) {
	if (v === void 0) return fb;
	if (!isRecord$5(v)) {
		errors.push(`${path}: expected object`);
		return fb;
	}
	checkKeys(v, [
		"enabled",
		"matchMode",
		"storeDir",
		"maxWorkspaces",
		"maxPinnedTools",
		"maxDeniedTools",
		"applyMode",
		"autoPull"
	], path, errors);
	let storeDir = fb.storeDir;
	if (v.storeDir !== void 0) {
		if (typeof v.storeDir !== "string" || v.storeDir.length > 512 || /[\u0000-\u001f\u007f]/.test(v.storeDir)) errors.push(`${path}.storeDir: invalid`);
		else storeDir = v.storeDir;
	}
	const ap = isRecord$5(v.autoPull) ? v.autoPull : {};
	if (v.autoPull !== void 0 && !isRecord$5(v.autoPull)) errors.push(`${path}.autoPull: expected object`);
	checkKeys(ap, [
		"mode",
		"minCalls",
		"minSessions",
		"windowDays",
		"cooldownDays",
		"maxPerWeek",
		"idleDemoteDays"
	], `${path}.autoPull`, errors);
	let idleDemoteDays = fb.autoPull.idleDemoteDays;
	const idleRange = CONFIG_LIMITS.workspace.autoPull.idleDemoteDays;
	if (ap.idleDemoteDays !== void 0) {
		if (ap.idleDemoteDays === 0 || typeof ap.idleDemoteDays === "number" && Number.isInteger(ap.idleDemoteDays) && ap.idleDemoteDays >= idleRange.minPositive && ap.idleDemoteDays <= idleRange.max) idleDemoteDays = ap.idleDemoteDays;
		else errors.push(`${path}.autoPull.idleDemoteDays: out of range`);
	}
	return {
		enabled: pickBool(v.enabled, fb.enabled, `${path}.enabled`, errors),
		matchMode: pickEnum(v.matchMode, fb.matchMode, ["exact", "nearest-ancestor"], `${path}.matchMode`, errors),
		storeDir,
		maxWorkspaces: pickInt(v.maxWorkspaces, fb.maxWorkspaces, CONFIG_LIMITS.workspace.maxWorkspaces.min, CONFIG_LIMITS.workspace.maxWorkspaces.max, `${path}.maxWorkspaces`, errors),
		maxPinnedTools: pickInt(v.maxPinnedTools, fb.maxPinnedTools, CONFIG_LIMITS.workspace.maxPinnedTools.min, CONFIG_LIMITS.workspace.maxPinnedTools.max, `${path}.maxPinnedTools`, errors),
		maxDeniedTools: pickInt(v.maxDeniedTools, fb.maxDeniedTools, CONFIG_LIMITS.workspace.maxDeniedTools.min, CONFIG_LIMITS.workspace.maxDeniedTools.max, `${path}.maxDeniedTools`, errors),
		applyMode: pickEnum(v.applyMode, fb.applyMode, ["next-session", "immediate"], `${path}.applyMode`, errors),
		autoPull: {
			mode: pickEnum(ap.mode, fb.autoPull.mode, [
				"off",
				"suggest",
				"auto"
			], `${path}.autoPull.mode`, errors),
			minCalls: pickInt(ap.minCalls, fb.autoPull.minCalls, CONFIG_LIMITS.workspace.autoPull.minCalls.min, CONFIG_LIMITS.workspace.autoPull.minCalls.max, `${path}.autoPull.minCalls`, errors),
			minSessions: pickInt(ap.minSessions, fb.autoPull.minSessions, CONFIG_LIMITS.workspace.autoPull.minSessions.min, CONFIG_LIMITS.workspace.autoPull.minSessions.max, `${path}.autoPull.minSessions`, errors),
			windowDays: pickInt(ap.windowDays, fb.autoPull.windowDays, CONFIG_LIMITS.workspace.autoPull.windowDays.min, CONFIG_LIMITS.workspace.autoPull.windowDays.max, `${path}.autoPull.windowDays`, errors),
			cooldownDays: pickInt(ap.cooldownDays, fb.autoPull.cooldownDays, CONFIG_LIMITS.workspace.autoPull.cooldownDays.min, CONFIG_LIMITS.workspace.autoPull.cooldownDays.max, `${path}.autoPull.cooldownDays`, errors),
			maxPerWeek: pickInt(ap.maxPerWeek, fb.autoPull.maxPerWeek, CONFIG_LIMITS.workspace.autoPull.maxPerWeek.min, CONFIG_LIMITS.workspace.autoPull.maxPerWeek.max, `${path}.autoPull.maxPerWeek`, errors),
			idleDemoteDays
		}
	};
}
function pickBridge(raw, fallback, path, errors) {
	const fb = fallback ?? DEFAULT_BRIDGE_CONFIG;
	if (raw === void 0) return { ...fb };
	if (!isRecord$5(raw)) {
		errors.push(`${path}: expected object`);
		return { ...fb };
	}
	checkKeys(raw, [
		"enabled",
		"maxBodyBytes",
		"timeoutMs",
		"writeRatePerSec",
		"writeRateBurst",
		"readRatePerSec",
		"readRateBurst"
	], path, errors);
	return {
		enabled: pickBool(raw.enabled, fb.enabled, `${path}.enabled`, errors),
		maxBodyBytes: pickInt(raw.maxBodyBytes, fb.maxBodyBytes, BRIDGE_LIMITS.maxBodyBytes.min, BRIDGE_LIMITS.maxBodyBytes.max, `${path}.maxBodyBytes`, errors),
		timeoutMs: pickInt(raw.timeoutMs, fb.timeoutMs, BRIDGE_LIMITS.timeoutMs.min, BRIDGE_LIMITS.timeoutMs.max, `${path}.timeoutMs`, errors),
		writeRatePerSec: pickInt(raw.writeRatePerSec, fb.writeRatePerSec, BRIDGE_LIMITS.writeRatePerSec.min, BRIDGE_LIMITS.writeRatePerSec.max, `${path}.writeRatePerSec`, errors),
		writeRateBurst: pickInt(raw.writeRateBurst, fb.writeRateBurst, BRIDGE_LIMITS.writeRateBurst.min, BRIDGE_LIMITS.writeRateBurst.max, `${path}.writeRateBurst`, errors),
		readRatePerSec: pickInt(raw.readRatePerSec, fb.readRatePerSec, BRIDGE_LIMITS.readRatePerSec.min, BRIDGE_LIMITS.readRatePerSec.max, `${path}.readRatePerSec`, errors),
		readRateBurst: pickInt(raw.readRateBurst, fb.readRateBurst, BRIDGE_LIMITS.readRateBurst.min, BRIDGE_LIMITS.readRateBurst.max, `${path}.readRateBurst`, errors)
	};
}
// src/config.ts
/** v1.28：持久化配置范围统一来自 shared/limits.ts 的 CONFIG_LIMITS.persistence（单一事实来源）。 */
const PERSISTENCE_LIMITS = CONFIG_LIMITS.persistence;
/** v1.24：默认开放准入；仅显式 legacy-cap 保留旧硬上限语义。 */
function isOpenAdmission(cfg) {
	return cfg.admissionPolicy !== "legacy-cap";
}
/**
* 校验并合并配置（未知字段拒绝；非法值不进入结果）。
* `fallback` 用于热更新：`patch` 按嵌套对象浅合并到当前配置后统一校验。
*/
function normalizeConfig(input, fallback = DEFAULT_CONFIG) {
	const errors = [];
	if (input === void 0 || input === null) return {
		ok: true,
		config: fallback,
		errors
	};
	if (!isRecord$5(input)) return {
		ok: false,
		config: fallback,
		errors: ["config: expected object"]
	};
	checkKeys(input, [
		"enabled",
		"mode",
		"failMode",
		"unmanagedPolicy",
		"admissionPolicy",
		"discoveryToolEnabled",
		"autoBaseEnabled",
		"presetAwareEnabled",
		"presetToolsetBaseEnabled",
		"dynamicBaseEnabled",
		"promoteAfterCalls",
		"dynamicBudgetEnabled",
		"dynamicBudgetReserveRatio",
		"maxPoolTools",
		"baseTools",
		"maxBaseTools",
		"allowEmptyBase",
		"maxActiveTools",
		"maxActiveTokens",
		"maxUnlockPerStep",
		"tokenWarnRatio",
		"filterEnabled",
		"filterMode",
		"autoUnlock",
		"autoUnlockThreshold",
		"unlockCooldownSteps",
		"synonyms",
		"toolKeywords",
		"guardEnabled",
		"fallbackGuard",
		"ptcPolicy",
		"debounceMs",
		"maxSessions",
		"audit",
		"metrics",
		"statusToolEnabled",
		"workspace",
		"persistence",
		"bridge"
	], "config", errors);
	const num = (key, min, max, integer = true, transform) => {
		const raw = input[key];
		const fb = fallback[key];
		if (raw === void 0) return fb;
		if (typeof raw !== "number" || !Number.isFinite(raw) || integer && !Number.isInteger(raw) || raw < min || raw > max) {
			errors.push(`config.${String(key)}: out of range`);
			return fb;
		}
		return transform ? transform(raw) : raw;
	};
	const auditRaw = input.audit;
	const auditIn = isRecord$5(auditRaw) ? auditRaw : {};
	if (auditRaw !== void 0 && !isRecord$5(auditRaw)) errors.push("config.audit: expected object");
	checkKeys(auditIn, [
		"retentionDays",
		"maxEntries",
		"logToHost"
	], "config.audit", errors);
	const metricsRaw = input.metrics;
	const metricsIn = isRecord$5(metricsRaw) ? metricsRaw : {};
	if (metricsRaw !== void 0 && !isRecord$5(metricsRaw)) errors.push("config.metrics: expected object");
	checkKeys(metricsIn, ["stepBufferSize", "churnWarnPer20Steps"], "config.metrics", errors);
	const persistenceRaw = input.persistence;
	const persistenceIn = isRecord$5(persistenceRaw) ? persistenceRaw : {};
	if (persistenceRaw !== void 0 && !isRecord$5(persistenceRaw)) errors.push("config.persistence: expected object");
	checkKeys(persistenceIn, [
		"enabled",
		"cacheEnabled",
		"auditEnabled",
		"sessionTtlHours",
		"maxSessionSnapshots",
		"flushDebounceMs"
	], "config.persistence", errors);
	const pfb = fallback.persistence ?? DEFAULT_PERSISTENCE;
	const persistence = {
		enabled: pickBool(persistenceIn.enabled, pfb.enabled, "config.persistence.enabled", errors),
		cacheEnabled: pickBool(persistenceIn.cacheEnabled, pfb.cacheEnabled, "config.persistence.cacheEnabled", errors),
		auditEnabled: pickBool(persistenceIn.auditEnabled, pfb.auditEnabled, "config.persistence.auditEnabled", errors),
		sessionTtlHours: pickInt(persistenceIn.sessionTtlHours, pfb.sessionTtlHours, PERSISTENCE_LIMITS.sessionTtlHours.min, PERSISTENCE_LIMITS.sessionTtlHours.max, "config.persistence.sessionTtlHours", errors),
		maxSessionSnapshots: pickInt(persistenceIn.maxSessionSnapshots, pfb.maxSessionSnapshots, PERSISTENCE_LIMITS.maxSessionSnapshots.min, PERSISTENCE_LIMITS.maxSessionSnapshots.max, "config.persistence.maxSessionSnapshots", errors),
		flushDebounceMs: pickInt(persistenceIn.flushDebounceMs, pfb.flushDebounceMs, PERSISTENCE_LIMITS.flushDebounceMs.min, PERSISTENCE_LIMITS.flushDebounceMs.max, "config.persistence.flushDebounceMs", errors)
	};
	const baseTools = pickStringArray(input.baseTools, fallback.baseTools, "config.baseTools", errors, CONFIG_LIMITS.baseToolsMax, TOOL_NAME_RE);
	const synonyms = pickKeywordMap(input.synonyms, fallback.synonyms, "config.synonyms", errors, 2e3, 16, /^[a-z][a-z0-9-]{0,31}$/, 1);
	const toolKeywords = pickKeywordMap(input.toolKeywords, fallback.toolKeywords, "config.toolKeywords", errors, 200, 16, TOOL_NAME_RE, 2);
	const config = {
		enabled: pickBool(input.enabled, fallback.enabled, "config.enabled", errors),
		mode: pickEnum(input.mode, fallback.mode, [
			"scope-restrict",
			"dispatch-proxy",
			"observe-only"
		], "config.mode", errors),
		failMode: pickEnum(input.failMode, fallback.failMode, ["open", "closed"], "config.failMode", errors),
		unmanagedPolicy: pickEnum(input.unmanagedPolicy, fallback.unmanagedPolicy, [
			"progressive",
			"pass-through",
			"deny"
		], "config.unmanagedPolicy", errors),
		admissionPolicy: pickEnum(input.admissionPolicy, fallback.admissionPolicy === "legacy-cap" ? "legacy-cap" : "open", ["open", "legacy-cap"], "config.admissionPolicy", errors),
		discoveryToolEnabled: pickBool(input.discoveryToolEnabled, fallback.discoveryToolEnabled, "config.discoveryToolEnabled", errors),
		autoBaseEnabled: pickBool(input.autoBaseEnabled, fallback.autoBaseEnabled, "config.autoBaseEnabled", errors),
		presetAwareEnabled: pickBool(input.presetAwareEnabled, fallback.presetAwareEnabled, "config.presetAwareEnabled", errors),
		presetToolsetBaseEnabled: pickBool(input.presetToolsetBaseEnabled, fallback.presetToolsetBaseEnabled, "config.presetToolsetBaseEnabled", errors),
		dynamicBaseEnabled: pickBool(input.dynamicBaseEnabled, fallback.dynamicBaseEnabled, "config.dynamicBaseEnabled", errors),
		promoteAfterCalls: num("promoteAfterCalls", CONFIG_LIMITS.promoteAfterCalls.min, CONFIG_LIMITS.promoteAfterCalls.max),
		dynamicBudgetEnabled: pickBool(input.dynamicBudgetEnabled, fallback.dynamicBudgetEnabled, "config.dynamicBudgetEnabled", errors),
		dynamicBudgetReserveRatio: num("dynamicBudgetReserveRatio", CONFIG_LIMITS.dynamicBudgetReserveRatio.min, CONFIG_LIMITS.dynamicBudgetReserveRatio.max, false),
		maxPoolTools: num("maxPoolTools", CONFIG_LIMITS.maxPoolTools.min, CONFIG_LIMITS.maxPoolTools.max),
		baseTools,
		maxBaseTools: num("maxBaseTools", CONFIG_LIMITS.maxBaseTools.min, CONFIG_LIMITS.maxBaseTools.max),
		allowEmptyBase: pickBool(input.allowEmptyBase, fallback.allowEmptyBase, "config.allowEmptyBase", errors),
		maxActiveTools: num("maxActiveTools", CONFIG_LIMITS.maxActiveTools.min, CONFIG_LIMITS.maxActiveTools.max),
		maxActiveTokens: num("maxActiveTokens", CONFIG_LIMITS.maxActiveTokens.min, CONFIG_LIMITS.maxActiveTokens.max),
		maxUnlockPerStep: num("maxUnlockPerStep", CONFIG_LIMITS.maxUnlockPerStep.min, CONFIG_LIMITS.maxUnlockPerStep.max),
		tokenWarnRatio: num("tokenWarnRatio", CONFIG_LIMITS.tokenWarnRatio.min, CONFIG_LIMITS.tokenWarnRatio.max, false),
		filterEnabled: pickBool(input.filterEnabled, fallback.filterEnabled, "config.filterEnabled", errors),
		filterMode: pickEnum(input.filterMode, fallback.filterMode, ["rules", "rules+keywords"], "config.filterMode", errors),
		autoUnlock: pickBool(input.autoUnlock, fallback.autoUnlock, "config.autoUnlock", errors),
		autoUnlockThreshold: num("autoUnlockThreshold", CONFIG_LIMITS.autoUnlockThreshold.min, CONFIG_LIMITS.autoUnlockThreshold.max, false),
		unlockCooldownSteps: num("unlockCooldownSteps", CONFIG_LIMITS.unlockCooldownSteps.min, CONFIG_LIMITS.unlockCooldownSteps.max),
		synonyms,
		toolKeywords,
		guardEnabled: pickBool(input.guardEnabled, fallback.guardEnabled, "config.guardEnabled", errors),
		fallbackGuard: pickEnum(input.fallbackGuard, fallback.fallbackGuard, ["pre-execute", "none"], "config.fallbackGuard", errors),
		ptcPolicy: pickEnum(input.ptcPolicy, fallback.ptcPolicy, ["relax", "ignore"], "config.ptcPolicy", errors),
		debounceMs: num("debounceMs", CONFIG_LIMITS.debounceMs.min, CONFIG_LIMITS.debounceMs.max),
		maxSessions: num("maxSessions", CONFIG_LIMITS.maxSessions.min, CONFIG_LIMITS.maxSessions.max),
		audit: {
			retentionDays: pickInt(auditIn.retentionDays, fallback.audit.retentionDays, CONFIG_LIMITS.audit.retentionDays.min, CONFIG_LIMITS.audit.retentionDays.max, "config.audit.retentionDays", errors),
			maxEntries: pickInt(auditIn.maxEntries, fallback.audit.maxEntries, CONFIG_LIMITS.audit.maxEntries.min, CONFIG_LIMITS.audit.maxEntries.max, "config.audit.maxEntries", errors),
			logToHost: pickBool(auditIn.logToHost, fallback.audit.logToHost, "config.audit.logToHost", errors)
		},
		metrics: {
			stepBufferSize: pickInt(metricsIn.stepBufferSize, fallback.metrics.stepBufferSize, CONFIG_LIMITS.metrics.stepBufferSize.min, CONFIG_LIMITS.metrics.stepBufferSize.max, "config.metrics.stepBufferSize", errors),
			churnWarnPer20Steps: pickInt(metricsIn.churnWarnPer20Steps, fallback.metrics.churnWarnPer20Steps, CONFIG_LIMITS.metrics.churnWarnPer20Steps.min, CONFIG_LIMITS.metrics.churnWarnPer20Steps.max, "config.metrics.churnWarnPer20Steps", errors)
		},
		statusToolEnabled: pickBool(input.statusToolEnabled, fallback.statusToolEnabled, "config.statusToolEnabled", errors),
		workspace: pickWorkspace(input.workspace, fallback.workspace, "config.workspace", errors),
		persistence,
		bridge: pickBridge(input.bridge, fallback.bridge, "config.bridge", errors)
	};
	return {
		ok: errors.length === 0,
		config,
		errors
	};
}
// src/util/text.ts
/** UTF-16 code unit 比较（禁用 localeCompare，保证跨 locale 确定性）。 */
function cmpStr(a, b) {
	return a < b ? -1 : a > b ? 1 : 0;
}
function dedupe(items) {
	const seen = /* @__PURE__ */ new Set();
	const out = [];
	for (const item of items) if (!seen.has(item)) {
		seen.add(item);
		out.push(item);
	}
	return out;
}
function sameStringSet(a, b) {
	if (a.size !== b.size) return false;
	for (const x of a) if (!b.has(x)) return false;
	return true;
}
function diffSet(prev, next) {
	const prevSet = new Set(prev ?? []);
	const nextSet = new Set(next);
	const added = [];
	const removed = [];
	for (const n of next) if (!prevSet.has(n)) added.push(n);
	for (const n of prevSet) if (!nextSet.has(n)) removed.push(n);
	return {
		added,
		removed
	};
}
// src/shared/text-match.ts
/** 文本归一化与词项命中（策略打分与动态元数据推断共用的无依赖工具）。 */
function normalizeText(s) {
	return s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}
const ASCII_TERM_RE = /^[a-z0-9_.-]+$/;
function termHit(text, term) {
	if (!term) return false;
	if (ASCII_TERM_RE.test(term)) {
		const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		return new RegExp(`(^|[^a-z0-9_])${escaped}([^a-z0-9_]|$)`, "i").test(text);
	}
	return text.includes(term);
}
// src/pool/derive-data.ts
/**
* v1.33：未纳管工具动态推断的词表数据域（从 pool/derive.ts 拆分）。
* 仅承载描述关键词推断的通用停用词表与显式高风险动作词表；不含算法与配置依赖，便于独立审计/调优。
*/
/** 未纳管工具描述推断时忽略的通用英文词（减少关键词噪声与误触发）。 */
const STOPWORDS = /* @__PURE__ */ new Set([
	"the",
	"and",
	"for",
	"with",
	"from",
	"this",
	"that",
	"these",
	"those",
	"your",
	"you",
	"use",
	"used",
	"using",
	"when",
	"where",
	"which",
	"what",
	"will",
	"would",
	"should",
	"could",
	"can",
	"may",
	"might",
	"must",
	"into",
	"onto",
	"over",
	"under",
	"about",
	"after",
	"before",
	"during",
	"between",
	"within",
	"without",
	"through",
	"returns",
	"return",
	"result",
	"results",
	"value",
	"values",
	"current",
	"currently",
	"given",
	"provided",
	"specified",
	"including",
	"include",
	"includes",
	"such",
	"than",
	"then",
	"also",
	"only",
	"not",
	"all",
	"any",
	"one",
	"two",
	"more",
	"most",
	"some",
	"each",
	"other",
	"others",
	"new",
	"existing",
	"first",
	"last",
	"next",
	"tool",
	"tools",
	"call",
	"calls",
	"run",
	"runs",
	"make",
	"makes",
	"get",
	"gets",
	"set",
	"sets",
	"list",
	"lists",
	"user",
	"users",
	"file",
	"files",
	"path",
	"paths",
	"name",
	"names",
	"text",
	"string",
	"object",
	"array",
	"boolean",
	"number",
	"data",
	"information",
	"based",
	"whether",
	"while",
	"there",
	"their",
	"them",
	"they",
	"have",
	"has",
	"had",
	"been",
	"being",
	"are",
	"was",
	"were",
	"will",
	"not",
	"but",
	"if",
	"as",
	"at",
	"by",
	"on",
	"of",
	"to",
	"in",
	"or",
	"an",
	"a",
	"is",
	"it",
	"its",
	"be",
	"do",
	"does",
	"did",
	"so",
	"no",
	"yes",
	"via"
]);
/** 显式高风险动作词（按整词/词元匹配，避免 remove 误伤等）。 */
const RISKY_TERMS = /* @__PURE__ */ new Set([
	"delete",
	"deleted",
	"deleting",
	"remove",
	"removed",
	"removing",
	"destroy",
	"destroyed",
	"drop",
	"dropped",
	"wipe",
	"wiped",
	"truncate",
	"truncated",
	"uninstall",
	"uninstalled",
	"revoke",
	"revoked",
	"purge",
	"purged",
	"kill",
	"killed",
	"terminate",
	"terminated",
	"reset",
	"overwrite",
	"overwritten",
	"clear",
	"cleared"
]);
// src/pool/derive.ts
const TAG_RE$3 = /^[a-z][a-z0-9-]{0,31}$/;
const WORD_RE = /^[a-z0-9_-]{2,24}$/;
const CJK_WORD_RE = /^[\u3400-\u9fff]{2,8}$/;
/** 自动常驻基础集的核心标签（只读/读取/文件类）；写入与执行类默认不常驻。 */
const AUTO_BASE_TAGS = Object.freeze(["read", "file"]);
const AUTO_BASE_EXCLUDED_TAGS = Object.freeze([
	"write",
	"shell",
	"destructive"
]);
/** 未纳管工具描述推断时忽略的通用英文词（减少关键词噪声与误触发）。 */
/** 显式高风险动作词（按整词/词元匹配，避免 remove 误伤等）。 */
function sanitizeHostTagList(hostTags) {
	if (!hostTags) return [];
	return dedupe(hostTags.filter((t) => typeof t === "string" && TAG_RE$3.test(t))).slice(0, 8);
}
/**
* 为未纳管工具推断标签（宿主标签优先，其次按 cfg.synonyms 顺序推断，最多 8 个）。
* 输入 name 支持 camelCase；description 可为空（此时仅凭名称词元推断）。
*/
function deriveUnmanagedTags(name, description, hostTags, cfg) {
	const base = sanitizeHostTagList(hostTags);
	const seen = new Set(base);
	const text = normalizeText(`${toolNameTokens$1(name).join(" ")} ${description}`);
	if (text.length === 0) return base;
	for (const [tagRaw, words] of Object.entries(cfg.synonyms)) {
		const tag = tagRaw.toLowerCase();
		if (!TAG_RE$3.test(tag) || seen.has(tag) || tag === "destructive") continue;
		if ([tag, ...words.map((w) => normalizeText(String(w)))].some((term) => term.length > 0 && termHit(text, term))) {
			seen.add(tag);
			base.push(tag);
			if (base.length >= 8) break;
		}
	}
	return base;
}
/**
* 从工具描述提取高信号检索词（仅未纳管工具；去重、去停用词、去名称词元，最多 12 个）。
* 支持英文/数字词元与 2–8 字中文短语；不生成自由文本，全部通过关键词字符集校验。
*/
function deriveDescriptionKeywords(name, description, extra) {
	const nameTokens = new Set(toolNameTokens$1(name));
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	const push = (raw) => {
		const w = raw.normalize("NFKC").trim().toLowerCase();
		if (!w || w.length < 2 || w.length > 24 || nameTokens.has(w) || STOPWORDS.has(w) || seen.has(w)) return;
		if (!WORD_RE.test(w) && !CJK_WORD_RE.test(w)) return;
		seen.add(w);
		out.push(w);
	};
	for (const w of extra ?? []) push(w);
	for (const m of description.toLowerCase().matchAll(/[a-z0-9_-]{2,24}/g)) push(m[0]);
	for (const segment of description.match(/[\u3400-\u9fff]+/g) ?? []) if (segment.length <= 8) push(segment);
	else for (let i = 0; i + 2 <= segment.length && out.length < 26; i += 2) push(segment.slice(i, i + 6));
	return out.slice(0, 12);
}
/**
* 未纳管工具是否应视为高风险（仅显式高风险动作词元/宿主 destructive 标签）。
* 刻意只检查工具名词元而不扫描描述正文：避免 `write`/`edit` 描述中的
* “overwrite an existing file” 被误判为仅手动解锁，普通写工具仍可按需解锁/激活。
*/
function inferUnmanagedRisky(name, _description, tags) {
	if (tags.includes("destructive")) return true;
	return toolNameTokens$1(name).some((t) => RISKY_TERMS.has(t));
}
function isProgressive(cfg) {
	return cfg.unmanagedPolicy === "progressive";
}
/** 未纳管工具在 progressive 模式下是否按已托管工具治理（可打分/反馈/发现激活）。 */
function isGovernedUnmanaged(rec, cfg) {
	return rec.manifestStatus === "managed" || isProgressive(cfg);
}
/**
* 是否 manual-only（仅手动解锁）：
* - 已纳管：manifest.hints.unlockPolicy === 'manual'；
* - progressive 未纳管：显式高风险动作词/宿主 destructive 标签（write/edit/patch 不算）。
*/
function isManualOnly(rec, cfg) {
	if (rec.manifestStatus === "managed") return rec.manifest?.hints?.unlockPolicy === "manual";
	if (!isProgressive(cfg)) return false;
	return inferUnmanagedRisky(rec.name, rec.description, rec.tags);
}
/** 是否允许自动解锁（排除 manual 与 manifest.autoUnlock=false）。 */
function isAutoUnlockEligible(rec, cfg) {
	if (!isGovernedUnmanaged(rec, cfg)) return false;
	if (isManualOnly(rec, cfg)) return false;
	if (rec.manifestStatus === "managed" && rec.manifest?.hints?.autoUnlock === false) return false;
	return cfg.autoUnlock;
}
/**
* 自动常驻基础集的确定性排序键：
* 得分越高越优先（read=3、file=2，其它核心标签不计分），再按 pluginId、name 字典序。
* 仅未纳管、可用、非 manual/destructive、且命中 AUTO_BASE_TAGS 且不含排除标签的工具入选。
*/
function autoBaseScore(rec) {
	let score = 0;
	if (rec.tags.includes("read")) score += 3;
	if (rec.tags.includes("file")) score += 2;
	if (rec.tags.includes("search")) score += 1;
	return score;
}
function pickAutoBase(all, progressive, enabled) {
	if (!progressive || !enabled) return [];
	return all.filter((rec) => {
		if (rec.registered === false) return false;
		if (rec.manifestStatus === "managed") return false;
		if (rec.availability && rec.availability.available === false) return false;
		if (!rec.tags.some((t) => AUTO_BASE_TAGS.includes(t))) return false;
		if (rec.tags.some((t) => AUTO_BASE_EXCLUDED_TAGS.includes(t))) return false;
		return true;
	}).map((rec) => ({
		name: rec.name,
		key: `${autoBaseScore(rec)}`,
		pluginId: rec.pluginId ?? ""
	})).sort((a, b) => Number(b.key) - Number(a.key) || cmpStr(a.pluginId, b.pluginId) || cmpStr(a.name, b.name)).slice(0, 6).map((x) => x.name);
}
const AUTO_BASE_PRESET_FALLBACK_TAGS = Object.freeze([
	"search",
	"web",
	"read"
]);
/**
* v1.22：预设感知自动常驻。
* 1. 仅在会话 Preset 真实可见的工具集合 `universe` 内挑选 read/file 核心（沿用 pickAutoBase 规则与上限）；
* 2. 若该作用域没有 read/file 核心（如 chat 预设仅暴露 web_search/web_fetch），回退挑选最多 3 个
*    search/web/read 类只读工具，避免强制多轮 gateway_tools 发现；
* 3. 仍无合格候选则返回空（由内部入口 gateway_tools 承担发现，不注入作用域外工具）。
*/
function pickPresetAutoBase(all, universe, progressive, enabled) {
	if (!progressive || !enabled) return [];
	const inUniverse = all.filter((rec) => universe.has(rec.name));
	const core = pickAutoBase(inUniverse, true, true);
	if (core.length > 0) return core;
	const rank = (rec) => {
		let score = 0;
		if (rec.tags.includes("read")) score += 3;
		if (rec.tags.includes("search")) score += 2;
		if (rec.tags.includes("web")) score += 1;
		return score;
	};
	return inUniverse.filter((rec) => {
		if (rec.registered === false) return false;
		if (rec.manifestStatus === "managed") return false;
		if (rec.availability && rec.availability.available === false) return false;
		if (!rec.tags.some((t) => AUTO_BASE_PRESET_FALLBACK_TAGS.includes(t))) return false;
		if (rec.tags.some((t) => AUTO_BASE_EXCLUDED_TAGS.includes(t))) return false;
		return true;
	}).map((rec) => ({
		rec,
		score: rank(rec)
	})).sort((a, b) => b.score - a.score || cmpStr(a.rec.pluginId ?? "", b.rec.pluginId ?? "") || cmpStr(a.rec.name, b.rec.name)).slice(0, 3).map((x) => x.rec.name);
}
/** v1.24：不允许进入最小初始注入的辅助/执行/网络/知识类标签。 */
const AUTO_BASE_OPEN_EXCLUDED_TAGS = Object.freeze([
	"write",
	"shell",
	"destructive",
	"web",
	"agent",
	"task",
	"goal",
	"plan",
	"schedule",
	"code",
	"env",
	"runtime",
	"knowledge",
	"git",
	"skill",
	"mcp",
	"memory"
]);
function officialCoreRole(rec) {
	if (rec.official !== true) return null;
	if (rec.registered === false) return null;
	if (rec.manifestStatus === "managed") return null;
	if (rec.availability && rec.availability.available === false) return null;
	if (rec.tags.some((t) => AUTO_BASE_OPEN_EXCLUDED_TAGS.includes(t))) return null;
	const read = rec.tags.includes("read");
	const search = rec.tags.includes("search");
	const file = rec.tags.includes("file");
	const image = rec.tags.includes("image") || rec.tags.includes("media");
	if (read && image) return {
		role: "image-read",
		score: 96
	};
	if (read && file) return {
		role: "read",
		score: 100
	};
	if (search && file) return {
		role: "file-search",
		score: 90
	};
	if (search && (rec.tags.includes("glob") || rec.tags.includes("grep"))) return {
		role: "file-search",
		score: 86
	};
	return null;
}
/**
* v1.24：开放准入的官方核心最小注入。
* - 仅官方来源工具可入选，不维护静态工具名表；
* - 按能力角色覆盖去重：read 最多 1、image-read 最多 1、file-search 最多 2；
* - 排除写入/执行/网络/知识库/环境/运行时/MCP 等辅助类标签；
* - 无合格候选返回空（基础集仅内部入口），不回退第三方搜索/读取工具。
*/
function pickOfficialCoreAutoBase(all, universe, progressive, enabled) {
	if (!progressive || !enabled) return [];
	const roleCap = {
		read: 1,
		"file-search": 2,
		"image-read": 1
	};
	const roleCount = {
		read: 0,
		"file-search": 0,
		"image-read": 0
	};
	const ranked = [];
	for (const rec of all) {
		if (universe !== null && !universe.has(rec.name)) continue;
		const role = officialCoreRole(rec);
		if (!role) continue;
		ranked.push({
			rec,
			role: role.role,
			score: role.score
		});
	}
	ranked.sort((a, b) => b.score - a.score || cmpStr(a.rec.pluginId ?? "", b.rec.pluginId ?? "") || cmpStr(a.rec.name, b.rec.name));
	const picked = [];
	for (const item of ranked) {
		if (picked.length >= 4) break;
		if (roleCount[item.role] >= roleCap[item.role]) continue;
		roleCount[item.role] += 1;
		picked.push(item.rec.name);
	}
	return picked;
}
// src/policy/base.ts
/**
* 基础可用集 B（12 A3，v1.20 扩展，v1.22 预设感知 + 动态晋升，v1.29 预设官方工具集最小常驻）：
* 0. 网关内部工具（pool.internalNames，如 gateway_tools/gateway_status）始终进入 base，不占 maxBaseTools 配额；
* 0.5 v1.29：会话 Agent Preset 包含的官方工具集 `options.presetTools`（open 准入 + progressive +
*    `presetToolsetBaseEnabled`）作为最小常驻集紧随内部入口之后：
*    - 必须存在且已注册、在会话 universe 内、未被 deactivate；不可用者进入 `suspended`；
*    - 预设本身即授权来源，不受 manual-only 启发式限制（如官方 `job_kill`）；仍尊重 denied/workspace
*      （由 decideStep [2] seed 阶段处理）；
*    - 不占 `maxBaseTools` 配额，保证宿主预设官方工具集完整加载（例如 standard 31 个 / minimal 的 `pwsh`）；
* 1. 显式候选 `config.baseTools` 按配置顺序（去重，须存在于池；可含未纳管工具，由纳管策略另行约束）；
* 2. hint 候选 `manifest.hints.baseCandidate === true` 仅限已纳管、`unlockPolicy !== 'manual'`、
*    标签不含 `destructive`，按 `pluginId` 再 `name` 排序（确定性，独立于注册顺序）；
* 3. v1.22：动态晋升 `options.promoted`（会话内调用频率达阈值的工具；排除 manual-only，受总配额约束）；
* 4. v1.20：progressive 模式下当显式与 hint 候选均为空且 autoBaseEnabled=true 时，自动常驻
*    只读发现类未纳管核心（标签命中 read/file、排除 write/shell/destructive，最多 6 个，确定性排序）；
*    v1.22 起若提供 `options.universe`，仅在该会话 Preset 真实可见集合内选择；无 read/file 核心时回退
*    最多 3 个 search/web/read 只读工具（如 chat 预设的 web_search/web_fetch）；
*    v1.24 默认 open 准入时改为仅官方来源核心角色覆盖（read / file-search / image-read，最多 4 个），
*    无官方核心时基础集仅内部入口，不再回退第三方搜索/网页工具；legacy-cap 保留上述旧行为；
* 5. 合并去重后逐个判定可用性：不可用 → `suspended`；可用且未超过动态基础配额（v1.41：`effectiveBaseToolsLimit`，
*    配置 `maxBaseTools` 为软下限并至少容纳全部显式 `baseTools`，0 仍表示关闭非内部基础注入，不含内部工具）→ `baseSet`；超过 → `truncated`；
* 6. 无用户/hint/auto/晋升基础工具且 `allowEmptyBase=false` 时退化为池序前同样动态配额个（同样受 universe 约束）；
* 本函数不处理 pinned：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)` 由 decideStep / workspace view 合成。
*/
function resolveBase(pool, cfg, options = {}) {
	const universe = options.universe ?? null;
	const excluded = options.excluded ?? /* @__PURE__ */ new Set();
	const openAdmission = isOpenAdmission(cfg);
	const internal = dedupe(pool.internalNames ?? []).filter((n) => pool.byName.has(n));
	const internalSet = new Set(internal);
	const inUniverse = (name) => (universe === null || universe.has(name) || internalSet.has(name)) && (!excluded.has(name) || internalSet.has(name));
	const presetCandidates = [];
	const presetSet = /* @__PURE__ */ new Set();
	if (cfg.presetToolsetBaseEnabled !== false && openAdmission && isProgressive(cfg) && options.presetTools && options.presetTools.length > 0) for (const name of options.presetTools) {
		if (typeof name !== "string" || name.length === 0) continue;
		if (internalSet.has(name) || presetSet.has(name)) continue;
		if (!inUniverse(name)) continue;
		const rec = pool.byName.get(name);
		if (!rec || !rec.registered) continue;
		presetSet.add(name);
		presetCandidates.push(name);
	}
	const explicit = dedupe(cfg.baseTools).filter((n) => pool.byName.has(n) && !internalSet.has(n) && inUniverse(n));
	const explicitSet = new Set(explicit);
	const baseLimit = effectiveBaseToolsLimit(cfg.maxBaseTools, explicit.length);
	const hinted = pool.all.filter((rec) => !internalSet.has(rec.name) && !explicitSet.has(rec.name) && inUniverse(rec.name) && rec.registered && rec.manifestStatus === "managed" && rec.manifest?.hints?.baseCandidate === true && rec.manifest?.hints?.unlockPolicy !== "manual" && !rec.tags.includes("destructive")).sort((a, b) => cmpStr(a.pluginId ?? "", b.pluginId ?? "") || cmpStr(a.name, b.name));
	const hintedSet = new Set(hinted.map((r) => r.name));
	const promoted = [];
	if (!openAdmission) for (const name of dedupe(options.promoted ?? [])) {
		if (internalSet.has(name) || explicitSet.has(name) || hintedSet.has(name)) continue;
		if (!inUniverse(name)) continue;
		const rec = pool.byName.get(name);
		if (!rec || !rec.registered || !isProgressive(cfg)) continue;
		if (isManualOnly(rec, cfg)) continue;
		promoted.push(name);
	}
	let autoBase = [];
	if (explicit.length === 0 && hinted.length === 0 && isProgressive(cfg) && cfg.autoBaseEnabled) autoBase = (openAdmission ? pickOfficialCoreAutoBase(pool.all, universe, true, true) : universe === null ? pickAutoBase(pool.all, true, true) : pickPresetAutoBase(pool.all, universe, true, true)).filter((name) => {
		const rec = pool.byName.get(name);
		return rec !== void 0 && !isManualOnly(rec, cfg);
	});
	const ordered = dedupe([
		...internal,
		...presetCandidates,
		...explicit,
		...hinted.map((r) => r.name),
		...promoted,
		...autoBase
	]);
	const baseSet = [];
	const suspended = [];
	let truncated = false;
	let userBaseCount = 0;
	for (const name of ordered) {
		const rec = pool.byName.get(name);
		if (!rec) continue;
		if (rec.availability !== null && !rec.availability.available) {
			suspended.push(name);
			continue;
		}
		if (internalSet.has(name)) {
			baseSet.push(name);
			continue;
		}
		if (presetSet.has(name)) {
			baseSet.push(name);
			continue;
		}
		if (userBaseCount >= baseLimit) {
			truncated = true;
			continue;
		}
		baseSet.push(name);
		userBaseCount += 1;
	}
	let fallbackUsed = false;
	if (baseSet.every((n) => internalSet.has(n)) && !cfg.allowEmptyBase) {
		for (const name of pool.names) {
			if (userBaseCount >= baseLimit) break;
			if (baseSet.includes(name) || internalSet.has(name) || !inUniverse(name)) continue;
			const rec = pool.byName.get(name);
			if (rec !== void 0 && isManualOnly(rec, cfg)) continue;
			if (pool.availableNames.has(name)) {
				baseSet.push(name);
				userBaseCount += 1;
			}
		}
		fallbackUsed = userBaseCount > 0;
	}
	suspended.sort(cmpStr);
	return {
		baseSet,
		suspended,
		truncated,
		fallbackUsed
	};
}
// src/policy/budget.ts
function tokensOfNames(pool, names) {
	let sum = 0;
	for (const n of names) sum += pool.byName.get(n)?.tokens ?? 0;
	return sum;
}
function computeEffectiveBudget(input) {
	const { cfg, pool, baseSet, ptc } = input;
	const baseTools = baseSet.length;
	const baseTokens = tokensOfNames(pool, baseSet);
	let tools = cfg.maxActiveTools;
	let tokens = cfg.maxActiveTokens;
	const dynamic = cfg.dynamicBudgetEnabled;
	if (dynamic) {
		const ratio = Math.min(2, Math.max(.1, cfg.dynamicBudgetReserveRatio));
		const toolReserve = Math.max(4, Math.ceil(baseTools * ratio));
		const tokenReserve = Math.max(DYNAMIC_BUDGET_MIN_EXTRA_TOKENS, Math.ceil(baseTokens * ratio));
		tools = Math.min(cfg.maxActiveTools, Math.max(1, baseTools) + toolReserve);
		tokens = Math.min(cfg.maxActiveTokens, baseTokens + tokenReserve);
	}
	const relaxed = ptc && cfg.ptcPolicy === "relax";
	if (relaxed) {
		tools = Math.min(200, tools * 2);
		tokens = Math.min(1e5, Math.round(tokens * 1.5));
	}
	return {
		tools: Math.max(1, Math.floor(tools)),
		tokens: Math.max(1, Math.floor(tokens)),
		dynamic,
		baseTools,
		baseTokens,
		relaxed
	};
}
// src/shared/session-ref.ts
/**
* v1.38：宿主会话的不透明稳定引用。
* 仅用于把宿主 sessionId 映射为可跨重启/重排/运行时索引变化的短引用（sr_<16hex>）；
* 原始 sessionId 不进入 HTTP 响应、审计、日志或持久化档案。
*/
const DOMAIN = "dsh-plugin-anicgate:session:v1:";
const REF_RE = /^sr_[0-9a-f]{16}$/;
/** 将宿主 sessionId 归一化为稳定不透明 sessionRef；空/非法输入返回 null。 */
function sessionRefOf(sessionId) {
	if (typeof sessionId !== "string") return null;
	const s = sessionId.trim();
	if (s.length === 0 || s.length > 512) return null;
	return `sr_${sha256Hex(`${DOMAIN}${s}`).slice(0, 16)}`;
}
/** 严格校验 sessionRef 形状（不接受原始 sessionId）。 */
function isSessionRef(value) {
	return typeof value === "string" && REF_RE.test(value);
}
/** v1.30：构建 GatewayStatus（语义与 v1.29 完全一致）。 */
function buildGatewayStatus(input) {
	const { cfg, pool, entries, wsState, hostWs, sessionEntry, sessionView } = input;
	const configured = wsState.profiles.length;
	const pluginGroups = /* @__PURE__ */ new Set();
	let hasUnowned = false;
	for (const rec of pool.all) if (typeof rec.pluginId === "string" && rec.pluginId.length > 0) pluginGroups.add(rec.pluginId);
	else hasUnowned = true;
	const adapterDegradedActive = input.adapterDegradedActive;
	const wsDegraded = wsState.degraded !== "none";
	const base = resolveBase(pool, cfg);
	const baseVisible = new Set(base.baseSet);
	for (const n of pool.internalNames) {
		const rec = pool.byName.get(n);
		if (rec && rec.registered && (rec.availability === null || rec.availability.available)) baseVisible.add(n);
	}
	if (cfg.unmanagedPolicy === "pass-through") {
		for (const rec of pool.all) if (rec.manifestStatus !== "managed" && rec.registered) baseVisible.add(rec.name);
		for (const n of pool.overflowNames) baseVisible.add(n);
	}
	let baseTokens = 0;
	for (const n of baseVisible) baseTokens += pool.byName.get(n)?.tokens ?? 0;
	baseTokens = Math.min(pool.totalTokens, baseTokens);
	const estimatedTokenSaved = Math.max(0, pool.totalTokens - baseTokens);
	const status = {
		gateway: {
			version: input.version,
			apiVersion: input.apiVersion,
			enabled: cfg.enabled,
			mode: cfg.mode,
			unmanagedPolicy: cfg.unmanagedPolicy,
			admissionPolicy: isOpenAdmission(cfg) ? "open" : "legacy-cap",
			effectiveMode: input.effectiveMode,
			degraded: adapterDegradedActive || wsDegraded,
			...input.degradedReason ? { degradedReason: input.degradedReason } : {},
			...adapterDegradedActive ? { degradedRetryInMs: Math.max(0, input.nextProbeAt - input.nowMs) } : {},
			configRevision: input.configRevision,
			workspaces: {
				total: wsState.index.size,
				configured,
				degraded: wsState.degraded === "none" ? null : wsState.degraded,
				hostSupported: hostWs.supported,
				hostSynced: hostWs.synced
			},
			capabilities: { ...input.capabilities },
			persistence: {
				configured: input.persistence.configured,
				enabled: input.persistence.enabled,
				loaded: input.persistence.loaded,
				degraded: input.persistence.degraded,
				cacheEnabled: input.persistence.cacheEnabled,
				auditEnabled: input.persistence.auditEnabled,
				snapshots: input.persistence.snapshots,
				...input.persistence.stats ? { ...input.persistence.stats } : {}
			},
			errors: input.errors.map((e) => ({ ...e }))
		},
		pool: {
			total: pool.all.length,
			available: pool.available.length,
			managed: pool.managedCount,
			unmanaged: pool.unmanagedCount,
			pending: pool.pendingCount,
			overflow: pool.overflow,
			overflowNames: [...pool.overflowNames],
			capacity: pool.capacity ?? null,
			capacityExpanded: pool.capacityExpanded ?? false,
			...pool.cache ? { cache: { ...pool.cache } } : {},
			tokenEstimateTotal: pool.totalTokens,
			baseTokenEstimate: baseTokens,
			estimatedTokenSaved,
			deferLoading: pool.deferLoadingCount,
			plugins: pluginGroups.size + (hasUnowned ? 1 : 0)
		},
		sessions: entries.map((e) => {
			const ref = sessionRefOf(e.agentId);
			const s = {
				index: e.index,
				startedAt: e.startedAt,
				steps: e.state.steps,
				activeCount: e.state.activeSet.size,
				...ref ? { sessionRef: ref } : {},
				...e.runtime.restoredFromDisk ? { restored: true } : {}
			};
			const wi = e.runtime.boundIndex;
			if (wi) s.workspaceIndex = wi;
			return s;
		}),
		session: null
	};
	if (!sessionEntry) return status;
	const st = sessionEntry.state;
	const decision = input.lastDecision;
	const profile = sessionEntry.runtime.boundKey ? wsState.profiles.find((p) => p.key === sessionEntry.runtime.boundKey) ?? null : null;
	const sortedActive = pool.names.filter((n) => st.activeSet.has(n));
	const tokenEstimate = sortedActive.reduce((sum, n) => sum + (pool.byName.get(n)?.tokens ?? 0), 0);
	const ptcBypass = sessionEntry.runtime.ptcBypass;
	const hint = ptcBypass || !decision ? [] : decision.candidates.filter((c) => c.eligible && c.score >= cfg.autoUnlockThreshold).slice(0, 16).map((c) => c.name);
	const visibleSet = input.visibleSet;
	let visibleTokens = 0;
	for (const n of visibleSet) visibleTokens += pool.byName.get(n)?.tokens ?? 0;
	visibleTokens = Math.min(pool.totalTokens, visibleTokens);
	const tokenSavedRatio = pool.totalTokens > 0 ? Math.round(Math.max(0, Math.min(1, (pool.totalTokens - visibleTokens) / pool.totalTokens)) * 1e4) / 1e4 : 0;
	const universe = input.universe;
	const presetToolCount = universe === null ? void 0 : [...universe].filter((n) => !pool.internalNames.includes(n)).length;
	const presetToolset = ptcBypass ? [] : input.presetToolset;
	const presetToolsetCount = presetToolset.length;
	const presetToolsetBaseActive = !ptcBypass && input.presetToolsetBaseActive;
	const presetToolsetBaseCount = presetToolsetCount > 0 && presetToolsetBaseActive ? presetToolset.filter((n) => st.baseSet.includes(n) && st.activeSet.has(n)).length : 0;
	const openAdmission = isOpenAdmission(cfg);
	const budget = ptcBypass || openAdmission ? {
		tools: 0,
		tokens: 0
	} : st.effectiveToolBudget > 0 && st.effectiveTokenBudget > 0 ? {
		tools: st.effectiveToolBudget,
		tokens: st.effectiveTokenBudget
	} : computeEffectiveBudget({
		cfg,
		pool,
		baseSet: st.baseSet,
		ptc: false
	});
	const hostExemptRaw = sessionEntry.runtime.restrictionActive ? [...sessionEntry.runtime.hostExemptNames].filter((n) => !visibleSet.has(n)).sort(cmpStr) : [];
	const hostExemptVisibleNames = hostExemptRaw.slice(0, 64);
	const modelVisibleCount = (/* @__PURE__ */ new Set([...visibleSet, ...hostExemptRaw])).size;
	const manualSet = st.manualActivated ?? /* @__PURE__ */ new Set();
	const feedbackSet = st.feedbackActivated ?? /* @__PURE__ */ new Set();
	let sourceBase = 0;
	let sourceManual = 0;
	let sourceFeedback = 0;
	for (const n of st.activeSet) if (feedbackSet.has(n)) sourceFeedback += 1;
	else if (manualSet.has(n)) sourceManual += 1;
	else sourceBase += 1;
	const sessionRef = sessionRefOf(sessionEntry.agentId);
	const session = {
		index: sessionEntry.index,
		...sessionRef ? { sessionRef } : {},
		baseSet: [...st.baseSet],
		activeSet: sortedActive,
		suspended: [...st.suspended].sort(),
		denied: [...st.denied].sort(),
		promotedTools: [...st.promotedTools].sort(),
		budgetTools: budget.tools,
		budgetTokens: budget.tokens,
		budgetDynamic: !ptcBypass && !openAdmission && cfg.dynamicBudgetEnabled,
		admissionPolicy: openAdmission ? "open" : "legacy-cap",
		budgetEnforced: !openAdmission,
		...sessionEntry.runtime.presetId ? { presetId: sessionEntry.runtime.presetId } : {},
		...presetToolCount !== void 0 ? { presetToolCount } : {},
		...presetToolsetCount > 0 ? { presetToolsetCount } : {},
		...presetToolsetCount > 0 && presetToolsetBaseActive ? {
			presetToolsetApplied: true,
			presetToolsetBaseCount
		} : {},
		...ptcBypass ? { ptcBypass: true } : {},
		overBudget: openAdmission ? false : st.overBudget,
		fingerprint: st.appliedFingerprint ?? "",
		cacheHitStreak: st.cacheHitStreak,
		fingerprintChanges: st.fingerprintChanges,
		cooldownRemaining: st.cooldownRemaining,
		tokenEstimate,
		visibleCount: visibleSet.size,
		modelVisibleCount,
		hostExemptVisibleCount: hostExemptRaw.length,
		...hostExemptVisibleNames.length > 0 ? { hostExemptVisibleNames } : {},
		activationSources: {
			base: sourceBase,
			manual: sourceManual,
			feedback: sourceFeedback
		},
		visibleTokens,
		tokenSavedRatio,
		steps: st.steps,
		lastChange: st.lastChange ? {
			step: st.lastChange.step,
			reasons: st.lastChange.reasons,
			blocked: st.lastChange.blocked,
			at: st.lastChange.at
		} : null
	};
	if (st.workspaceKey !== null && st.pinnedSnapshot.length > 0) session.pinnedSnapshot = [...st.pinnedSnapshot];
	if (hint.length > 0) session.candidateHint = hint;
	if (sessionView) session.workspace = {
		index: sessionView.index ?? "",
		mode: sessionView.mode,
		source: sessionEntry.runtime.boundSource,
		pinnedCount: sessionView.pinnedEff.length,
		deniedCount: sessionView.denied.size,
		reconciledRevision: sessionEntry.runtime.snapshotFrozen ? st.workspaceRevision : null
	};
	else if (sessionEntry.runtime.boundSource !== "none" || sessionEntry.runtime.boundIndex) session.workspace = {
		index: sessionEntry.runtime.boundIndex ?? "",
		mode: profile?.mode ?? "inherit",
		source: sessionEntry.runtime.boundSource,
		pinnedCount: st.pinnedSnapshot.length,
		deniedCount: profile?.denied.length ?? 0,
		reconciledRevision: sessionEntry.runtime.snapshotFrozen ? st.workspaceRevision : null
	};
	status.session = session;
	return status;
}
// src/session/toolset-store.ts
/**
* v1.39：会话级最小工具集覆盖存储（独立 session-toolsets.json，key 为不透明 sessionRef）。
* 仅保存 delta（added/removed）与 revision/updatedAt，不保存原始 sessionId/cwd/标题/路径。
* 原子写 + .bak + sha256 校验和 + 上限护栏 + LRU 淘汰；写失败内存不变。
*/
const SESSION_TOOLSET_FILE = "session-toolsets.json";
const SESSION_TOOLSET_BACKUP = "session-toolsets.json.bak";
const MAX_FILE_BYTES = 8388608;
const MAX_TOOL_NAME_LEN = 128;
function isRecord$4(v) {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
function cleanToolList(raw, max) {
	if (raw === void 0) return [];
	if (!Array.isArray(raw)) return null;
	if (raw.length > max) return null;
	const out = /* @__PURE__ */ new Set();
	for (const item of raw) {
		if (typeof item !== "string" || item.length === 0 || item.length > MAX_TOOL_NAME_LEN) return null;
		if (!TOOL_NAME_RE.test(item)) return null;
		out.add(item);
	}
	return [...out].sort();
}
/** 校验并规范化 PUT 负载（纯函数，供路由与存储共用）。 */
function normalizeSessionToolsetPatch(raw) {
	if (!isRecord$4(raw)) return null;
	if (raw.mode !== "inherit" && raw.mode !== "custom") return null;
	const added = cleanToolList(raw.added, 512);
	const removed = cleanToolList(raw.removed, 512);
	if (added === null || removed === null) return null;
	if (added.length > 0 && removed.length > 0) {
		for (const n of added) if (removed.includes(n)) return null;
	}
	if (added.length + removed.length > 1024) return null;
	if (raw.mode === "inherit") {
		if (added.length > 0 || removed.length > 0) return {
			mode: "inherit",
			added: [],
			removed: []
		};
		return {
			mode: "inherit",
			added: [],
			removed: []
		};
	}
	return {
		mode: "custom",
		added,
		removed
	};
}
function checksumOf$1(entries, updatedAt) {
	return sha256Hex(JSON.stringify({
		version: 1,
		updatedAt,
		entries: entries.map((e) => ({ ...e }))
	}));
}
function validateEntry(v) {
	if (!isRecord$4(v)) return null;
	if (typeof v.ref !== "string" || !isSessionRef(v.ref)) return null;
	if (v.mode !== "inherit" && v.mode !== "custom") return null;
	const added = cleanToolList(v.added, 512);
	const removed = cleanToolList(v.removed, 512);
	if (added === null || removed === null) return null;
	if (v.mode === "inherit" && (added.length > 0 || removed.length > 0)) return null;
	if (added.length + removed.length > 1024) return null;
	for (const n of added) if (removed.includes(n)) return null;
	if (typeof v.revision !== "number" || !Number.isInteger(v.revision) || v.revision < 1) return null;
	if (typeof v.updatedAt !== "number" || !Number.isFinite(v.updatedAt)) return null;
	return {
		ref: v.ref,
		mode: v.mode,
		added,
		removed,
		revision: v.revision,
		updatedAt: v.updatedAt
	};
}
function parseSessionToolsetsFile(text) {
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		return { ok: false };
	}
	if (!isRecord$4(raw) || raw.version !== 1) return { ok: false };
	if (typeof raw.updatedAt !== "number" || !Number.isFinite(raw.updatedAt)) return { ok: false };
	if (!Array.isArray(raw.entries) || raw.entries.length > 512) return { ok: false };
	if (typeof raw.checksum !== "string") return { ok: false };
	const entries = [];
	const seen = /* @__PURE__ */ new Set();
	for (const item of raw.entries) {
		const e = validateEntry(item);
		if (!e || seen.has(e.ref)) return { ok: false };
		seen.add(e.ref);
		entries.push(e);
	}
	if (checksumOf$1(entries, raw.updatedAt) !== raw.checksum) return { ok: false };
	return {
		ok: true,
		entries,
		updatedAt: raw.updatedAt
	};
}
async function readCandidate$1(path) {
	try {
		const st = await promises.lstat(path);
		if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_FILE_BYTES) return {
			text: null,
			bad: true
		};
		return {
			text: await promises.readFile(path, "utf8"),
			bad: false
		};
	} catch (err) {
		if (err.code === "ENOENT") return {
			text: null,
			bad: false
		};
		return {
			text: null,
			bad: true
		};
	}
}
var SessionToolsetStore = class {
	entries = /* @__PURE__ */ new Map();
	dir = null;
	loaded = false;
	loadedState = "none";
	chain = Promise.resolve();
	enqueue(task) {
		const run = this.chain.then(task, task);
		this.chain = run.then(() => void 0, () => void 0);
		return run;
	}
	state() {
		return {
			entries: this.entries.size,
			degraded: this.loadedState
		};
	}
	/** 加载持久化文件；未加载/失败时按空表处理（继承默认），会尝试 .bak 回退。 */
	async load(dir) {
		this.dir = dir;
		const mainRes = await readCandidate$1(join(dir, SESSION_TOOLSET_FILE));
		const bakRes = await readCandidate$1(join(dir, SESSION_TOOLSET_BACKUP));
		const tryParse = (text) => text !== null ? parseSessionToolsetsFile(text) : { ok: false };
		const main = tryParse(mainRes.text);
		if (main.ok) {
			this.applyLoaded(main.entries, "none");
			return;
		}
		const bak = tryParse(bakRes.text);
		if (bak.ok) {
			this.applyLoaded(bak.entries, "backup");
			return;
		}
		const existed = mainRes.text !== null || bakRes.text !== null || mainRes.bad || bakRes.bad;
		this.applyLoaded([], existed ? "reset" : "none");
	}
	applyLoaded(entries, degraded) {
		const map = /* @__PURE__ */ new Map();
		for (const e of entries) map.set(e.ref, {
			mode: e.mode,
			added: [...e.added],
			removed: [...e.removed],
			revision: e.revision,
			updatedAt: e.updatedAt
		});
		this.entries = map;
		this.loaded = true;
		this.loadedState = degraded;
	}
	/** 读取某会话覆盖视图；不存在或未加载返回继承默认 revision 0。 */
	view(ref) {
		if (!isSessionRef(ref)) return {
			mode: "inherit",
			added: [],
			removed: [],
			revision: 0,
			updatedAt: 0
		};
		const e = this.entries.get(ref);
		if (!e) return {
			mode: "inherit",
			added: [],
			removed: [],
			revision: 0,
			updatedAt: 0
		};
		return {
			mode: e.mode,
			added: [...e.added],
			removed: [...e.removed],
			revision: e.revision,
			updatedAt: e.updatedAt
		};
	}
	async persist(next, updatedAt) {
		const dir = this.dir;
		if (!dir) return false;
		const list = [...next.entries()].map(([ref, e]) => ({
			ref,
			...e
		})).sort((a, b) => a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0);
		const payload = {
			version: 1,
			updatedAt,
			entries: list,
			checksum: checksumOf$1(list, updatedAt)
		};
		const text = JSON.stringify(payload);
		if (Buffer.byteLength(text, "utf8") > MAX_FILE_BYTES) return false;
		const mainPath = join(dir, SESSION_TOOLSET_FILE);
		const bakPath = join(dir, SESSION_TOOLSET_BACKUP);
		const tmpPath = join(dir, `${SESSION_TOOLSET_FILE}.${process.pid}.${Date.now()}.tmp`);
		try {
			await promises.mkdir(dir, {
				recursive: true,
				mode: 448
			});
			try {
				const st = await promises.lstat(mainPath);
				if (st.isFile() && !st.isSymbolicLink()) await promises.copyFile(mainPath, bakPath);
			} catch {}
			const fh = await promises.open(tmpPath, "wx", 384);
			try {
				await fh.writeFile(text, "utf8");
				await fh.sync().catch(() => void 0);
			} finally {
				await fh.close();
			}
			await promises.rename(tmpPath, mainPath);
			return true;
		} catch {
			await promises.rm(tmpPath, { force: true }).catch(() => void 0);
			return false;
		}
	}
	/** 写入覆盖：If-Match revision 必须等于当前 revision（不存在视为 0）；成功递增 revision。 */
	put(ref, patch, ifMatch, now) {
		return this.enqueue(async () => {
			if (!isSessionRef(ref)) return {
				ok: false,
				code: "GW-E-614"
			};
			if (!Number.isInteger(ifMatch) || ifMatch < 0) return {
				ok: false,
				code: "GW-E-614"
			};
			const normalized = normalizeSessionToolsetPatch(patch);
			if (!normalized) return {
				ok: false,
				code: "GW-E-614"
			};
			const existing = this.entries.get(ref);
			const currentRev = existing?.revision ?? 0;
			if (ifMatch !== currentRev) return {
				ok: false,
				code: "GW-E-613"
			};
			if (!existing && normalized.mode === "inherit") return {
				ok: true,
				entry: this.view(ref)
			};
			const added = normalized.added ?? [];
			const removed = normalized.removed ?? [];
			if (added.length + removed.length > 1024) return {
				ok: false,
				code: "GW-E-614"
			};
			const next = new Map(this.entries);
			if (!existing && next.size >= 512) {
				let oldestRef = null;
				let oldestAt = Number.POSITIVE_INFINITY;
				for (const [k, e] of next) if (e.updatedAt < oldestAt || e.updatedAt === oldestAt && (oldestRef === null || k < oldestRef)) {
					oldestAt = e.updatedAt;
					oldestRef = k;
				}
				if (oldestRef !== null) next.delete(oldestRef);
			}
			const entry = {
				mode: normalized.mode,
				added: [...added],
				removed: [...removed],
				revision: currentRev + 1,
				updatedAt: now
			};
			next.set(ref, entry);
			if (!this.dir) {
				this.entries = next;
				return {
					ok: true,
					entry: this.view(ref)
				};
			}
			if (!await this.persist(next, now)) {
				this.loadedState = "reset";
				return {
					ok: false,
					code: "GW-E-615"
				};
			}
			this.entries = next;
			this.loaded = true;
			return {
				ok: true,
				entry: this.view(ref)
			};
		});
	}
};
// src/session/toolset-solver.ts
function isAvailableTool(pool, name) {
	const rec = pool.byName.get(name);
	if (!rec || !rec.registered) return false;
	return rec.availability === null || rec.availability.available;
}
/** 计算继承默认最小工具集（不应用会话覆盖；应用预设可见域与可用性）。 */
function solveInheritedToolset(input) {
	const internal = new Set(input.pool.internalNames);
	const effectiveUniverse = input.universe ?? (input.presetKnown && input.presetTools.length > 0 ? /* @__PURE__ */ new Set([...input.presetTools, ...internal]) : null);
	const base = resolveBase(input.pool, input.cfg, {
		universe: effectiveUniverse,
		presetTools: input.presetTools
	});
	const pinned = input.view && input.view.mode === "custom" ? [...input.view.pinnedEff] : [];
	return {
		presetId: input.presetId,
		presetKnown: input.presetKnown,
		presetToolCount: input.presetTools.length,
		baseTools: base.baseSet,
		workspacePinned: pinned,
		suspended: base.suspended.slice().sort(cmpStr),
		baseActive: input.baseActive,
		workspaceMode: input.view?.mode ?? "inherit"
	};
}
/**
* 合成生效最小工具集与逐工具清单。
* 输入继承默认（已由 solveInheritedToolset 计算）与会话覆盖视图。
*/
function solveSessionToolset(input) {
	const { pool, view, inherited, override } = input;
	const internal = new Set(pool.internalNames);
	const inheritedSet = new Set(inherited.baseTools);
	const pinnedSet = new Set(inherited.workspacePinned);
	const presetSet = new Set(input.presetTools);
	const conflicts = [];
	const pushConflict = (tool, code) => {
		if (conflicts.length >= 2048) return;
		conflicts.push({
			tool,
			code
		});
	};
	const denied = view?.denied ?? /* @__PURE__ */ new Set();
	const allowed = view?.mode === "custom" && view ? view.allowed : null;
	const universe = input.universe;
	const inPresetUniverse = (name) => {
		if (internal.has(name)) return true;
		if (universe !== null) return universe.has(name);
		if (input.presetKnown) return presetSet.has(name);
		return false;
	};
	const effectiveRemoved = /* @__PURE__ */ new Set();
	const effectiveAdded = /* @__PURE__ */ new Set();
	const conflictByTool = /* @__PURE__ */ new Map();
	const addConflict = (tool, code) => {
		pushConflict(tool, code);
		if (!conflictByTool.has(tool)) conflictByTool.set(tool, code);
	};
	const customActive = override.mode === "custom";
	const removedInput = customActive ? override.removed : [];
	const addedInput = customActive ? override.added : [];
	for (const tool of removedInput) {
		if (typeof tool !== "string" || tool.length === 0) continue;
		if (internal.has(tool)) {
			addConflict(tool, "SESSION_REMOVE_INTERNAL");
			continue;
		}
		if (!inheritedSet.has(tool) && !pinnedSet.has(tool)) {
			addConflict(tool, "SESSION_REMOVE_NOT_DEFAULT");
			continue;
		}
		effectiveRemoved.add(tool);
	}
	for (const tool of addedInput) {
		if (typeof tool !== "string" || tool.length === 0) continue;
		if (internal.has(tool) || effectiveAdded.has(tool)) continue;
		const rec = pool.byName.get(tool);
		if (!rec) {
			addConflict(tool, "SESSION_OVERRIDE_UNKNOWN_TOOL");
			continue;
		}
		if (!inPresetUniverse(tool)) {
			addConflict(tool, "SESSION_ADD_NOT_IN_PRESET");
			continue;
		}
		if (denied.has(tool)) {
			addConflict(tool, "SESSION_ADD_WORKSPACE_DENIED");
			continue;
		}
		if (allowed !== null && !allowed.has(tool)) {
			addConflict(tool, "SESSION_ADD_WORKSPACE_SCOPE");
			continue;
		}
		if (!isAvailableTool(pool, tool)) {
			addConflict(tool, "SESSION_ADD_UNAVAILABLE");
			continue;
		}
		if (inheritedSet.has(tool)) continue;
		if (input.cfg.unmanagedPolicy === "deny" && rec.manifestStatus !== "managed") {
			addConflict(tool, "SESSION_ADD_UNMANAGED");
			continue;
		}
		effectiveAdded.add(tool);
	}
	const baseCandidates = /* @__PURE__ */ new Set();
	for (const n of inherited.baseTools) if (internal.has(n) || !effectiveRemoved.has(n)) baseCandidates.add(n);
	for (const n of effectiveAdded) baseCandidates.add(n);
	const pinnedCandidates = /* @__PURE__ */ new Set();
	for (const n of pinnedSet) if (!internal.has(n) && !effectiveRemoved.has(n)) pinnedCandidates.add(n);
	const effectiveBaseSet = /* @__PURE__ */ new Set();
	const effectivePinnedSet = /* @__PURE__ */ new Set();
	const blockedByPolicy = /* @__PURE__ */ new Map();
	for (const n of baseCandidates) {
		if (!internal.has(n)) {
			if (denied.has(n)) {
				blockedByPolicy.set(n, "WORKSPACE_DENIED");
				continue;
			}
			if (allowed !== null && !allowed.has(n)) {
				blockedByPolicy.set(n, "WORKSPACE_OUT_OF_SCOPE");
				continue;
			}
			const rec = pool.byName.get(n);
			if (input.cfg.unmanagedPolicy === "deny" && rec !== void 0 && rec.manifestStatus !== "managed") {
				blockedByPolicy.set(n, "UNMANAGED_DENIED");
				continue;
			}
			if (!isAvailableTool(pool, n)) continue;
		}
		effectiveBaseSet.add(n);
	}
	for (const n of pinnedCandidates) {
		if (denied.has(n)) {
			blockedByPolicy.set(n, "WORKSPACE_DENIED");
			continue;
		}
		if (allowed !== null && !allowed.has(n)) {
			blockedByPolicy.set(n, "WORKSPACE_OUT_OF_SCOPE");
			continue;
		}
		const rec = pool.byName.get(n);
		if (input.cfg.unmanagedPolicy === "deny" && rec !== void 0 && rec.manifestStatus !== "managed") {
			blockedByPolicy.set(n, "UNMANAGED_DENIED");
			continue;
		}
		if (!isAvailableTool(pool, n)) continue;
		effectivePinnedSet.add(n);
	}
	const tools = [.../* @__PURE__ */ new Set([
		...inherited.baseTools,
		...inherited.workspacePinned,
		...inherited.suspended,
		...input.presetTools,
		...input.universe ? [...input.universe] : [],
		...input.presetKnown ? [...presetSet] : [],
		...effectiveAdded,
		...effectiveRemoved,
		...removedInput,
		...addedInput,
		...conflicts.map((c) => c.tool),
		...blockedByPolicy.keys()
	])].filter((n) => typeof n === "string" && n.length > 0 && pool.byName.has(n)).sort(cmpStr).slice(0, SESSION_TOOL_DETAIL_MAX).map((name) => {
		const rec = pool.byName.get(name);
		const internalTool = internal.has(name);
		const available = isAvailableTool(pool, name);
		const included = effectiveBaseSet.has(name) || effectivePinnedSet.has(name);
		const inSessionUniverse = internalTool || (universe !== null ? universe.has(name) : input.presetKnown ? presetSet.has(name) : false);
		let state;
		let reasonCode;
		const conflictCode = conflictByTool.get(name);
		if (included) state = "included";
		else if (conflictCode) {
			state = conflictCode === "SESSION_ADD_UNAVAILABLE" ? "unavailable" : "blocked";
			reasonCode = conflictCode;
		} else if (blockedByPolicy.has(name)) {
			state = "blocked";
			reasonCode = blockedByPolicy.get(name);
		} else if (effectiveRemoved.has(name)) {
			state = "excluded";
			reasonCode = "OVERRIDE_REMOVED";
		} else if (inherited.suspended.includes(name) || !available) {
			state = "suspended";
			reasonCode = "UNAVAILABLE";
		} else state = "excluded";
		let origin;
		if (internalTool) origin = "internal";
		else if (effectiveAdded.has(name)) origin = "added";
		else if (effectiveRemoved.has(name)) origin = "removed";
		else if (effectivePinnedSet.has(name) || pinnedCandidates.has(name)) origin = "workspace";
		else if (presetSet.has(name)) origin = "preset";
		else if (inheritedSet.has(name)) origin = "base";
		else origin = "none";
		return {
			name,
			pluginId: typeof rec.pluginId === "string" && rec.pluginId.length > 0 ? rec.pluginId : null,
			tokens: rec.tokens,
			available,
			internal: internalTool,
			inPreset: presetSet.has(name),
			inInheritedBase: inheritedSet.has(name),
			inSessionUniverse,
			included,
			origin,
			state,
			...reasonCode ? { reasonCode } : {}
		};
	});
	const effectiveBaseTools = [...inherited.baseTools.filter((n) => effectiveBaseSet.has(n)), ...effectiveAdded].filter((n, i, arr) => effectiveBaseSet.has(n) && arr.indexOf(n) === i);
	const pinnedTools = inherited.workspacePinned.filter((n) => effectivePinnedSet.has(n));
	const effectiveBaseVisible = effectiveBaseTools.filter((n) => !internal.has(n));
	return {
		inherited,
		effective: {
			baseTools: effectiveBaseTools,
			pinnedTools,
			addedTools: [...effectiveAdded].sort(cmpStr),
			removedTools: [...effectiveRemoved].sort(cmpStr),
			conflicts
		},
		tools,
		inheritedCount: inherited.baseTools.filter((n) => !internal.has(n)).length,
		effectiveCount: effectiveBaseVisible.length,
		conflictCount: conflicts.length
	};
}
// src/util/canonical.ts
const FORBIDDEN = /* @__PURE__ */ new Set([
	"__proto__",
	"constructor",
	"prototype"
]);
/**
* 规范化序列化（03 §6.1 / 12 A7）：
* - 对象键按 UTF-16 排序；过滤原型污染键
* - `-0`→`0`，NaN/Infinity→`null`；函数/Symbol/undefined 省略（数组内记 null）
* - 最大深度 32（超出 `"<depth>"`）；环引用 `"<cycle>"`（路径栈语义）
*/
function canonicalize(value) {
	const seen = /* @__PURE__ */ new WeakSet();
	const walk = (v, depth) => {
		if (depth > 32) return "\"<depth>\"";
		if (v === null) return "null";
		const ty = typeof v;
		if (ty === "string") return JSON.stringify(v);
		if (ty === "boolean") return v ? "true" : "false";
		if (ty === "number") return Number.isFinite(v) ? JSON.stringify(v === 0 ? 0 : v) : "null";
		if (ty === "bigint") return JSON.stringify(v.toString());
		if (ty === "undefined" || ty === "function" || ty === "symbol") return void 0;
		if (seen.has(v)) return "\"<cycle>\"";
		seen.add(v);
		try {
			if (Array.isArray(v)) return `[${v.map((x) => walk(x, depth + 1) ?? "null").join(",")}]`;
			const obj = v;
			const keys = Object.keys(obj).filter((k) => !FORBIDDEN.has(k)).sort(cmpStr);
			const parts = [];
			for (const k of keys) {
				const s = walk(obj[k], depth + 1);
				if (s !== void 0) parts.push(`${JSON.stringify(k)}:${s}`);
			}
			return `{${parts.join(",")}}`;
		} finally {
			seen.delete(v);
		}
	};
	return walk(value, 0) ?? "undefined";
}
// src/workspace/types.ts
const INHERIT_SCOPE = Object.freeze({
	restrict: false,
	allowPlugins: [],
	allowTools: [],
	allowTags: []
});
// src/workspace/patch.ts
const PLUGIN_ID_RE$2 = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const TAG_RE$2 = /^[a-z][a-z0-9-]{0,31}$/;
const SCOPE_KEYS = [
	"restrict",
	"allowPlugins",
	"allowTools",
	"allowTags"
];
const PATCH_KEYS = [
	"displayName",
	"mode",
	"scope",
	"pinned",
	"denied",
	"autoPull",
	"clearSuppressed"
];
function cloneScope(scope) {
	return {
		restrict: scope.restrict,
		allowPlugins: [...scope.allowPlugins],
		allowTools: [...scope.allowTools],
		allowTags: [...scope.allowTags]
	};
}
function isRecord$3(v) {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
function validateStringList(v, path, max, maxLen, pattern, patternMessage) {
	if (!Array.isArray(v)) return {
		ok: false,
		message: `${path}: expected string array`
	};
	const out = [];
	for (const item of v) {
		if (typeof item !== "string" || item.length === 0 || item.length > maxLen || /[\u0000-\u001f\u007f]/.test(item)) return {
			ok: false,
			message: `${path}: invalid item`
		};
		if (pattern && !pattern.test(item)) return {
			ok: false,
			message: patternMessage ?? `${path}: invalid item`
		};
		if (!out.includes(item)) out.push(item);
		if (out.length > max) return {
			ok: false,
			message: `${path}: too many items`
		};
	}
	return {
		ok: true,
		list: out
	};
}
/** 校验 WorkspacePatch 白名单与边界（错误信息仅含字段路径，不回显值）。 */
function validatePatch(input, cfg, poolSize = 0) {
	if (!isRecord$3(input)) return {
		ok: false,
		message: "patch: expected object"
	};
	for (const key of Object.keys(input)) {
		if (key === "__proto__" || key === "constructor" || key === "prototype") return {
			ok: false,
			message: "patch: forbidden key"
		};
		if (!PATCH_KEYS.includes(key)) return {
			ok: false,
			message: `patch.${key}: unknown field`
		};
	}
	const patch = {};
	if (input.displayName !== void 0) {
		if (typeof input.displayName !== "string" || input.displayName.length > 128 || /[\u0000-\u001f\u007f]/.test(input.displayName)) return {
			ok: false,
			message: "patch.displayName: invalid"
		};
		patch.displayName = input.displayName.trim();
	}
	if (input.mode !== void 0) {
		if (input.mode !== "inherit" && input.mode !== "custom") return {
			ok: false,
			message: "patch.mode: invalid"
		};
		patch.mode = input.mode;
	}
	if (input.scope !== void 0) {
		if (!isRecord$3(input.scope)) return {
			ok: false,
			message: "patch.scope: expected object"
		};
		for (const k of Object.keys(input.scope)) if (!SCOPE_KEYS.includes(k)) return {
			ok: false,
			message: `patch.scope.${k}: unknown field`
		};
		const restrict = input.scope.restrict;
		if (restrict !== void 0 && typeof restrict !== "boolean") return {
			ok: false,
			message: "patch.scope.restrict: expected boolean"
		};
		const plugins = validateStringList(input.scope.allowPlugins ?? [], "patch.scope.allowPlugins", 512, 64, PLUGIN_ID_RE$2, "patch.scope.allowPlugins: invalid plugin id");
		const tools = validateStringList(input.scope.allowTools ?? [], "patch.scope.allowTools", effectiveScopeToolsLimit(poolSize), 64, TOOL_NAME_RE, "patch.scope.allowTools: invalid tool name");
		const tags = validateStringList(input.scope.allowTags ?? [], "patch.scope.allowTags", 256, 32, TAG_RE$2, "patch.scope.allowTags: invalid tag");
		if (!plugins.ok) return {
			ok: false,
			message: plugins.message
		};
		if (!tools.ok) return {
			ok: false,
			message: tools.message
		};
		if (!tags.ok) return {
			ok: false,
			message: tags.message
		};
		const scope = {
			restrict: restrict === true,
			allowPlugins: plugins.list,
			allowTools: tools.list,
			allowTags: tags.list
		};
		if (scope.restrict && scope.allowPlugins.length + scope.allowTools.length + scope.allowTags.length === 0) return {
			ok: false,
			message: "patch.scope: restrict requires at least one allow entry"
		};
		patch.scope = scope;
	}
	for (const field of ["pinned", "denied"]) {
		if (input[field] === void 0) continue;
		const res = validateStringList(input[field], `patch.${field}`, field === "pinned" ? effectivePinnedLimit(cfg.workspace.maxPinnedTools, poolSize) : effectiveDeniedLimit(cfg.workspace.maxDeniedTools, poolSize), 64, TOOL_NAME_RE, `patch.${field}: invalid tool name`);
		if (!res.ok) return {
			ok: false,
			message: res.message
		};
		patch[field] = res.list;
	}
	if (input.autoPull !== void 0) {
		if (!isRecord$3(input.autoPull)) return {
			ok: false,
			message: "patch.autoPull: expected object"
		};
		for (const k of Object.keys(input.autoPull)) if (k !== "mode") return {
			ok: false,
			message: `patch.autoPull.${k}: unknown field`
		};
		if (input.autoPull.mode !== void 0) {
			if (input.autoPull.mode !== "off" && input.autoPull.mode !== "suggest" && input.autoPull.mode !== "auto") return {
				ok: false,
				message: "patch.autoPull.mode: invalid"
			};
			patch.autoPull = { mode: input.autoPull.mode };
		} else patch.autoPull = {};
	}
	if (input.clearSuppressed !== void 0) {
		if (typeof input.clearSuppressed !== "boolean") return {
			ok: false,
			message: "patch.clearSuppressed: expected boolean"
		};
		patch.clearSuppressed = input.clearSuppressed;
	}
	return {
		ok: true,
		patch
	};
}
/** 纯函数应用 patch（12 A13 第 [1][3] 步）：数组整体替换、保留已有条目的 source/since。 */
function applyWorkspacePatch(current, patch, ctx) {
	const prev = current ?? {
		schemaVersion: 1,
		key: ctx.key,
		roots: [...ctx.roots],
		mode: "custom",
		scope: cloneScope(INHERIT_SCOPE),
		pinned: [],
		denied: [],
		suppressed: [],
		suggestions: [],
		autoPull: { mode: ctx.defaultAutoPullMode },
		revision: 0,
		updatedAt: ctx.now
	};
	const next = {
		...prev,
		roots: [...prev.roots],
		scope: cloneScope(prev.scope),
		pinned: prev.pinned.map((p) => ({ ...p })),
		denied: prev.denied.map((d) => ({ ...d })),
		suppressed: prev.suppressed.map((s) => ({ ...s })),
		suggestions: prev.suggestions.map((s) => ({ ...s })),
		autoPull: { ...prev.autoPull },
		revision: prev.revision + 1,
		updatedAt: ctx.now
	};
	if (patch.displayName !== void 0) {
		if (patch.displayName === "") delete next.displayName;
		else next.displayName = patch.displayName;
	}
	if (patch.mode !== void 0) next.mode = patch.mode;
	if (patch.scope !== void 0) next.scope = cloneScope(patch.scope);
	if (patch.pinned !== void 0) {
		const prevByTool = new Map(prev.pinned.map((p) => [p.tool, p]));
		next.pinned = patch.pinned.map((tool) => {
			const old = prevByTool.get(tool);
			return old ? { ...old } : {
				tool,
				source: "manual",
				since: ctx.now
			};
		});
	}
	if (patch.denied !== void 0) {
		const prevByTool = new Map(prev.denied.map((d) => [d.tool, d]));
		next.denied = patch.denied.map((tool) => prevByTool.get(tool) ?? {
			tool,
			source: "manual",
			since: ctx.now
		});
	}
	if (patch.autoPull?.mode !== void 0) next.autoPull.mode = patch.autoPull.mode;
	if (patch.clearSuppressed) next.suppressed = [];
	return next;
}
function isProfileTooLarge(profile) {
	return canonicalize(profile).length > effectiveProfileTextBytesLimit();
}
/** 收紧判定：新增 denied ∪ scope 缩小 ∪ 删除（相对该 profile 上一版本）；仅此需下一步对账移除。 */
function isTightening(prev, next) {
	if (next === null) return true;
	if (prev === null) return next.mode === "custom" && (next.denied.length > 0 || next.scope.restrict);
	const prevDenied = new Set(prev.denied.map((d) => d.tool));
	for (const d of next.denied) if (!prevDenied.has(d.tool)) return true;
	if (next.mode === "custom") {
		const prevCustom = prev.mode === "custom";
		const a = prevCustom ? prev.scope : INHERIT_SCOPE;
		const b = next.scope;
		if (!prevCustom && b.restrict) return true;
		if (prevCustom && !a.restrict && b.restrict) return true;
		if (b.restrict) {
			for (const t of a.allowTools) if (!b.allowTools.includes(t)) return true;
			for (const p of a.allowPlugins) if (!b.allowPlugins.includes(p)) return true;
			for (const tag of a.allowTags) if (!b.allowTags.includes(tag)) return true;
		}
	}
	return false;
}
// src/workspace/view.ts
function inScope(rec, scope) {
	if (!scope.restrict) return true;
	if (scope.allowTools.includes(rec.name)) return true;
	if (rec.pluginId !== null && scope.allowPlugins.includes(rec.pluginId)) return true;
	return rec.tags.some((tag) => scope.allowTags.includes(tag));
}
const viewCache = /* @__PURE__ */ new Map();
function cachePut(key, view) {
	if (viewCache.size >= 128) {
		const first = viewCache.keys().next().value;
		if (first !== void 0) viewCache.delete(first);
	}
	viewCache.set(key, view);
	return view;
}
/**
* 工作空间视图合成（12 A12，纯函数）：`seed = ((P(w) ∪ B) ∩ P_av) ∩ E(w)`。
* `mode='inherit'`（或缺省）时等价于 inherit 全量允许 + 无 pinned/denied。
*/
function composeWorkspaceView(index, prof, storeRevision, pool, cfg) {
	const cfgSig = `${cfg.admissionPolicy ?? "open"}|${cfg.maxBaseTools}|${cfg.allowEmptyBase}|${cfg.baseTools.join(",")}|${cfg.maxActiveTools}|${cfg.maxActiveTokens}`;
	const profSig = prof ? sha256Hex(canonicalize(prof)).slice(0, 16) : "-";
	const cacheKey = `${index ?? "inherit"}|${prof?.key ?? "-"}|${prof?.revision ?? 0}|${profSig}|${storeRevision}|${pool.version}|${pool.signature}|${cfgSig}`;
	const hit = viewCache.get(cacheKey);
	if (hit) return hit;
	const active = prof !== null && prof.mode === "custom";
	const pinnedRaw = active ? dedupe(prof.pinned.map((p) => p.tool)) : [];
	const deniedRaw = new Set(active ? prof.denied.map((d) => d.tool) : []);
	const scope = active ? prof.scope : INHERIT_SCOPE;
	const allowed = /* @__PURE__ */ new Set();
	const denied = /* @__PURE__ */ new Set();
	for (const rec of pool.available) {
		if (active && deniedRaw.has(rec.name)) {
			denied.add(rec.name);
			continue;
		}
		if (inScope(rec, scope)) allowed.add(rec.name);
	}
	const conflicts = [];
	const pinnedEff = [];
	const seen = /* @__PURE__ */ new Set();
	for (const name of pinnedRaw) {
		const rec = pool.byName.get(name);
		if (!rec) {
			conflicts.push({
				tool: name,
				code: "TOOL_NOT_IN_POOL"
			});
			continue;
		}
		if (deniedRaw.has(name)) {
			conflicts.push({
				tool: name,
				code: "WORKSPACE_PINNED_DENIED"
			});
			continue;
		}
		if (!inScope(rec, scope)) {
			conflicts.push({
				tool: name,
				code: "WORKSPACE_PINNED_OUT_OF_SCOPE"
			});
			continue;
		}
		if (rec.availability !== null && !rec.availability.available) {
			conflicts.push({
				tool: name,
				code: "WORKSPACE_PINNED_UNAVAILABLE"
			});
			continue;
		}
		if (!seen.has(name)) {
			pinnedEff.push(name);
			seen.add(name);
		}
	}
	const seed = [...pinnedEff];
	const baseExcluded = [];
	const { baseSet } = resolveBase(pool, cfg);
	for (const name of baseSet) {
		if (seen.has(name)) continue;
		if (active && !allowed.has(name)) {
			baseExcluded.push(name);
			continue;
		}
		seed.push(name);
		seen.add(name);
	}
	const tokensOf = (names) => names.reduce((s, n) => s + (pool.byName.get(n)?.tokens ?? 0), 0);
	const seedTokens = tokensOf(seed);
	const allTokens = pool.totalTokens;
	const overBudget = cfg.admissionPolicy === "legacy-cap" && (seed.length > cfg.maxActiveTools || seedTokens > cfg.maxActiveTokens);
	if (overBudget) conflicts.push({
		tool: "*",
		code: "WORKSPACE_PINNED_OVER_BUDGET"
	});
	const unmatched = {
		plugins: [],
		tools: [],
		tags: []
	};
	if (active && scope.restrict) {
		const pluginIds = /* @__PURE__ */ new Set();
		const tags = /* @__PURE__ */ new Set();
		for (const rec of pool.all) {
			if (rec.pluginId) pluginIds.add(rec.pluginId);
			for (const t of rec.tags) tags.add(t);
		}
		unmatched.plugins = dedupe(scope.allowPlugins).filter((id) => !pluginIds.has(id));
		unmatched.tools = dedupe(scope.allowTools).filter((n) => !pool.byName.has(n));
		unmatched.tags = dedupe(scope.allowTags).filter((t) => !tags.has(t));
	}
	return cachePut(cacheKey, {
		index,
		key: prof?.key ?? null,
		mode: prof?.mode ?? "inherit",
		revision: prof?.revision ?? 0,
		pinnedEff,
		denied,
		allowed,
		seed,
		seedTokens,
		allTokens,
		savedRatio: allTokens > 0 ? Math.round((1 - seedTokens / allTokens) * 1e3) / 1e3 : 0,
		overBudget,
		conflicts,
		unmatched,
		baseExcluded
	});
}
/**
* v1.13：按“收紧即时、放宽下个会话”合成会话有效视图（P-07/U-12）。
* 冻结视图保留上次快照生效的允许/禁止与常驻；当前视图新增的收紧立即生效，
* 而冻结时已存在但被旧策略排除的工具（范围放宽/解除禁止）继续阻塞到新会话。
* 冻结之后新注册/新可用的工具不在 frozenAvailable 中，按当前策略正常参与筛选。
*/
function mergeDeferredWorkspaceView(frozen, current, frozenAvailable, pool, cfg) {
	if (current.mode !== "custom") return current;
	const allowed = /* @__PURE__ */ new Set();
	for (const n of current.allowed) {
		if (frozenAvailable.has(n) && !frozen.allowed.has(n)) continue;
		allowed.add(n);
	}
	const denied = new Set(current.denied);
	for (const n of frozen.denied) if (pool.availableNames.has(n)) denied.add(n);
	for (const n of denied) allowed.delete(n);
	const pinnedEff = [];
	for (const n of frozen.pinnedEff) {
		if (denied.has(n) || !allowed.has(n)) continue;
		const rec = pool.byName.get(n);
		if (!rec || !rec.registered) continue;
		if (rec.availability !== null && !rec.availability.available) continue;
		if (!pinnedEff.includes(n)) pinnedEff.push(n);
	}
	const { baseSet } = resolveBase(pool, cfg);
	const seed = [...pinnedEff];
	const seen = new Set(pinnedEff);
	const baseExcluded = [];
	for (const name of baseSet) {
		if (seen.has(name)) continue;
		if (!allowed.has(name)) {
			baseExcluded.push(name);
			continue;
		}
		seed.push(name);
		seen.add(name);
	}
	const tokensOf = (names) => names.reduce((s, n) => s + (pool.byName.get(n)?.tokens ?? 0), 0);
	const seedTokens = tokensOf(seed);
	const allTokens = pool.totalTokens;
	return {
		...current,
		pinnedEff,
		denied,
		allowed,
		seed,
		seedTokens,
		allTokens,
		savedRatio: allTokens > 0 ? Math.round((1 - seedTokens / allTokens) * 1e3) / 1e3 : 0,
		overBudget: cfg.admissionPolicy === "legacy-cap" && (seed.length > cfg.maxActiveTools || seedTokens > cfg.maxActiveTokens),
		baseExcluded
	};
}
/** 视图 → WorkspacePreview（04 §3.3 / 12 A17）。 */
function projectPreview(view) {
	const pinned = new Set(view.pinnedEff);
	const baseCount = view.seed.filter((n) => !pinned.has(n)).length;
	return {
		pinnedCount: view.pinnedEff.length,
		deniedCount: view.denied.size,
		eligibleCount: Math.max(0, view.allowed.size - view.pinnedEff.length - baseCount),
		seedCount: view.seed.length,
		seedTokens: view.seedTokens,
		allTokens: view.allTokens,
		savedRatio: view.savedRatio,
		conflicts: view.conflicts.map((c) => ({ ...c })),
		unmatched: {
			plugins: [...view.unmatched.plugins],
			tools: [...view.unmatched.tools],
			tags: [...view.unmatched.tags]
		}
	};
}
function projectSummary(entry, prof, view, sessionCount) {
	const summary = {
		index: entry.index,
		displayName: entry.displayName,
		pathTail: entry.pathTail,
		configured: entry.configured,
		mode: prof?.mode ?? "inherit",
		revision: prof?.revision ?? 0,
		sessionCount,
		pinnedCount: view.pinnedEff.length,
		deniedCount: view.denied.size,
		pendingSuggestions: prof?.suggestions.length ?? 0
	};
	if (entry.hostId !== void 0) summary.hostId = entry.hostId;
	if (entry.hostWorkspace !== void 0) summary.hostWorkspace = { ...entry.hostWorkspace };
	return summary;
}
function projectDetail(entry, prof, view, pool, cfg, usage, sessionCount) {
	const summary = projectSummary(entry, prof, view, sessionCount);
	const scope = prof !== null && prof.mode === "custom" ? prof.scope : INHERIT_SCOPE;
	const suggestionMap = new Map((prof?.suggestions ?? []).map((s) => [s.tool, s]));
	const baseSet = new Set(resolveBase(pool, cfg).baseSet);
	const progressive = isProgressive(cfg);
	const tools = pool.all.map((rec) => {
		const state = view.denied.has(rec.name) ? "denied" : view.pinnedEff.includes(rec.name) ? "pinned" : "eligible";
		const row = {
			name: rec.name,
			pluginId: rec.pluginId,
			managed: rec.manifestStatus === "managed",
			available: rec.availability === null || rec.availability.available,
			tokens: rec.tokens,
			tags: [...rec.tags],
			state,
			eligibleByScope: inScope(rec, scope),
			baseCandidate: baseSet.has(rec.name),
			unlockPolicy: isManualOnly(rec, cfg) ? "manual" : "auto",
			...rec.manifestStatus !== "managed" && progressive ? { inferred: true } : {},
			callsInWindow: usage.get(rec.name)?.calls ?? 0,
			sessionsInWindow: usage.get(rec.name)?.sessions ?? 0
		};
		const sg = suggestionMap.get(rec.name);
		if (sg) row.suggestion = {
			calls: sg.calls,
			sessions: sg.sessions
		};
		return row;
	});
	const saved = prof !== null ? {
		scope: cloneScope(prof.scope),
		pinned: dedupe(prof.pinned.map((p) => p.tool)),
		denied: dedupe(prof.denied.map((d) => d.tool))
	} : void 0;
	return {
		...summary,
		tools,
		scope: cloneScope(scope),
		...saved ? { saved } : {},
		autoPull: {
			mode: prof?.autoPull.mode ?? cfg.workspace.autoPull.mode,
			effective: {
				minCalls: cfg.workspace.autoPull.minCalls,
				minSessions: cfg.workspace.autoPull.minSessions,
				windowDays: cfg.workspace.autoPull.windowDays,
				cooldownDays: cfg.workspace.autoPull.cooldownDays,
				maxPerWeek: cfg.workspace.autoPull.maxPerWeek,
				idleDemoteDays: cfg.workspace.autoPull.idleDemoteDays
			}
		},
		preview: projectPreview(view)
	};
}
function sortProfilesByIndex(entries) {
	const configured = entries.filter((e) => e.configured).sort((a, b) => cmpStr(a.displayName, b.displayName) || cmpStr(a.pathTail, b.pathTail) || cmpStr(a.key, b.key));
	const observed = entries.filter((e) => !e.configured).sort((a, b) => cmpStr(a.pathTail, b.pathTail) || cmpStr(a.key, b.key));
	return [...configured, ...observed];
}
// src/gateway/preset-scope.ts
/** v1.22：宿主是否具备预设感知条件（注入了 preset 解析器或已有预设作用域映射）。 */
function isPresetAwareActive(sources) {
	return sources.presetAwareEnabled && (sources.hasPresetResolver || Object.keys(sources.hostPresetTools).length > 0);
}
/** v1.29：当前配置下是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启）。 */
function isPresetToolsetBaseEnabled(cfg) {
	return cfg.presetToolsetBaseEnabled !== false && cfg.presetAwareEnabled && isProgressive(cfg) && isOpenAdmission(cfg);
}
/**
* v1.29：会话 Agent Preset 包含的官方工具集（最小常驻集锚点）。
* - 优先取宿主采集的预设映射 `hostPresetTools[presetId]`；
*   v1.29 修订（G-15）：真实宿主 `acquireScope(presetId)` 的作用域会同时返回根级插件工具（第三方/社区插件、网关内部入口等），
*   因此必须剔除内部入口与根作用域 `hostRootTools`，只保留预设自身包含的官方工具集；
* - 映射缺失但根作用域已知时，用「首次 restrict 前快照 − 根作用域 − 宿主豁免 − 内部入口」近似预设专属工具；
* - 根作用域尚未采集（hostRootTools 为空）时保守返回空，避免把根级第三方插件工具误并入最小常驻集；
*   随后 `setHostPresetTools` 会为首步前会话触发重预置补全。
*/
function derivePresetToolset(session, sources) {
	if (!isPresetAwareActive(sources)) return [];
	const internal = new Set(sources.internalNames);
	const mapped = session.presetId ? sources.hostPresetTools[session.presetId] : void 0;
	if (mapped !== void 0) return dedupe(mapped.filter((n) => !internal.has(n) && !sources.hostRootTools.has(n)));
	if (sources.hostRootTools.size > 0 && session.universeKnown && session.presetScopeNames !== null) {
		const out = [];
		for (const n of session.presetScopeNames) {
			if (internal.has(n) || sources.hostRootTools.has(n) || session.hostExemptNames.has(n)) continue;
			out.push(n);
		}
		return dedupe(out);
	}
	return [];
}
/**
* v1.23：判定会话是否为 PTC 投影（预设专属工具仅 `run_code` 程序入口）。
* 只统计预设专属工具（排除内部入口、根作用域与宿主豁免工具），避免真实宿主同时存在的
* `team_task_*` 根工具导致投影误判；优先使用宿主采集的预设映射，缺失时回退到预快照。
* 关闭预设感知但会话已进入 PTC 直通时保持直通，避免热切配置误裁剪 run_code。
*/
function isPtcProjectionModel(session, sources) {
	if (!isPresetAwareActive(sources)) return session.ptcBypass;
	const internal = new Set(sources.internalNames);
	const excluded = (n) => internal.has(n) || sources.hostRootTools.has(n);
	const mapped = session.presetId ? sources.hostPresetTools[session.presetId] : void 0;
	let candidates;
	if (mapped !== void 0 && mapped.length > 0) candidates = mapped.filter((n) => !excluded(n));
	else if (session.universeKnown && session.presetScopeNames !== null) candidates = [...session.presetScopeNames].filter((n) => !excluded(n) && !session.hostExemptNames.has(n));
	else return session.ptcBypass;
	return candidates.length > 0 && candidates.every((n) => n === "run_code");
}
/**
* v1.22：计算会话预设真实作用域（供 resolveBase / 发现过滤 / 状态投影）。
* 返回 null 表示不做预设过滤：
* - 功能未启用或宿主未提供预设信息；
* - PTC 投影（见 isPtcProjectionModel；v1.23 起同时进入直通模式，不施加 restrict/guard）。
* 返回空集合表示预设确实没有任何用户工具（如未配置搜索的 chat），内部入口仍由 resolveBase 保留。
*/
function deriveSessionUniverse(session, sources) {
	if (!isPresetAwareActive(sources)) return null;
	const presetNames = session.presetId ? sources.hostPresetTools[session.presetId] : void 0;
	if ((!session.universeKnown || session.presetScopeNames === null) && !presetNames) return null;
	if (isPtcProjectionModel(session, sources)) return null;
	const set = new Set(session.presetScopeNames ?? []);
	if (presetNames) for (const n of presetNames) set.add(n);
	for (const n of sources.hostRootTools) set.add(n);
	for (const n of session.hostExemptNames) set.add(n);
	for (const n of sources.internalNames) set.add(n);
	return set;
}
// src/cache/fingerprint.ts
const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/gu;
/** token 估算：ceil(CJK 数 × 1.0 + 非 CJK 数 / 3.5)（03 §5.1）。 */
function estimateTokens(text) {
	const cjk = (text.match(CJK_RE) ?? []).length;
	const other = text.length - cjk;
	return Math.ceil(cjk + other / 3.5);
}
/** 工具定义摘要（64 bit，16 位 hex）。 */
function defDigest(input) {
	return sha256Hex(`tg1:def\0${input.name}\0${canonicalize({
		d: input.description,
		p: input.parameters,
		k: [...input.keywords].sort(cmpStr),
		g: input.guidance ?? "",
		l: input.deferLoading === true
	})}`).slice(0, 16);
}
/** 可见集合指纹（128 bit，32 位 hex）：inputs 必须已按 name 升序。 */
function fingerprint(pool, visibleSorted) {
	return sha256Hex(`tg1:set\0${visibleSorted.map((n) => {
		const t = pool.byName.get(n);
		return `${n}\0${t ? t.defDigest : "missing"}`;
	}).join("\n")}`).slice(0, 32);
}
/** 估算单个工具定义的 token（v1.8：guidance 可读时累加，对应 11 §3.1）。 */
function estimateToolTokens(input) {
	const base = `${input.name}\n${input.description}\n${canonicalize(input.parameters ?? {})}`;
	const guidance = typeof input.guidance === "string" && input.guidance.length > 0 ? input.guidance : "";
	return estimateTokens(guidance ? `${base}\n${guidance}` : base);
}
// src/host/owner-evidence.ts
/**
* v1.31：工具归属证据匹配纯函数域（从 host/plugin-owners.ts 拆分）。
* 负责标识符边界匹配、工具名/包名 token 归一、注册式命名与定义字面量证据、标签/反引号证据与包名前缀打分；
* 全部为无状态纯函数，不读取宿主服务；归属候选与合并逻辑仍位于 plugin-owners.ts。
*/
const REGISTRATION_VERBS = [
	"apply",
	"register",
	"create",
	"install",
	"setup",
	"make",
	"add",
	"mount",
	"ensure"
];
function isIdentChar(code) {
	return code >= 48 && code <= 57 || code >= 65 && code <= 90 || code >= 97 && code <= 122 || code === 95 || code === 36;
}
/** 在文本中查找精确标识符边界匹配（避免 `read` 命中 `thread`）。 */
function containsIdentifier(text, needle) {
	if (!text || !needle) return false;
	let from = 0;
	for (;;) {
		const idx = text.indexOf(needle, from);
		if (idx < 0) return false;
		const before = idx > 0 ? text.charCodeAt(idx - 1) : -1;
		const afterIdx = idx + needle.length;
		const after = afterIdx < text.length ? text.charCodeAt(afterIdx) : -1;
		if ((before < 0 || !isIdentChar(before)) && (after < 0 || !isIdentChar(after))) return true;
		from = idx + 1;
	}
}
function splitTokens(value) {
	const out = [];
	const spaced = value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[^A-Za-z0-9]+/g, " ").trim();
	if (!spaced) return out;
	for (const part of spaced.split(/\s+/)) {
		const token = part.toLowerCase();
		if (token.length > 0) out.push(token);
	}
	return out;
}
/** 轻量词形归一：仅用于包名/工具名 token 匹配，避免 jobs/skills 这类复数差异。 */
function stemToken(token) {
	if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
	return token;
}
function toolNameTokens(toolName) {
	return splitTokens(toolName).map(stemToken);
}
/** 多词工具名（含 camelCase）在源码里的精确标识符噪声显著低于 read/write/edit 这类单词名。 */
function isDistinctiveToolName(toolName) {
	return toolNameTokens(toolName).length >= 2;
}
/** 包名 → 判别 token（去掉 npm scope、`dsh-` 前缀与泛化词 tool/plugin）。 */
function packageTokens(pluginId) {
	let tokens = splitTokens((pluginId.startsWith("@") ? pluginId.split("/").slice(1).join("/") : pluginId).split("/")[0] ?? "").map(stemToken);
	if (tokens[0] === "dsh") tokens = tokens.slice(1);
	return tokens.filter((t) => t.length >= 2 || /^[a-z0-9]$/.test(t));
}
const GENERIC_PACKAGE_TOKENS = /* @__PURE__ */ new Set(["tool", "plugin"]);
function prefixScore(pluginId, toolName) {
	const tokens = packageTokens(pluginId);
	if (tokens.length === 0) return 0;
	const toolTokens = toolNameTokens(toolName);
	if (toolTokens.length === 0) return 0;
	const distinctive = tokens.filter((t) => !GENERIC_PACKAGE_TOKENS.has(t));
	const probe = distinctive.length > 0 ? distinctive : tokens;
	if (probe.length === 0) return 0;
	let score = 0;
	const joined = probe.join("_");
	const toolJoined = toolTokens.join("_");
	if (toolJoined === joined || toolJoined.startsWith(`${joined}_`)) score += 10;
	if (probe.length <= toolTokens.length) {
		let prefixSeq = true;
		for (let j = 0; j < probe.length; j += 1) if (toolTokens[j] !== probe[j]) {
			prefixSeq = false;
			break;
		}
		if (prefixSeq) score += 6;
	}
	if (probe[0] === toolTokens[0]) {
		score += 3;
		if (probe.length === 1) score += 3;
	} else if (probe.length === 2 && probe[1] === toolTokens[0] && toolTokens.length >= 2) score += 3;
	let overlap = 0;
	for (const t of probe) if (toolTokens.includes(t)) overlap += 1;
	score += Math.min(overlap, 3);
	if (tokens.includes("tool") && score >= 3) score += 4;
	return score;
}
/** 生成工具名的 PascalCase 形式（read_image → ReadImage）。 */
function toolPascalName(toolName) {
	return splitTokens(toolName).map((t) => t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}` : "").join("");
}
const HELPER_SUFFIXES = [
	"Tool",
	"Agent",
	"Handler",
	"Transport",
	"Runtime",
	"Registry",
	"Toolkit",
	"Provider"
];
function hasBoundaryAt(text, index) {
	return index >= text.length || !isIdentChar(text.charCodeAt(index));
}
/**
* 识别注册式命名标识符（通用命名约定启发式，不绑定具体插件/工具）：
* - `register` 前缀允许直接匹配（`registerWaitAgent` / `registerListAgents`）；
* - 其余泛动词必须带工具语义后缀（`applyReadTool` / `applyApplyPatchTool` / `createRunCodeTransport`），
*   拒绝 `createSkill`、`makeReadImage`、`createReadStream`、`createWriteStream` 这类普通业务 helper。
*/
function hasRegistrationStyleMatch(corpus, toolName) {
	if (!corpus || !toolName) return false;
	const pascal = toolPascalName(toolName);
	if (!pascal) return false;
	const matches = (needle, allowBareBoundary) => {
		let from = 0;
		for (;;) {
			const idx = corpus.indexOf(needle, from);
			if (idx < 0) return false;
			const before = idx > 0 ? corpus.charCodeAt(idx - 1) : -1;
			if (before < 0 || !isIdentChar(before)) {
				const afterIdx = idx + needle.length;
				if (allowBareBoundary && hasBoundaryAt(corpus, afterIdx)) return true;
				for (const suffix of HELPER_SUFFIXES) if (corpus.startsWith(suffix, afterIdx) && hasBoundaryAt(corpus, afterIdx + suffix.length)) return true;
			}
			from = idx + 1;
		}
	};
	for (const verb of REGISTRATION_VERBS) {
		const registerVerb = verb === "register";
		if (matches(`${verb}${pascal}`, registerVerb)) return true;
		if (matches(`${`${verb.charAt(0).toUpperCase()}${verb.slice(1)}`}${pascal}`, registerVerb)) return true;
	}
	return false;
}
/**
* effect 标签里的工具名证据：要求工具名位于标签尾部（标识符段），并带注册语义或结构化的
* `插件.工具名` 形态。这样 `tool-pwsh-persistent`、`skill-filesystem watcher`、
* `ctx.on("fs/edit-intent")`、`clue agent read route` 这类描述性标签不会被误判为工具注册证据。
*/
function hasToolLabelEvidence(label, toolName) {
	if (!label || !toolName) return false;
	const trimmed = label.trim();
	if (trimmed === toolName) return true;
	const cleaned = trimmed.replace(/[\s()[\]{}'"`.,;:]+$/u, "");
	const tail = cleaned.endsWith(toolName) ? cleaned.slice(0, -toolName.length) : "";
	if (!tail || tail.length === 0) return false;
	if (isIdentChar(tail.charCodeAt(tail.length - 1))) return false;
	if (/(?:^|[^a-z])(?:register|registered|registering|registration|define|defined|mount|mounted|provide|provided|apply|tool|tools)(?![a-z])/i.test(cleaned)) return true;
	const prefix = tail.replace(/[.:/#-]+$/u, "");
	if (prefix.length > 0 && !/\s/.test(prefix) && tail.endsWith(".")) return true;
	return false;
}
/**
* 源码中是否存在工具定义字面量：
* - 对象属性 `name: 'tool'` / `toolName: "tool"`；
* - 工具名常量 `const TOOL_NAME = 'tool'` / `const CONNECTOR_TOOL = 'tool'`。
* 要求引号闭合（避免 `name: "tool:identity"` 这类前缀误命中）。
*/
function hasToolDefinitionLiteral(corpus, toolName) {
	if (!corpus || !toolName) return false;
	let from = 0;
	for (;;) {
		const idx = corpus.indexOf(toolName, from);
		if (idx < 0) return false;
		const beforeIdx = idx - 1;
		const afterIdx = idx + toolName.length;
		const quote = beforeIdx >= 0 ? corpus[beforeIdx] : "";
		if ((quote === "\"" || quote === "'" || quote === "`") && afterIdx < corpus.length && corpus[afterIdx] === quote) {
			const windowStart = Math.max(0, idx - 64);
			const before = corpus.slice(windowStart, idx);
			if (/(?:^|[^A-Za-z0-9_$])(?:name|toolName|tool_name)\s*:\s*['"`]\s*$/m.test(before) || /(?:^|[^A-Za-z0-9_$])(?:const|let|var)\s+[A-Za-z0-9_$]*tool[A-Za-z0-9_$]*\s*=\s*['"`]\s*$/im.test(before) || /\bname\s*:\s*[A-Z][A-Z0-9_]*TOOL_NAME\b/.test(corpus)) return true;
		}
		from = idx + 1;
	}
}
/** 描述/提示中反引号精确引用的工具名（如 `web_gui_login`）比普通空格列表中的裸词更可信。 */
function hasBacktickQuotedReference(corpus, toolName) {
	return corpus.includes(`\`${toolName}\``);
}
// src/host/owner-collect.ts
/** 单个候选源码语料上限；多个 fiber 合并时超限后不再追加，避免大数据插件拖慢采集。 */
const MAX_CORPUS_PER_CANDIDATE = 6e5;
const MAX_LABELS_PER_CANDIDATE = 600;
const MAX_LABEL_CHARS = 160;
const PACKAGE_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)*$/i;
/** 把 loader entry 的模块名归一成稳定的插件 ID；非包名（cordis:* / 路径）返回空串。 */
function normalizePluginId(moduleName) {
	if (typeof moduleName !== "string") return "";
	const raw = moduleName.trim();
	if (!raw || raw.includes(":") || !PACKAGE_NAME_RE.test(raw)) return "";
	if (raw.startsWith("@")) {
		const parts = raw.split("/");
		if (parts.length < 2) return "";
		const scope = parts[0];
		const pkg = parts[1];
		return scope === "@deepseek-ai" ? pkg : `${scope}/${pkg}`;
	}
	return raw.split("/")[0];
}
function safeString(value, max) {
	if (typeof value !== "string") return "";
	return value.length > max ? value.slice(0, max) : value;
}
function functionSource(value) {
	if (typeof value !== "function") return "";
	try {
		return stripComments(Function.prototype.toString.call(value));
	} catch {
		return "";
	}
}
/**
* 轻量剥离 JS 行/块注释（保留字符串与模板字面量），避免注释里提到的外部工具名被误判为归属证据。
* 线性扫描、容错：不是完整解析器，异常输入只影响自身语料。
*/
function stripComments(source) {
	if (!source) return "";
	const n = source.length;
	let out = "";
	let i = 0;
	while (i < n) {
		const ch = source[i];
		const next = i + 1 < n ? source[i + 1] : "";
		if (ch === "\"" || ch === "'" || ch === "`") {
			const quote = ch;
			out += ch;
			i += 1;
			while (i < n) {
				const c = source[i];
				out += c;
				i += 1;
				if (c === "\\") {
					if (i < n) {
						out += source[i];
						i += 1;
					}
					continue;
				}
				if (c === quote) break;
			}
			continue;
		}
		if (ch === "/" && next === "/") {
			i += 2;
			while (i < n) {
				const c = source[i];
				if (c === "\n" || c === "\r") break;
				i += 1;
			}
			continue;
		}
		if (ch === "/" && next === "*") {
			i += 2;
			while (i < n && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
			i = Math.min(n, i + 2);
			out += " ";
			continue;
		}
		out += ch;
		i += 1;
	}
	return out;
}
function flattenLabels(nodes, out, seen) {
	if (!Array.isArray(nodes)) return;
	for (const node of nodes) {
		if (!node || typeof node !== "object" || seen.has(node)) continue;
		seen.add(node);
		if (typeof node.label === "string" && node.label.length > 0 && out.length < 1200) out.push(safeString(node.label, MAX_LABEL_CHARS));
		if (Array.isArray(node.children)) flattenLabels(node.children, out, seen);
	}
}
function readFiberEffects(fiber) {
	if (typeof fiber.getEffects !== "function") return [];
	try {
		const nodes = fiber.getEffects();
		if (!Array.isArray(nodes)) return [];
		const out = [];
		flattenLabels(nodes, out, /* @__PURE__ */ new Set());
		return out;
	} catch {
		return [];
	}
}
function exportedSource(ns) {
	if (!ns || typeof ns !== "object") return "";
	let out = "";
	try {
		for (const value of Object.values(ns)) {
			if (typeof value === "function") out += `\n${functionSource(value)}`;
			else if (Array.isArray(value)) {
				for (const item of value) if (typeof item === "function") out += `\n${functionSource(item)}`;
			}
			if (out.length >= MAX_CORPUS_PER_CANDIDATE) break;
		}
	} catch {}
	return out;
}
function entryIdentity(entry) {
	const options = entry && typeof entry === "object" ? entry.options : void 0;
	const moduleName = options && typeof options.name === "string" ? options.name.trim() : "";
	const entryId = options && typeof options.id === "string" ? options.id.trim() : "";
	const pluginId = normalizePluginId(moduleName);
	if (!pluginId) return null;
	return {
		entryId: entryId || pluginId,
		moduleName,
		pluginId
	};
}
function mergeFiber(candidate, fiber, entry) {
	if (!fiber || typeof fiber !== "object" || candidate.seenFibers.has(fiber)) return;
	const uid = typeof fiber.uid === "number" && Number.isFinite(fiber.uid) ? fiber.uid : null;
	if (uid !== null && candidate.seenUids.has(uid)) return;
	candidate.seenFibers.add(fiber);
	if (uid !== null) candidate.seenUids.add(uid);
	const ns = entry.moduleNamespace;
	if (ns && typeof ns === "object" && !candidate.seenNamespaces.has(ns)) {
		candidate.seenNamespaces.add(ns);
		const nsSrc = exportedSource(ns);
		if (nsSrc && candidate.corpus.length < MAX_CORPUS_PER_CANDIDATE) {
			const room = MAX_CORPUS_PER_CANDIDATE - candidate.corpus.length;
			candidate.corpus += `\n${nsSrc.slice(0, room)}`;
		}
	}
	const cbSrc = functionSource(fiber.runtime?.callback);
	if (cbSrc && candidate.corpus.length < MAX_CORPUS_PER_CANDIDATE) {
		const room = MAX_CORPUS_PER_CANDIDATE - candidate.corpus.length;
		candidate.corpus += `\n${cbSrc.slice(0, room)}`;
	}
	const labels = readFiberEffects(fiber);
	for (const label of labels) {
		if (label === "tools.register()") candidate.registerCount += 1;
		if (candidate.labels.length < MAX_LABELS_PER_CANDIDATE) candidate.labels.push(label);
	}
}
// src/host/plugin-owners.ts
/**
* v1.18：从 DSH 宿主运行时只读推导第三方/新内置工具 → 插件包归属。
* v1.19：移除内置静态工具归属表，改为「宿主显式 pluginId + 宿主插件清单 + 运行时证据」。
*
* 背景（DSH 0.3.0-rc.4 实证）：
* - `ToolDefinition` 没有 pluginId；官方 `tool-catalog.md` 只覆盖内置工具。
* - Cordis Loader 的每个 entry 持有 `moduleNamespace` 与根 fiber；插件通过 `ctx.inject()` /
*   `ctx.plugin()` 创建的派生 fiber 会被 registry 记录并继承 `fiber.entry`。
* - 遍历 `ctx.registry.values()` 中所有带 entry 的 fiber，可收集该插件的回调源码、
*   exported 函数源码与 Cordis effect 诊断标签（`fiber.getEffects()`）；它们均为只读数据。
* - 归属优先级：宿主显式 `def.pluginId` → 运行时动态推导（标签/源码/注册式命名/描述片段）
*   → 宿主已安装插件包名 token 唯一匹配；多候选冲突时返回未归属，绝不猜测。
*
* 动态推导按精确度依次进行（全部失败则返回未归属，绝不猜测到多个候选之一）：
* 1. effect 标签尾部精确工具名（如 `tool-agent-team.team_task_create`）；
* 2. 源码中的工具定义字面量（`name: 'tool'` / `toolName: 'tool'`，覆盖简单工具名）；
* 2b. 源码中的注册式命名标识符（`applyReadTool` / `registerWaitAgent` / `createRunCodeTransport`）；
* 2c. 多词工具名的源码精确标识符（仅取真正注册过工具的运行时插件，避免服务包描述噪声）；
* 3. 源码含描述文本的独特片段；
* 4. 包名 token 与工具名前缀/token 高分匹配（含宿主插件清单中的 catalogOnly 候选；
*    同分时优先实际注册过工具的运行时候选，如 dsh-tool-schedule 胜过 dsh-schedule 服务包）；
* 5. 仅剩唯一候选且其剩余注册槽位恰好等于剩余未归属工具数。
*
* 所有输入都来自可选宿主服务；任何字段缺失、访问抛错、超大源码都安全降级。
*/
/**
* 从 loader entries 与 registry fibers 构建候选插件列表（纯同步只读，全部容错）。
* 根 entry fiber 与同 entry 的派生 fiber 合并到同一候选；同包多条 entry 也合并。
*/
function buildPluginOwnerCandidates(entriesInput, registryValues) {
	const byPlugin = /* @__PURE__ */ new Map();
	const byEntry = /* @__PURE__ */ new Map();
	const byEntryKey = /* @__PURE__ */ new Map();
	const ensure = (pluginId, entryId) => {
		let c = byPlugin.get(pluginId);
		if (!c) {
			if (byPlugin.size >= 400) return null;
			c = {
				pluginId,
				entryId,
				registerCount: 0,
				labels: [],
				corpus: "",
				seenFibers: /* @__PURE__ */ new Set(),
				seenUids: /* @__PURE__ */ new Set(),
				seenNamespaces: /* @__PURE__ */ new Set()
			};
			byPlugin.set(pluginId, c);
		}
		return c;
	};
	if (entriesInput) try {
		for (const entry of entriesInput) {
			if (!entry || typeof entry !== "object") continue;
			const identity = entryIdentity(entry);
			if (!identity) continue;
			const c = ensure(identity.pluginId, identity.entryId);
			if (!c) continue;
			byEntry.set(entry, c);
			byEntryKey.set(`${identity.moduleName}|${identity.entryId}`, c);
			byEntryKey.set(identity.pluginId, c);
			mergeFiber(c, entry.fiber, entry);
		}
	} catch {}
	if (registryValues) try {
		for (const runtime of registryValues) {
			const fibers = runtime && typeof runtime === "object" ? runtime.fibers : void 0;
			if (!fibers) continue;
			for (const fiber of fibers) {
				if (!fiber || typeof fiber !== "object") continue;
				const entry = fiber.entry;
				if (!entry || typeof entry !== "object") continue;
				let c = byEntry.get(entry);
				if (!c) {
					const identity = entryIdentity(entry);
					if (!identity) continue;
					c = byEntryKey.get(`${identity.moduleName}|${identity.entryId}`) ?? byEntryKey.get(identity.pluginId) ?? ensure(identity.pluginId, identity.entryId);
					if (!c) continue;
					byEntry.set(entry, c);
				}
				mergeFiber(c, fiber, entry);
			}
		}
	} catch {}
	return [...byPlugin.values()].map((c) => ({
		pluginId: c.pluginId,
		entryId: c.entryId,
		registerCount: c.registerCount,
		labels: c.labels,
		corpus: c.corpus
	}));
}
/** 读取宿主可选 loader/registry 服务；优先 `ctx.get(..., false)`，避免可选属性直接访问抛错。 */
function resolveHostOwnershipSources(host) {
	const pick = (name, check) => {
		try {
			if (typeof host.get === "function") {
				const viaGet = host.get(name, false);
				if (check(viaGet)) return viaGet;
			}
		} catch {}
		try {
			const direct = host[name];
			if (check(direct)) return direct;
		} catch {}
		return null;
	};
	return {
		loader: pick("loader", (v) => !!v && typeof v.entries === "function"),
		registry: pick("registry", (v) => !!v && typeof v.values === "function")
	};
}
function isStrongEvidence(candidate) {
	return candidate.registerCount > 0 || candidate.labels.length > 0 || candidate.corpus.length > 0;
}
function catalogHintEligible(hint) {
	if (!hint || typeof hint.pluginId !== "string" || hint.pluginId.length === 0) return false;
	const phase = typeof hint.phase === "string" ? hint.phase : null;
	if (phase === "active") return true;
	if (phase === null) return hint.enabled !== false;
	return false;
}
/**
* v1.19：把宿主插件清单（无运行时 fiber 证据的包）合并进候选；已有运行时候选优先。
* 仅纳入当前启用或 active 的插件，避免禁用/失败插件抢占前缀匹配。
*/
function mergeCatalogOwnerCandidates(runtimeCandidates, hints) {
	const out = [...runtimeCandidates];
	if (!hints || hints.length === 0) return out;
	const seen = new Set(runtimeCandidates.map((c) => c.pluginId));
	for (const hint of hints) {
		if (out.length >= 600) break;
		if (!catalogHintEligible(hint)) continue;
		if (seen.has(hint.pluginId)) continue;
		seen.add(hint.pluginId);
		out.push({
			pluginId: hint.pluginId,
			entryId: hint.pluginId,
			registerCount: 0,
			labels: [],
			corpus: "",
			catalogOnly: true
		});
	}
	return out;
}
function normalizeDescription(description) {
	return description.replace(/\s+/g, " ").trim();
}
/**
* 纯函数：为未归属工具推导插件 ID（返回 name → pluginId）。
* 只处理没有显式 pluginId 的工具；多候选无法唯一判定时留空。
*/
function attributeToolOwners(tools, candidatesInput) {
	const result = /* @__PURE__ */ new Map();
	const pending = tools.filter((t) => typeof t.name === "string" && t.name.length > 0 && !(t.nameInCatalog === true) && !(typeof t.explicitPluginId === "string" && t.explicitPluginId.trim().length > 0));
	if (pending.length === 0 || candidatesInput.length === 0) return result;
	const dedup = /* @__PURE__ */ new Map();
	for (const c of candidatesInput) {
		if (!c || typeof c.pluginId !== "string" || c.pluginId.length === 0) continue;
		const prev = dedup.get(c.pluginId);
		if (!prev || prev.catalogOnly === true && c.catalogOnly !== true) dedup.set(c.pluginId, c);
	}
	const candidates = [...dedup.values()];
	if (candidates.length === 0) return result;
	const runtimeCandidates = candidates.filter((c) => c.catalogOnly !== true);
	const evidenceRaw = runtimeCandidates.filter(isStrongEvidence);
	const sourceCandidates = evidenceRaw.length > 0 ? evidenceRaw : runtimeCandidates;
	const assigned = /* @__PURE__ */ new Map();
	const assignedCount = /* @__PURE__ */ new Map();
	const assign = (toolName, pluginId) => {
		if (assigned.has(toolName)) return;
		assigned.set(toolName, pluginId);
		assignedCount.set(pluginId, (assignedCount.get(pluginId) ?? 0) + 1);
	};
	const remaining = () => pending.filter((t) => !assigned.has(t.name));
	const assignByEvidence = (toolName, hits) => {
		if (hits.length === 0) return;
		if (hits.length === 1) {
			assign(toolName, hits[0].pluginId);
			return;
		}
		const scored = hits.map((c) => ({
			c,
			score: prefixScore(c.pluginId, toolName),
			reg: c.registerCount
		})).sort((a, b) => b.score - a.score || b.reg - a.reg);
		const best = scored[0];
		if (!best) return;
		const second = scored[1];
		if (!second) {
			assign(toolName, best.c.pluginId);
			return;
		}
		if (best.score > second.score) {
			assign(toolName, best.c.pluginId);
			return;
		}
		if (best.score === second.score && best.score > 0 && best.reg > second.reg && best.reg > 0) assign(toolName, best.c.pluginId);
	};
	const hasStrongToolPackageConflict = (candidate, toolName) => {
		const ownScore = prefixScore(candidate.pluginId, toolName);
		for (const other of candidates) {
			if (other.pluginId === candidate.pluginId) continue;
			const otherScore = prefixScore(other.pluginId, toolName);
			if (otherScore >= 26 && otherScore > ownScore + 1) return true;
		}
		return false;
	};
	for (const tool of remaining()) {
		const hits = sourceCandidates.filter((c) => c.labels.some((label) => hasToolLabelEvidence(label, tool.name)));
		assignByEvidence(tool.name, hits);
	}
	for (const tool of remaining()) {
		const hits = sourceCandidates.filter((c) => c.registerCount > 0 && hasToolDefinitionLiteral(c.corpus, tool.name));
		assignByEvidence(tool.name, hits);
	}
	for (const tool of remaining()) {
		const hits = sourceCandidates.filter((c) => hasRegistrationStyleMatch(c.corpus, tool.name));
		assignByEvidence(tool.name, hits);
	}
	for (const tool of remaining()) {
		if (!isDistinctiveToolName(tool.name)) continue;
		const registrantHits = sourceCandidates.filter((c) => c.registerCount > 0 && containsIdentifier(c.corpus, tool.name));
		if (registrantHits.length === 1 && !hasBacktickQuotedReference(registrantHits[0].corpus, tool.name) && hasStrongToolPackageConflict(registrantHits[0], tool.name)) continue;
		assignByEvidence(tool.name, registrantHits);
	}
	for (const tool of remaining()) {
		const desc = normalizeDescription(tool.description ?? "");
		if (desc.length < 16) continue;
		const snippets = [desc.slice(0, 48), desc.slice(0, 32)].filter((s) => s.length >= 16);
		const hits = sourceCandidates.filter((c) => snippets.some((s) => c.corpus.includes(s) || c.labels.some((l) => l.includes(s))));
		assignByEvidence(tool.name, hits);
	}
	for (const tool of remaining()) {
		const scored = candidates.map((c) => ({
			c,
			score: prefixScore(c.pluginId, tool.name),
			reg: c.registerCount
		})).filter((x) => x.score >= 3).sort((a, b) => b.score - a.score || b.reg - a.reg);
		if (scored.length === 0) continue;
		const best = scored[0];
		const second = scored[1];
		if (!second || best.score >= second.score + 2) {
			assign(tool.name, best.c.pluginId);
			continue;
		}
		if (best.score === second.score && best.reg > second.reg && best.reg > 0) assign(tool.name, best.c.pluginId);
	}
	const left = remaining();
	if (left.length > 0) {
		const capacities = sourceCandidates.filter((c) => c.registerCount > 0).map((c) => ({
			c,
			cap: c.registerCount - (assignedCount.get(c.pluginId) ?? 0)
		})).filter((x) => x.cap > 0 && (assignedCount.get(x.c.pluginId) ?? 0) > 0);
		if (capacities.length === 1 && capacities[0].cap === left.length) {
			const only = capacities[0];
			for (const tool of left) assign(tool.name, only.c.pluginId);
		}
	}
	for (const [name, pluginId] of assigned) result.set(name, pluginId);
	return result;
}
/** 从宿主收集动态归属表；服务缺失/异常返回空 Map。catalogHints 为 v1.19 宿主插件目录提示。 */
function resolveHostToolOwners(tools, sources, catalogHints) {
	const hasSources = !!sources && (!!sources.loader || !!sources.registry);
	const hasHints = Array.isArray(catalogHints) && catalogHints.length > 0;
	if (!hasSources && !hasHints) return /* @__PURE__ */ new Map();
	let entries = null;
	try {
		entries = sources && sources.loader && typeof sources.loader.entries === "function" ? sources.loader.entries() : null;
	} catch {
		entries = null;
	}
	let registryValues = null;
	try {
		registryValues = sources && sources.registry && typeof sources.registry.values === "function" ? sources.registry.values() : null;
	} catch {
		registryValues = null;
	}
	const candidates = mergeCatalogOwnerCandidates(buildPluginOwnerCandidates(entries, registryValues), catalogHints);
	if (candidates.length === 0) return /* @__PURE__ */ new Map();
	return attributeToolOwners(tools, candidates);
}
// src/host/plugin-catalog-normalize.ts
const OFFICIAL_SCOPE_PREFIX = [
	64,
	100,
	101,
	101,
	112,
	115,
	101,
	101,
	107,
	45,
	97,
	105,
	47
].map((code) => String.fromCharCode(code)).join("");
const MAX_TITLE_CHARS = 80;
const MAX_DESCRIPTION_CHARS = 280;
const MAX_VERSION_CHARS = 32;
const MAX_ICON_CHARS = 24576;
const MAX_PRESETS_PER_RECORD = 8;
const DEFAULT_TIMEOUT_MS = 3e3;
const ICON_DATA_URL_RE = /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/i;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/;
function cleanText$1(raw, max) {
	if (typeof raw !== "string") return "";
	let sanitized = "";
	for (const ch of raw) {
		const code = ch.charCodeAt(0);
		sanitized += code <= 31 || code === 127 ? " " : ch;
	}
	const cleaned = sanitized.replace(/\s+/g, " ").trim();
	if (!cleaned) return "";
	return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}
/** 解析宿主 LocalizedText 或普通字符串；仅保留 zh/en，未知对象取首个非空字符串。 */
function readLocalizedPluginText(raw, max) {
	if (typeof raw === "string") {
		const value = cleanText$1(raw, max);
		return value ? { en: value } : void 0;
	}
	if (!raw || typeof raw !== "object") return void 0;
	try {
		const rec = raw;
		const zh = cleanText$1(rec.zh ?? rec["zh-CN"] ?? rec["zh-Hans"] ?? rec["zh_cn"] ?? rec.zh_CN, max);
		const en = cleanText$1(rec.en ?? rec["en-US"] ?? rec.en_US, max);
		if (zh || en) {
			const out = {};
			if (zh) out.zh = zh;
			if (en) out.en = en;
			return out;
		}
		for (const value of Object.values(rec)) {
			const fallback = cleanText$1(value, max);
			if (fallback) return { en: fallback };
		}
	} catch {}
}
function mergeLocalizedText(base, incoming) {
	if (!incoming) return base;
	if (!base) return { ...incoming };
	const out = { ...base };
	if (!out.zh && incoming.zh) out.zh = incoming.zh;
	if (!out.en && incoming.en) out.en = incoming.en;
	return out;
}
/** 限制图标为白名单 base64 data URL，拒绝 HTML/SVG 文本、脚本 URL 与超大负载。 */
function sanitizePluginIcon(raw) {
	if (typeof raw !== "string") return void 0;
	const value = raw.trim();
	if (!value || value.length > MAX_ICON_CHARS) return void 0;
	return ICON_DATA_URL_RE.test(value) ? value : void 0;
}
function normalizePhase(raw) {
	if (typeof raw === "string") {
		const value = raw.trim().toLowerCase();
		if (value === "active" || value === "loading" || value === "pending" || value === "failed" || value === "unloading") return value;
		return null;
	}
	if (typeof raw === "number") switch (raw) {
		case 0: return "pending";
		case 1: return "loading";
		case 2: return "active";
		case 3: return "failed";
		case 4: return "unloading";
		default: return null;
	}
	return null;
}
function normalizeEnabled(raw) {
	if (typeof raw === "boolean") return raw;
	if (raw === "conditional") return true;
	return null;
}
function normalizeVersion(raw) {
	if (typeof raw !== "string") return void 0;
	const value = raw.trim();
	if (!value || value.length > MAX_VERSION_CHARS || !VERSION_RE.test(value)) return void 0;
	return value;
}
function ensureRecord(map, moduleName, isOfficial) {
	const pluginId = normalizePluginId(moduleName);
	if (!pluginId) return null;
	const officialModule = isOfficial || typeof moduleName === "string" && moduleName.trim().startsWith(OFFICIAL_SCOPE_PREFIX);
	let record = map.get(pluginId);
	if (!record) {
		if (map.size >= 600) return null;
		record = {
			pluginId,
			enabledTrue: false,
			enabledFalseSeen: false,
			phases: /* @__PURE__ */ new Set(),
			official: officialModule,
			bundleInstalled: false,
			presetSeen: false,
			presets: []
		};
		map.set(pluginId, record);
	} else if (officialModule) record.official = true;
	return record;
}
function applyEnabled(record, raw) {
	const enabled = normalizeEnabled(raw);
	if (enabled === true) record.enabledTrue = true;
	else if (enabled === false) record.enabledFalseSeen = true;
}
function applyPhase(record, raw) {
	const phase = normalizePhase(raw);
	if (phase) record.phases.add(phase);
}
function applyMeta(record, meta, descriptionFallback) {
	const obj = meta && typeof meta === "object" ? meta : null;
	if (obj) {
		record.title = mergeLocalizedText(record.title, readLocalizedPluginText(obj.title, MAX_TITLE_CHARS));
		record.description = mergeLocalizedText(record.description, readLocalizedPluginText(obj.description, MAX_DESCRIPTION_CHARS));
		if (!record.icon) record.icon = sanitizePluginIcon(obj.icon);
	}
	if (!record.description && descriptionFallback !== void 0) record.description = readLocalizedPluginText(descriptionFallback, MAX_DESCRIPTION_CHARS);
}
function addPresetName(record, presetId) {
	if (typeof presetId !== "string") return;
	const clean = cleanText$1(presetId, 48);
	if (!clean || record.presets.includes(clean)) return;
	if (record.presets.length >= MAX_PRESETS_PER_RECORD) return;
	record.presets.push(clean);
}
function applyInventorySnapshot(records, snapshot) {
	if (!snapshot || typeof snapshot !== "object") return false;
	const snap = snapshot;
	let touched = false;
	if (Array.isArray(snap.entries)) {
		touched = true;
		for (const item of snap.entries) {
			if (!item || typeof item !== "object") continue;
			const entry = item;
			if (entry.group === true) continue;
			const record = ensureRecord(records, entry.moduleName, false);
			if (!record) continue;
			applyMeta(record, entry.meta);
			applyEnabled(record, entry.enabled);
			applyPhase(record, entry.fiberPhase);
		}
	}
	if (Array.isArray(snap.agentPresets)) {
		touched = true;
		for (const item of snap.agentPresets) {
			if (!item || typeof item !== "object") continue;
			const preset = item;
			if (typeof preset.broken === "string" && preset.broken.length > 0) continue;
			const presetId = preset.id;
			const rows = Array.isArray(preset.rows) ? preset.rows : [];
			for (const rowItem of rows) {
				if (!rowItem || typeof rowItem !== "object") continue;
				const row = rowItem;
				const record = ensureRecord(records, row.moduleName, false);
				if (!record) continue;
				record.presetSeen = true;
				addPresetName(record, presetId);
				applyMeta(record, row.meta);
				applyEnabled(record, row.enabled);
				applyPhase(record, row.fiberPhase);
			}
		}
	}
	return touched;
}
function applyBundles(records, bundles) {
	if (!Array.isArray(bundles)) return false;
	let touched = false;
	for (const item of bundles) {
		if (!item || typeof item !== "object") continue;
		const bundle = item;
		const installed = bundle.installed === true;
		const official = bundle.official === true;
		const pluginId = normalizePluginId(bundle.name);
		if (!pluginId) continue;
		if (!installed && !records.has(pluginId)) continue;
		const record = ensureRecord(records, bundle.name, official);
		if (!record) continue;
		touched = true;
		if (installed) record.bundleInstalled = true;
		if (official) record.official = true;
		applyEnabled(record, bundle.enabled);
		applyMeta(record, bundle.meta, bundle.description);
		const version = normalizeVersion(bundle.version);
		if (version && !record.version) record.version = version;
	}
	return touched;
}
function applyLoaderEntries(records, loader) {
	let entries = null;
	try {
		if (typeof loader.entries !== "function") return false;
		entries = loader.entries();
	} catch {
		return false;
	}
	if (!entries) return false;
	let touched = false;
	try {
		for (const entry of entries) {
			if (!entry || typeof entry !== "object") continue;
			const options = entry.options;
			if (!options || typeof options !== "object") continue;
			if (options.group === true) continue;
			const record = ensureRecord(records, options.name, false);
			if (!record) continue;
			touched = true;
			if (entry.disabled === true) applyEnabled(record, false);
			else applyEnabled(record, true);
		}
	} catch {}
	return touched;
}
const ALLOWED_SOURCES = /* @__PURE__ */ new Set([
	"loader",
	"pluginInventory",
	"bundles"
]);
const ALLOWED_ORIGINS = /* @__PURE__ */ new Set([
	"official",
	"installed",
	"runtime",
	"preset"
]);
function finiteCount(raw) {
	if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return 0;
	return Math.min(Math.floor(raw), 1e6);
}
/** 二次防御：任何进入核心状态的目录快照都重新裁剪、白名单校验并去重（不信任上游对象）。 */
function sanitizeHostPluginCatalog(raw) {
	const fallback = emptyHostPluginCatalog();
	if (!raw || typeof raw !== "object") return fallback;
	try {
		const input = raw;
		const rawSources = Array.isArray(input.sources) ? input.sources : [];
		const sources = [];
		for (const s of rawSources) if (typeof s === "string" && ALLOWED_SOURCES.has(s) && !sources.includes(s)) sources.push(s);
		const plugins = [];
		const seen = /* @__PURE__ */ new Set();
		if (Array.isArray(input.plugins)) for (const item of input.plugins) {
			if (plugins.length >= 600) break;
			if (!item || typeof item !== "object") continue;
			const rec = item;
			const pluginId = normalizePluginId(rec.pluginId);
			if (!pluginId || seen.has(pluginId)) continue;
			seen.add(pluginId);
			const title = readLocalizedPluginText(rec.title, MAX_TITLE_CHARS) ?? { en: pluginId };
			const description = readLocalizedPluginText(rec.description, MAX_DESCRIPTION_CHARS);
			const version = normalizeVersion(rec.version);
			const icon = sanitizePluginIcon(rec.icon);
			const phase = normalizePhase(rec.phase);
			const originRaw = typeof rec.origin === "string" ? rec.origin : "";
			const origin = ALLOWED_ORIGINS.has(originRaw) ? originRaw : "runtime";
			const out = {
				pluginId,
				title,
				enabled: rec.enabled !== false,
				phase,
				origin,
				installed: rec.installed === true
			};
			if (description) out.description = description;
			if (version) out.version = version;
			if (icon) out.icon = icon;
			if (Array.isArray(rec.presets)) {
				const presets = [];
				for (const p of rec.presets) {
					const clean = cleanText$1(p, 48);
					if (clean && !presets.includes(clean) && presets.length < MAX_PRESETS_PER_RECORD) presets.push(clean);
				}
				if (presets.length > 0) out.presets = presets;
			}
			plugins.push(out);
		}
		plugins.sort((a, b) => a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0);
		return {
			supported: input.supported === true && sources.length > 0,
			sources,
			capturedAt: finiteCount(input.capturedAt),
			totalHostPlugins: finiteCount(input.totalHostPlugins),
			activeHostPlugins: finiteCount(input.activeHostPlugins),
			installedHostPlugins: finiteCount(input.installedHostPlugins),
			plugins
		};
	} catch {
		return fallback;
	}
}
/** 空目录（旧宿主或未采集前使用）。 */
function emptyHostPluginCatalog(capturedAt = 0) {
	return {
		supported: false,
		sources: [],
		capturedAt,
		totalHostPlugins: 0,
		activeHostPlugins: 0,
		installedHostPlugins: 0,
		plugins: []
	};
}
// src/host/plugin-catalog.ts
function withDeadline(load, timeoutMs) {
	return new Promise((resolve) => {
		let settled = false;
		const finish = (value) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve(value);
		};
		const timer = setTimeout(() => finish(void 0), timeoutMs);
		if (typeof timer === "object" && timer && "unref" in timer && typeof timer.unref === "function") timer.unref();
		try {
			Promise.resolve(load()).then(finish, () => finish(void 0));
		} catch {
			finish(void 0);
		}
	});
}
/** 解析宿主可选 catalog 服务；优先 ctx.get(..., false)，兼容直接属性与旧宿主。 */
function resolveHostCatalogSources(host) {
	const pick = (name, check) => {
		try {
			if (typeof host.get === "function") {
				const viaGet = host.get(name, false);
				if (check(viaGet)) return viaGet;
			}
		} catch {}
		try {
			const direct = host[name];
			if (check(direct)) return direct;
		} catch {}
		return null;
	};
	return {
		pluginInventory: pick("pluginInventory", (v) => !!v && typeof v === "object" && typeof v.list === "function"),
		pluginManager: pick("pluginManager", (v) => !!v && typeof v === "object" && typeof v.listBundles === "function"),
		loader: pick("loader", (v) => !!v && typeof v === "object" && typeof v.entries === "function")
	};
}
/**
* 采集宿主已安装/运行时插件目录。任何来源失败都保留其余来源，全部失败时返回空目录。
*/
async function collectHostPluginCatalog(sources, options = {}) {
	const timeoutMs = typeof options.timeoutMs === "number" && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
	const capturedAt = typeof options.now === "number" && Number.isFinite(options.now) ? options.now : Date.now();
	const records = /* @__PURE__ */ new Map();
	const usedSources = [];
	if (!sources) return {
		supported: false,
		sources: [],
		capturedAt,
		totalHostPlugins: 0,
		activeHostPlugins: 0,
		installedHostPlugins: 0,
		plugins: []
	};
	const inventoryService = sources.pluginInventory;
	const managerService = sources.pluginManager;
	const inventoryPromise = inventoryService && typeof inventoryService.list === "function" ? withDeadline(() => inventoryService.list(), timeoutMs) : Promise.resolve(void 0);
	const bundlesPromise = managerService && typeof managerService.listBundles === "function" ? withDeadline(() => managerService.listBundles({}), timeoutMs) : Promise.resolve(void 0);
	if (sources.loader) {
		if (applyLoaderEntries(records, sources.loader)) usedSources.push("loader");
	}
	const [snapshot, bundles] = await Promise.all([inventoryPromise, bundlesPromise]);
	if (snapshot !== void 0 && applyInventorySnapshot(records, snapshot)) usedSources.push("pluginInventory");
	if (bundles !== void 0 && applyBundles(records, bundles)) usedSources.push("bundles");
	const plugins = [];
	let activeCount = 0;
	let installedCount = 0;
	for (const record of records.values()) {
		const title = record.title ?? { en: record.pluginId };
		const phases = record.phases;
		let phase = null;
		if (phases.has("active")) phase = "active";
		else if (phases.has("failed")) phase = "failed";
		else if (phases.has("loading")) phase = "loading";
		else if (phases.has("pending")) phase = "pending";
		else if (phases.has("unloading")) phase = "unloading";
		const installed = record.bundleInstalled && !record.official;
		const origin = record.official ? "official" : installed ? "installed" : record.presetSeen ? "preset" : "runtime";
		const enabled = record.enabledTrue || !record.enabledFalseSeen;
		if (phase === "active") activeCount += 1;
		if (installed) installedCount += 1;
		const item = {
			pluginId: record.pluginId,
			title,
			enabled,
			phase,
			origin,
			installed
		};
		if (record.description) item.description = record.description;
		if (record.version) item.version = record.version;
		if (record.icon) item.icon = record.icon;
		if (record.presets.length > 0) item.presets = record.presets;
		plugins.push(item);
	}
	plugins.sort((a, b) => a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0);
	return {
		supported: usedSources.length > 0,
		sources: usedSources,
		capturedAt,
		totalHostPlugins: plugins.length,
		activeHostPlugins: activeCount,
		installedHostPlugins: installedCount,
		plugins
	};
}
// src/shared/redact.ts
/**
* v1.27：统一自由文本脱敏（日志、审计 detail 与错误摘要共用）。
* 目标：去除控制字符、替换绝对文件路径与常见凭据片段、限制最大长度。
* 不追求语法级精确，只做保守的模式化脱敏；键名白名单仍由各调用方负责。
*/
const WIN_DRIVE_RE = /[A-Za-z]:[\\/][^\s"'`;,)\]}]+/g;
const UNC_RE = /\\\\[^\s"'`;,)\]}]+/g;
const POSIX_PATH_RE = /(?<![\w:])\/(?:[\w.@+-]+\/)+[\w.@+-]+/g;
const SECRET_KV_RE = /(\b(?:token|secret|password|passwd|api[_-]?key|authorization|cookie)\b\s*[:=]\s*)\S+/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
function stripControlChars(text) {
	let out = "";
	for (const ch of text) {
		const code = ch.charCodeAt(0);
		out += code < 32 || code === 127 ? " " : ch;
	}
	return out;
}
function redactText(input, maxLen = 160) {
	let s;
	if (input instanceof Error) s = `${input.name}: ${input.message}`;
	else if (typeof input === "string") s = input;
	else if (typeof input === "number" || typeof input === "boolean" || typeof input === "bigint") s = String(input);
	else if (typeof input === "object" && input !== null) try {
		s = JSON.stringify(input);
	} catch {
		s = "unserializable";
	}
	else s = "";
	s = stripControlChars(s).replace(/\s+/g, " ").trim().replace(BEARER_RE, "Bearer <redacted>").replace(SECRET_KV_RE, "$1<redacted>").replace(WIN_DRIVE_RE, "<path>").replace(UNC_RE, "<path>").replace(POSIX_PATH_RE, "<path>");
	const cap = Math.max(16, Math.floor(maxLen));
	return s.length > cap ? s.slice(0, cap) : s;
}
/** 仅保留键名安全的短字符串（日志字段/事件名用）。 */
function safeToken(input, maxLen = 64) {
	const cleaned = input.replace(/[^A-Za-z0-9_.:-]+/g, "_");
	return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}
// src/gateway/pool-view.ts
/** 面板工具池列表（pool + 会话状态视图）。 */
function buildPoolEntries(input) {
	const { cfg, pool, entry, view, baseSet } = input;
	const wsDenied = (name) => view !== null && view.mode === "custom" && view.denied.has(name);
	const progressive = isProgressive(cfg);
	return pool.all.map((rec) => {
		let stateLabel;
		let deniedBy;
		const manual = isManualOnly(rec, cfg);
		if (entry) {
			if (entry.state.activeSet.has(rec.name) || pool.internalNames.includes(rec.name)) stateLabel = "active";
			else if (entry.state.suspended.has(rec.name)) stateLabel = "suspended";
			else if (wsDenied(rec.name)) {
				stateLabel = "denied";
				deniedBy = "workspace";
			} else if (entry.state.denied.has(rec.name)) {
				stateLabel = "denied";
				deniedBy = "user";
			} else if (manual) stateLabel = "manual";
			else stateLabel = "absent";
		} else stateLabel = manual ? "manual" : "absent";
		const item = {
			name: rec.name,
			managed: rec.manifestStatus === "managed",
			available: rec.availability === null || rec.availability.available,
			tokens: rec.tokens,
			tags: [...rec.tags],
			baseCandidate: baseSet.has(rec.name),
			state: stateLabel,
			pluginId: rec.pluginId
		};
		if (rec.manifestStatus !== "managed" && progressive) item.inferred = true;
		if (deniedBy) item.deniedBy = deniedBy;
		if (rec.availability?.reasonCode) item.reasonCode = rec.availability.reasonCode;
		return item;
	});
}
/** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19）。 */
function buildPoolPlugins(entries, catalog) {
	const counts = /* @__PURE__ */ new Map();
	let unownedCount = 0;
	for (const entry of entries) {
		if (typeof entry.pluginId !== "string" || entry.pluginId.length === 0) {
			unownedCount += 1;
			continue;
		}
		const current = counts.get(entry.pluginId) ?? {
			total: 0,
			available: 0,
			managed: 0
		};
		current.total += 1;
		if (entry.available) current.available += 1;
		if (entry.managed) current.managed += 1;
		counts.set(entry.pluginId, current);
	}
	const byId = /* @__PURE__ */ new Map();
	for (const record of catalog.plugins) {
		const count = counts.get(record.pluginId);
		if (!count && !record.installed) continue;
		const info = {
			pluginId: record.pluginId,
			title: record.title ?? { en: record.pluginId },
			enabled: record.enabled !== false,
			phase: record.phase ?? null,
			origin: record.origin ?? "runtime",
			installed: record.installed === true,
			toolCount: count?.total ?? 0,
			availableCount: count?.available ?? 0,
			managedCount: count?.managed ?? 0
		};
		if (record.description) info.description = record.description;
		if (record.version) info.version = record.version;
		if (record.icon) info.icon = record.icon;
		if (Array.isArray(record.presets) && record.presets.length > 0) info.presets = record.presets.slice(0, 8);
		byId.set(record.pluginId, info);
	}
	for (const [pluginId, count] of counts) {
		if (byId.has(pluginId)) continue;
		byId.set(pluginId, {
			pluginId,
			title: { en: pluginId },
			enabled: true,
			phase: null,
			origin: "runtime",
			installed: false,
			toolCount: count.total,
			availableCount: count.available,
			managedCount: count.managed
		});
	}
	const plugins = [...byId.values()].sort((a, b) => a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0);
	return {
		supported: catalog.supported === true,
		sources: catalog.sources.slice(),
		capturedAt: catalog.capturedAt,
		hostPluginTotal: catalog.totalHostPlugins,
		hostPluginActive: catalog.activeHostPlugins,
		hostPluginInstalled: catalog.installedHostPlugins,
		unownedCount,
		plugins
	};
}
// src/gateway/tools-command.ts
/** v1.30：gateway_tools 命令执行（语义与 v1.29 完全一致）。 */
function runGatewayToolsCommand(host, agentId, rawArgs) {
	const { cfg, pool } = host;
	const invalid = (message) => ({
		ok: false,
		action: "invalid",
		error: {
			code: "INVALID_ARGS",
			message
		}
	});
	if (typeof rawArgs !== "object" || rawArgs === null || Array.isArray(rawArgs)) return invalid("arguments must be an object");
	const args = rawArgs;
	const allowedKeys = /* @__PURE__ */ new Set([
		"action",
		"query",
		"tools",
		"limit"
	]);
	for (const key of Object.keys(args)) if (!allowedKeys.has(key)) return invalid(`unknown argument: ${key}`);
	const action = args.action;
	if (typeof action !== "string" || ![
		"search",
		"activate",
		"deactivate",
		"list",
		"status"
	].includes(action)) return invalid("action must be one of search, activate, deactivate, list, status");
	const entry = host.sessionOf(agentId);
	if (entry?.runtime.ptcBypass && action === "activate") return {
		ok: false,
		action: "activate",
		error: {
			code: "PTC_BYPASS",
			message: "PTC projection session is passed through by the host; activation is not required."
		}
	};
	const parseLimit = (raw, fallback, max) => {
		if (raw === void 0) return fallback;
		if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 1) return null;
		return Math.min(max, Math.floor(raw));
	};
	if (action === "search") {
		if (typeof args.query !== "string" || args.query.trim().length === 0 || args.query.length > 240) return invalid("query must be a non-empty string up to 240 characters");
		if (args.tools !== void 0) return invalid("tools is not allowed for search");
		const limit = parseLimit(args.limit, 8, 20);
		if (limit === null) return invalid("limit must be a positive number");
		const { items, matched } = host.search(entry, args.query, limit);
		return {
			ok: true,
			action,
			policy: cfg.unmanagedPolicy,
			items,
			total: matched,
			...matched > items.length ? { truncated: true } : {},
			note: matched === 0 ? "No matching tools. Try a shorter or more general query, or action=list." : "Use action=activate with tools=[names] to make selected tools visible."
		};
	}
	if (action === "list") {
		if (args.query !== void 0) return invalid("query is not allowed for list");
		if (args.tools !== void 0) return invalid("tools is not allowed for list");
		const limit = parseLimit(args.limit, 20, 50);
		if (limit === null) return invalid("limit must be a positive number");
		const { items, total } = host.list(entry, limit);
		return {
			ok: true,
			action,
			policy: cfg.unmanagedPolicy,
			items,
			total,
			...total > items.length ? { truncated: true } : {}
		};
	}
	if (action === "status") {
		if (args.query !== void 0 || args.tools !== void 0 || args.limit !== void 0) return invalid("status accepts no additional arguments");
		const entryView = entry ? host.viewOf(entry.agentId) : null;
		const visible = entry ? host.visible(entry, entryView) : /* @__PURE__ */ new Set();
		const discoverableTotal = entry ? pool.all.filter((rec) => rec.registered && !pool.internalNames.includes(rec.name) && host.isInSessionUniverse(entry, rec.name)).length : pool.all.filter((rec) => rec.registered && !pool.internalNames.includes(rec.name)).length;
		const hostExemptNames = entry ? [...entry.runtime.hostExemptNames].filter((n) => !visible.has(n)) : [];
		const modelVisibleCount = (/* @__PURE__ */ new Set([...visible, ...hostExemptNames])).size;
		return {
			ok: true,
			action,
			policy: cfg.unmanagedPolicy,
			total: discoverableTotal,
			activeCount: entry ? entry.state.activeSet.size : 0,
			visibleCount: visible.size,
			modelVisibleCount,
			hostExemptVisibleCount: hostExemptNames.length,
			note: "gateway_tools can search, activate and deactivate host tools on demand."
		};
	}
	const openAdmission = isOpenAdmission(cfg);
	const validateTools = () => {
		if (args.query !== void 0 || args.limit !== void 0) return invalid(`${action} only accepts action and tools`);
		if (!Array.isArray(args.tools) || args.tools.length < 1) return invalid("tools must be a non-empty array of tool names");
		const names = [];
		const seen = /* @__PURE__ */ new Set();
		for (const item of args.tools) {
			if (typeof item !== "string" || !TOOL_NAME_RE.test(item)) return invalid(`each tool name must match ${TOOL_NAME_RE.source}`);
			if (!seen.has(item)) {
				seen.add(item);
				names.push(item);
			}
		}
		return names;
	};
	const parsedNames = validateTools();
	if (!Array.isArray(parsedNames)) return parsedNames;
	const names = parsedNames;
	if (!entry) return {
		ok: false,
		action,
		policy: cfg.unmanagedPolicy,
		error: {
			code: "SESSION_UNAVAILABLE",
			message: "No active gateway session for this agent."
		}
	};
	const view = host.viewOf(entry.agentId);
	const custom = view !== null && view.mode === "custom";
	const state = entry.state;
	if (action === "deactivate") {
		const results = [];
		const deactivatedTools = [];
		for (const rawName of dedupe(names)) {
			let rec = pool.byName.get(rawName);
			if (!rec || !rec.registered) {
				const lower = rawName.toLowerCase();
				const matches = pool.all.filter((r) => r.registered && r.name.toLowerCase() === lower);
				if (matches.length === 1) rec = matches[0];
			}
			const name = rec?.name ?? rawName;
			const fail = (code, ok = false) => {
				results.push({
					name,
					ok,
					code
				});
			};
			if (pool.internalNames.includes(name) || name === "gateway_tools" || name === "gateway_status") {
				fail("INTERNAL_PROTECTED");
				continue;
			}
			if ((!rec || !rec.registered) && !state.activeSet.has(name) && !state.suspended.has(name)) {
				fail("NOT_REGISTERED");
				continue;
			}
			if (!(state.activeSet.has(name) || state.suspended.has(name))) {
				fail("ALREADY_INACTIVE", true);
				continue;
			}
			state.activeSet.delete(name);
			state.suspended.delete(name);
			state.promotedTools.delete(name);
			state.baseSet = state.baseSet.filter((n) => n !== name);
			state.feedbackQueue = state.feedbackQueue.filter((n) => n !== name);
			state.manualActivated?.delete(name);
			state.feedbackActivated?.delete(name);
			if (!state.deactivated) state.deactivated = /* @__PURE__ */ new Set();
			state.deactivated.add(name);
			deactivatedTools.push(name);
			results.push({
				name,
				ok: true,
				code: "DEACTIVATED"
			});
		}
		if (deactivatedTools.length > 0) host.reapplyAfterManual(entry);
		const resultKind = deactivatedTools.length === results.length ? "ok" : deactivatedTools.length > 0 ? "partial" : "refused";
		host.onDiscovery("deactivate", entry, {
			resultKind,
			requested: results.length,
			changed: deactivatedTools.length,
			tools: deactivatedTools,
			viewIndex: view?.index ?? void 0
		});
		return {
			ok: true,
			action,
			policy: cfg.unmanagedPolicy,
			results,
			activeCount: state.activeSet.size,
			note: deactivatedTools.length > 0 ? "Deactivated tools stay out of this session until explicitly activated again." : "No tools were deactivated; see per-tool codes."
		};
	}
	const visible = host.visible(entry, view);
	const results = [];
	const activated = [];
	const legacyBudget = !openAdmission && state.steps > 0 && state.effectiveToolBudget > 0 && state.effectiveTokenBudget > 0 ? {
		tools: state.effectiveToolBudget,
		tokens: state.effectiveTokenBudget
	} : !openAdmission ? computeEffectiveBudget({
		cfg,
		pool,
		baseSet: state.baseSet,
		ptc: false
	}) : null;
	let tokensNow = legacyBudget === null ? 0 : [...state.activeSet].reduce((sum, n) => sum + (pool.byName.get(n)?.tokens ?? 0), 0);
	for (const rawName of dedupe(names)) {
		let rec = pool.byName.get(rawName);
		if (!rec || !rec.registered) {
			const lower = rawName.toLowerCase();
			const matches = pool.all.filter((r) => r.registered && r.name.toLowerCase() === lower);
			if (matches.length === 1) rec = matches[0];
		}
		const name = rec?.name ?? rawName;
		const fail = (code, ok = false) => {
			results.push({
				name,
				ok,
				code
			});
		};
		if (!rec || !rec.registered) {
			fail("NOT_REGISTERED");
			continue;
		}
		if (rec.availability !== null && !rec.availability.available) {
			fail("UNAVAILABLE");
			continue;
		}
		if (state.denied.has(rec.name)) {
			fail("USER_DENIED");
			continue;
		}
		if (custom && view && view.denied.has(rec.name)) {
			fail("WORKSPACE_DENIED");
			continue;
		}
		if (custom && view && !view.allowed.has(rec.name)) {
			fail("WORKSPACE_SCOPE_BLOCKED");
			continue;
		}
		if (visible.has(rec.name) || pool.internalNames.includes(rec.name)) {
			fail("ALREADY_ACTIVE", true);
			continue;
		}
		if (!host.isInSessionUniverse(entry, rec.name)) {
			fail("PRESET_SCOPE_BLOCKED");
			continue;
		}
		if (state.suspended.has(rec.name)) {
			fail("SUSPENDED");
			continue;
		}
		if (!isGovernedUnmanaged(rec, cfg)) {
			fail("UNMANAGED");
			continue;
		}
		if (isManualOnly(rec, cfg)) {
			fail("MANUAL_ONLY");
			continue;
		}
		if (legacyBudget !== null) {
			if (state.activeSet.size >= legacyBudget.tools) {
				fail("BLOCKED_BY_MAX_ACTIVE");
				continue;
			}
			if (tokensNow + (rec.tokens ?? 0) > legacyBudget.tokens) {
				fail("BLOCKED_BY_TOKEN_BUDGET");
				continue;
			}
		}
		state.activeSet.add(rec.name);
		state.suspended.delete(rec.name);
		state.deactivated?.delete(rec.name);
		state.manualActivated?.add(rec.name);
		state.feedbackActivated?.delete(rec.name);
		state.feedbackQueue = state.feedbackQueue.filter((n) => n !== rec.name);
		tokensNow += rec.tokens ?? 0;
		activated.push(rec.name);
		results.push({
			name: rec.name,
			ok: true,
			code: "ACTIVATED"
		});
	}
	if (results.length > 0) {
		if (activated.length > 0) host.reapplyAfterManual(entry);
		const resultKind = activated.length === results.length ? "ok" : activated.length > 0 ? "partial" : "refused";
		host.onDiscovery("activate", entry, {
			resultKind,
			requested: results.length,
			changed: activated.length,
			tools: activated,
			viewIndex: view?.index ?? void 0
		});
	}
	return {
		ok: true,
		action,
		policy: cfg.unmanagedPolicy,
		results,
		activeCount: state.activeSet.size,
		note: activated.length > 0 ? "Activated tools become visible on the next model step." : "No tools were activated; see per-tool codes."
	};
}
// src/shared/logger.ts
/**
* v1.27：统一结构化日志（零依赖）。
* - 级别：debug / info / warn / error；warn/error 始终可输出，info/debug 由宿主日志开关控制（默认仅环形缓冲可见）。
* - 输出字段经 redactText 脱敏并限制长度；事件名经 safeToken 限定字符集。
* - 同级别同事件滑动窗口限流（默认 60s 内最多 20 条），被抑制条数在下一次输出时附带。
* - 自带 200 条环形缓冲，供 GET /api/tool-gateway/diagnostics 查询（无宿主 logger 时也可诊断）。
*/
const LEVELS = [
	"debug",
	"info",
	"warn",
	"error"
];
const FIELD_VALUE_MAX = 120;
const MAX_FIELDS = 12;
function sanitizeFields(fields) {
	if (!fields) return void 0;
	const out = {};
	let n = 0;
	for (const [rawKey, rawValue] of Object.entries(fields)) {
		if (n >= MAX_FIELDS) break;
		if (rawValue === void 0 || rawValue === null) continue;
		const key = safeToken(rawKey, 32);
		if (key.length === 0) continue;
		if (typeof rawValue === "number") {
			if (Number.isFinite(rawValue)) out[key] = Math.round(rawValue * 100) / 100;
		} else if (typeof rawValue === "boolean") out[key] = rawValue;
		else out[key] = redactText(rawValue, FIELD_VALUE_MAX);
		n += 1;
	}
	return Object.keys(out).length > 0 ? out : void 0;
}
function formatLine(entry) {
	const base = `[dsh-plugin-anicgate] ${entry.level} ${entry.event}`;
	const parts = [];
	if (entry.fields) for (const [k, v] of Object.entries(entry.fields)) parts.push(`${k}=${typeof v === "string" ? JSON.stringify(v) : String(v)}`);
	if (entry.suppressed && entry.suppressed > 0) parts.push(`suppressed=${entry.suppressed}`);
	return parts.length > 0 ? `${base} ${parts.join(" ")}` : base;
}
var GatewayLogger = class {
	sink;
	now;
	infoEnabled;
	ringMax;
	throttleWindowMs;
	throttleMax;
	ring = [];
	buckets = /* @__PURE__ */ new Map();
	emitted = 0;
	suppressed = 0;
	dropped = 0;
	byLevel = {
		debug: 0,
		info: 0,
		warn: 0,
		error: 0
	};
	constructor(opts = {}) {
		this.sink = opts.sink;
		this.now = opts.now ?? (() => Date.now());
		this.infoEnabled = opts.infoEnabled;
		this.ringMax = Math.max(10, Math.min(2e3, Math.floor(opts.ringSize ?? 200)));
		this.throttleWindowMs = Math.max(1e3, opts.throttleWindowMs ?? 6e4);
		this.throttleMax = Math.max(1, Math.floor(opts.throttleMax ?? 20));
	}
	get sinked() {
		return Boolean(this.sink);
	}
	log(level, event, fields, opts) {
		const now = this.now();
		const eventName = safeToken(event, 64) || "event";
		const key = opts?.throttleKey ? `${level}:${safeToken(opts.throttleKey, 64)}` : `${level}:${eventName}`;
		let bucket = this.buckets.get(key);
		if (!bucket || now - bucket.start >= this.throttleWindowMs) {
			bucket = {
				start: now,
				count: 0,
				suppressed: bucket?.suppressed ?? 0
			};
			this.buckets.set(key, bucket);
		}
		if (bucket.count >= this.throttleMax) {
			bucket.suppressed += 1;
			this.suppressed += 1;
			return;
		}
		bucket.count += 1;
		const entry = {
			at: now,
			level,
			event: eventName
		};
		const clean = sanitizeFields(fields);
		if (clean) entry.fields = clean;
		if (bucket.suppressed > 0) {
			entry.suppressed = bucket.suppressed;
			bucket.suppressed = 0;
		}
		this.ring.push(entry);
		if (this.ring.length > this.ringMax) {
			this.ring.shift();
			this.dropped += 1;
		}
		this.emitted += 1;
		this.byLevel[level] += 1;
		if (this.sink && (level === "warn" || level === "error" || (this.infoEnabled?.() ?? false))) try {
			const line = formatLine(entry);
			(level === "error" ? this.sink.error ?? this.sink.warn ?? this.sink.info : level === "warn" ? this.sink.warn ?? this.sink.info : level === "info" ? this.sink.info : this.sink.debug)?.call(this.sink, line);
		} catch {}
	}
	debug(event, fields, opts) {
		this.log("debug", event, fields, opts);
	}
	info(event, fields, opts) {
		this.log("info", event, fields, opts);
	}
	warn(event, fields, opts) {
		this.log("warn", event, fields, opts);
	}
	error(event, fields, opts) {
		this.log("error", event, fields, opts);
	}
	recent(limit = 100) {
		const n = Math.max(1, Math.min(this.ringMax, Math.floor(limit)));
		return this.ring.slice(-n).map((e) => ({
			...e,
			...e.fields ? { fields: { ...e.fields } } : {}
		}));
	}
	stats() {
		return {
			emitted: this.emitted,
			suppressed: this.suppressed,
			dropped: this.dropped,
			byLevel: { ...this.byLevel }
		};
	}
	levelSummary() {
		const out = {
			debug: 0,
			info: 0,
			warn: 0,
			error: 0
		};
		for (const level of LEVELS) out[level] = this.byLevel[level];
		return out;
	}
};
// src/pool/tool-def.ts
const PLUGIN_ID_RE$1 = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const TAG_RE$1 = /^[a-z][a-z0-9-]{0,31}$/;
const KEYWORD_RE = /^[\p{L}\p{N}_-]+$/u;
const REASON_CODES = [
	"PLUGIN_DISABLED",
	"SETUP_REQUIRED",
	"ENV_MISSING",
	"PERMISSION_DENIED",
	"SERVICE_DOWN",
	"WORKSPACE_SCOPE",
	"FILE_CONTEXT",
	"RATE_LIMITED",
	"UNKNOWN"
];
const MANIFEST_KEYS = [
	"schemaVersion",
	"plugin",
	"tool",
	"tags",
	"keywords",
	"hints"
];
const HINT_KEYS = [
	"baseCandidate",
	"autoUnlock",
	"unlockPolicy"
];
const AVAIL_KEYS = [
	"toolName",
	"available",
	"reasonCode",
	"reasonText",
	"revision",
	"checkedAt"
];
function isRecord$2(v) {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
function hasForbiddenKey(v) {
	if (!isRecord$2(v)) return false;
	return Object.keys(v).some((k) => k === "__proto__" || k === "constructor" || k === "prototype");
}
function normalizeKeyword(raw) {
	const s = raw.normalize("NFKC").trim().toLowerCase();
	if (s.length < 2 || s.length > 24 || !KEYWORD_RE.test(s)) return null;
	return s;
}
/** 独立校验函数：白名单复制、4 KB 上限、keywords 规则（04 §2）。 */
function validateManifest(input) {
	const warnings = [];
	if (!isRecord$2(input)) return {
		ok: false,
		code: "GW-E-101",
		reason: "not-object",
		warnings
	};
	let serializedLength = 0;
	try {
		serializedLength = canonicalize(input).length;
	} catch {
		return {
			ok: false,
			code: "GW-E-102",
			reason: "unserializable",
			warnings
		};
	}
	if (hasForbiddenKey(input) || serializedLength > 4096) return {
		ok: false,
		code: "GW-E-102",
		reason: "too-large",
		warnings
	};
	for (const key of Object.keys(input)) if (!MANIFEST_KEYS.includes(key)) return {
		ok: false,
		code: "GW-E-101",
		reason: `unknown:${key}`,
		warnings
	};
	if (input.schemaVersion !== 1) return {
		ok: false,
		code: "GW-E-103",
		reason: "schemaVersion",
		warnings
	};
	const plugin = input.plugin;
	if (!isRecord$2(plugin) || typeof plugin.id !== "string" || !PLUGIN_ID_RE$1.test(plugin.id) || typeof plugin.version !== "string" || !plugin.version || plugin.version.length > 32 || /[\u0000-\u001f\u007f]/.test(plugin.version)) return {
		ok: false,
		code: "GW-E-101",
		reason: "plugin",
		warnings
	};
	if (Object.keys(plugin).some((k) => k !== "id" && k !== "version")) return {
		ok: false,
		code: "GW-E-101",
		reason: "plugin.fields",
		warnings
	};
	const tool = input.tool;
	if (!isRecord$2(tool) || typeof tool.name !== "string" || !TOOL_NAME_RE.test(tool.name) || Object.keys(tool).some((k) => k !== "name")) return {
		ok: false,
		code: "GW-E-101",
		reason: "tool.name",
		warnings
	};
	if (!Array.isArray(input.tags)) return {
		ok: false,
		code: "GW-E-101",
		reason: "tags",
		warnings
	};
	const validTags = input.tags.filter((t) => typeof t === "string" && TAG_RE$1.test(t));
	if (validTags.length < input.tags.length) warnings.push("TAGS_DROPPED");
	const tags = dedupe(validTags).slice(0, 5);
	if (tags.length === 0) return {
		ok: false,
		code: "GW-E-101",
		reason: "tags.empty",
		warnings
	};
	if (tags.length < validTags.length) warnings.push("TAGS_TRUNCATED");
	let keywords;
	if (input.keywords !== void 0) {
		if (!Array.isArray(input.keywords)) return {
			ok: false,
			code: "GW-E-101",
			reason: "keywords",
			warnings
		};
		const out = [];
		for (const raw of input.keywords) {
			if (typeof raw !== "string") {
				warnings.push("KEYWORD_DROPPED");
				continue;
			}
			const norm = normalizeKeyword(raw);
			if (!norm) {
				warnings.push("KEYWORD_DROPPED");
				continue;
			}
			out.push(norm);
		}
		const deduped = dedupe(out).slice(0, 8);
		if (deduped.length > 0) keywords = deduped;
	}
	const manifest = {
		schemaVersion: 1,
		plugin: {
			id: plugin.id,
			version: plugin.version
		},
		tool: { name: tool.name },
		tags
	};
	if (keywords) manifest.keywords = keywords;
	if (input.hints !== void 0) {
		if (!isRecord$2(input.hints)) return {
			ok: false,
			code: "GW-E-101",
			reason: "hints",
			warnings
		};
		for (const key of Object.keys(input.hints)) if (!HINT_KEYS.includes(key)) return {
			ok: false,
			code: "GW-E-101",
			reason: `hints.${key}`,
			warnings
		};
		const h = input.hints;
		const hints = {};
		if (h.baseCandidate !== void 0) {
			if (typeof h.baseCandidate !== "boolean") return {
				ok: false,
				code: "GW-E-101",
				reason: "hints.baseCandidate",
				warnings
			};
			hints.baseCandidate = h.baseCandidate;
		}
		if (h.autoUnlock !== void 0) {
			if (typeof h.autoUnlock !== "boolean") return {
				ok: false,
				code: "GW-E-101",
				reason: "hints.autoUnlock",
				warnings
			};
			hints.autoUnlock = h.autoUnlock;
		}
		if (h.unlockPolicy !== void 0) {
			if (h.unlockPolicy !== "auto" && h.unlockPolicy !== "manual") return {
				ok: false,
				code: "GW-E-101",
				reason: "hints.unlockPolicy",
				warnings
			};
			hints.unlockPolicy = h.unlockPolicy;
		}
		if (hints.baseCandidate && hints.unlockPolicy === "manual") {
			hints.baseCandidate = false;
			warnings.push("MANIFEST_HINT_CONFLICT");
		}
		if (Object.keys(hints).length > 0) manifest.hints = hints;
	}
	return {
		ok: true,
		manifest,
		warnings
	};
}
function validateAvailability(input) {
	if (!isRecord$2(input)) return {
		ok: false,
		code: "GW-E-101"
	};
	for (const key of Object.keys(input)) if (!AVAIL_KEYS.includes(key)) return {
		ok: false,
		code: "GW-E-101"
	};
	const { toolName, available, revision, checkedAt } = input;
	if (typeof toolName !== "string" || !TOOL_NAME_RE.test(toolName)) return {
		ok: false,
		code: "GW-E-101"
	};
	if (typeof available !== "boolean") return {
		ok: false,
		code: "GW-E-101"
	};
	if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) return {
		ok: false,
		code: "GW-E-101"
	};
	if (typeof checkedAt !== "string" || checkedAt.length > 40) return {
		ok: false,
		code: "GW-E-101"
	};
	let reasonCode;
	if (input.reasonCode !== void 0) reasonCode = REASON_CODES.includes(input.reasonCode) ? input.reasonCode : "UNKNOWN";
	let reasonText;
	if (typeof input.reasonText === "string") reasonText = input.reasonText.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120);
	const report = {
		toolName,
		available,
		revision,
		checkedAt
	};
	if (reasonCode) report.reasonCode = reasonCode;
	if (reasonText) report.reasonText = reasonText;
	return {
		ok: true,
		report
	};
}
/** 关键词并集：nameTokens → (manifest.keywords 或未纳管推断词) → config.toolKeywords（上限 32）。 */
function buildKeywords(name, manifest, cfg, derived) {
	const nameTokens = toolNameTokens$1(name).filter((t) => t.length >= 2);
	const fromManifest = manifest?.keywords ?? [];
	const fromDerived = manifest ? [] : derived ?? [];
	const fromConfig = cfg.toolKeywords[name] ?? [];
	return dedupe([
		...nameTokens,
		...fromManifest,
		...fromDerived,
		...fromConfig
	]).slice(0, 32);
}
// src/shared/lru.ts
var TtlLruCache = class {
	capacity;
	ttlMs;
	now;
	map = /* @__PURE__ */ new Map();
	hits = 0;
	misses = 0;
	expired = 0;
	evictions = 0;
	constructor(capacity, ttlMs, now = () => Date.now()) {
		this.capacity = capacity;
		this.ttlMs = ttlMs;
		this.now = now;
		this.capacity = Math.max(0, Math.floor(capacity));
	}
	resize(capacity) {
		this.capacity = Math.max(0, Math.floor(capacity));
		this.trim();
	}
	get(key) {
		const hit = this.map.get(key);
		if (!hit) {
			this.misses += 1;
			return;
		}
		if (hit.expiresAt <= this.now()) {
			this.map.delete(key);
			this.expired += 1;
			this.misses += 1;
			return;
		}
		this.map.delete(key);
		this.map.set(key, hit);
		this.hits += 1;
		return hit.value;
	}
	peek(key) {
		const hit = this.map.get(key);
		if (!hit) return void 0;
		if (hit.expiresAt <= this.now()) return void 0;
		return hit.value;
	}
	set(key, value, ttlMs = this.ttlMs) {
		if (this.map.has(key)) this.map.delete(key);
		this.map.set(key, {
			value,
			expiresAt: this.now() + Math.max(0, ttlMs)
		});
		this.trim();
	}
	delete(key) {
		return this.map.delete(key);
	}
	clear() {
		this.map.clear();
	}
	size() {
		this.purgeExpired();
		return this.map.size;
	}
	entries() {
		this.purgeExpired();
		const out = [];
		for (const [k, e] of this.map) out.push([k, e.value]);
		return out;
	}
	stats(maxScan = Number.POSITIVE_INFINITY) {
		this.purgeExpired(maxScan);
		return {
			hits: this.hits,
			misses: this.misses,
			expired: this.expired,
			evictions: this.evictions,
			size: this.map.size,
			capacity: this.capacity
		};
	}
	purgeExpired(maxScan = Number.POSITIVE_INFINITY) {
		const now = this.now();
		let scanned = 0;
		for (const [k, e] of this.map) {
			if (scanned >= maxScan) break;
			scanned += 1;
			if (e.expiresAt <= now) {
				this.map.delete(k);
				this.expired += 1;
			}
		}
	}
	trim() {
		if (this.capacity <= 0) return;
		while (this.map.size > this.capacity) {
			const first = this.map.keys().next().value;
			if (first === void 0) break;
			this.map.delete(first);
			this.evictions += 1;
		}
	}
};
function sanitizeHostTags(tags) {
	if (!Array.isArray(tags)) return [];
	return dedupe(tags.filter((t) => typeof t === "string" && TAG_RE$1.test(t))).slice(0, 8);
}
function sameStrings(a, b) {
	return a.length === b.length && a.every((x, i) => x === b[i]);
}
/**
* 工具池：宿主定义 + 插件声明 + 可用性上报 → 不可变快照。
* 不调用任何宿主修改 API；重建失败保留旧快照（由调用方捕获）。
*/
var PoolRegistryBase = class {
	opts;
	cfg;
	records = /* @__PURE__ */ new Map();
	pending = /* @__PURE__ */ new Map();
	pendingAvailability = /* @__PURE__ */ new Map();
	hostTags = /* @__PURE__ */ new Map();
	pluginVersions = /* @__PURE__ */ new Map();
	highWater = /* @__PURE__ */ new Map();
	overflow = 0;
	overflowNames = [];
	capacity = null;
	capacityExpanded = false;
	/** v1.20：网关自身注册的内部工具名（始终常驻，不占 maxBaseTools 配额）。 */
	internalNames = /* @__PURE__ */ new Set();
	/** v1.24：宿主官方插件 id 集合（来自动态插件目录；驱动官方核心自动注入）。 */
	officialPlugins = /* @__PURE__ */ new Set();
	/** v1.25：未纳管工具动态元数据缓存（O(1) TTL-LRU，取代无界 Map；可持久化）。 */
	derivedCache;
	/** v1.25：工具定义摘要 → token 估算缓存（defDigest 稳定键，跨重建/重启复用）。 */
	tokenCache;
	synonymsKey = "";
	version = 0;
	snapshot;
	lastDefs = [];
	/** v1.26：批量上报/撤销期间合并 refresh，避免 N 次 O(N log N) 快照重建（N² 退化）。 */
	batchDepth = 0;
	batchRefresh = false;
	constructor(cfg, opts) {
		this.cfg = cfg;
		this.opts = opts;
		this.synonymsKey = JSON.stringify(cfg.synonyms);
		const cacheCap = Math.max(512, cfg.maxPoolTools * 2);
		this.derivedCache = new TtlLruCache(cacheCap, 6048e5, opts.now);
		this.tokenCache = new TtlLruCache(Math.max(1024, cacheCap * 2), 2592e6, opts.now);
		this.snapshot = this.buildSnapshot(0);
	}
	/** v1.25：从持久化状态恢复池元数据/token 缓存（同义词表不一致时丢弃派生缓存）。 */
	loadCache(snapshot) {
		if (!snapshot || typeof snapshot !== "object") return;
		const derivedLen = Array.isArray(snapshot.derived) ? snapshot.derived.length : 0;
		const tokenLen = Array.isArray(snapshot.tokens) ? snapshot.tokens.length : 0;
		const derivedCap = Math.max(512, derivedLen * 2, this.records.size * 2);
		this.derivedCache.resize(derivedCap);
		this.tokenCache.resize(Math.max(1024, tokenLen * 2, derivedCap * 2));
		if (snapshot.synonymsKey === this.synonymsKey && Array.isArray(snapshot.derived)) for (const e of snapshot.derived.slice(0, derivedCap)) {
			if (typeof e?.name !== "string" || !TOOL_NAME_RE.test(e.name)) continue;
			if (typeof e.key !== "string" || e.key.length > 8192) continue;
			if (!Array.isArray(e.tags) || !Array.isArray(e.keywords)) continue;
			const tags = e.tags.filter((t) => typeof t === "string" && TAG_RE$1.test(t)).slice(0, 16);
			const keywords = e.keywords.filter((k) => typeof k === "string" && k.length <= 48).slice(0, 64);
			this.derivedCache.set(e.name, {
				key: e.key,
				tags,
				keywords
			});
		}
		if (Array.isArray(snapshot.tokens)) for (const pair of snapshot.tokens.slice(0, Math.max(1024, tokenLen * 2, derivedCap * 2))) {
			if (!Array.isArray(pair) || pair.length !== 2) continue;
			const [digest, value] = pair;
			if (typeof digest !== "string" || digest.length < 8 || digest.length > 128 || typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
			this.tokenCache.set(digest, Math.floor(value));
		}
		this.refresh();
	}
	/** v1.25：导出可持久化缓存快照（有界，由 LRU 容量控制）。 */
	exportCache() {
		return {
			synonymsKey: this.synonymsKey,
			derived: this.derivedCache.entries().map(([name, e]) => ({
				name,
				key: e.key,
				tags: [...e.tags],
				keywords: [...e.keywords]
			})),
			tokens: this.tokenCache.entries().map(([digest, value]) => [digest, value])
		};
	}
	cacheStats() {
		return this.derivedCache.stats();
	}
	rescheduleCache() {
		const cap = Math.max(512, this.records.size * 2);
		this.derivedCache.resize(cap);
		this.tokenCache.resize(Math.max(1024, cap * 2));
	}
	markCacheDirty() {
		try {
			this.opts.onCacheDirty?.();
		} catch {}
	}
	/** v1.26：批量变更期间只标记，批次结束时统一重建一次快照。 */
	requestRefresh() {
		if (this.batchDepth > 0) {
			this.batchRefresh = true;
			return;
		}
		this.refresh();
	}
	setConfig(cfg) {
		const poolCapChanged = cfg.maxPoolTools !== this.cfg.maxPoolTools;
		const synonymsChanged = JSON.stringify(cfg.synonyms) !== this.synonymsKey;
		this.cfg = cfg;
		this.synonymsKey = JSON.stringify(cfg.synonyms);
		if (synonymsChanged) {
			this.derivedCache.clear();
			this.markCacheDirty();
		}
		this.rescheduleCache();
		if (poolCapChanged && this.lastDefs.length > 0) {
			this.rebuild(this.lastDefs);
			return;
		}
		for (const rec of this.records.values()) this.rebindKeywords(rec);
		this.refresh();
	}
	/** v1.20：同步网关内部工具名集合（状态/发现工具注册或注销后调用）。 */
	setInternalTools(names) {
		const next = new Set(names.filter((n) => typeof n === "string" && TOOL_NAME_RE.test(n)));
		if (next.size === this.internalNames.size && [...next].every((n) => this.internalNames.has(n))) return;
		this.internalNames = next;
		this.refresh();
	}
	/** v1.24：更新宿主官方插件 id 集合；变化时按最近定义重建，使官方标记立即反映到池快照。 */
	setOfficialPlugins(pluginIds) {
		const next = /* @__PURE__ */ new Set();
		for (const id of pluginIds) if (typeof id === "string" && id.trim().length > 0) next.add(id.trim());
		if (next.size === this.officialPlugins.size && [...next].every((id) => this.officialPlugins.has(id))) return;
		this.officialPlugins = next;
		if (this.lastDefs.length > 0) {
			this.rebuild(this.lastDefs);
			return;
		}
		for (const rec of this.records.values()) {
			const official = rec.pluginId ? next.has(rec.pluginId) : false;
			if (rec.official !== official) this.replaceRecord(rec, { official });
		}
		this.refresh();
	}
	isOfficialTool(def, pluginId) {
		if (def.official === true) return true;
		return pluginId !== null && this.officialPlugins.has(pluginId);
	}
	/** 未纳管工具动态元数据（带 TTL-LRU 缓存；仅依赖名称/描述/宿主标签/同义词表）。 */
	derivedFor(name, description, hostTags) {
		const desc = description.slice(0, 4e3);
		const key = `${this.synonymsKey}\u0000${hostTags.join(",")}\u0000${desc}`;
		const hit = this.derivedCache.get(name);
		if (hit && hit.key === key) return hit;
		if (hit) this.derivedCache.delete(name);
		const value = {
			key,
			tags: deriveUnmanagedTags(name, desc, hostTags, this.cfg),
			keywords: deriveDescriptionKeywords(name, desc)
		};
		this.derivedCache.set(name, value);
		this.markCacheDirty();
		return value;
	}
	current() {
		return this.snapshot;
	}
};
// src/pool/pool-rebuild.ts
var PoolRebuildLayer = class extends PoolRegistryBase {
	/** 由宿主工具定义重建池（同步、纯计算；异常由调用方兜底）。 */
	rebuild(defs) {
		this.lastDefs = [...defs];
		const now = this.opts.now();
		let nextOrder = 0;
		for (const rec of this.records.values()) nextOrder = Math.max(nextOrder, rec.registrationOrder + 1);
		const validOrder = [];
		const validNames = /* @__PURE__ */ new Set();
		for (const def of defs) {
			if (typeof def?.name !== "string" || !TOOL_NAME_RE.test(def.name)) continue;
			if (validNames.has(def.name)) continue;
			validNames.add(def.name);
			validOrder.push(def.name);
		}
		const preCap = Math.max(512, validOrder.length * 2);
		this.derivedCache.resize(preCap);
		this.tokenCache.resize(Math.max(1024, preCap * 2));
		for (const [name, rec] of this.records) if (!validNames.has(name)) {
			rec.registered = false;
			this.records.delete(name);
			this.hostTags.delete(name);
			this.derivedCache.delete(name);
		}
		const existingOrdered = [...this.records.values()].sort((a, b) => a.registrationOrder - b.registrationOrder);
		const existingNames = new Set(existingOrdered.map((r) => r.name));
		const candidateNames = [...existingOrdered.map((r) => r.name), ...validOrder.filter((n) => !existingNames.has(n))];
		const keepNames = new Set(candidateNames);
		const overflowNames = [];
		this.capacity = effectivePoolCapacity(this.cfg.maxPoolTools, validOrder.length);
		this.capacityExpanded = this.cfg.maxPoolTools > 0 && validOrder.length > this.cfg.maxPoolTools;
		const seen = /* @__PURE__ */ new Set();
		for (const def of defs) {
			if (typeof def?.name !== "string" || !TOOL_NAME_RE.test(def.name)) continue;
			if (!keepNames.has(def.name) || seen.has(def.name)) continue;
			seen.add(def.name);
			const existing = this.records.get(def.name);
			const hostTags = sanitizeHostTags(def.tags);
			this.hostTags.set(def.name, hostTags);
			const guidance = typeof def.guidance === "string" && def.guidance.length > 0 ? def.guidance : null;
			const deferLoading = def.deferLoading === true;
			if (existing) {
				existing.registered = true;
				existing.lastSeenAt = now;
				if (existing.manifestStatus !== "managed") {
					const inferred = typeof def.pluginId === "string" && def.pluginId.length > 0 ? def.pluginId : null;
					if (existing.pluginId !== inferred) this.replaceRecord(existing, { pluginId: inferred });
				}
				const desc = typeof def.description === "string" ? def.description : "";
				const params = def.parameters ?? {};
				const derived = this.derivedFor(def.name, desc, hostTags);
				const keywords = buildKeywords(def.name, existing.manifest, this.cfg, existing.manifestStatus === "managed" ? [] : derived.keywords);
				const digest = defDigest({
					name: def.name,
					description: desc,
					parameters: params,
					keywords,
					guidance,
					deferLoading
				});
				if (digest !== existing.defDigest) {
					existing.tokens = null;
					this.replaceRecord(existing, {
						description: desc,
						parameters: params,
						keywords,
						guidance,
						deferLoading,
						defDigest: digest
					});
				}
				const official = this.isOfficialTool(def, existing.pluginId);
				if (existing.official !== official) this.replaceRecord(existing, { official });
				if (existing.manifestStatus === "managed") {
					if (existing.manifest && !sameStrings(existing.tags, existing.manifest.tags)) this.replaceRecord(existing, { tags: [...existing.manifest.tags] });
				} else if (!sameStrings(existing.tags, derived.tags)) this.replaceRecord(existing, { tags: [...derived.tags] });
			} else {
				let manifest = null;
				let status = "unmanaged";
				const pend = this.pending.get(def.name);
				if (pend && now - pend.ts <= 6e4) {
					manifest = pend.manifest;
					status = "managed";
					this.pending.delete(def.name);
				} else if (pend) {
					this.expirePending(def.name);
					this.pendingAvailability.delete(def.name);
				}
				const desc = typeof def.description === "string" ? def.description : "";
				const params = def.parameters ?? {};
				const derived = this.derivedFor(def.name, desc, hostTags);
				const keywords = buildKeywords(def.name, manifest, this.cfg, status === "managed" ? [] : derived.keywords);
				const recPluginId = manifest?.plugin.id ?? (typeof def.pluginId === "string" ? def.pluginId : null);
				const rec = {
					name: def.name,
					source: "tool",
					description: desc,
					parameters: params,
					guidance,
					deferLoading,
					pluginId: recPluginId,
					official: this.isOfficialTool(def, recPluginId),
					registered: true,
					manifest,
					manifestStatus: status,
					availability: null,
					registrationOrder: nextOrder++,
					keywords,
					defDigest: defDigest({
						name: def.name,
						description: desc,
						parameters: params,
						keywords,
						guidance,
						deferLoading
					}),
					tags: manifest ? [...manifest.tags] : [...derived.tags],
					tokens: null,
					firstSeenAt: now,
					lastSeenAt: now
				};
				const buffered = this.pendingAvailability.get(def.name);
				if (buffered) {
					const expired = !manifest || !buffered.attributed && now - buffered.at > 500;
					this.pendingAvailability.delete(def.name);
					if (!expired) rec.availability = {
						available: buffered.report.available,
						revision: buffered.report.revision,
						...buffered.report.reasonCode ? { reasonCode: buffered.report.reasonCode } : {}
					};
				}
				this.records.set(def.name, rec);
			}
		}
		this.rescheduleCache();
		this.overflow = overflowNames.length;
		this.overflowNames = overflowNames.sort(cmpStr);
		const snapNow = this.opts.now();
		for (const [name, pendingAvail] of this.pendingAvailability) if (!pendingAvail.attributed && snapNow - pendingAvail.at > 500 && !seen.has(name)) this.pendingAvailability.delete(name);
		for (const key of this.highWater.keys()) {
			if (!key.startsWith("tool:")) continue;
			const name = key.slice(5);
			if (!this.records.has(name) && !this.pending.has(name) && !this.pendingAvailability.has(name)) this.highWater.delete(key);
		}
		return this.refresh();
	}
};
// src/pool/pool-declare.ts
/** v1.36：工具池注册表层（从 pool/pool.ts 拆分）：声明/可用性上报/挂起清理。 */
var PoolDeclareLayer = class extends PoolRebuildLayer {
	/** 声明（可早于注册）；返回幂等撤销函数。 */
	declare(manifestInput) {
		const res = validateManifest(manifestInput);
		if (!res.ok || !res.manifest) {
			this.opts.onAudit?.({
				kind: "manifest_rejected",
				actor: "system",
				reasonCode: res.code ?? "GW-E-101",
				detail: { reason: res.reason ?? "invalid" }
			});
			return () => {};
		}
		const manifest = res.manifest;
		const name = manifest.tool.name;
		const pluginId = manifest.plugin.id;
		const now = this.opts.now();
		const prevVersion = this.pluginVersions.get(pluginId);
		if (prevVersion !== void 0 && prevVersion !== manifest.plugin.version) {
			this.highWater.delete(pluginId);
			for (const [key, pending] of this.pendingAvailability) if (pending.pluginId === pluginId) this.pendingAvailability.delete(key);
			for (const r of this.records.values()) if (r.manifest?.plugin.id === pluginId && r.availability !== null) this.replaceRecord(r, { availability: null });
		}
		this.pluginVersions.set(pluginId, manifest.plugin.version);
		const rec = this.records.get(name);
		let disposed = false;
		if (rec && rec.registered) {
			const oldPlugin = rec.manifest?.plugin.id;
			const ownerChanged = oldPlugin !== pluginId;
			this.replaceRecord(rec, {
				manifest,
				manifestStatus: "managed",
				pluginId,
				tags: [...manifest.tags],
				keywords: buildKeywords(name, manifest, this.cfg),
				...ownerChanged ? { availability: null } : {}
			});
			rec.defDigest = defDigest({
				name,
				description: rec.description,
				parameters: rec.parameters,
				keywords: rec.keywords,
				guidance: rec.guidance,
				deferLoading: rec.deferLoading
			});
			rec.tokens = null;
			if (oldPlugin && oldPlugin !== pluginId) this.clearPluginIfUnused(oldPlugin);
			this.refresh();
		} else {
			this.pending.set(name, {
				manifest,
				ts: now
			});
			this.refresh();
		}
		return () => {
			if (disposed) return;
			disposed = true;
			const pend = this.pending.get(name);
			if (pend && pend.manifest === manifest) {
				this.pending.delete(name);
				this.clearPluginIfUnused(pluginId);
				this.refresh();
				return;
			}
			const cur = this.records.get(name);
			if (!cur || cur.manifest !== manifest) return;
			const hostTags = this.hostTags.get(name) ?? [];
			const derived = this.derivedFor(name, cur.description, hostTags);
			this.replaceRecord(cur, {
				manifest: null,
				manifestStatus: "unmanaged",
				pluginId: null,
				tags: [...derived.tags],
				availability: null,
				keywords: buildKeywords(name, null, this.cfg, derived.keywords)
			});
			cur.defDigest = defDigest({
				name,
				description: cur.description,
				parameters: cur.parameters,
				keywords: cur.keywords,
				guidance: cur.guidance,
				deferLoading: cur.deferLoading
			});
			cur.tokens = null;
			this.clearPluginIfUnused(pluginId);
			this.refresh();
		};
	}
	/** 某 plugin.id 已无任何声明时清理高水位/版本与未消费的挂起可用性（下次声明视为新一代）。 */
	clearPluginIfUnused(pluginId) {
		let used = false;
		for (const r of this.records.values()) if (r.manifest?.plugin.id === pluginId) {
			used = true;
			break;
		}
		if (!used) {
			for (const p of this.pending.values()) if (p.manifest.plugin.id === pluginId) {
				used = true;
				break;
			}
		}
		if (used) return;
		this.highWater.delete(pluginId);
		this.pluginVersions.delete(pluginId);
		for (const [tool, pendingAvail] of this.pendingAvailability) if (pendingAvail.pluginId === pluginId) this.pendingAvailability.delete(tool);
	}
	/** 上报单工具可用性（按 plugin.id 维度高水位判定 revision）。 */
	reportAvailability(input) {
		const res = validateAvailability(input);
		if (!res.ok || !res.report) {
			this.opts.onAudit?.({
				kind: "manifest_rejected",
				actor: "system",
				reasonCode: "GW-E-101",
				detail: { target: "availability" }
			});
			return () => {};
		}
		const report = res.report;
		const name = report.toolName;
		const now = this.opts.now();
		const rec = this.records.get(name);
		const pend = this.pending.get(name);
		const bucket = rec?.manifest?.plugin.id ?? pend?.manifest.plugin.id ?? `tool:${name}`;
		const ownerPlugin = rec?.manifest?.plugin.id ?? pend?.manifest.plugin.id ?? null;
		const high = this.highWater.get(bucket) ?? 0;
		if (report.revision <= high) {
			this.opts.onAudit?.({
				kind: "availability_stale",
				actor: "system",
				tool: name,
				reasonCode: "GW-E-105",
				detail: { revision: report.revision }
			});
			return () => {};
		}
		this.highWater.set(bucket, report.revision);
		let disposed = false;
		const prev = rec?.availability ?? null;
		const verified = {
			available: report.available,
			revision: report.revision,
			...report.reasonCode ? { reasonCode: report.reasonCode } : {}
		};
		if (rec) {
			rec.availability = verified;
			this.requestRefresh();
		} else if (this.pendingAvailability.size < Math.max(1024, this.records.size * 2)) this.pendingAvailability.set(name, {
			report: verified,
			at: now,
			attributed: ownerPlugin !== null,
			pluginId: ownerPlugin
		});
		return () => {
			if (disposed) return;
			disposed = true;
			const cur = this.records.get(name);
			if (cur && cur.availability?.revision === report.revision) {
				cur.availability = prev;
				this.requestRefresh();
				return;
			}
			const buffered = this.pendingAvailability.get(name);
			if (buffered && buffered.report.revision === report.revision) this.pendingAvailability.delete(name);
		};
	}
	reportAvailabilityBatch(reports) {
		const disposers = [];
		this.batchDepth += 1;
		try {
			for (const r of Array.isArray(reports) ? reports : []) disposers.push(this.reportAvailability(r));
		} finally {
			this.batchDepth -= 1;
			if (this.batchDepth === 0 && this.batchRefresh) {
				this.batchRefresh = false;
				this.refresh();
			}
		}
		return () => {
			this.batchDepth += 1;
			try {
				for (const d of disposers) d();
			} finally {
				this.batchDepth -= 1;
				if (this.batchDepth === 0 && this.batchRefresh) {
					this.batchRefresh = false;
					this.refresh();
				}
			}
		};
	}
	/** 清理超时挂起声明（A2：60 s TTL）。 */
	sweepPending() {
		const now = this.opts.now();
		let removed = 0;
		for (const [name, entry] of this.pending) if (now - entry.ts > 6e4) {
			this.expirePending(name);
			removed += 1;
			const buffered = this.pendingAvailability.get(name);
			if (buffered && buffered.attributed) this.pendingAvailability.delete(name);
		}
		for (const [name, buffered] of this.pendingAvailability) if (!buffered.attributed && now - buffered.at > 500) this.pendingAvailability.delete(name);
		if (removed > 0) this.refresh();
		return removed;
	}
	expirePending(name) {
		if (!this.pending.has(name)) return;
		this.pending.delete(name);
		this.opts.onAudit?.({
			kind: "manifest_rejected",
			actor: "system",
			tool: name,
			reasonCode: "GW-E-104",
			detail: { reason: "pending-timeout" }
		});
	}
	/** 测试/内部：当前是否有挂起声明。 */
	pendingCount() {
		return this.pending.size;
	}
};
// src/pool/pool.ts
/** v1.36：工具池注册表对外入口（从 pool/pool.ts 拆分）：关键词重绑、记录替换与快照构建。 */
var PoolRegistry = class extends PoolDeclareLayer {
	rebindKeywords(rec) {
		const hostTags = this.hostTags.get(rec.name) ?? [];
		const derived = this.derivedFor(rec.name, rec.description, hostTags);
		const tags = rec.manifestStatus === "managed" && rec.manifest ? [...rec.manifest.tags] : [...derived.tags];
		const kw = buildKeywords(rec.name, rec.manifest, this.cfg, rec.manifestStatus === "managed" ? [] : derived.keywords);
		const digest = defDigest({
			name: rec.name,
			description: rec.description,
			parameters: rec.parameters,
			keywords: kw,
			guidance: rec.guidance,
			deferLoading: rec.deferLoading
		});
		const changed = digest !== rec.defDigest;
		this.replaceRecord(rec, {
			keywords: kw,
			defDigest: digest,
			tags
		});
		if (changed) rec.tokens = null;
	}
	replaceRecord(rec, patch) {
		Object.assign(rec, patch);
	}
	refresh() {
		let dirty = false;
		for (const rec of this.records.values()) {
			if (rec.tokens !== null) continue;
			const cached = this.tokenCache.get(rec.defDigest);
			if (cached !== void 0) rec.tokens = cached;
			else {
				rec.tokens = estimateToolTokens(rec);
				this.tokenCache.set(rec.defDigest, rec.tokens);
				dirty = true;
			}
		}
		if (dirty) this.markCacheDirty();
		const next = this.buildSnapshot(this.version + 1);
		if (next.signature !== this.snapshot.signature) {
			this.version += 1;
			this.snapshot = {
				...next,
				version: this.version
			};
		} else if (next.pendingCount !== this.snapshot.pendingCount || next.overflow !== this.snapshot.overflow || !sameStrings(next.overflowNames, this.snapshot.overflowNames) || next.capacity !== this.snapshot.capacity || next.capacityExpanded !== this.snapshot.capacityExpanded || JSON.stringify(next.cache) !== JSON.stringify(this.snapshot.cache)) this.snapshot = {
			...next,
			version: this.version
		};
		return this.snapshot;
	}
	/** 快照中的不可变 ToolRecord 副本：隔离内部可变记录，保证旧 PoolSnapshot 不被后续上报/重建改写。 */
	snapshotRecord(r) {
		const manifest = r.manifest ? Object.freeze({
			...r.manifest,
			tags: Object.freeze([...r.manifest.tags]),
			...r.manifest.hints ? { hints: Object.freeze({ ...r.manifest.hints }) } : {}
		}) : null;
		const copy = {
			...r,
			keywords: Object.freeze([...r.keywords]),
			tags: Object.freeze([...r.tags]),
			availability: r.availability ? Object.freeze({ ...r.availability }) : null,
			manifest
		};
		return Object.freeze(copy);
	}
	buildSnapshot(version) {
		const ordered = [...this.records.values()].sort((a, b) => a.registrationOrder - b.registrationOrder || cmpStr(a.name, b.name)).map((r) => this.snapshotRecord(r));
		const names = ordered.map((r) => r.name);
		const byName = new Map(ordered.map((r) => [r.name, r]));
		const available = ordered.filter((r) => r.availability === null || r.availability.available);
		const availableNames = new Set(available.map((r) => r.name));
		let managed = 0;
		let unmanaged = 0;
		for (const r of ordered) if (r.manifestStatus === "managed") managed += 1;
		else unmanaged += 1;
		const internalNames = [...this.internalNames].sort(cmpStr);
		const signature = sha256Hex(`tg1:pool\0${ordered.map((r) => `${r.name}|${r.defDigest}|${r.manifestStatus}|${r.pluginId ?? ""}|${r.availability ? `${r.availability.available}:${r.availability.reasonCode ?? ""}:${r.availability.revision}` : "-"}|${r.keywords.join(",")}|${r.tags.join(",")}`).join("\n")}${internalNames.length > 0 ? `\ninternal:${internalNames.join(",")}` : ""}`).slice(0, 32);
		const totalTokens = ordered.reduce((sum, r) => sum + (r.tokens ?? 0), 0);
		const deferLoadingCount = ordered.reduce((sum, r) => sum + (r.deferLoading ? 1 : 0), 0);
		return Object.freeze({
			version,
			builtAt: this.opts.now(),
			signature,
			byName,
			names: Object.freeze(names),
			baseOrder: Object.freeze(names),
			all: Object.freeze(ordered),
			available: Object.freeze(available),
			availableNames,
			totalTokens,
			managedCount: managed,
			unmanagedCount: unmanaged,
			pendingCount: this.pending.size,
			overflow: this.overflow,
			overflowNames: Object.freeze([...this.overflowNames]),
			capacity: this.capacity,
			capacityExpanded: this.capacityExpanded,
			cache: this.derivedCache.stats(32),
			internalNames: Object.freeze(internalNames),
			deferLoadingCount
		});
	}
};
// src/gateway/core-helpers.ts
const PROBE_BASE_MS = 6e4;
const PROBE_MAX_MS = 6e5;
const NON_DENIABLE$1 = /* @__PURE__ */ new Set(["run_code"]);
/** v1.42：从宿主事件/执行载荷中提取真实 Agent（exec.agent、agent 或直接载荷）。 */
function agentOfPayload(payload) {
	if (typeof payload !== "object" || payload === null) return null;
	const p = payload;
	const candidate = p.agent ?? p;
	if (typeof candidate !== "object" || candidate === null) return null;
	if (candidate.ctx || candidate.session || candidate.sessionId || candidate.id) return candidate;
	return null;
}
/** v1.26：在限定时间内等待 promise 收敛；超时返回 timeout，不抛错且清理定时器。 */
function settleWithin(promise, ms) {
	if (!(ms > 0)) return Promise.resolve("timeout");
	return new Promise((resolve) => {
		let done = false;
		const timer = setTimeout(() => {
			if (done) return;
			done = true;
			resolve("timeout");
		}, ms);
		if (typeof timer.unref === "function") timer.unref();
		const finish = () => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			resolve("settled");
		};
		promise.then(finish, finish);
	});
}
/** 纯 JSON 深拷贝：配置只读输出用（无 undefined / 无循环）。 */
function cloneJson(value) {
	return JSON.parse(JSON.stringify(value));
}
function agentKeyOf(agent) {
	const id = agent?.sessionId ?? agent?.session?.id ?? agent?.id ?? agent?.session?.header?.cwd;
	return typeof id === "string" && id.length > 0 ? id : "unknown";
}
/** v1.13：从 session/event 的 session 对象提取稳定 id（session.id 为 branded string）。 */
function sessionIdOf(session) {
	if (typeof session === "string" && session.length > 0) return session;
	if (session && typeof session === "object") {
		const id = session.id;
		if (typeof id === "string" && id.length > 0) return id;
	}
	return null;
}
/** 从宿主 pre-step 载荷提取幂等键：优先 stepKey，其次真实宿主的 turn:step。 */
function deriveStepKey(payload) {
	if (!payload) return null;
	if (typeof payload.stepKey === "string" && payload.stepKey.length > 0) return payload.stepKey.slice(0, 64);
	const turn = payload.turn;
	const step = payload.step;
	const ok = (v) => typeof v === "number" && Number.isFinite(v) || typeof v === "string";
	if (ok(turn) && ok(step)) return `${String(turn)}:${String(step)}`.slice(0, 64);
	return null;
}
/** 从 UserMessage 列表提取纯文本（只取文本块；忽略工具参数值）。 */
function extractMessageText(messages) {
	const out = [];
	let truncated = false;
	const push = (s) => {
		if (s.length === 0) return;
		if (out.length >= 4 || out.join("").length > 6e3) {
			truncated = true;
			return;
		}
		out.push(s.slice(0, 4e3));
	};
	const textOf = (m) => {
		if (typeof m === "string") return m;
		if (typeof m !== "object" || m === null) return "";
		const rec = m;
		const content = rec.content ?? rec.text ?? rec.value;
		if (typeof content === "string") return content;
		if (Array.isArray(content)) return content.map((b) => {
			if (typeof b === "string") return b;
			if (typeof b === "object" && b !== null) {
				const br = b;
				if (br.type === "text" && typeof br.text === "string") return br.text;
				if (typeof br.text === "string" && br.type === void 0) return br.text;
			}
			return "";
		}).filter((s) => s.length > 0).join("\n");
		return "";
	};
	if (Array.isArray(messages)) for (const m of messages) {
		if (out.length >= 4) {
			truncated = true;
			break;
		}
		const t = textOf(m).trim();
		if (t) push(t);
	}
	else if (typeof messages === "string") push(messages.trim());
	return {
		texts: out,
		truncated
	};
}
const DEFAULT_CAPS = {
	restrict: false,
	guard: false,
	preExecute: false,
	toolsChange: false,
	preStep: false,
	getAll: false,
	schemas: false,
	rootRead: false,
	deferLoading: false,
	tokenCounter: false,
	webServer: false,
	workingDirectory: false
};
// src/host/adapter.ts
const NON_DENIABLE = /* @__PURE__ */ new Set(["run_code"]);
/** v1.21：计算与 adapter 一致的 deny 列表（去重、排除不可 deny 的保留名），供幂等比较复用。 */
function buildDenyList(visible, allNames) {
	const deny = [];
	const seen = /* @__PURE__ */ new Set();
	for (const name of allNames) {
		if (seen.has(name)) continue;
		seen.add(name);
		if (!visible.has(name) && !NON_DENIABLE.has(name)) deny.push(name);
	}
	return deny;
}
/** 网关隐藏调用拒绝的结构化错误名（ToolErrorInfo.name；code 为 BlockCode）。 */
const HIDDEN_TOOL_ERROR_NAME = "GatewayHiddenToolError";
function hiddenToolDenial(verdict) {
	return {
		reason: verdict.reason ?? "Tool is not visible in the current gateway scope.",
		info: {
			name: HIDDEN_TOOL_ERROR_NAME,
			code: verdict.code ?? "NOT_VISIBLE"
		}
	};
}
function internalHookDenial(scope) {
	return {
		reason: `Gateway ${scope} check failed.`,
		info: {
			name: HIDDEN_TOOL_ERROR_NAME,
			code: "INTERNAL_ERROR"
		}
	};
}
/**
* DSH 宿主适配层（能力探测 + 四层兜底）：
* L1 `restrict({deny})` 可见性裁剪（继承工具；deny 对未提供名安全、不会像 allow 那样抛错）
* L2 `guard` 单调拒绝（guard 不可绕过、无 allow 结果）
* L3 `tools/pre-execute` 兜底拦截 + 反馈
* L4 `observe-only` 仅计数
*/
var HostAdapter = class {
	applyRestriction(scopeTools, visible, allNames) {
		if (!scopeTools || typeof scopeTools.restrict !== "function") return {
			ok: false,
			dispose: null,
			mode: "observe-only",
			reason: "restrict-unavailable"
		};
		const deny = buildDenyList(visible, allNames);
		if (deny.length === 0) return {
			ok: true,
			dispose: null,
			mode: "scope-restrict",
			hiddenCount: 0
		};
		try {
			const disposer = scopeTools.restrict({ deny });
			return {
				ok: true,
				dispose: typeof disposer === "function" ? disposer : null,
				mode: "scope-restrict",
				hiddenCount: deny.length
			};
		} catch (err) {
			return {
				ok: false,
				dispose: null,
				mode: "observe-only",
				reason: err?.message ?? "restrict-failed"
			};
		}
	}
	/**
	* 安装 guard + pre-execute 兜底；返回幂等清理函数。
	* guard 仅做单调拒绝；pre-execute 负责放行计数与结构化拒绝（deny + info）。
	*/
	installHooks(scopeTools, handlers, opts) {
		const disposers = [];
		if (!scopeTools) return disposers;
		const failClosed = opts.failClosedOnError === true;
		const reportError = (scope, err) => {
			try {
				handlers.onError?.(scope, err);
			} catch {}
		};
		if (opts.guardEnabled && typeof scopeTools.guard === "function") try {
			const d = scopeTools.guard((exec) => {
				const name = typeof exec?.name === "string" ? exec.name : "";
				if (!name) return void 0;
				try {
					const verdict = handlers.onHiddenCall(name, exec.agent);
					return verdict.allow ? void 0 : hiddenToolDenial(verdict);
				} catch (err) {
					reportError("guard", err);
					return failClosed ? internalHookDenial("guard") : void 0;
				}
			});
			if (typeof d === "function") disposers.push(d);
		} catch {}
		if (opts.listenPreExecute === false) return disposers;
		const subscribe = opts.hostOn ?? (typeof scopeTools.on === "function" ? (event, listener) => scopeTools.on?.(event, listener) : void 0);
		if (subscribe) try {
			const listener = async (exec, next) => {
				const e = exec;
				const name = typeof e?.name === "string" ? e.name : "";
				if (name) {
					let denied = null;
					try {
						const verdict = handlers.onHiddenCall(name, e.agent);
						if (!verdict.allow) denied = hiddenToolDenial(verdict);
						else handlers.onVisibleCall(name, e.agent);
					} catch (err) {
						reportError("pre-execute", err);
						if (failClosed) denied = internalHookDenial("pre-execute");
					}
					if (denied) return {
						kind: "deny",
						...denied
					};
				}
				return typeof next === "function" ? await next() : { kind: "allow" };
			};
			const d = subscribe("tools/pre-execute", listener);
			if (typeof d === "function") disposers.push(d);
		} catch {}
		return disposers;
	}
};
function hasMethod(obj, key) {
	return typeof obj === "object" && obj !== null && typeof obj[key] === "function";
}
/** 宿主能力探测（非侵入；缺失的宿主服务一律降级为 false）。 */
function detectCapabilities(ctx) {
	const tools = ctx.tools ?? (typeof ctx.get === "function" ? ctx.get("tools", false) : void 0);
	const get = typeof ctx.get === "function" ? ctx.get.bind(ctx) : void 0;
	const webServer = get ? get("webServer", false) : void 0;
	const wd = get ? get("workingDirectory", false) : void 0;
	const roots = get ? get("roots", false) : void 0;
	const presets = get ? get("agentPresets", false) : void 0;
	const workspaceRegistry = get ? get("workspaceRegistry", false) : void 0;
	const canOn = typeof ctx.on === "function";
	return {
		restrict: hasMethod(tools, "restrict"),
		guard: hasMethod(tools, "guard"),
		preExecute: hasMethod(tools, "on") || canOn,
		toolsChange: canOn,
		preStep: canOn,
		getAll: hasMethod(tools, "getAll"),
		schemas: hasMethod(tools, "schemas"),
		rootRead: hasMethod(roots, "get") || hasMethod(roots, "read"),
		deferLoading: false,
		tokenCounter: false,
		webServer: hasMethod(webServer, "register"),
		workingDirectory: typeof wd === "object" && wd !== null,
		agentPresets: hasMethod(presets, "list") && hasMethod(presets, "acquireScope"),
		workspaceRegistry: hasMethod(workspaceRegistry, "list")
	};
}
// src/gateway/feedback-promote.ts
function canPromoteFeedbackNow(input) {
	const { cfg, pool, state, toolName, view, inUniverse } = input;
	if (!cfg.enabled || !cfg.autoUnlock) return false;
	if (state.activeSet.has(toolName)) return false;
	if (state.deactivated?.has(toolName) || state.denied.has(toolName)) return false;
	if (state.suspended.has(toolName)) return false;
	const rec = pool.byName.get(toolName);
	if (!rec || !rec.registered) return false;
	if (rec.availability !== null && !rec.availability.available) return false;
	if (!inUniverse || !isGovernedUnmanaged(rec, cfg)) return false;
	if (isManualOnly(rec, cfg)) return false;
	if (rec.manifestStatus === "managed" && rec.manifest?.hints?.autoUnlock === false) return false;
	if (view && view.mode === "custom") {
		if (view.denied.has(toolName) || !view.allowed.has(toolName)) return false;
	}
	return true;
}
function markFeedbackActivated(state, toolName) {
	state.activeSet.add(toolName);
	state.manualActivated?.delete(toolName);
	if (!state.feedbackActivated) state.feedbackActivated = /* @__PURE__ */ new Set();
	state.feedbackActivated.add(toolName);
}
// src/gateway/policy-views.ts
/** 手工/即时同步操作成功后构造占位决策，避免下一步重复 apply 或多记一次 active_set_changed。 */
function buildResyncedDecision(state, fingerprint) {
	return {
		nextState: {
			activeSet: new Set(state.activeSet),
			denied: new Set(state.denied),
			suspended: new Set(state.suspended)
		},
		changed: true,
		nextFingerprint: fingerprint,
		diff: {
			added: [],
			removed: []
		},
		reasons: [],
		blocked: [],
		candidateCount: 0,
		candidates: [],
		tokenEstimate: 0,
		manualOnly: [],
		warnings: []
	};
}
// src/gateway/visibility-scheduler.ts
/**
* v1.42：宿主 hook 内触发的可见性同步调度器。
* 在 guard/pre-execute 唤醒栈中绝不直接调用宿主 restrict，改为微任务一次合并执行，
* 避免宿主工具执行管线重入/回环；同一会话条目只需保留一次待执行任务。
*/
const pending = /* @__PURE__ */ new WeakSet();
function scheduleVisibilityOnce(key, run, onError) {
	if (pending.has(key)) return;
	pending.add(key);
	queueMicrotask(() => {
		pending.delete(key);
		try {
			run();
		} catch (err) {
			try {
				onError?.(err);
			} catch {}
		}
	});
}
// src/gateway/workspace-fact.ts
function readWorkspaceFactFromHost(agent, onReadError) {
	try {
		const session = agent.session;
		const svc = agent.ctx?.get?.("workingDirectory", false) ?? void 0;
		if (svc && session) {
			let hostId;
			let remoteCwd = null;
			let hostSelected = false;
			try {
				const host = typeof svc.host === "function" ? svc.host(session) : void 0;
				if (typeof host === "string" && host.length > 0) hostId = host;
				else if (host && typeof host === "object") {
					hostSelected = true;
					const h = host;
					if (typeof h.id === "string" && h.id.length > 0) hostId = h.id;
					if (typeof h.cwd === "string" && h.cwd.length > 0) remoteCwd = h.cwd;
				}
			} catch {}
			let raw = remoteCwd;
			if (raw === null && !hostSelected && typeof svc.get === "function") {
				const got = svc.get(session);
				if (typeof got === "string") raw = got;
				else if (got && typeof got === "object") {
					const g = got;
					if (typeof g.path === "string") raw = g.path;
					else if (typeof g.cwd === "string") raw = g.cwd;
					else if (typeof g.uri === "string") raw = g.uri;
					else if (typeof g.href === "string") raw = g.href;
				}
			}
			if (raw) return {
				raw,
				source: "workingDirectory",
				...hostId ? { hostId } : {}
			};
			if (hostSelected) return {
				raw: null,
				source: "none"
			};
		}
	} catch {
		onReadError?.();
	}
	const cwd = agent.session?.header?.cwd;
	if (typeof cwd === "string" && cwd.length > 0) return {
		raw: cwd,
		source: "sessionHeader"
	};
	return {
		raw: null,
		source: "none"
	};
}
// src/policy/keywords.ts
const EXPLICIT_RE = /(?:使用|调用|启用|use|call|invoke|with)\s*([a-z][a-z0-9_.-]{2,63})/gi;
const BACKTICK_RE = /`([A-Za-z][A-Za-z0-9_.-]{1,63})`/g;
const GENERIC_NAME_TOKENS = /* @__PURE__ */ new Set([
	"get",
	"set",
	"list",
	"add",
	"new",
	"run",
	"use",
	"call",
	"all",
	"tool",
	"tools",
	"status",
	"info",
	"view",
	"create",
	"update",
	"delete",
	"remove",
	"open",
	"close",
	"start",
	"stop",
	"show",
	"check",
	"inspect",
	"manage",
	"query",
	"fetch",
	"read",
	"write",
	"edit",
	"search",
	"find",
	"task",
	"data",
	"file",
	"files",
	"user"
]);
/** 提取显式工具名（反引号或“使用/调用/use/call”动词短语；保留大小写不敏感的索引）。 */
function extractExplicitNames(texts) {
	const out = /* @__PURE__ */ new Set();
	for (const raw of texts) {
		const text = normalizeText(raw);
		const original = raw.normalize("NFKC");
		for (const m of original.matchAll(BACKTICK_RE)) if (m[1]) out.add(m[1].toLowerCase());
		for (const m of text.matchAll(EXPLICIT_RE)) if (m[1]) out.add(m[1].toLowerCase());
	}
	return [...out];
}
/**
* 规则+关键词打分（12 A4）：候选评分 `score = min(1, 1 - Π(1 - w_i))`，不依赖词频饱和。
* 仅返回分数 > 0 的候选；`eligible=false` 的候选保留以给出可解释的 blocked 原因。
*/
function scoreCandidates(pool, cfg, texts, opts) {
	const allText = normalizeText(texts.join("\n"));
	const explicit = extractExplicitNames(texts);
	const explicitSet = new Set(explicit);
	const blocked = [];
	const manualOnly = [];
	const candidates = [];
	const tagTerms = /* @__PURE__ */ new Map();
	for (const [tag, words] of Object.entries(cfg.synonyms)) tagTerms.set(tag, [normalizeText(tag), ...words.map(normalizeText)]);
	for (const name of pool.names) {
		const rec = pool.byName.get(name);
		if (!rec.registered) continue;
		if (rec.availability !== null && !rec.availability.available) continue;
		if (opts.presetUniverse && !opts.presetUniverse.has(name)) continue;
		if (opts.active.has(name) || opts.suspended.has(name)) continue;
		const signals = [];
		const nameLower = name.toLowerCase();
		const explicitHit = explicitSet.has(nameLower);
		if (explicitHit) signals.push({
			kind: "explicit",
			weight: 1,
			ref: name
		});
		else if (allText.length > 0 && (termHit(allText, nameLower) || name.includes(".") && termHit(allText, name.split(".").pop().toLowerCase()))) signals.push({
			kind: "userName",
			weight: .9,
			ref: name
		});
		const nameTokens = toolNameTokens$1(name);
		if (allText.length > 0 && !explicitHit && signals.length === 0 && nameTokens.some((t) => t.length >= 3 && !GENERIC_NAME_TOKENS.has(t) && termHit(allText, t))) {
			const token = nameTokens.find((t) => t.length >= 3 && !GENERIC_NAME_TOKENS.has(t) && termHit(allText, t));
			if (token) signals.push({
				kind: "nameToken",
				weight: .75,
				ref: token
			});
		}
		const tagHits = [];
		for (const tag of rec.tags) if ((tagTerms.get(tag) ?? [normalizeText(tag)]).some((t) => termHit(allText, t))) tagHits.push(tag);
		if (tagHits.length > 0) {
			const w = Math.min(.8, .5 + .15 * (tagHits.length - 1));
			signals.push({
				kind: "tag",
				weight: w,
				ref: tagHits[0]
			});
		}
		const nameTokenSet = new Set(nameTokens);
		const kwHits = rec.keywords.filter((k) => !nameTokenSet.has(k) && termHit(allText, k));
		if (kwHits.length > 0) {
			const w = Math.min(.6, .35 + .15 * (kwHits.length - 1));
			signals.push({
				kind: "keyword",
				weight: w,
				ref: kwHits[0]
			});
		}
		if (signals.length === 0) continue;
		let remain = 1;
		for (const s of signals) remain *= 1 - s.weight;
		const score = Math.round(Math.min(1, 1 - remain) * 100) / 100;
		let blockedReason;
		const hints = rec.manifest?.hints;
		if (opts.denied.has(name)) blockedReason = "USER_DENIED";
		else if (opts.workspaceDenied?.has(name)) blockedReason = "WORKSPACE_DENIED";
		else if (opts.allowed !== null && !opts.allowed.has(name)) blockedReason = "WORKSPACE_SCOPE_BLOCKED";
		else if (rec.manifestStatus !== "managed" && !isProgressive(cfg)) blockedReason = "UNMANAGED";
		else if (isManualOnly(rec, cfg)) blockedReason = "MANUAL_ONLY";
		else if (rec.manifestStatus === "managed" && hints?.autoUnlock === false || !cfg.autoUnlock) blockedReason = "AUTO_UNLOCK_DISABLED";
		const eligible = blockedReason === void 0;
		candidates.push({
			name,
			score,
			triggerRank: 0,
			signals,
			eligible,
			...blockedReason ? { blockedReason } : {}
		});
		const strong = explicitHit || signals.some((s) => s.kind === "userName" || s.kind === "nameToken");
		if (!eligible && strong) {
			blocked.push({
				name,
				code: blockedReason
			});
			if (blockedReason === "AUTO_UNLOCK_DISABLED" || blockedReason === "MANUAL_ONLY") manualOnly.push(name);
		} else if (!eligible && (blockedReason === "AUTO_UNLOCK_DISABLED" || blockedReason === "MANUAL_ONLY")) manualOnly.push(name);
		else if (eligible && !cfg.autoUnlock && strong) manualOnly.push(name);
	}
	const eligible = candidates.filter((c) => c.eligible).sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1));
	eligible.forEach((c, i) => {
		c.triggerRank = i + 1;
	});
	const ineligible = candidates.filter((c) => !c.eligible).sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1));
	return {
		candidates: [...eligible, ...ineligible],
		blocked,
		manualOnly: [...new Set(manualOnly)],
		explicit
	};
}
// src/gateway/discover.ts
/** 去除控制字符并压缩空白，限长截断（发现结果描述净化）。 */
function sanitizeDiscoverText(raw, max) {
	let cleaned = "";
	for (let i = 0; i < raw.length; i++) {
		const code = raw.charCodeAt(i);
		cleaned += code <= 31 || code === 127 ? " " : raw[i];
	}
	return cleaned.replace(/\s+/g, " ").trim().slice(0, max);
}
/** 查询词扩展：原始 token + 命中同义词组后的标签与词条（上限 64）。 */
function expandQueryTerms(query, synonyms) {
	const q = normalizeText(query).slice(0, 240);
	const out = /* @__PURE__ */ new Set();
	for (const token of q.split(/\s+/)) if (token.length >= 2 && token.length <= 32) out.add(token);
	for (const [tagRaw, words] of Object.entries(synonyms)) {
		const tag = tagRaw.toLowerCase();
		const terms = [tag, ...words.map((w) => normalizeText(String(w)))];
		if (!terms.some((t) => {
			if (!t) return false;
			if (t.length === 1 && /^[\u3400-\u9fff]$/.test(t)) return q.includes(t);
			return t.length >= 2 && termHit(q, t);
		})) continue;
		out.add(tag);
		for (const t of terms) if (t.length >= 2) out.add(t);
	}
	return [...out].slice(0, 64);
}
/** v1.20/v1.23：工具搜索打分排序（名称/标签/关键词/描述命中；稳定按名称升序兜底）。 */
function searchDiscoverItems(input) {
	const { cfg, pool, visible, query, limit } = input;
	const q = normalizeText(query).slice(0, 240);
	const qTokens = q.split(/\s+/).filter((t) => t.length >= 2 && t.length <= 32);
	const expanded = new Set(expandQueryTerms(query, cfg.synonyms));
	const rows = [];
	for (const rec of pool.all) {
		if (!rec.registered || pool.internalNames.includes(rec.name)) continue;
		if (rec.availability !== null && !rec.availability.available) continue;
		if (!input.isDiscoverable(rec)) continue;
		const nameLower = rec.name.toLowerCase();
		const tokens = toolNameTokens$1(rec.name);
		const desc = normalizeText(rec.description.slice(0, 4e3));
		let score = 0;
		if (q === nameLower || termHit(q, nameLower)) score += 12;
		else {
			const tokenHits = tokens.filter((t) => t.length >= 3 && expanded.has(t));
			score += Math.min(8, tokenHits.length * 4);
		}
		const tagHits = [];
		for (const tag of rec.tags) {
			const tagLower = tag.toLowerCase();
			const terms = [tagLower, ...(cfg.synonyms[tagLower] ?? []).map(normalizeText)];
			if (expanded.has(tagLower) || terms.some((t) => t.length >= 2 && termHit(q, t))) tagHits.push(tagLower);
		}
		score += Math.min(9, tagHits.length * 3);
		const kwHits = rec.keywords.filter((k) => !tokens.includes(k) && (expanded.has(k) || termHit(q, k)));
		score += Math.min(6, kwHits.length * 1.5);
		for (const t of qTokens) if (t.length >= 2 && termHit(desc, t)) score += 1;
		if (score <= 0) continue;
		const manual = isManualOnly(rec, cfg);
		rows.push({
			score,
			item: {
				name: rec.name,
				pluginId: rec.pluginId,
				description: sanitizeDiscoverText(rec.description, 180),
				tags: [...rec.tags],
				active: visible.has(rec.name),
				available: true,
				manual
			}
		});
	}
	rows.sort((a, b) => b.score - a.score || cmpStr(a.item.name, b.item.name));
	return {
		items: rows.slice(0, limit).map((r) => r.item),
		matched: rows.length
	};
}
/** v1.20：按插件/名称稳定排序的全部可发现工具（无关键词）。 */
function listDiscoverItems(input) {
	const { cfg, pool, visible, limit } = input;
	const eligible = pool.all.filter((rec) => rec.registered && !pool.internalNames.includes(rec.name) && (rec.availability === null || rec.availability.available) && input.isDiscoverable(rec)).sort((a, b) => cmpStr(a.pluginId ?? "~", b.pluginId ?? "~") || cmpStr(a.name, b.name));
	return {
		items: eligible.slice(0, limit).map((rec) => ({
			name: rec.name,
			pluginId: rec.pluginId,
			description: sanitizeDiscoverText(rec.description, 120),
			tags: [...rec.tags],
			active: visible.has(rec.name),
			available: true,
			manual: isManualOnly(rec, cfg)
		})),
		total: eligible.length
	};
}
// src/gateway/explain.ts
/** v1.30：构建工具状态解释（面板/调试用），语义与 v1.29 完全一致。 */
function buildToolExplain(input) {
	const { cfg, pool, state, view, decision, toolName: name } = input;
	const rec = pool.byName.get(name);
	const cand = decision?.candidates.find((c) => c.name === name);
	const inPool = rec !== void 0 && rec.registered;
	const managed = rec?.manifestStatus === "managed";
	const inferred = inPool && !managed && isProgressive(cfg);
	const baseCandidate = input.baseIncluded || state.promotedTools.has(name) || cfg.baseTools.includes(name) || rec?.manifest?.hints?.baseCandidate === true;
	let stateLabel;
	if (inPool && state.activeSet.has(name)) stateLabel = "active";
	else if (inPool && state.suspended.has(name)) stateLabel = "suspended";
	else if ((view?.denied.has(name) ?? false) || state.denied.has(name)) stateLabel = "denied";
	else if (inPool) stateLabel = "absent";
	else stateLabel = "unknown";
	const explain = {
		tool: name,
		inPool,
		managed,
		baseCandidate,
		...inferred ? { inferred: true } : {},
		state: stateLabel,
		nextStepHint: ""
	};
	if (cand) {
		explain.unlock = {
			triggerRank: cand.triggerRank,
			score: cand.score,
			signals: cand.signals.map((s) => ({
				kind: s.kind,
				weight: s.weight
			}))
		};
		if (cand.blockedReason) explain.blocked = {
			code: cand.blockedReason,
			hint: `该工具当前不可解锁：${cand.blockedReason}`
		};
	}
	const blocked = decision?.blocked.find((b) => b.name === name);
	if (blocked && !explain.blocked) explain.blocked = {
		code: blocked.code,
		hint: `最近一步被阻断：${blocked.code}`
	};
	if (view && view.mode === "custom") {
		if (view.denied.has(name)) explain.blocked = {
			code: "WORKSPACE_DENIED",
			hint: "工作空间策略禁止（denied > scope > pinned）"
		};
		else if (!view.allowed.has(name)) explain.blocked = {
			code: "WORKSPACE_SCOPE_BLOCKED",
			hint: "不在工作空间 scope 允许范围内"
		};
	}
	if (stateLabel === "active") explain.nextStepHint = "已激活，可直接调用。";
	else if (stateLabel === "denied") explain.nextStepHint = "已被禁止：需在工作空间策略或手动解除禁止后才可用。";
	else if (stateLabel === "suspended") explain.nextStepHint = "因暂不可用挂起，恢复后下一步自动回归。";
	else if (inPool) {
		const recNow = rec;
		if (cfg.unmanagedPolicy === "deny" && !managed) explain.nextStepHint = "未纳管工具（deny 策略）：不会自动解锁，可在面板手动解锁。";
		else if (cfg.unmanagedPolicy === "pass-through" && !managed) explain.nextStepHint = "未纳管工具（pass-through 策略）：保持可见，不参与自动筛选。";
		else if (isManualOnly(recNow, cfg)) explain.nextStepHint = "仅手动解锁：请在面板解锁，或使用 gateway_tools 查询禁用以外的工具。";
		else if (!managed) explain.nextStepHint = "动态托管：可经 gateway_tools 搜索并激活，或消息命中推断标签/关键词后自动解锁。";
		else explain.nextStepHint = "下一步若消息命中标签/关键词将自动解锁，或在面板手动解锁。";
	} else explain.nextStepHint = "工具不在工具池（未注册或已卸载）。";
	return explain;
}
// src/session/session.ts
function createSessionState(agentId, now) {
	return {
		agentId,
		startedAt: now,
		baseSet: [],
		activeSet: /* @__PURE__ */ new Set(),
		suspended: /* @__PURE__ */ new Set(),
		denied: /* @__PURE__ */ new Set(),
		feedbackQueue: [],
		appliedNames: null,
		appliedFingerprint: null,
		cooldownRemaining: 0,
		cacheHitStreak: 0,
		fingerprintChanges: 0,
		steps: 0,
		lastStepKey: null,
		needBaseResolve: true,
		basePoolVersion: -1,
		overBudget: false,
		adapterMode: null,
		lastChange: null,
		workspaceKey: null,
		workspaceRevision: 0,
		pinnedSnapshot: [],
		workspaceOverBudget: false,
		promotedTools: /* @__PURE__ */ new Set(),
		deactivated: /* @__PURE__ */ new Set(),
		manualActivated: /* @__PURE__ */ new Set(),
		feedbackActivated: /* @__PURE__ */ new Set(),
		effectiveToolBudget: 0,
		effectiveTokenBudget: 0
	};
}
function createRuntime() {
	return {
		adapterDisposer: null,
		adapterMode: null,
		restrictionActive: false,
		appliedUniverseKey: null,
		observedHostNames: null,
		hostExemptNames: /* @__PURE__ */ new Set(),
		seenHostNames: /* @__PURE__ */ new Set(),
		appliedDenyKey: null,
		hookDisposers: [],
		verifyPending: null,
		mismatchRetries: 0,
		boundKey: null,
		boundIndex: null,
		boundSource: "none",
		snapshotWorkspaceRevision: 0,
		snapshotFrozen: false,
		frozenView: null,
		frozenAvailable: null,
		pendingReconcile: false,
		workspaceRootPending: false,
		lastObservedCanonical: null,
		presetId: null,
		presetScopeNames: null,
		universeKnown: false,
		ptcBypass: false,
		callCounts: /* @__PURE__ */ new Map(),
		restoreChecked: false,
		restoredFromDisk: false
	};
}
/** 会话运行时存储：O(1) 查找、短索引（s1..sN）、容量上限 + LRU 淘汰。 */
var SessionStore = class {
	opts;
	byAgent = /* @__PURE__ */ new Map();
	byIndexMap = /* @__PURE__ */ new Map();
	seq = 0;
	constructor(opts) {
		this.opts = opts;
	}
	ensure(agentId) {
		const existing = this.byAgent.get(agentId);
		if (existing) return existing;
		while (this.byAgent.size >= this.opts.maxSessions()) {
			let oldest = null;
			for (const e of this.byAgent.values()) if (!oldest || e.lastActivityAt < oldest.lastActivityAt) oldest = e;
			if (!oldest) break;
			this.remove(oldest.agentId);
			this.opts.onEvict?.(oldest);
		}
		this.seq += 1;
		const now = this.opts.now();
		const entry = {
			agentId,
			index: `s${this.seq}`,
			state: createSessionState(agentId, now),
			runtime: createRuntime(),
			startedAt: now,
			lastActivityAt: now
		};
		this.byAgent.set(agentId, entry);
		this.byIndexMap.set(entry.index, entry);
		return entry;
	}
	get(agentId) {
		return this.byAgent.get(agentId);
	}
	byIndex(index) {
		return this.byIndexMap.get(index);
	}
	remove(agentId) {
		const entry = this.byAgent.get(agentId);
		if (!entry) return void 0;
		this.byAgent.delete(agentId);
		this.byIndexMap.delete(entry.index);
		return entry;
	}
	list() {
		return [...this.byAgent.values()];
	}
	size() {
		return this.byAgent.size;
	}
	touch(entry) {
		entry.lastActivityAt = this.opts.now();
	}
	/** 按规范键查找会话（工作空间策略收紧时对账用）。 */
	findByWorkspaceKey(key) {
		return this.list().filter((e) => e.state.workspaceKey === key || e.runtime.boundKey === key);
	}
};
// src/gateway/hidden-verdict.ts
/** v1.30：纯函数守卫判定；不修改 state / 不写审计与指标。 */
function computeHiddenCallVerdict(input) {
	const { cfg, state, pool, toolName: name, custom } = input;
	const rec = pool.byName.get(name);
	const passThrough = cfg.unmanagedPolicy === "pass-through";
	const viewDenied = custom && input.viewDenied !== null && input.viewDenied.has(name);
	const viewOutOfScope = custom && input.viewAllowed !== null && !input.viewAllowed.has(name);
	if (input.ptcBypass) {
		if (state.denied.has(name)) return {
			allow: false,
			code: "USER_DENIED",
			bypass: true
		};
		if (viewDenied) return {
			allow: false,
			code: "WORKSPACE_DENIED",
			bypass: true
		};
		if (viewOutOfScope) return {
			allow: false,
			code: "WORKSPACE_SCOPE_BLOCKED",
			bypass: true
		};
		return { allow: true };
	}
	if (state.activeSet.has(name)) return { allow: true };
	if (input.effectiveMode === "observe-only") return { allow: true };
	const isInternal = pool.internalNames.includes(name);
	let code;
	if (rec && rec.registered) {
		if (rec.availability !== null && !rec.availability.available) code = "UNAVAILABLE";
		else if (state.denied.has(name)) code = "USER_DENIED";
		else if (viewDenied) code = "WORKSPACE_DENIED";
		else if (viewOutOfScope) code = "WORKSPACE_SCOPE_BLOCKED";
		else if (!input.inUniverse) code = "PRESET_SCOPE_BLOCKED";
		else if (isInternal) return { allow: true };
		else if (passThrough && rec.manifestStatus !== "managed") return { allow: true };
		else if (cfg.unmanagedPolicy !== "deny" && input.hostExemptNames.has(name) && !isManualOnly(rec, cfg)) return { allow: true };
		else if (state.suspended.has(name)) code = "SUSPENDED";
		else if (cfg.unmanagedPolicy === "deny" && rec.manifestStatus !== "managed") code = "UNMANAGED";
		else if (isManualOnly(rec, cfg)) code = "MANUAL_ONLY";
		else code = "NOT_ACTIVE";
	} else if (state.denied.has(name)) code = "USER_DENIED";
	else if (viewDenied) code = "WORKSPACE_DENIED";
	else if (viewOutOfScope) code = "WORKSPACE_SCOPE_BLOCKED";
	else if (!input.inUniverse) code = "PRESET_SCOPE_BLOCKED";
	else if (isInternal) return { allow: true };
	else if (passThrough && !rec) return { allow: true };
	else if (cfg.unmanagedPolicy !== "deny" && input.hostExemptNames.has(name)) return { allow: true };
	else if (state.suspended.has(name)) code = "SUSPENDED";
	else code = "NOT_REGISTERED";
	const enqueueable = code === "NOT_ACTIVE" && rec !== void 0 && isGovernedUnmanaged(rec, cfg) && isAutoUnlockEligible(rec, cfg) && !state.suspended.has(name) && !state.deactivated?.has(name) && cfg.autoUnlock;
	const alreadyQueued = state.feedbackQueue.includes(name);
	const enqueue = enqueueable && !alreadyQueued && state.feedbackQueue.length < effectiveFeedbackQueueLimit(pool.names.length);
	return {
		allow: false,
		code,
		enqueueable,
		enqueue,
		alreadyQueued
	};
}
// src/gateway/visible-set.ts
/** 从宿主 `tools.getAll()` 返回值提取工具名（字符串或 `{ name }` 对象）；调用失败/不可读返回 null。 */
function readHostVisibleNamesFromTools(tools) {
	try {
		if (!tools || typeof tools !== "object") return null;
		const getAll = tools.getAll;
		if (typeof getAll !== "function") return null;
		const list = getAll();
		if (!Array.isArray(list)) return null;
		const names = [];
		for (const item of list) if (typeof item === "string") names.push(item);
		else if (typeof item === "object" && item !== null) {
			const n = item.name;
			if (typeof n === "string") names.push(n);
		}
		return names;
	} catch {
		return null;
	}
}
/**
* 计算会话可见基础集：activeSet ∪ 可用内部入口 ∪ pass-through 未纳管/溢出工具；
* 最后剔除未注册（且非内部入口/溢出）的残留项。
*/
function computeVisibleSet(state, view, pool, unmanagedPolicy) {
	const visible = /* @__PURE__ */ new Set();
	for (const n of state.activeSet) visible.add(n);
	const custom = view !== null && view.mode === "custom";
	for (const n of pool.internalNames) {
		const rec = pool.byName.get(n);
		if (rec && rec.availability !== null && !rec.availability.available) continue;
		if (custom && view && (view.denied.has(n) || !view.allowed.has(n))) continue;
		if (state.denied.has(n)) continue;
		visible.add(n);
	}
	const passThrough = unmanagedPolicy === "pass-through";
	if (passThrough) for (const rec of pool.all) {
		if (rec.manifestStatus === "managed" || !rec.registered) continue;
		if (rec.availability !== null && !rec.availability.available) continue;
		if (custom && view && (view.denied.has(rec.name) || !view.allowed.has(rec.name))) continue;
		if (state.denied.has(rec.name)) continue;
		visible.add(rec.name);
	}
	const overflowSet = new Set(pool.overflowNames);
	const overflowVisible = /* @__PURE__ */ new Set();
	if (passThrough) for (const n of overflowSet) {
		if (state.denied.has(n)) continue;
		if (custom && view && (view.denied.has(n) || !view.allowed.has(n))) continue;
		overflowVisible.add(n);
		visible.add(n);
	}
	for (const n of visible) {
		if (overflowSet.has(n)) {
			if (!overflowVisible.has(n)) visible.delete(n);
			continue;
		}
		if (pool.internalNames.includes(n)) continue;
		const rec = pool.byName.get(n);
		if (!rec || !rec.registered) visible.delete(n);
	}
	return visible;
}
/** 合并池名、溢出名、宿主源名、作用域名与额外观测名（去重，保持首次出现顺序）。 */
function mergeVisibleNames(pool, sourceNames, scopeNames, extraSeen) {
	return dedupe([
		...pool.names,
		...pool.overflowNames,
		...sourceNames,
		...scopeNames,
		...extraSeen
	]);
}
/**
* v1.21：progressive/deny 下把活跃 Agent 作用域工具（尚未进入池快照的预设/CUA 动态工具）补入可见集，
* 避免 deny 名单缺项造成可见性泄漏；pass-through 同步放行未纳管项。
*/
function addPassThroughScopeVisible(visible, state, view, pool, scopeNames) {
	for (const n of scopeNames) {
		if (pool.internalNames.includes(n)) continue;
		if (state.denied.has(n)) continue;
		if (view?.denied.has(n)) continue;
		if (view?.mode === "custom" && !view.allowed.has(n)) continue;
		const rec = pool.byName.get(n);
		if (rec && rec.manifestStatus === "managed") continue;
		if (rec && rec.availability !== null && !rec.availability.available) continue;
		if (pool.overflowNames.includes(n)) continue;
		visible.add(n);
	}
}
/** 宿主全集指纹键：合并各来源名、剔除 host-exempt 后排序拼接（防豁免工具异步变化触发 restrict 回环）。 */
function buildHostUniverseKey(input) {
	const { pool, sourceNames, scopeNames, extraSeen, exempt } = input;
	return dedupe([
		...pool.names,
		...pool.overflowNames,
		...sourceNames,
		...scopeNames,
		...extraSeen ? [...extraSeen] : []
	]).filter((n) => !exempt?.has(n)).sort(cmpStr).join("\0");
}
/** deny 名单指纹键（稳定排序后的 NUL 拼接）。 */
function buildDenyKey(visible, allNames) {
	return buildDenyList(visible, allNames).sort(cmpStr).join("\0");
}
// src/workspace/store.ts
const STORE_FILE = "workspaces.json";
const BACKUP_FILE = "workspaces.json.bak";
const LOCK_FILE = "workspaces.lock";
const USAGE_FILE = "workspace-usage.json";
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const TAG_RE = /^[a-z][a-z0-9-]{0,31}$/;
const LOCK_STALE_MS = 3e4;
const LOCK_WAIT_MS = 1500;
function isRecord$1(v) {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isStringArray(v) {
	return Array.isArray(v) && v.every((x) => typeof x === "string");
}
/** 粗校验 + 安全边界校验持久化 profile（损坏/超限/非法名称回退；严格 patch 校验在 PUT 时完成）。 */
function isValidProfile(v) {
	if (!isRecord$1(v)) return false;
	if (v.schemaVersion !== 1) return false;
	if (typeof v.key !== "string" || !(v.key.startsWith("L:") || v.key.startsWith("H:"))) return false;
	if (v.key.length > 4096) return false;
	if (!isStringArray(v.roots) || v.roots.length === 0 || v.roots.length > 16) return false;
	if (v.roots.some((r) => r.length === 0 || r.length > 4096)) return false;
	if (v.mode !== "inherit" && v.mode !== "custom") return false;
	if (v.displayName !== void 0) {
		if (typeof v.displayName !== "string" || v.displayName.length > 128 || /[\u0000-\u001f\u007f]/.test(v.displayName)) return false;
	}
	if (!isRecord$1(v.scope) || typeof v.scope.restrict !== "boolean") return false;
	if (!isStringArray(v.scope.allowPlugins) || !isStringArray(v.scope.allowTools) || !isStringArray(v.scope.allowTags)) return false;
	if (v.scope.allowPlugins.length > 512 || v.scope.allowTools.length > 4096 || v.scope.allowTags.length > 256) return false;
	if (!v.scope.allowPlugins.every((p) => PLUGIN_ID_RE.test(p)) || !v.scope.allowTools.every((t) => TOOL_NAME_RE.test(t)) || !v.scope.allowTags.every((t) => TAG_RE.test(t))) return false;
	if (v.scope.restrict) {
		if (v.scope.allowPlugins.length + v.scope.allowTools.length + v.scope.allowTags.length === 0) return false;
	}
	if (!Array.isArray(v.pinned) || v.pinned.length > 4096) return false;
	if (!v.pinned.every((p) => isRecord$1(p) && typeof p.tool === "string" && TOOL_NAME_RE.test(p.tool) && typeof p.since === "number" && Number.isFinite(p.since) && (p.source === void 0 || p.source === "manual" || p.source === "auto" || p.source === "adopted"))) return false;
	if (!Array.isArray(v.denied) || v.denied.length > 4096) return false;
	if (!v.denied.every((p) => isRecord$1(p) && typeof p.tool === "string" && TOOL_NAME_RE.test(p.tool) && (p.source === void 0 || p.source === "manual") && (p.since === void 0 || typeof p.since === "number" && Number.isFinite(p.since)))) return false;
	if (!Array.isArray(v.suppressed) || v.suppressed.length > 512) return false;
	if (!v.suppressed.every((p) => isRecord$1(p) && typeof p.tool === "string" && TOOL_NAME_RE.test(p.tool) && typeof p.until === "number" && Number.isFinite(p.until) && (p.strikes === void 0 || typeof p.strikes === "number" && Number.isInteger(p.strikes) && p.strikes >= 0 && p.strikes <= 8))) return false;
	if (!Array.isArray(v.suggestions) || v.suggestions.length > 128) return false;
	if (!v.suggestions.every((p) => isRecord$1(p) && typeof p.tool === "string" && TOOL_NAME_RE.test(p.tool) && (p.calls === void 0 || typeof p.calls === "number" && Number.isFinite(p.calls) && p.calls >= 0) && (p.sessions === void 0 || typeof p.sessions === "number" && Number.isFinite(p.sessions) && p.sessions >= 0) && (p.at === void 0 || typeof p.at === "number" && Number.isFinite(p.at)))) return false;
	if (!isRecord$1(v.autoPull) || v.autoPull.mode !== "off" && v.autoPull.mode !== "suggest" && v.autoPull.mode !== "auto") return false;
	if (typeof v.revision !== "number" || !Number.isInteger(v.revision) || v.revision < 1) return false;
	if (typeof v.updatedAt !== "number" || !Number.isFinite(v.updatedAt)) return false;
	return true;
}
function profileChecksum(payload) {
	return sha256Hex(canonicalize({
		schemaVersion: payload.schemaVersion,
		updatedAt: payload.updatedAt,
		profiles: payload.profiles
	}));
}
function parseStoreFile(text) {
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		return { ok: false };
	}
	if (!isRecord$1(raw)) return { ok: false };
	if (raw.schemaVersion !== 1) return { ok: false };
	if (typeof raw.updatedAt !== "number" || !Array.isArray(raw.profiles)) return { ok: false };
	if (raw.profiles.length > 256) return { ok: false };
	if (typeof raw.checksum !== "string") return { ok: false };
	if (!raw.profiles.every(isValidProfile)) return { ok: false };
	if (profileChecksum({
		schemaVersion: 1,
		updatedAt: raw.updatedAt,
		profiles: raw.profiles
	}) !== raw.checksum) return { ok: false };
	return {
		ok: true,
		profiles: raw.profiles
	};
}
function defaultBaseDir(env = process.env) {
	const dshHome = env.DSH_HOME && env.DSH_HOME.trim() ? env.DSH_HOME.trim() : join(homedir(), ".dsh");
	return join(dshHome, "tool-gateway");
}
/** storeDir 解析：配置目录（相对路径视为相对 ~/.dsh）或 `<DSH_HOME>/tool-gateway`。 */
function resolveStoreDir(configured, env = process.env) {
	if (!configured || !configured.trim()) return defaultBaseDir(env);
	const trimmed = configured.trim();
	if (isAbsolute(trimmed)) return trimmed;
	const dshHome = env.DSH_HOME && env.DSH_HOME.trim() ? env.DSH_HOME.trim() : join(homedir(), ".dsh");
	return resolve(dshHome, trimmed);
}
async function readCandidate(path) {
	try {
		const st = await promises.lstat(path);
		if (!st.isFile() || st.isSymbolicLink() || st.size > 4194304) return {
			text: null,
			bad: true
		};
		return {
			text: await promises.readFile(path, "utf8"),
			bad: false
		};
	} catch (err) {
		if (err.code === "ENOENT") return {
			text: null,
			bad: false
		};
		return {
			text: null,
			bad: true
		};
	}
}
/** 加载工作空间存储：主文件 → .bak → 空（degraded 标记）；超 1 MiB / 非普通文件视为损坏候选。 */
async function loadWorkspaceStore(dir) {
	const mainPath = join(dir, STORE_FILE);
	const bakPath = join(dir, BACKUP_FILE);
	const mainRes = await readCandidate(mainPath);
	const bakRes = await readCandidate(bakPath);
	const mainText = mainRes.text;
	const bakText = bakRes.text;
	const existed = mainText !== null || bakText !== null || mainRes.bad || bakRes.bad;
	if (mainText !== null) {
		const parsed = parseStoreFile(mainText);
		if (parsed.ok && parsed.profiles) return {
			profiles: parsed.profiles,
			degraded: "none",
			existed: true
		};
	}
	if (bakText !== null) {
		const parsed = parseStoreFile(bakText);
		if (parsed.ok && parsed.profiles) return {
			profiles: parsed.profiles,
			degraded: "backup",
			existed: true
		};
	}
	if (!existed) return {
		profiles: [],
		degraded: "none",
		existed: false
	};
	return {
		profiles: [],
		degraded: "reset",
		existed: true
	};
}
let writeChain = Promise.resolve();
function enqueue(task) {
	const run = writeChain.then(task, task);
	writeChain = run.then(() => void 0, () => void 0);
	return run;
}
async function sleep(ms) {
	await new Promise((r) => setTimeout(r, ms));
}
async function acquireLock(lockPath) {
	const deadline = Date.now() + LOCK_WAIT_MS;
	for (;;) {
		if (Date.now() >= deadline) return false;
		let fh = null;
		try {
			fh = await promises.open(lockPath, "wx", 384);
		} catch (err) {
			if (err.code !== "EEXIST") return false;
			let removed = false;
			try {
				const st = await promises.lstat(lockPath);
				if (Date.now() - st.mtimeMs > LOCK_STALE_MS) try {
					await promises.unlink(lockPath);
					removed = true;
				} catch {}
			} catch {}
			if (removed) continue;
			if (Date.now() >= deadline) return false;
			await sleep(25);
			continue;
		}
		try {
			await fh.writeFile(JSON.stringify({
				pid: process.pid,
				ts: Date.now()
			}));
			await fh.close();
			return true;
		} catch (err) {
			await fh.close().catch(() => {});
			await promises.rm(lockPath, { force: true }).catch(() => {});
			throw err;
		}
	}
}
/**
* 原子写：tmp 写入 + fsync + 现主文件备份为 .bak + rename。
* 失败不改动现有主文件；返回错误供上层映射 GW-E-611（不提交内存）。
*/
function persistWorkspaceStore(dir, profiles, updatedAt) {
	return enqueue(async () => {
		const mainPath = join(dir, STORE_FILE);
		const bakPath = join(dir, BACKUP_FILE);
		const lockPath = join(dir, LOCK_FILE);
		const tmpPath = join(dir, `.workspaces.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
		let locked = false;
		try {
			if (profiles.length > 256) return {
				ok: false,
				reason: "too-many-profiles"
			};
			const payload = {
				schemaVersion: 1,
				updatedAt,
				profiles,
				checksum: profileChecksum({
					schemaVersion: 1,
					updatedAt,
					profiles
				})
			};
			const text = JSON.stringify(payload, null, 2);
			if (Buffer.byteLength(text, "utf8") > 4194304) return {
				ok: false,
				reason: "store-too-large"
			};
			await promises.mkdir(dirname(mainPath), {
				recursive: true,
				mode: 448
			});
			await promises.chmod(dirname(mainPath), 448).catch(() => {});
			locked = await acquireLock(lockPath);
			if (!locked) return {
				ok: false,
				reason: "lock-timeout"
			};
			const fh = await promises.open(tmpPath, "w", 384);
			try {
				await fh.writeFile(text, "utf8");
				await fh.sync();
			} finally {
				await fh.close();
			}
			let mainValid = false;
			try {
				const current = await readCandidate(mainPath);
				mainValid = current.text !== null && parseStoreFile(current.text).ok;
			} catch {
				mainValid = false;
			}
			if (mainValid) try {
				await promises.copyFile(mainPath, bakPath);
				await promises.chmod(bakPath, 384).catch(() => {});
			} catch (err) {
				if (err.code !== "ENOENT") {}
			}
			await promises.rename(tmpPath, mainPath);
			await promises.chmod(mainPath, 384).catch(() => {});
			return { ok: true };
		} catch (err) {
			await promises.rm(tmpPath, { force: true }).catch(() => {});
			return {
				ok: false,
				reason: err.code ?? "write-failed"
			};
		} finally {
			if (locked) await promises.rm(lockPath, { force: true }).catch(() => {});
		}
	});
}
// src/workspace/usage-model.ts
const DAY_MS = 864e5;
const MAX_SUGGESTIONS = 128;
const MAX_STRIKES = 8;
function dayKey(now) {
	return new Date(now).toISOString().slice(0, 10);
}
function hashKey(key) {
	return sha256Hex(`tg1:ws\0${key}`).slice(0, 16);
}
/** 会话哈希：只落不可逆前缀，用于跨会话去重计数（不暴露 agent/session id）。 */
function sessionHash(agentId) {
	return sha256Hex(`tg1:session\0${agentId}`).slice(0, 16);
}
function nextSuppress(prevStrikes, now, cooldownDays) {
	const strikes = Math.min(MAX_STRIKES, prevStrikes + 1);
	return {
		strikes,
		until: now + Math.min(2 ** (strikes - 1), 4) * cooldownDays * DAY_MS
	};
}
/** 自动拉取资格判定（11 §7.4 elig()）。 */
function eligibilityForAutoPull(name, view, prof, pool, cfg, now) {
	if (!cfg.autoUnlock) return {
		eligible: false,
		reason: "auto-disabled"
	};
	if (prof.mode !== "custom") return {
		eligible: false,
		reason: "not-managed"
	};
	const rec = pool.byName.get(name);
	if (!rec || !rec.registered) return {
		eligible: false,
		reason: "not-managed"
	};
	if (rec.availability !== null && !rec.availability.available) return {
		eligible: false,
		reason: "unavailable"
	};
	if (rec.manifestStatus !== "managed" || rec.manifest === null) return {
		eligible: false,
		reason: "not-managed"
	};
	if (rec.manifest.hints?.unlockPolicy === "manual" || rec.manifest.hints?.autoUnlock === false) return {
		eligible: false,
		reason: "manual-policy"
	};
	if (rec.manifest.hints?.baseCandidate === true || cfg.baseTools.includes(name)) return {
		eligible: false,
		reason: "pinned"
	};
	if (rec.tags.includes("destructive")) return {
		eligible: false,
		reason: "destructive"
	};
	if (!(view.allowed.has(name) && !view.denied.has(name))) return {
		eligible: false,
		reason: "out-of-scope"
	};
	if (prof.pinned.some((p) => p.tool === name)) return {
		eligible: false,
		reason: "pinned"
	};
	if (prof.suppressed.some((s) => s.tool === name && s.until > now)) return {
		eligible: false,
		reason: "suppressed"
	};
	return { eligible: true };
}
function sanitizeRow(row) {
	if (typeof row !== "object" || row === null) return null;
	const r = row;
	if (typeof r.calls !== "number" || !Number.isFinite(r.calls) || !Array.isArray(r.sessions)) return null;
	return {
		calls: Math.max(0, Math.floor(r.calls)),
		sessions: dedupe(r.sessions.filter((s) => typeof s === "string" && s.length > 0 && s.length <= 32).map((s) => s.slice(0, 32))).slice(0, 512)
	};
}
/**
* 使用统计与自动拉取（12 A15）：
* - 按工作空间哈希隔离；会话结束（agent/disposed）后评估，窗口内 calls/sessions 达阈值且 elig() 通过
* - `suggest`：写入 profile.suggestions；`auto`：建议提升一个（受 maxPerWeek 与 maxPinnedTools 限制）
* - `workspace-usage.json` best-effort：损坏直接重建，不影响策略；v1 旧文件仅继承 promotions（v1 日计数无空间归属）
*/
// src/workspace/usage.ts
var WorkspaceUsageTracker = class {
	dataDir;
	days = {};
	promotions = [];
	dirty = false;
	saveChain = Promise.resolve();
	constructor(dataDir) {
		this.dataDir = dataDir;
	}
	async load() {
		try {
			const file = join(this.dataDir(), USAGE_FILE);
			const st = await promises.lstat(file);
			if (!st.isFile() || st.isSymbolicLink() || st.size > 4194304) throw new Error("usage file invalid");
			const text = await promises.readFile(file, "utf8");
			const raw = JSON.parse(text);
			this.days = {};
			if (raw && raw.schemaVersion === 2 && raw.days && typeof raw.days === "object") {
				let dayCount = 0;
				for (const [day, workspaces] of Object.entries(raw.days)) {
					if (dayCount >= 64) break;
					if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof workspaces !== "object" || workspaces === null) continue;
					const dayBucket = {};
					let wsCount = 0;
					for (const [wsHash, tools] of Object.entries(workspaces)) {
						if (wsCount >= 1024) break;
						if (!/^[0-9a-f]{8,32}$/.test(wsHash) || typeof tools !== "object" || tools === null) continue;
						const toolBucket = {};
						let toolCount = 0;
						for (const [tool, row] of Object.entries(tools)) {
							if (toolCount >= 2e3) break;
							if (!TOOL_NAME_RE.test(tool)) continue;
							const clean = sanitizeRow(row);
							if (clean) {
								toolBucket[tool] = clean;
								toolCount += 1;
							}
						}
						dayBucket[wsHash] = toolBucket;
						wsCount += 1;
					}
					this.days[day] = dayBucket;
					dayCount += 1;
				}
			}
			if (Array.isArray(raw?.promotions)) this.promotions = raw.promotions.filter((p) => {
				if (typeof p !== "object" || p === null) return false;
				const row = p;
				return typeof row.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.day) && typeof row.tool === "string" && TOOL_NAME_RE.test(row.tool) && typeof row.workspaceKeyHash === "string" && /^[0-9a-f]{8,32}$/.test(row.workspaceKeyHash);
			}).slice(-200);
		} catch {
			this.days = {};
			this.promotions = [];
		}
	}
	/**
	* 记录一次工具调用（pre-execute 放行分支调用）。
	* @param workspaceHash 工作空间 key 哈希（由 hashKey(profile.key) 得到）
	* @param sessionHash 会话哈希（不可逆，仅用于当日会话去重）
	*/
	recordUsage(workspaceHash, sessionHash, tool, now) {
		if (!workspaceHash || !sessionHash || !tool) return;
		const day = dayKey(now);
		const dayBucket = this.days[day] ??= {};
		if (!dayBucket[workspaceHash] && Object.keys(dayBucket).length >= 1024) return;
		const wsBucket = dayBucket[workspaceHash] ??= {};
		let row = wsBucket[tool];
		if (!row) {
			if (Object.keys(wsBucket).length >= 2e3) {
				const oldest = Object.keys(wsBucket)[0];
				if (oldest !== void 0) delete wsBucket[oldest];
			}
			row = {
				calls: 0,
				sessions: []
			};
			wsBucket[tool] = row;
		}
		row.calls += 1;
		if (!row.sessions.includes(sessionHash) && row.sessions.length < 512) row.sessions.push(sessionHash);
		this.dirty = true;
	}
	/** 统计窗口（过去 windowDays 个自然日；含今日）；v1.9 修正 off-by-one（旧实现多算 1 天）。 */
	window(now, windowDays, workspaceHash) {
		const startDay = dayKey(now - (Math.max(1, Math.floor(Number.isFinite(windowDays) ? windowDays : 1)) - 1) * DAY_MS);
		const endDay = dayKey(now);
		const out = /* @__PURE__ */ new Map();
		for (const [day, dayBucket] of Object.entries(this.days)) {
			if (day < startDay || day > endDay) continue;
			const scopes = workspaceHash ? dayBucket[workspaceHash] ? [dayBucket[workspaceHash]] : [] : Object.values(dayBucket);
			for (const tools of scopes) for (const [tool, row] of Object.entries(tools)) {
				const cur = out.get(tool) ?? {
					calls: 0,
					sessions: /* @__PURE__ */ new Set()
				};
				cur.calls += row.calls;
				for (const s of row.sessions) cur.sessions.add(s);
				out.set(tool, cur);
			}
		}
		const result = /* @__PURE__ */ new Map();
		for (const [tool, row] of out) result.set(tool, {
			calls: row.calls,
			sessions: row.sessions.size
		});
		return result;
	}
	/** 评估自动拉取候选（纯计算，不修改 profile；只统计该工作空间自身的调用）。 */
	evaluate(view, prof, pool, cfg, now) {
		const empty = {
			suggestions: [],
			promote: null
		};
		if (!prof || prof.mode !== "custom") return empty;
		const mode = prof.autoPull?.mode ?? cfg.workspace.autoPull.mode;
		if (mode === "off" || cfg.workspace.autoPull.mode === "off") return empty;
		const win = this.window(now, cfg.workspace.autoPull.windowDays, hashKey(prof.key));
		const eligible = /* @__PURE__ */ new Map();
		for (const [name, u] of win) {
			if (u.calls < cfg.workspace.autoPull.minCalls || u.sessions < cfg.workspace.autoPull.minSessions) continue;
			if (!eligibilityForAutoPull(name, view, prof, pool, cfg, now).eligible) continue;
			eligible.set(name, u);
		}
		const sortedCands = [...eligible.entries()].sort((a, b) => b[1].calls - a[1].calls || b[1].sessions - a[1].sessions || cmpStr(a[0], b[0]));
		const existingTools = /* @__PURE__ */ new Set();
		const refreshed = [];
		const pruned = [];
		for (const s of prof.suggestions) {
			if (existingTools.has(s.tool)) {
				pruned.push(s.tool);
				continue;
			}
			const u = eligible.get(s.tool);
			if (!u) {
				pruned.push(s.tool);
				continue;
			}
			existingTools.add(s.tool);
			if (s.calls !== u.calls || s.sessions !== u.sessions) refreshed.push({
				tool: s.tool,
				calls: u.calls,
				sessions: u.sessions
			});
		}
		const additions = mode === "suggest" ? sortedCands.filter(([name]) => !existingTools.has(name)).slice(0, Math.max(0, MAX_SUGGESTIONS - existingTools.size)).map(([tool, u]) => ({
			tool,
			calls: u.calls,
			sessions: u.sessions
		})) : [];
		if (mode === "suggest") return {
			suggestions: additions,
			promote: null,
			...refreshed.length > 0 ? { refreshed } : {},
			...pruned.length > 0 ? { pruned } : {}
		};
		let promote = null;
		if (this.promotions7d(hashKey(prof.key), now) < cfg.workspace.autoPull.maxPerWeek && prof.pinned.length < effectivePinnedLimit(cfg.workspace.maxPinnedTools, 0)) promote = sortedCands.find(([name]) => eligibilityForAutoPull(name, view, prof, pool, cfg, now).eligible)?.[0] ?? null;
		return {
			suggestions: [],
			promote,
			...refreshed.length > 0 ? { refreshed } : {},
			...pruned.length > 0 ? { pruned } : {}
		};
	}
	promotions7d(keyHash, now) {
		const cutoff = dayKey(now - 6 * DAY_MS);
		const today = dayKey(now);
		return this.promotions.filter((p) => p.workspaceKeyHash === keyHash && p.day >= cutoff && p.day <= today).length;
	}
	/**
	* v1.9：计算应被闲置降级（idleDemoteDays）的自动晋升工具名。
	* 仅处理 `source==='auto'` 的常驻项（用户手动/采纳项永不自动移除）；晋升已满 idleDemoteDays 且在近 idleDemoteDays 个自然日内零调用。
	*/
	idleAutoDemote(prof, cfg, now) {
		const days = cfg.workspace.autoPull.idleDemoteDays;
		if (!Number.isFinite(days) || days <= 0 || prof.mode !== "custom") return [];
		const span = Math.floor(days);
		const cutoffSince = now - span * DAY_MS;
		const win = this.window(now, span, hashKey(prof.key));
		return prof.pinned.filter((p) => p.source === "auto" && p.since <= cutoffSince && (win.get(p.tool)?.calls ?? 0) === 0).map((p) => p.tool).sort(cmpStr);
	}
	/** 从 pinned 移除闲置自动常驻项（返回新 profile；不修改入参）。 */
	static withIdleDemoted(prof, tools, now) {
		if (tools.length === 0) return prof;
		const drop = new Set(tools);
		const pinned = prof.pinned.filter((p) => !(p.source === "auto" && drop.has(p.tool)));
		if (pinned.length === prof.pinned.length) return prof;
		return {
			...prof,
			pinned,
			revision: prof.revision + 1,
			updatedAt: now
		};
	}
	recordPromotion(prof, tool, now) {
		this.promotions.push({
			day: dayKey(now),
			tool,
			workspaceKeyHash: hashKey(prof.key)
		});
		if (this.promotions.length > 200) this.promotions = this.promotions.slice(-200);
		this.dirty = true;
	}
	/** 追加建议（上限 32，去重；返回新 profile 对象）。 */
	static withSuggestion(prof, tool, calls, sessions, now) {
		if (prof.suggestions.some((s) => s.tool === tool)) return prof;
		const suggestions = [...prof.suggestions, {
			tool,
			calls,
			sessions,
			at: now
		}].slice(-128);
		return {
			...prof,
			suggestions
		};
	}
	/**
	* v1.10：一次性应用建议生命周期变化（新增 + 计数刷新 + 失效剔除），供 evaluateAutoPull 原子提交；
	* 不改变 profile.revision（建议为系统元数据，用户草稿 If-Match 不被后台评估打断）。
	*/
	static withSuggestionChanges(prof, additions, refreshed, pruned, now) {
		const refreshMap = new Map(refreshed.map((s) => [s.tool, s]));
		const pruneSet = new Set(pruned);
		const out = [];
		const seen = /* @__PURE__ */ new Set();
		for (const s of prof.suggestions) {
			if (pruneSet.has(s.tool) || seen.has(s.tool)) continue;
			seen.add(s.tool);
			const rf = refreshMap.get(s.tool);
			out.push(rf ? {
				...s,
				calls: rf.calls,
				sessions: rf.sessions
			} : s);
		}
		for (const a of additions) {
			if (seen.has(a.tool)) continue;
			seen.add(a.tool);
			out.push({
				tool: a.tool,
				calls: a.calls,
				sessions: a.sessions,
				at: now
			});
		}
		const trimmed = out.slice(-128);
		if (JSON.stringify(trimmed) === JSON.stringify(prof.suggestions)) return prof;
		return {
			...prof,
			suggestions: trimmed
		};
	}
	static withAcceptedSuggestion(prof, tool, now) {
		const inserted = prof.pinned.some((p) => p.tool === tool) ? prof.pinned : [...prof.pinned, {
			tool,
			source: "adopted",
			since: now
		}];
		return {
			...prof,
			pinned: inserted,
			suggestions: prof.suggestions.filter((s) => s.tool !== tool),
			revision: prof.revision + 1,
			updatedAt: now
		};
	}
	static withDismissSuggestion(prof, tool, now, cooldownDays) {
		const next = nextSuppress(prof.suppressed.find((s) => s.tool === tool)?.strikes ?? 0, now, cooldownDays);
		const suppressed = [...prof.suppressed.filter((s) => s.tool !== tool && s.until >= now), {
			tool,
			until: next.until,
			strikes: next.strikes
		}].slice(-512);
		return {
			...prof,
			suggestions: prof.suggestions.filter((s) => s.tool !== tool),
			suppressed,
			revision: prof.revision + 1,
			updatedAt: now
		};
	}
	/** best-effort 落盘（不影响策略返回）。retentionDays 默认窗口 14+2=16 天，最大 30 天。 */
	flush(now, retentionDays = 16) {
		if (!this.dirty) return Promise.resolve();
		this.dirty = false;
		const cutoff = dayKey(now - (Math.max(2, Math.min(30, Math.floor(retentionDays))) - 1) * DAY_MS);
		for (const day of Object.keys(this.days)) if (day < cutoff) delete this.days[day];
		const data = JSON.stringify({
			schemaVersion: 2,
			days: this.days,
			promotions: this.promotions
		});
		this.saveChain = this.saveChain.then(async () => {
			let tmp = null;
			try {
				const dir = this.dataDir();
				await promises.mkdir(dir, {
					recursive: true,
					mode: 448
				});
				await promises.chmod(dir, 448).catch(() => {});
				tmp = join(dir, `.usage.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
				await promises.writeFile(tmp, data, {
					encoding: "utf8",
					mode: 384
				});
				await promises.rename(tmp, join(dir, USAGE_FILE));
				tmp = null;
				await promises.chmod(join(dir, USAGE_FILE), 384).catch(() => {});
			} catch {
				if (tmp) await promises.rm(tmp, { force: true }).catch(() => {});
				this.dirty = true;
			}
		});
		return this.saveChain;
	}
};
// src/policy/session-override.ts
function sessionOverrideInfo(override, internal) {
	if (!override || override.mode !== "custom") return null;
	if (override.added.length === 0 && override.removed.length === 0) return null;
	const removed = /* @__PURE__ */ new Set();
	for (const n of override.removed) if (!internal.has(n)) removed.add(n);
	return {
		removed,
		added: override.added.filter((n) => !internal.has(n))
	};
}
/** 在继承默认 base 上应用会话 delta：removed 移除非内部项，added 仅接受池内/预设域/允许/可用工具。 */
function applyOverrideToBase(baseSet, info, env) {
	const out = /* @__PURE__ */ new Set();
	for (const n of baseSet) if (env.internal.has(n) || !info.removed.has(n)) out.add(n);
	for (const n of info.added) {
		if (out.has(n)) continue;
		const rec = env.pool.byName.get(n);
		if (!rec || !rec.registered) continue;
		if (env.universe !== null && !env.universe.has(n)) continue;
		if (env.denied.has(n)) continue;
		if (env.allowed !== null && !env.allowed.has(n)) continue;
		if (rec.availability !== null && !rec.availability.available) continue;
		out.add(n);
	}
	return [...out];
}
// src/policy/decide.ts
function tokensOf(pool, active) {
	let sum = 0;
	for (const n of active) sum += pool.byName.get(n)?.tokens ?? 0;
	return sum;
}
/**
* 纯函数步进决策（12 A5，v1.3 工作空间感知）：
* 入 = (state, pool, texts, cfg, ctx{stepKey, now, ptc, workspaceView})；出 = Decision（无 IO、无宿主调用）。
* 优先级：denied > scope(w) > pinned(w) > base > 解锁；收紧即时对账、放宽仅新会话由 workspaceStep 负责。
*/
function decideStep(input) {
	const { state, pool, cfg, ctx } = input;
	if (ctx.stepKey && state.lastStepKey === ctx.stepKey) return {
		nextState: {},
		changed: false,
		nextFingerprint: state.appliedFingerprint ?? "",
		diff: {
			added: [],
			removed: []
		},
		reasons: [],
		blocked: [],
		candidateCount: 0,
		candidates: [],
		tokenEstimate: tokensOf(pool, state.activeSet),
		manualOnly: [],
		warnings: ["DUPLICATE_STEP"]
	};
	const view = ctx.workspaceView ?? null;
	const custom = view !== null && view.mode === "custom";
	const allowed = custom ? view.allowed : null;
	const reasons = [];
	const blocked = [];
	const warnings = [];
	const openAdmission = isOpenAdmission(cfg);
	const deactivated = state.deactivated ?? /* @__PURE__ */ new Set();
	const universe = ctx.presetUniverse ?? null;
	const internal = new Set(pool.internalNames);
	const inUniverse = (n) => universe === null || universe.has(n) || internal.has(n);
	const needResolve = state.steps === 0 || state.needBaseResolve || state.basePoolVersion !== pool.version;
	const active = new Set(state.activeSet);
	const suspended = new Set(state.suspended);
	let userDenied = state.denied;
	if (needResolve) {
		const known = /* @__PURE__ */ new Set([...pool.names, ...pool.overflowNames]);
		for (const n of state.denied) if (!known.has(n)) {
			userDenied = new Set([...state.denied].filter((x) => known.has(x)));
			break;
		}
	}
	const denied = new Set(userDenied);
	if (view) for (const d of view.denied) denied.add(d);
	const overrideInfo = sessionOverrideInfo(ctx.sessionToolset, internal);
	const pinned = dedupe(state.pinnedSnapshot).filter((n) => !overrideInfo?.removed.has(n));
	let baseSet = state.baseSet;
	let structuralChanged = false;
	if (needResolve) {
		const r = resolveBase(pool, cfg, {
			universe: ctx.presetUniverse ?? null,
			promoted: [...state.promotedTools ?? []],
			excluded: deactivated,
			presetTools: ctx.presetTools ?? null
		});
		const changedBase = !sameStringSet(new Set(state.baseSet), new Set(overrideInfo ? applyOverrideToBase(r.baseSet, overrideInfo, {
			pool,
			universe,
			denied,
			allowed,
			internal
		}) : r.baseSet));
		baseSet = overrideInfo ? applyOverrideToBase(r.baseSet, overrideInfo, {
			pool,
			universe,
			denied,
			allowed,
			internal
		}) : r.baseSet;
		if (state.steps === 0) reasons.push({ type: "session_init" });
		else if (changedBase) reasons.push({ type: "base_union" });
		if (changedBase) structuralChanged = true;
		if (r.fallbackUsed) warnings.push("EMPTY_BASE_FALLBACK");
		for (const n of r.suspended) if (!pinned.includes(n)) {
			suspended.add(n);
			blocked.push({
				name: n,
				code: "SUSPENDED"
			});
		}
		for (const n of suspended) {
			const rec = pool.byName.get(n);
			if (!rec || !rec.registered || rec.availability === null || rec.availability.available) {
				suspended.delete(n);
				if (rec?.registered && (rec.availability === null || rec.availability.available) && state.steps > 0) reasons.push({
					type: "base_restore",
					tool: n
				});
			}
		}
	}
	const budget = openAdmission ? {
		tools: 0,
		tokens: 0,
		relaxed: false
	} : computeEffectiveBudget({
		cfg,
		pool,
		baseSet,
		ptc: Boolean(ctx.ptc)
	});
	const activeBudget = budget.tools;
	const tokenBudget = budget.tokens;
	const relax = budget.relaxed;
	for (const n of dedupe([...pinned, ...baseSet])) {
		if (deactivated.has(n) && !internal.has(n)) continue;
		if (denied.has(n)) continue;
		if (!inUniverse(n)) continue;
		const rec = pool.byName.get(n);
		if (!rec || !rec.registered) continue;
		if (cfg.unmanagedPolicy === "deny" && rec.manifestStatus !== "managed" && !pool.internalNames.includes(n)) continue;
		if (rec.availability !== null && !rec.availability.available) {
			if (!pinned.includes(n)) suspended.add(n);
			continue;
		}
		if (allowed !== null && !allowed.has(n)) continue;
		if (!active.has(n)) {
			active.add(n);
			structuralChanged = true;
		}
	}
	const feedbackActivated = new Set(state.feedbackActivated ?? []);
	const manualActivated = new Set(state.manualActivated ?? []);
	const dropActive = (n) => {
		active.delete(n);
		feedbackActivated.delete(n);
		manualActivated.delete(n);
	};
	if (ctx.workspaceSwitched) {
		const seed = new Set([
			...pinned,
			...baseSet,
			...feedbackActivated
		].filter((n) => !deactivated.has(n) || internal.has(n)));
		for (const n of active) if (!seed.has(n)) {
			active.delete(n);
			structuralChanged = true;
			reasons.push({
				type: "workspace_switch",
				tool: n
			});
		}
	}
	if (custom && view) {
		for (const c of view.conflicts) if ((c.code === "WORKSPACE_PINNED_DENIED" || c.code === "WORKSPACE_PINNED_OUT_OF_SCOPE") && !blocked.some((b) => b.name === c.tool && b.code === c.code)) blocked.push({
			name: c.tool,
			code: c.code
		});
	}
	for (const n of active) {
		if (state.denied.has(n)) {
			dropActive(n);
			structuralChanged = true;
			reasons.push({
				type: "manual_deny",
				tool: n
			});
			continue;
		}
		if (overrideInfo?.removed.has(n) && !feedbackActivated.has(n) && !manualActivated.has(n)) {
			dropActive(n);
			structuralChanged = true;
			reasons.push({
				type: "session_override",
				tool: n
			});
			continue;
		}
		if (view?.denied.has(n)) {
			dropActive(n);
			structuralChanged = true;
			reasons.push({
				type: "workspace_reconcile",
				tool: n
			});
			continue;
		}
		const rec = pool.byName.get(n);
		if (!rec || !rec.registered) {
			dropActive(n);
			structuralChanged = true;
			reasons.push({
				type: "tool_unregistered",
				tool: n
			});
			continue;
		}
		if (rec.availability !== null && !rec.availability.available) {
			dropActive(n);
			suspended.add(n);
			structuralChanged = true;
			reasons.push({
				type: "suspended_unavailable",
				tool: n
			});
			continue;
		}
		if (cfg.unmanagedPolicy === "deny" && rec.manifestStatus !== "managed" && !pool.internalNames.includes(n)) {
			dropActive(n);
			structuralChanged = true;
			reasons.push({
				type: "unmanaged_reconcile",
				tool: n
			});
			continue;
		}
		if (allowed !== null && !allowed.has(n)) {
			dropActive(n);
			structuralChanged = true;
			reasons.push({
				type: "workspace_reconcile",
				tool: n
			});
			continue;
		}
		if (!inUniverse(n)) {
			dropActive(n);
			structuralChanged = true;
			reasons.push({
				type: "preset_reconcile",
				tool: n
			});
		}
	}
	if (allowed !== null) {
		for (const n of suspended) if (!allowed.has(n)) suspended.delete(n);
	}
	let unlockedCount = 0;
	let tokensNow = tokensOf(pool, active);
	const manualOnly = [];
	const blockManual = (name) => {
		if (!manualOnly.includes(name)) manualOnly.push(name);
		if (!blocked.some((b) => b.name === name && b.code === "MANUAL_ONLY")) blocked.push({
			name,
			code: "MANUAL_ONLY"
		});
	};
	const nextQueue = [];
	for (const n of dedupe(state.feedbackQueue)) {
		const rec = pool.byName.get(n);
		if (!rec || !rec.registered) {
			blocked.push({
				name: n,
				code: "NOT_REGISTERED"
			});
			continue;
		}
		if (state.denied.has(n)) {
			blocked.push({
				name: n,
				code: "USER_DENIED"
			});
			continue;
		}
		if (view?.denied.has(n)) {
			blocked.push({
				name: n,
				code: "WORKSPACE_DENIED"
			});
			continue;
		}
		if (rec.availability !== null && !rec.availability.available) {
			blocked.push({
				name: n,
				code: "UNAVAILABLE"
			});
			continue;
		}
		if (allowed !== null && !allowed.has(n)) {
			blocked.push({
				name: n,
				code: "WORKSPACE_SCOPE_BLOCKED"
			});
			continue;
		}
		if (!inUniverse(n)) {
			blocked.push({
				name: n,
				code: "PRESET_SCOPE_BLOCKED"
			});
			continue;
		}
		if (!isGovernedUnmanaged(rec, cfg)) {
			blocked.push({
				name: n,
				code: "UNMANAGED"
			});
			continue;
		}
		if (isManualOnly(rec, cfg) || rec.manifestStatus === "managed" && rec.manifest?.hints?.autoUnlock === false || !cfg.autoUnlock) {
			blockManual(n);
			continue;
		}
		if (active.has(n)) continue;
		if (deactivated.has(n)) continue;
		if (!openAdmission) {
			if (unlockedCount >= cfg.maxUnlockPerStep) {
				blocked.push({
					name: n,
					code: "STEP_CAP"
				});
				nextQueue.push(n);
				continue;
			}
			if (active.size >= activeBudget) {
				blocked.push({
					name: n,
					code: "BLOCKED_BY_MAX_ACTIVE"
				});
				nextQueue.push(n);
				continue;
			}
			if (tokensNow + (rec.tokens ?? 0) > tokenBudget) {
				blocked.push({
					name: n,
					code: "BLOCKED_BY_TOKEN_BUDGET"
				});
				nextQueue.push(n);
				continue;
			}
		}
		active.add(n);
		tokensNow += rec.tokens ?? 0;
		unlockedCount += 1;
		feedbackActivated.add(n);
		structuralChanged = true;
		reasons.push({
			type: "feedback_unlock",
			tool: n
		});
	}
	let candidates = [];
	if (cfg.filterEnabled) {
		const scored = scoreCandidates(pool, cfg, input.texts, {
			allowed,
			denied: state.denied,
			workspaceDenied: view ? view.denied : /* @__PURE__ */ new Set(),
			active,
			suspended,
			workspaceCustom: custom,
			presetUniverse: universe
		});
		candidates = scored.candidates;
		for (const m of scored.manualOnly) blockManual(m);
		for (const b of scored.blocked) blocked.push(b);
	} else {
		warnings.push("FILTER_DISABLED");
		blocked.push({
			name: "*",
			code: "FILTER_DISABLED"
		});
	}
	const cd = state.cooldownRemaining;
	let cooldownNext = openAdmission ? 0 : Math.max(0, cd - 1);
	if (!openAdmission) {
		for (const c of candidates) {
			if (!c.eligible) continue;
			if (c.score < cfg.autoUnlockThreshold) continue;
			if (!cfg.autoUnlock) break;
			let code = null;
			if (cd > 0) code = "COOLDOWN";
			else if (unlockedCount >= cfg.maxUnlockPerStep) code = "STEP_CAP";
			else if (active.size >= activeBudget) code = "BLOCKED_BY_MAX_ACTIVE";
			else if (tokensNow + (pool.byName.get(c.name)?.tokens ?? 0) > tokenBudget) code = "BLOCKED_BY_TOKEN_BUDGET";
			if (code) {
				blocked.push({
					name: c.name,
					code
				});
				continue;
			}
			active.add(c.name);
			tokensNow += pool.byName.get(c.name)?.tokens ?? 0;
			unlockedCount += 1;
			structuralChanged = true;
			reasons.push({
				type: "auto_unlock",
				tool: c.name,
				score: c.score
			});
		}
		if (unlockedCount > 0) cooldownNext = cfg.unlockCooldownSteps;
	}
	const finalNames = pool.names.filter((n) => active.has(n));
	const finalSet = new Set(finalNames);
	const fpAfter = fingerprint(pool, [...finalNames].sort(cmpStr));
	const diff = diffSet(pool.names.filter((n) => state.activeSet.has(n)), finalNames);
	const changed = structuralChanged || diff.added.length > 0 || diff.removed.length > 0;
	const finalTokens = tokensOf(pool, finalSet);
	const overBudget = openAdmission ? false : finalSet.size > activeBudget || finalTokens > tokenBudget || state.workspaceOverBudget && !relax;
	if (!openAdmission && finalTokens > tokenBudget * cfg.tokenWarnRatio) warnings.push("TOKEN_WARN");
	const fpChanged = state.appliedFingerprint !== null && state.appliedFingerprint !== fpAfter;
	const fingerprintChanges = state.fingerprintChanges + (fpChanged ? 1 : 0);
	const cacheHitStreak = state.appliedFingerprint !== null && state.appliedFingerprint === fpAfter ? state.cacheHitStreak + 1 : 0;
	const patch = {
		baseSet,
		activeSet: finalSet,
		suspended,
		denied: new Set(userDenied),
		cooldownRemaining: cooldownNext,
		cacheHitStreak,
		fingerprintChanges,
		steps: state.steps + 1,
		lastStepKey: ctx.stepKey,
		needBaseResolve: false,
		basePoolVersion: pool.version,
		overBudget,
		appliedNames: finalNames,
		appliedFingerprint: fpAfter,
		promotedTools: new Set(state.promotedTools ?? []),
		feedbackActivated,
		effectiveToolBudget: openAdmission ? 0 : activeBudget,
		effectiveTokenBudget: openAdmission ? 0 : tokenBudget
	};
	if (state.feedbackQueue.length > 0) patch.feedbackQueue = nextQueue;
	if (manualActivated.size !== (state.manualActivated?.size ?? 0)) patch.manualActivated = manualActivated;
	const blockedCapped = blocked.slice(0, 20);
	if (changed || reasons.length > 0 || blockedCapped.length > 0) patch.lastChange = {
		step: state.steps + 1,
		reasons: [...reasons],
		blocked: blockedCapped,
		at: ctx.now
	};
	return {
		nextState: patch,
		changed,
		nextFingerprint: fpAfter,
		diff,
		reasons,
		blocked: blockedCapped,
		candidateCount: candidates.length,
		candidates,
		tokenEstimate: finalTokens,
		manualOnly,
		warnings
	};
}
// src/workspace/path.ts
function segmentsOf(path) {
	return path.split("/").filter((s) => s.length > 0);
}
function normalizeSegments(segs) {
	const out = [];
	for (const seg of segs) {
		if (seg === "." || seg === "") continue;
		if (seg === "..") {
			if (out.length > 0) out.pop();
			continue;
		}
		out.push(seg);
	}
	return out;
}
/**
* 规范化工作空间路径（纯函数，平台语义显式）：
* - 分隔符归一，折叠连续分隔符，`.`/`..` 规范（根锚点不弹出）
* - Windows 盘符 / UNC 大小写折叠（可配置），去尾斜杠（根除外）
* - 相对路径、空串、含 NUL → null（视为无事实，不抛错）
*/
function canonicalizeWorkspacePath(raw, opts = {}) {
	if (typeof raw !== "string") return null;
	let text = raw.trim();
	if (!text || text.includes("\0")) return null;
	if (text === "~" || text.startsWith("~/") || text.startsWith("~\\")) {
		if (!opts.homeDir) return null;
		const rest = text.slice(1).replace(/^[\\/]+/, "");
		text = opts.homeDir.replace(/[\\/]+$/, "") + (rest ? "/" + rest : "");
	}
	const unified = text.replace(/\\/g, "/");
	let root = "";
	let rest = "";
	let fold = opts.caseFold ?? false;
	if (/^[A-Za-z]:/.test(unified)) {
		const drive = unified.slice(0, 2);
		const after = unified.slice(2);
		if (after !== "" && !after.startsWith("/")) return null;
		root = fold ? drive.toLowerCase() : drive;
		rest = after;
		if (opts.caseFold === void 0) fold = true;
		if (fold) root = drive.toLowerCase();
	} else if (unified.startsWith("//")) {
		const segs = segmentsOf(unified);
		if (segs.length < 2) return null;
		root = `//${opts.caseFold === false ? segs[0] : segs[0].toLowerCase()}/${opts.caseFold === false ? segs[1] : segs[1].toLowerCase()}`;
		rest = "/" + segs.slice(2).join("/");
		fold = opts.caseFold === false ? false : true;
	} else if (unified.startsWith("/")) {
		root = "/";
		rest = unified;
	} else return null;
	const normalized = normalizeSegments(segmentsOf(rest));
	if (fold) for (let i = 0; i < normalized.length; i++) normalized[i] = normalized[i].toLowerCase();
	let canonical;
	if (root === "/") canonical = "/" + normalized.join("/");
	else if (root.startsWith("//")) canonical = normalized.length > 0 ? `${root}/${normalized.join("/")}` : root;
	else canonical = normalized.length > 0 ? `${root}/${normalized.join("/")}` : `${root}/`;
	const allSegments = root === "/" ? normalized : [...segmentsOf(root), ...normalized];
	const tailSegs = normalized.length > 0 ? normalized.slice(-2) : allSegments.slice(-2);
	const truncated = allSegments.length > tailSegs.length;
	let pathTail;
	if (root.startsWith("//")) pathTail = (truncated ? "…/" : "//") + tailSegs.join("/");
	else if (root === "/") pathTail = (truncated ? "…/" : "/") + tailSegs.join("/");
	else pathTail = truncated ? `…/${tailSegs.join("/")}` : canonical;
	return {
		canonical,
		pathTail,
		kind: "local"
	};
}
/** 构造规范键（host 维度用于远程执行主机）。 */
function makeWorkspaceKey(canonical, hostId) {
	if (hostId) return {
		kind: "host",
		hostId,
		canonical: canonical.canonical,
		pathTail: canonical.pathTail,
		key: `H:${hostId}:${canonical.canonical}`
	};
	return {
		kind: "local",
		canonical: canonical.canonical,
		pathTail: canonical.pathTail,
		key: `L:${canonical.canonical}`
	};
}
/** 解析规范键字符串（仅内部：store profile.key / session 绑定）。 */
function parseWorkspaceKey(key) {
	if (key.startsWith("L:")) return {
		kind: "local",
		canonical: key.slice(2)
	};
	if (key.startsWith("H:")) {
		const rest = key.slice(2);
		const idx = rest.indexOf(":");
		if (idx <= 0) return null;
		return {
			kind: "host",
			hostId: rest.slice(0, idx),
			canonical: rest.slice(idx + 1)
		};
	}
	return null;
}
/** 最近祖先目录的规范键（matchMode='nearest-ancestor' 用）。 */
function parentCanonical(canonical) {
	if (canonical.startsWith("//")) {
		const segs = segmentsOf(canonical);
		if (segs.length <= 2) return null;
		return `//${segs.slice(0, -1).join("/")}`;
	}
	if (/^[A-Za-z]:\//.test(canonical)) {
		const drive = canonical.slice(0, 2);
		const segs = segmentsOf(canonical.slice(2));
		if (segs.length === 0) return null;
		return segs.length === 1 ? `${drive}/` : `${drive}/${segs.slice(0, -1).join("/")}`;
	}
	if (canonical === "/") return null;
	const segs = segmentsOf(canonical);
	return segs.length <= 1 ? "/" : "/" + segs.slice(0, -1).join("/");
}
// src/workspace/manager-base.ts
/**
* 工作空间策略管理器：解析/合成/索引/持久化/自动拉取 的统一入口（12 A11/A13/A15/A16/A17）。
* 纯计算部分在 path/view/usage；本类只做编排与先落盘后提交。
*/
var WorkspaceManagerBase = class {
	opts;
	store = {
		revision: 0,
		profiles: [],
		index: /* @__PURE__ */ new Map(),
		degraded: "none"
	};
	observed = /* @__PURE__ */ new Map();
	usage;
	initPromise = null;
	/** v1.10：首次解析后冻结存储目录，热改 storeDir 需重启才切换，避免内存态与磁盘目录分裂。 */
	resolvedDataDir = null;
	/** v1.9：串行化所有写事务（PUT/DELETE/建议处理/自动拉取），避免并发 If-Match 双通过导致丢失更新。 */
	mutationChain = Promise.resolve();
	/** v1.17：宿主工作区按规范键投影 + 上次同步签名（避免高频轮询重建索引）。 */
	hostByKey = /* @__PURE__ */ new Map();
	hostSig = "";
	constructor(opts) {
		this.opts = opts;
		this.usage = new WorkspaceUsageTracker(() => this.dataDir());
	}
	runExclusive(task) {
		const run = this.mutationChain.then(task, task);
		this.mutationChain = run.then(() => void 0, () => void 0);
		return run;
	}
	dataDir() {
		if (this.resolvedDataDir === null) this.resolvedDataDir = resolveStoreDir(this.opts.getConfig().workspace.storeDir, this.opts.env);
		return this.resolvedDataDir;
	}
	/**
	* 幂等初始化（v1.8：缓存进行中的 Promise，消除并发 init/写入竞态；失败时清空以便重试）。
	*/
	init() {
		if (this.initPromise) return this.initPromise;
		const p = (async () => {
			const loaded = await loadWorkspaceStore(this.dataDir());
			await this.usage.load();
			this.store = {
				revision: 1,
				profiles: loaded.profiles,
				index: /* @__PURE__ */ new Map(),
				degraded: loaded.degraded
			};
			this.rebuildIndex();
			if (loaded.degraded !== "none") this.opts.audit({
				kind: "workspace_store_recovered",
				actor: "system",
				detail: { degraded: loaded.degraded }
			});
		})();
		this.initPromise = p.catch((err) => {
			this.initPromise = null;
			throw err;
		});
		return this.initPromise;
	}
	/** 测试用：同步注入状态（跳过磁盘）。 */
	resetForTest(profiles = [], degraded = "none") {
		this.initPromise = Promise.resolve();
		this.mutationChain = Promise.resolve();
		this.observed.clear();
		this.hostByKey = /* @__PURE__ */ new Map();
		this.hostSig = "";
		this.store = {
			revision: 1,
			profiles,
			index: /* @__PURE__ */ new Map(),
			degraded
		};
		this.rebuildIndex();
	}
	storeState() {
		return this.store;
	}
	profileByKey(key) {
		return this.store.profiles.find((p) => p.key === key) ?? null;
	}
	rebuildIndex(hostAlreadySynced = false) {
		if (!hostAlreadySynced) this.refreshHostCache();
		const entries = [];
		const seenKeys = /* @__PURE__ */ new Set();
		for (const prof of this.store.profiles) {
			seenKeys.add(prof.key);
			const parsed = parseWorkspaceKey(prof.key);
			const kind = parsed?.kind ?? "local";
			const canonical = parsed?.canonical ?? prof.key;
			const hostId = parsed?.hostId;
			const hostWorkspace = this.hostByKey.get(prof.key);
			entries.push({
				index: "",
				key: prof.key,
				pathTail: this.tailOf(canonical),
				displayName: prof.displayName && prof.displayName.length > 0 ? prof.displayName : hostWorkspace?.title || this.tailOf(canonical) || canonical,
				...hostId !== void 0 ? { hostId } : {},
				...hostWorkspace !== void 0 ? { hostWorkspace: { ...hostWorkspace } } : {},
				roots: [...prof.roots],
				canonical,
				kind,
				configured: true
			});
		}
		for (const [key, obs] of this.observed) {
			if (seenKeys.has(key)) continue;
			seenKeys.add(key);
			const hostWorkspace = this.hostByKey.get(key);
			entries.push({
				index: "",
				key,
				pathTail: obs.keyObj.pathTail,
				displayName: hostWorkspace?.title || obs.keyObj.pathTail,
				...obs.keyObj.hostId !== void 0 ? { hostId: obs.keyObj.hostId } : {},
				...hostWorkspace !== void 0 ? { hostWorkspace: { ...hostWorkspace } } : {},
				roots: [obs.keyObj.canonical],
				canonical: obs.keyObj.canonical,
				kind: obs.keyObj.kind,
				configured: false
			});
		}
		for (const [key, meta] of this.hostByKey) {
			if (seenKeys.has(key)) continue;
			seenKeys.add(key);
			const parsed = parseWorkspaceKey(key);
			if (!parsed) continue;
			const canon = canonicalizeWorkspacePath(parsed.canonical, { homeDir: this.opts.homeDir });
			entries.push({
				index: "",
				key,
				pathTail: canon?.pathTail ?? parsed.canonical,
				displayName: meta.title || canon?.pathTail || parsed.canonical,
				...parsed.hostId !== void 0 ? { hostId: parsed.hostId } : {},
				hostWorkspace: { ...meta },
				roots: [parsed.canonical],
				canonical: parsed.canonical,
				kind: parsed.kind,
				configured: false
			});
		}
		const sorted = sortProfilesByIndex(entries);
		const index = /* @__PURE__ */ new Map();
		sorted.forEach((entry, i) => {
			index.set(`w${i + 1}`, {
				...entry,
				index: `w${i + 1}`
			});
		});
		const sigOf = (e) => `${e.key}:${e.configured}:${e.displayName}:${e.hostWorkspace?.id ?? ""}:${e.hostWorkspace?.title ?? ""}:${e.hostWorkspace?.sessionCount ?? ""}:${(e.hostWorkspace?.sessions ?? []).map((s) => `${s.ref}:${s.presetId ?? ""}:${s.createdAt ?? ""}`).join(",")}`;
		const changed = [...index.entries()].map(([i, e]) => `${i}:${sigOf(e)}`).join("|") !== [...this.store.index.entries()].map(([i, e]) => `${i}:${sigOf(e)}`).join("|");
		this.store = {
			...this.store,
			index,
			revision: changed ? this.store.revision + 1 : this.store.revision
		};
	}
	/** 构建宿主工作区投影（不触发索引重建）。 */
	computeHostFacts() {
		const src = this.opts.hostWorkspaces;
		if (!src) return {
			sig: "",
			byKey: /* @__PURE__ */ new Map()
		};
		let facts = [];
		try {
			facts = src.read();
		} catch {
			facts = [];
		}
		const byKey = /* @__PURE__ */ new Map();
		for (const fact of facts) {
			const c = canonicalizeWorkspacePath(fact.path, { homeDir: this.opts.homeDir });
			if (!c) continue;
			const key = makeWorkspaceKey(c).key;
			if (byKey.has(key)) continue;
			const sessions = (fact.sessions ?? []).filter((s) => typeof s.ref === "string" && s.ref.length > 0).map((s) => ({
				ref: s.ref,
				...s.presetId ? { presetId: s.presetId } : {},
				...s.createdAt ? { createdAt: s.createdAt } : {}
			}));
			byKey.set(key, {
				id: fact.id,
				title: fact.title,
				sessionCount: fact.sessionCount,
				...sessions.length > 0 ? { sessions } : {},
				...fact.createdAt !== void 0 ? { createdAt: fact.createdAt } : {},
				...fact.updatedAt !== void 0 ? { updatedAt: fact.updatedAt } : {}
			});
		}
		return {
			sig: [...byKey.entries()].sort(([a], [b]) => cmpStr(a, b)).map(([key, meta]) => `${key}::${meta.id}::${meta.title}::${meta.sessionCount}::${meta.updatedAt ?? ""}::${(meta.sessions ?? []).map((s) => `${s.ref}:${s.presetId ?? ""}:${s.createdAt ?? ""}`).join(",")}`).join("\n"),
			byKey
		};
	}
	refreshHostCache() {
		const next = this.computeHostFacts();
		this.hostByKey = next.byKey;
		this.hostSig = next.sig;
	}
	/** v1.17：宿主工作区变化时按需重建索引；无变化时保持 revision 稳定。 */
	syncHostFacts() {
		if (!this.opts.hostWorkspaces) return;
		const next = this.computeHostFacts();
		if (next.sig === this.hostSig) return;
		this.hostByKey = next.byKey;
		this.hostSig = next.sig;
		this.rebuildIndex(true);
	}
	/** v1.17：宿主工作区同步能力与数量（/workspaces 与 /status 共用）。 */
	hostStatus() {
		this.syncHostFacts();
		let supported = false;
		try {
			supported = this.opts.hostWorkspaces?.supported() ?? false;
		} catch {
			supported = false;
		}
		return {
			supported,
			synced: this.hostByKey.size
		};
	}
	tailOf(canonical) {
		const c = canonicalizeWorkspacePath(canonical);
		if (c) return c.pathTail;
		return canonical;
	}
	/** 由宿主目录事实解析（12 A11 纯路径部分）；未启用或事实不可用 → inherit。 */
	resolveFact(raw, source, opts = {}) {
		const cfg = this.opts.getConfig();
		const pool = this.opts.getPool();
		const releasePrevious = (nextKey) => {
			if (opts.previousKey && opts.sessionId && opts.previousKey !== nextKey) this.releaseSessionAt(opts.previousKey, opts.sessionId);
		};
		if (!cfg.workspace.enabled || raw === null) {
			releasePrevious(null);
			return this.inherit(source, cfg, pool);
		}
		const canon = canonicalizeWorkspacePath(raw, { homeDir: this.opts.homeDir });
		if (!canon) {
			releasePrevious(null);
			return this.inherit(source, cfg, pool);
		}
		let keyObj = makeWorkspaceKey(canon, opts.hostId);
		if (cfg.workspace.matchMode === "nearest-ancestor" && this.profileByKey(keyObj.key) === null) {
			let cursor = parentCanonical(canon.canonical);
			let guard = 0;
			while (cursor !== null && guard < 64) {
				guard += 1;
				const parentKey = opts.hostId ? `H:${opts.hostId}:${cursor}` : `L:${cursor}`;
				if (this.profileByKey(parentKey) !== null) {
					const pc = canonicalizeWorkspacePath(cursor, { homeDir: this.opts.homeDir });
					if (pc) keyObj = makeWorkspaceKey(pc, opts.hostId);
					break;
				}
				cursor = parentCanonical(cursor);
			}
		}
		releasePrevious(keyObj.key);
		this.observe(keyObj, opts.sessionId);
		const prof = this.profileByKey(keyObj.key);
		const entry = this.entryByKey(keyObj.key);
		const index = entry?.index ?? null;
		const view = composeWorkspaceView(index, prof, this.store.revision, pool, cfg);
		const resolved = entry ? {
			index: entry.index,
			mode: prof?.mode ?? "inherit",
			source,
			...opts.hostId !== void 0 ? { hostId: opts.hostId } : {}
		} : null;
		return {
			key: keyObj,
			keyString: keyObj.key,
			index,
			entry,
			profile: prof,
			view,
			resolved,
			source: entry ? source : "none",
			degraded: false
		};
	}
	/**
	* v1.38：某工作空间的会话成员（宿主有序成员优先，其次仅网关观测会话；按 sessionRef 去重）。
	* 不返回原始 sessionId/路径；未找到工作空间索引时返回 null。
	*/
	workspaceSessionMembers(index) {
		this.syncHostFacts();
		const entry = this.entryByIndex(index);
		if (!entry) return null;
		const hostMeta = this.hostByKey.get(entry.key);
		const members = [];
		const seen = /* @__PURE__ */ new Set();
		for (const s of hostMeta?.sessions ?? []) {
			if (seen.has(s.ref)) continue;
			seen.add(s.ref);
			members.push({
				ref: s.ref,
				source: "host",
				...s.presetId ? { presetId: s.presetId } : {},
				...s.createdAt ? { createdAt: s.createdAt } : {}
			});
		}
		const obs = this.observed.get(entry.key);
		let observedCount = 0;
		if (obs) for (const sessionId of obs.sessions) {
			const ref = sessionRefOf(sessionId);
			if (!ref) continue;
			observedCount += 1;
			if (seen.has(ref)) continue;
			seen.add(ref);
			members.push({
				ref,
				source: "observed"
			});
		}
		return {
			index: entry.index,
			workspaceTitle: entry.displayName,
			...hostMeta ? { hostWorkspace: { ...hostMeta } } : {},
			members,
			observedCount
		};
	}
	/** v1.38：跨工作空间按 sessionRef 定位会话（宿主成员优先，其次网关观测记录）。 */
	locateSessionMember(ref) {
		this.syncHostFacts();
		for (const entry of this.store.index.values()) {
			const host = this.hostByKey.get(entry.key);
			const hit = host?.sessions?.find((s) => s.ref === ref);
			if (hit) return {
				ref,
				index: entry.index,
				workspaceTitle: entry.displayName,
				hostWorkspaceId: host.id,
				source: "host",
				...hit.presetId ? { presetId: hit.presetId } : {},
				...hit.createdAt ? { createdAt: hit.createdAt } : {}
			};
		}
		for (const [key, obs] of this.observed) for (const sessionId of obs.sessions) {
			if (sessionRefOf(sessionId) !== ref) continue;
			const entry = this.entryByKey(key);
			return {
				ref,
				index: entry?.index ?? null,
				...entry ? { workspaceTitle: entry.displayName } : {},
				source: "observed"
			};
		}
		return null;
	}
	inherit(source, cfg, pool) {
		return {
			key: null,
			keyString: null,
			index: null,
			entry: null,
			profile: null,
			view: composeWorkspaceView(null, null, this.store.revision, pool, cfg),
			resolved: null,
			source,
			degraded: true
		};
	}
};
// src/workspace/manager-view.ts
var WorkspaceManagerView = class extends WorkspaceManagerBase {
	observe(keyObj, sessionId) {
		const existing = this.observed.get(keyObj.key);
		if (existing) {
			if (sessionId) existing.sessions.add(sessionId);
			return;
		}
		this.observed.set(keyObj.key, {
			keyObj,
			sessions: new Set(sessionId ? [sessionId] : [])
		});
		if (this.profileByKey(keyObj.key) === null) this.rebuildIndex();
	}
	/**
	* v1.11：仅解绑指定工作空间观察项（用于目录切换），保留该会话在其他键上的观察关系。
	* v1.12：空观察项一律移除（已配置键由 profile 保证索引，不保留会制造“幽灵工作空间”）；
	* 仅在移除的是未配置键（索引条目随之消失）时重建索引。
	*/
	releaseSessionAt(key, sessionId) {
		const obs = this.observed.get(key);
		if (!obs || !obs.sessions.delete(sessionId)) return false;
		if (obs.sessions.size === 0) {
			this.observed.delete(key);
			if (this.profileByKey(key) === null) this.rebuildIndex();
		}
		return true;
	}
	releaseSession(sessionId) {
		const released = [];
		let indexChanged = false;
		for (const [key, obs] of this.observed) {
			if (!obs.sessions.delete(sessionId)) continue;
			released.push(key);
			if (obs.sessions.size === 0) {
				this.observed.delete(key);
				if (this.profileByKey(key) === null) indexChanged = true;
			}
		}
		if (indexChanged) this.rebuildIndex();
		return released;
	}
	entryByKey(key) {
		for (const entry of this.store.index.values()) if (entry.key === key) return entry;
		return null;
	}
	entryByIndex(index) {
		return this.store.index.get(index) ?? null;
	}
	sessionCountOf(key) {
		const obs = this.observed.get(key);
		const observedCount = obs?.sessions.size ?? 0;
		const hostMeta = this.hostByKey.get(key);
		const hostDeclared = hostMeta?.sessionCount ?? 0;
		if (!hostMeta?.sessions) return Math.max(observedCount, hostDeclared);
		const hostRefs = new Set(hostMeta.sessions.map((s) => s.ref));
		let extraObserved = 0;
		if (obs) {
			const seen = /* @__PURE__ */ new Set();
			for (const sessionId of obs.sessions) {
				const ref = sessionRefOf(sessionId);
				if (!ref || seen.has(ref)) continue;
				seen.add(ref);
				if (!hostRefs.has(ref)) extraObserved += 1;
			}
		}
		return Math.max(hostDeclared, hostRefs.size) + extraObserved;
	}
	viewFor(entry, prof) {
		return composeWorkspaceView(entry.index, prof, this.store.revision, this.opts.getPool(), this.opts.getConfig());
	}
	listWorkspaces() {
		this.syncHostFacts();
		const out = [];
		for (const entry of this.store.index.values()) {
			const prof = this.profileByKey(entry.key);
			out.push(projectSummary(entry, prof, this.viewFor(entry, prof), this.sessionCountOf(entry.key)));
		}
		return out;
	}
	getWorkspace(index) {
		this.syncHostFacts();
		const entry = this.entryByIndex(index);
		if (!entry) return null;
		const prof = this.profileByKey(entry.key);
		const view = this.viewFor(entry, prof);
		const cfg = this.opts.getConfig();
		const usage = this.usage.window(this.opts.now(), cfg.workspace.autoPull.windowDays, hashKey(entry.key));
		return projectDetail(entry, prof, view, this.opts.getPool(), cfg, usage, this.sessionCountOf(entry.key));
	}
	/** 保存前预览（12 A17，纯函数无 IO）。 */
	previewWorkspace(index, patchInput) {
		this.syncHostFacts();
		const cfg = this.opts.getConfig();
		const validation = validatePatch(patchInput, cfg, this.opts.getPool().names.length);
		if (!validation.ok || !validation.patch) return {
			ok: false,
			message: validation.message ?? "patch: invalid"
		};
		const entry = this.entryByIndex(index);
		if (!entry) return {
			ok: false,
			message: "workspace: not found"
		};
		const candidate = applyWorkspacePatch(this.profileByKey(entry.key), validation.patch, {
			key: entry.key,
			roots: [...entry.roots],
			now: this.opts.now(),
			defaultAutoPullMode: cfg.workspace.autoPull.mode
		});
		if (isProfileTooLarge(candidate)) return {
			ok: false,
			message: "patch: profile too large"
		};
		return {
			ok: true,
			preview: projectPreview(composeWorkspaceView(entry.index, candidate, this.store.revision + 1e5, this.opts.getPool(), cfg))
		};
	}
	async commitProfiles(nextProfiles, now) {
		const res = await persistWorkspaceStore(this.dataDir(), nextProfiles, now);
		if (!res.ok) {
			const code = res.reason === "store-too-large" || res.reason === "too-many-profiles" ? "GW-E-309" : "GW-E-611";
			this.opts.audit({
				kind: "workspace_store_error",
				actor: "system",
				reasonCode: code,
				detail: { reason: res.reason }
			});
			return {
				ok: false,
				code
			};
		}
		const wasDegraded = this.store.degraded !== "none";
		this.store = {
			revision: this.store.revision + 1,
			profiles: nextProfiles,
			index: this.store.index,
			degraded: "none"
		};
		this.rebuildIndex();
		if (wasDegraded) this.opts.audit({
			kind: "workspace_store_recovered",
			actor: "system",
			detail: { degraded: "repaired" }
		});
		return { ok: true };
	}
	async putWorkspace(index, patchInput, opts) {
		return this.runExclusive(async () => {
			await this.init();
			this.syncHostFacts();
			const cfg = this.opts.getConfig();
			const now = this.opts.now();
			const validation = validatePatch(patchInput, cfg, this.opts.getPool().names.length);
			if (!validation.ok || !validation.patch) return {
				ok: false,
				code: "GW-E-610"
			};
			const entry = this.entryByIndex(index);
			if (!entry) return {
				ok: false,
				code: "GW-E-612"
			};
			const prof = this.profileByKey(entry.key);
			if (prof) {
				if (opts.ifMatch !== prof.revision) return {
					ok: false,
					code: "GW-E-609",
					currentRevision: prof.revision
				};
			} else {
				if (opts.ifMatch !== 0) return {
					ok: false,
					code: "GW-E-609",
					currentRevision: 0
				};
				if (this.store.profiles.length >= cfg.workspace.maxWorkspaces) return {
					ok: false,
					code: "GW-E-309"
				};
			}
			const next = applyWorkspacePatch(prof, validation.patch, {
				key: entry.key,
				roots: [...entry.roots],
				now,
				defaultAutoPullMode: cfg.workspace.autoPull.mode
			});
			if (isProfileTooLarge(next)) return {
				ok: false,
				code: "GW-E-610"
			};
			const nextProfiles = prof ? this.store.profiles.map((p) => p.key === entry.key ? next : p) : [...this.store.profiles, next];
			const saved = await this.commitProfiles(nextProfiles, now);
			if (!saved.ok) return {
				ok: false,
				code: saved.code
			};
			const tighten = isTightening(prof, next);
			this.opts.audit({
				kind: "workspace_profile_changed",
				actor: "user",
				workspace: index,
				detail: {
					revision: next.revision,
					mode: next.mode,
					tighten
				}
			});
			const newEntry = this.entryByKey(entry.key);
			this.opts.onCommitted?.({
				key: entry.key,
				index: newEntry?.index ?? null,
				profile: next,
				prev: prof,
				tighten
			});
			const detail = newEntry ? this.getWorkspace(newEntry.index) : null;
			return {
				ok: true,
				...detail ? { detail } : {}
			};
		});
	}
	async deleteWorkspace(index, opts) {
		return this.runExclusive(async () => {
			await this.init();
			this.syncHostFacts();
			const now = this.opts.now();
			const entry = this.entryByIndex(index);
			if (!entry) return {
				ok: false,
				code: "GW-E-612"
			};
			const prof = this.profileByKey(entry.key);
			if (!prof) return {
				ok: false,
				code: "GW-E-612"
			};
			if (opts.ifMatch !== prof.revision) return {
				ok: false,
				code: "GW-E-609",
				currentRevision: prof.revision
			};
			const deletedSummary = projectSummary(entry, prof, this.viewFor(entry, prof), this.sessionCountOf(entry.key));
			const emptyObserved = this.observed.get(entry.key);
			const removedEmptyObserved = emptyObserved !== void 0 && emptyObserved.sessions.size === 0;
			if (removedEmptyObserved) this.observed.delete(entry.key);
			const nextProfiles = this.store.profiles.filter((p) => p.key !== entry.key);
			const saved = await this.commitProfiles(nextProfiles, now);
			if (!saved.ok) {
				if (removedEmptyObserved && emptyObserved) this.observed.set(entry.key, emptyObserved);
				return {
					ok: false,
					code: saved.code
				};
			}
			this.opts.audit({
				kind: "workspace_profile_changed",
				actor: "user",
				workspace: index,
				detail: {
					revision: 0,
					deleted: true
				}
			});
			const newEntry = this.entryByKey(entry.key);
			this.opts.onCommitted?.({
				key: entry.key,
				index: newEntry?.index ?? null,
				profile: null,
				prev: prof,
				tighten: true
			});
			const detail = newEntry ? this.getWorkspace(newEntry.index) : null;
			return {
				ok: true,
				...detail ? { detail } : { summary: deletedSummary }
			};
		});
	}
};
// src/workspace/manager.ts
var WorkspaceManager = class extends WorkspaceManagerView {
	async actWorkspaceSuggestion(index, toolName, action, opts) {
		return this.runExclusive(async () => {
			await this.init();
			this.syncHostFacts();
			if (action !== "accept" && action !== "dismiss") return {
				ok: false,
				code: "GW-E-610"
			};
			if (typeof toolName !== "string" || !TOOL_NAME_RE.test(toolName)) return {
				ok: false,
				code: "GW-E-610"
			};
			const cfg = this.opts.getConfig();
			const now = this.opts.now();
			const entry = this.entryByIndex(index);
			if (!entry) return {
				ok: false,
				code: "GW-E-612"
			};
			const prof = this.profileByKey(entry.key);
			if (!prof) return {
				ok: false,
				code: "GW-E-612"
			};
			if (opts.ifMatch !== prof.revision) return {
				ok: false,
				code: "GW-E-609",
				currentRevision: prof.revision
			};
			if (!prof.suggestions.some((s) => s.tool === toolName)) return {
				ok: false,
				code: "GW-E-610"
			};
			if (action === "accept" && prof.pinned.length >= effectivePinnedLimit(cfg.workspace.maxPinnedTools, this.opts.getPool().names.length) && !prof.pinned.some((p) => p.tool === toolName)) return {
				ok: false,
				code: "GW-E-309"
			};
			const next = action === "accept" ? (() => {
				const t = WorkspaceUsageTracker.withAcceptedSuggestion(prof, toolName, now);
				return {
					...t,
					suppressed: t.suppressed.filter((s) => s.tool !== toolName),
					updatedAt: now
				};
			})() : WorkspaceUsageTracker.withDismissSuggestion(prof, toolName, now, cfg.workspace.autoPull.cooldownDays);
			const nextProfiles = this.store.profiles.map((p) => p.key === entry.key ? next : p);
			const saved = await this.commitProfiles(nextProfiles, now);
			if (!saved.ok) return {
				ok: false,
				code: saved.code
			};
			this.opts.audit({
				kind: action === "accept" ? "auto_pull_suggestion_adopted" : "auto_pull_suggestion_dismissed",
				actor: "user",
				tool: toolName,
				workspace: index,
				detail: { revision: next.revision }
			});
			this.opts.onCommitted?.({
				key: entry.key,
				index: entry.index,
				profile: next,
				prev: prof,
				tighten: false
			});
			const detail = this.getWorkspace(this.entryByKey(entry.key)?.index ?? index);
			return {
				ok: true,
				...detail ? { detail } : {}
			};
		});
	}
	/**
	* 会话结束后的自动拉取评估（A15）：v1.9 先执行闲置自动常驻降级（idleDemoteDays，仅 source='auto'），
	* 再按模式写入 suggestions 或 auto 提升一个（受 maxPerWeek 与 maxPinnedTools 限制）。
	*/
	async evaluateAutoPull(keyString, _sessionId) {
		return this.runExclusive(async () => {
			await this.init();
			const prof = this.profileByKey(keyString);
			let entry = this.entryByKey(keyString);
			if (!prof || !entry) return {
				suggestions: 0,
				promoted: null,
				demoted: []
			};
			const cfg = this.opts.getConfig();
			const pool = this.opts.getPool();
			const now = this.opts.now();
			let current = prof;
			let demoted = [];
			const idle = this.usage.idleAutoDemote(prof, cfg, now);
			if (idle.length > 0) {
				const nextDemoted = WorkspaceUsageTracker.withIdleDemoted(prof, idle, now);
				if (nextDemoted !== prof) {
					if ((await this.commitProfiles(this.store.profiles.map((p) => p.key === keyString ? nextDemoted : p), now)).ok) {
						current = nextDemoted;
						demoted = idle;
						entry = this.entryByKey(keyString) ?? entry;
						this.opts.audit({
							kind: "auto_pull_demoted",
							actor: "policy",
							workspace: entry.index,
							detail: {
								count: idle.length,
								tools: idle.join(",").slice(0, 60)
							}
						});
						this.opts.onCommitted?.({
							key: keyString,
							index: entry.index,
							profile: nextDemoted,
							prev: prof,
							tighten: false
						});
					}
				}
			}
			const view = this.viewFor(entry, current);
			const outcome = this.usage.evaluate(view, current, pool, cfg, now);
			const refreshed = outcome.refreshed ?? [];
			const pruned = outcome.pruned ?? [];
			let suggestionsSaved = 0;
			let refreshedSaved = 0;
			let prunedSaved = 0;
			let suggestionCommitOk = true;
			const nextWithSugs = WorkspaceUsageTracker.withSuggestionChanges(current, outcome.suggestions, refreshed, pruned, now);
			if (nextWithSugs !== current) {
				if ((await this.commitProfiles(this.store.profiles.map((p) => p.key === keyString ? nextWithSugs : p), now)).ok) {
					current = nextWithSugs;
					suggestionsSaved = outcome.suggestions.length;
					refreshedSaved = refreshed.length;
					prunedSaved = pruned.length;
					for (const s of outcome.suggestions) this.opts.audit({
						kind: "auto_pull_suggested",
						actor: "policy",
						tool: s.tool,
						workspace: entry.index,
						detail: {
							calls: s.calls,
							sessions: s.sessions
						}
					});
					if (refreshedSaved > 0) this.opts.audit({
						kind: "auto_pull_suggestions_refreshed",
						actor: "policy",
						workspace: entry.index,
						detail: { count: refreshedSaved }
					});
					if (prunedSaved > 0) this.opts.audit({
						kind: "auto_pull_suggestions_pruned",
						actor: "policy",
						workspace: entry.index,
						detail: {
							count: prunedSaved,
							tools: pruned.join(",").slice(0, 60)
						}
					});
				} else suggestionCommitOk = false;
			}
			const meta = {
				...refreshedSaved > 0 ? { refreshed: refreshedSaved } : {},
				...prunedSaved > 0 ? { pruned: prunedSaved } : {}
			};
			if (outcome.promote && suggestionCommitOk) {
				const tool = outcome.promote;
				if (current.pinned.length < effectivePinnedLimit(cfg.workspace.maxPinnedTools, pool.names.length) && !current.pinned.some((p) => p.tool === tool)) {
					const next = {
						...current,
						pinned: [...current.pinned, {
							tool,
							source: "auto",
							since: now
						}],
						suggestions: current.suggestions.filter((s) => s.tool !== tool),
						revision: current.revision + 1,
						updatedAt: now
					};
					if ((await this.commitProfiles(this.store.profiles.map((p) => p.key === keyString ? next : p), now)).ok) {
						this.usage.recordPromotion(next, tool, now);
						this.opts.audit({
							kind: "auto_pull_promoted",
							actor: "policy",
							tool,
							workspace: entry.index,
							detail: { revision: next.revision }
						});
						this.opts.onCommitted?.({
							key: keyString,
							index: entry.index,
							profile: next,
							prev: current,
							tighten: false
						});
						const retention = cfg.workspace.autoPull.windowDays + 2;
						await this.usage.flush(now, retention);
						return {
							suggestions: suggestionsSaved,
							promoted: tool,
							demoted,
							...meta
						};
					}
				}
			}
			await this.usage.flush(now, cfg.workspace.autoPull.windowDays + 2);
			return {
				suggestions: suggestionsSaved,
				promoted: null,
				demoted,
				...meta
			};
		});
	}
	/** 当前状态下某工具的自动拉取资格（面板/explain 用）。 */
	autoPullModeOf(prof, cfg) {
		return prof?.autoPull.mode ?? cfg.workspace.autoPull.mode;
	}
};
// src/metrics/audit.ts
const SENSITIVE_KEYS = /* @__PURE__ */ new Set([
	"path",
	"canonical",
	"key",
	"workspaceKey",
	"roots",
	"raw",
	"__proto__",
	"constructor",
	"prototype"
]);
const MAX_DETAIL_KEYS = 32;
const MAX_QUERY_LIMIT = 500;
const MAX_EXPORT_EVENTS = 5e3;
const MAX_FACET_VALUES = 40;
function sanitize(detail) {
	if (!detail) return void 0;
	const out = {};
	let count = 0;
	for (const [k, v] of Object.entries(detail)) {
		if (count >= MAX_DETAIL_KEYS) break;
		if (k.length === 0 || k.length > 64 || SENSITIVE_KEYS.has(k)) continue;
		if (typeof v === "string") {
			out[k] = redactText(v, 80);
			count += 1;
		} else if (typeof v === "number" || typeof v === "boolean") {
			out[k] = v;
			count += 1;
		}
	}
	return Object.keys(out).length > 0 ? out : void 0;
}
function cloneEvent(e) {
	const detail = sanitize(e.detail);
	return {
		ts: e.ts,
		kind: e.kind,
		actor: e.actor,
		...e.tool !== void 0 ? { tool: e.tool } : {},
		...e.reasonCode !== void 0 ? { reasonCode: e.reasonCode } : {},
		...e.workspace !== void 0 ? { workspace: e.workspace } : {},
		...detail !== void 0 ? { detail } : {}
	};
}
function normText(value, max) {
	if (typeof value !== "string") return void 0;
	const s = value.trim().slice(0, max);
	return s.length > 0 ? s : void 0;
}
function normInt(value, min, max) {
	if (typeof value !== "number" || !Number.isFinite(value)) return void 0;
	return Math.max(min, Math.min(max, Math.floor(value)));
}
function eventSearchBlob(e) {
	const detail = e.detail ? JSON.stringify(e.detail) : "";
	return `${e.kind} ${e.actor} ${e.tool ?? ""} ${e.reasonCode ?? ""} ${e.workspace ?? ""} ${detail}`.toLowerCase();
}
function matchEvent(e, filter) {
	const kind = normText(filter.kind, 64);
	if (kind) {
		const k = kind.toLowerCase();
		const ek = e.kind.toLowerCase();
		if (!(k.endsWith(".") || k.endsWith("_") ? ek.startsWith(k) : ek === k || ek.startsWith(`${k}.`) || ek.startsWith(`${k}_`))) return false;
	}
	const tool = normText(filter.tool, 64);
	if (tool && (e.tool ?? "").toLowerCase() !== tool.toLowerCase()) return false;
	const actor = normText(filter.actor, 16);
	if (actor && e.actor !== actor) return false;
	const workspace = normText(filter.workspace, 64);
	if (workspace && (e.workspace ?? "").toLowerCase() !== workspace.toLowerCase()) return false;
	const reasonCode = normText(filter.reasonCode, 64);
	if (reasonCode && (e.reasonCode ?? "").toLowerCase() !== reasonCode.toLowerCase()) return false;
	const q = normText(filter.q, 128);
	if (q && !eventSearchBlob(e).includes(q.toLowerCase())) return false;
	const since = normInt(filter.since, -864e13, 864e13);
	if (since !== void 0 && e.ts < since) return false;
	const until = normInt(filter.until, -864e13, 864e13);
	if (until !== void 0 && e.ts > until) return false;
	return true;
}
function buildFacets(items) {
	const count = (pick) => {
		const map = /* @__PURE__ */ new Map();
		for (const e of items) {
			const v = pick(e);
			if (!v) continue;
			map.set(v, (map.get(v) ?? 0) + 1);
		}
		return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_FACET_VALUES).map(([value, n]) => ({
			value: value.slice(0, 64),
			count: n
		}));
	};
	return {
		kinds: count((e) => e.kind),
		actors: count((e) => e.actor),
		workspaces: count((e) => e.workspace),
		tools: count((e) => e.tool),
		reasonCodes: count((e) => e.reasonCode)
	};
}
/** CSV 单元转义：RFC 4180 引号转义 + 电子表格公式注入防护（= + - @ 及制表/回车前导加 '）。 */
function csvSafeCell(value) {
	let text = value === null || value === void 0 ? "" : typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" ? String(value) : JSON.stringify(value) ?? "";
	text = text.replace(/\0/g, "");
	if (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
	if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, "\"\"")}"`;
	return text;
}
function formatStamp(now) {
	try {
		return new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z").replace("T", "-");
	} catch {
		return "unknown";
	}
}
function cloneFacets(f) {
	return {
		kinds: f.kinds.map((x) => ({ ...x })),
		actors: f.actors.map((x) => ({ ...x })),
		workspaces: f.workspaces.map((x) => ({ ...x })),
		tools: f.tools.map((x) => ({ ...x })),
		reasonCodes: f.reasonCodes.map((x) => ({ ...x }))
	};
}
/** 审计环形缓冲：有界（maxEntries）、按天过期（retentionDays）、敏感字段剥离、查询/分面/导出。 */
var AuditLog = class {
	opts;
	items = [];
	dropped = 0;
	revision = 0;
	facetsCache = null;
	constructor(opts) {
		this.opts = opts;
	}
	push(event) {
		const full = {
			ts: event.ts ?? this.opts.now(),
			kind: event.kind,
			actor: event.actor,
			...event.tool !== void 0 ? { tool: event.tool } : {},
			...event.reasonCode !== void 0 ? { reasonCode: event.reasonCode } : {},
			...event.workspace !== void 0 ? { workspace: event.workspace } : {},
			...event.detail !== void 0 ? { detail: sanitize(event.detail) } : {}
		};
		if (full.detail === void 0) delete full.detail;
		this.items.push(full);
		this.revision += 1;
		this.facetsCache = null;
		const cutoff = this.opts.now() - this.opts.retentionDays() * 864e5;
		while (this.items.length > 0 && this.items[0].ts < cutoff) {
			this.items.shift();
			this.dropped += 1;
		}
		const max = this.opts.maxEntries();
		while (this.items.length > max) {
			this.items.shift();
			this.dropped += 1;
		}
		try {
			this.opts.onEvent?.(full);
		} catch {}
		try {
			this.opts.onChange?.();
		} catch {}
		return full;
	}
	/** v1.25：从持久化状态恢复审计环形缓冲（重新按当前留存策略收敛，不触发 onChange）。 */
	restore(events) {
		const cutoff = this.opts.now() - this.opts.retentionDays() * 864e5;
		const max = this.opts.maxEntries();
		const seen = /* @__PURE__ */ new Set();
		const restored = [];
		for (const e of events) {
			if (!e || typeof e.ts !== "number" || !Number.isFinite(e.ts) || e.ts < cutoff) continue;
			const clean = cloneEvent(e);
			const key = `${clean.ts}|${clean.kind}|${clean.actor}|${clean.tool ?? ""}|${clean.reasonCode ?? ""}`;
			if (seen.has(key)) continue;
			seen.add(key);
			restored.push(clean);
		}
		restored.sort((a, b) => a.ts - b.ts);
		this.items = restored.slice(-max);
		this.revision += 1;
		this.facetsCache = null;
		return this.items.length;
	}
	/** v1.25：导出全部审计事件副本（用于持久化）。 */
	allEvents() {
		return this.items.map(cloneEvent);
	}
	/** 最新在前；kind 可选前缀过滤（向后兼容 v1.16 及更早）。 */
	list(limit = 50, kind) {
		return this.query({
			limit,
			...kind !== void 0 ? { kind } : {}
		}).items;
	}
	filtered(filter) {
		const matched = [];
		for (const e of this.items) if (matchEvent(e, filter)) matched.push(e);
		if ((filter.order ?? "desc") === "desc") matched.reverse();
		return matched;
	}
	stats(matched) {
		return {
			stored: this.items.length,
			matched,
			dropped: this.dropped,
			retentionDays: this.opts.retentionDays(),
			maxEntries: this.opts.maxEntries()
		};
	}
	/** v1.17：服务端过滤/分页/统计/分面；分页上限 500，offset 上限 1e6。 */
	query(filter = {}) {
		const limit = normInt(filter.limit, 1, MAX_QUERY_LIMIT) ?? 50;
		const offset = normInt(filter.offset, 0, 1e6) ?? 0;
		const matched = this.filtered(filter);
		return {
			items: matched.slice(offset, offset + limit).map(cloneEvent),
			total: matched.length,
			offset,
			limit,
			stats: this.stats(matched.length),
			facets: cloneFacets(this.facets())
		};
	}
	/** v1.26：分面仅随审计事件集合变化，按 revision 缓存避免每次面板轮询重扫全量事件。 */
	facets() {
		if (this.facetsCache?.revision === this.revision) return this.facetsCache.facets;
		const facets = buildFacets(this.items);
		this.facetsCache = {
			revision: this.revision,
			facets
		};
		return facets;
	}
	/** v1.17：有界导出（最多 5000 条，最新在前），CSV 已做公式注入防护与引号转义。 */
	exportAudit(format, filter = {}) {
		const matched = this.filtered({
			...filter,
			offset: 0,
			limit: MAX_EXPORT_EVENTS
		});
		const exported = Math.min(matched.length, MAX_EXPORT_EVENTS);
		const events = matched.slice(0, exported).map(cloneEvent);
		const now = this.opts.now();
		const truncated = matched.length > exported;
		let content;
		if (format === "csv") {
			const lines = [[
				"ts",
				"time",
				"kind",
				"actor",
				"tool",
				"reasonCode",
				"workspace",
				"detail"
			].join(",")];
			for (const e of events) {
				let time = "";
				try {
					time = new Date(e.ts).toISOString();
				} catch {
					time = "";
				}
				lines.push([
					csvSafeCell(e.ts),
					csvSafeCell(time),
					csvSafeCell(e.kind),
					csvSafeCell(e.actor),
					csvSafeCell(e.tool ?? ""),
					csvSafeCell(e.reasonCode ?? ""),
					csvSafeCell(e.workspace ?? ""),
					csvSafeCell(e.detail ? JSON.stringify(e.detail) : "")
				].join(","));
			}
			content = lines.join("\r\n") + "\r\n";
		} else content = JSON.stringify({
			exportedAt: new Date(now).toISOString(),
			total: matched.length,
			exported,
			truncated,
			events
		}, null, 2);
		return {
			format,
			filename: `anicgate-audit-${formatStamp(now)}.${format}`,
			mime: format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8",
			content,
			total: matched.length,
			exported,
			truncated
		};
	}
	size() {
		return this.items.length;
	}
	droppedCount() {
		return this.dropped;
	}
};
// src/metrics/metrics.ts
/** 轻量指标：计数器 + 有界直方图（p50/p95 由最近样本近似）。 */
var Metrics = class Metrics {
	counters = /* @__PURE__ */ new Map();
	histograms = /* @__PURE__ */ new Map();
	static keyOf(name, labels) {
		if (!labels) return name;
		const parts = Object.keys(labels).sort().map((k) => `${k}=${labels[k]}`);
		return parts.length > 0 ? `${name}{${parts.join(",")}}` : name;
	}
	inc(name, labels, delta = 1) {
		const key = Metrics.keyOf(name, labels);
		this.counters.set(key, (this.counters.get(key) ?? 0) + delta);
	}
	observe(name, value) {
		const h = this.histograms.get(name) ?? {
			count: 0,
			sum: 0,
			min: Number.POSITIVE_INFINITY,
			max: Number.NEGATIVE_INFINITY,
			samples: []
		};
		h.count += 1;
		h.sum += value;
		if (value < h.min) h.min = value;
		if (value > h.max) h.max = value;
		h.samples.push(value);
		if (h.samples.length > 256) h.samples.shift();
		this.histograms.set(name, h);
	}
	counter(name) {
		return this.counters.get(name) ?? 0;
	}
	snapshot() {
		const out = {};
		for (const [k, v] of this.counters) out[k] = v;
		for (const [name, h] of this.histograms) {
			const sorted = [...h.samples].sort((a, b) => a - b);
			const pick = (q) => sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
			out[`${name}_count`] = h.count;
			out[`${name}_sum_ms`] = Math.round(h.sum * 100) / 100;
			out[`${name}_p50_ms`] = Math.round(pick(.5) * 100) / 100;
			out[`${name}_p95_ms`] = Math.round(pick(.95) * 100) / 100;
			out[`${name}_max_ms`] = Math.round(h.max * 100) / 100;
		}
		return out;
	}
};
// src/metrics/steps.ts
const CHURN_WINDOW = 20;
var StepBuffer = class {
	maxSize;
	threshold;
	now;
	items = [];
	flags = [];
	seq = 0;
	changeTotal = 0;
	warnTotal = 0;
	lastWarnStep = -1e400;
	constructor(maxSize, threshold, now) {
		this.maxSize = maxSize;
		this.threshold = threshold;
		this.now = now;
	}
	record(input, onChurn) {
		this.seq += 1;
		const max = Math.max(1, Math.min(1e4, Math.floor(this.maxSize())));
		const summary = {
			step: this.seq,
			at: this.now(),
			changed: input.changed,
			visible: Math.max(0, Math.floor(input.visible)),
			tokens: Math.max(0, Math.floor(input.tokens)),
			fingerprint: input.fingerprint.slice(0, 32),
			added: Math.max(0, Math.floor(input.added)),
			removed: Math.max(0, Math.floor(input.removed)),
			blocked: Math.max(0, Math.floor(input.blocked)),
			candidates: Math.max(0, Math.floor(input.candidates)),
			...input.workspace ? { workspace: input.workspace } : {}
		};
		this.items.push(summary);
		if (this.items.length > max) this.items.splice(0, this.items.length - max);
		this.flags.push(summary.changed ? 1 : 0);
		if (this.flags.length > CHURN_WINDOW) this.flags.shift();
		if (summary.changed) this.changeTotal += 1;
		if (this.flags.length === CHURN_WINDOW) {
			let changes = 0;
			for (const f of this.flags) changes += f;
			const threshold = Math.max(1, Math.floor(this.threshold()));
			if (changes > threshold && this.seq - this.lastWarnStep >= CHURN_WINDOW) {
				this.lastWarnStep = this.seq;
				this.warnTotal += 1;
				onChurn?.({
					step: this.seq,
					window: CHURN_WINDOW,
					changes,
					threshold
				});
			}
		}
		return summary;
	}
	recent(limit = 50) {
		const n = Math.max(1, Math.min(this.items.length, Math.floor(limit)));
		return this.items.slice(-n).map((s) => ({ ...s }));
	}
	stats() {
		let windowChanges = 0;
		for (const f of this.flags) windowChanges += f;
		return {
			recorded: this.seq,
			changes: this.changeTotal,
			churnWarnings: this.warnTotal,
			buffered: this.items.length,
			max: Math.max(1, Math.min(1e4, Math.floor(this.maxSize()))),
			threshold: Math.max(1, Math.floor(this.threshold())),
			windowChanges
		};
	}
};
// src/storage/state-codec.ts
const STATE_FILE = "gateway-state.json";
const STATE_BACKUP_FILE = "gateway-state.json.bak";
const MAX_SNAPSHOT_TOOLS = 2e4;
const MAX_AUDIT_DETAIL_KEYS = 32;
const MAX_POOL_DERIVED = 2e4;
const MAX_POOL_TOKENS = 4e4;
const MAX_LOAD_SESSIONS = 8192;
const STALE_TMP_MS = 6e5;
const TMP_PREFIX = ".gateway-state.";
const ADAPTIVE_DEBOUNCE_MAX_MS = 5e3;
function isRecord(v) {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}
function sanitizeCallCounts(v) {
	if (!Array.isArray(v) && !(v instanceof Map)) return [];
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	const iter = v instanceof Map ? v.entries() : v[Symbol.iterator]?.() ?? [];
	for (const item of iter) {
		if (!Array.isArray(item) || item.length !== 2) continue;
		const [name, count] = item;
		if (typeof name !== "string" || !TOOL_NAME_RE.test(name)) continue;
		if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) continue;
		if (seen.has(name) || out.length >= MAX_SNAPSHOT_TOOLS) continue;
		seen.add(name);
		out.push([name, Math.floor(count)]);
	}
	return out;
}
function sessionToSnapshot(state, callCounts, updatedAt) {
	return {
		agentId: state.agentId,
		updatedAt,
		startedAt: state.startedAt,
		baseSet: [...state.baseSet],
		activeSet: [...state.activeSet],
		suspended: [...state.suspended],
		denied: [...state.denied],
		feedbackQueue: [...state.feedbackQueue],
		promotedTools: [...state.promotedTools],
		deactivated: [...state.deactivated ?? /* @__PURE__ */ new Set()],
		manualActivated: [...state.manualActivated ?? /* @__PURE__ */ new Set()],
		feedbackActivated: [...state.feedbackActivated ?? /* @__PURE__ */ new Set()],
		workspaceKey: state.workspaceKey,
		workspaceRevision: state.workspaceRevision,
		pinnedSnapshot: [...state.pinnedSnapshot],
		steps: state.steps,
		lastStepKey: state.lastStepKey,
		appliedNames: state.appliedNames ? [...state.appliedNames] : null,
		appliedFingerprint: state.appliedFingerprint,
		cooldownRemaining: state.cooldownRemaining,
		cacheHitStreak: state.cacheHitStreak,
		fingerprintChanges: state.fingerprintChanges,
		effectiveToolBudget: state.effectiveToolBudget,
		effectiveTokenBudget: state.effectiveTokenBudget,
		adapterMode: state.adapterMode,
		callCounts: sanitizeCallCounts(callCounts)
	};
}
const SNAPSHOT_LIST_KEYS = [
	"baseSet",
	"activeSet",
	"suspended",
	"denied",
	"feedbackQueue",
	"promotedTools",
	"deactivated",
	"manualActivated",
	"feedbackActivated",
	"pinnedSnapshot"
];
const SNAPSHOT_NUMBER_KEYS = [
	"startedAt",
	"workspaceRevision",
	"steps",
	"cooldownRemaining",
	"cacheHitStreak",
	"fingerprintChanges",
	"effectiveToolBudget",
	"effectiveTokenBudget"
];
function isValidSessionSnapshot(v, now, ttlMs) {
	if (!isRecord(v)) return false;
	if (typeof v.agentId !== "string" || v.agentId.length === 0 || v.agentId.length > 512) return false;
	const updatedAt = v.updatedAt;
	if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt)) return false;
	if (ttlMs > 0 && updatedAt < now - ttlMs) return false;
	const arrOk = (x) => Array.isArray(x) && x.length <= MAX_SNAPSHOT_TOOLS && x.every((n) => typeof n === "string" && TOOL_NAME_RE.test(n));
	for (const key of SNAPSHOT_LIST_KEYS) if (!arrOk(v[key])) return false;
	if (v.appliedNames !== null && !arrOk(v.appliedNames)) return false;
	if (v.workspaceKey !== null && (typeof v.workspaceKey !== "string" || v.workspaceKey.length > 8192)) return false;
	if (v.lastStepKey !== null && (typeof v.lastStepKey !== "string" || v.lastStepKey.length > 128)) return false;
	if (v.appliedFingerprint !== null && (typeof v.appliedFingerprint !== "string" || v.appliedFingerprint.length > 128)) return false;
	if (v.adapterMode !== null && (typeof v.adapterMode !== "string" || v.adapterMode.length > 64)) return false;
	for (const key of SNAPSHOT_NUMBER_KEYS) if (typeof v[key] !== "number" || !Number.isFinite(v[key])) return false;
	if (!Array.isArray(v.callCounts) || v.callCounts.length > MAX_SNAPSHOT_TOOLS) return false;
	const seenCounts = /* @__PURE__ */ new Set();
	for (const pair of v.callCounts) {
		if (!Array.isArray(pair) || pair.length !== 2) return false;
		if (typeof pair[0] !== "string" || !TOOL_NAME_RE.test(pair[0])) return false;
		if (seenCounts.has(pair[0])) return false;
		seenCounts.add(pair[0]);
		if (typeof pair[1] !== "number" || !Number.isFinite(pair[1]) || pair[1] <= 0) return false;
	}
	return true;
}
/** v1.26：白名单投影，剥离未知字段并限制数组/计数字段，防止状态文件携带冗余数据进入内存。 */
function sanitizeSessionSnapshot(v, now, ttlMs) {
	if (!isValidSessionSnapshot(v, now, ttlMs)) return null;
	return {
		agentId: v.agentId,
		updatedAt: v.updatedAt,
		startedAt: v.startedAt,
		baseSet: [...v.baseSet],
		activeSet: [...v.activeSet],
		suspended: [...v.suspended],
		denied: [...v.denied],
		feedbackQueue: [...v.feedbackQueue],
		promotedTools: [...v.promotedTools],
		deactivated: [...v.deactivated],
		manualActivated: [...v.manualActivated],
		feedbackActivated: [...v.feedbackActivated],
		workspaceKey: v.workspaceKey,
		workspaceRevision: v.workspaceRevision,
		pinnedSnapshot: [...v.pinnedSnapshot],
		steps: v.steps,
		lastStepKey: v.lastStepKey,
		appliedNames: v.appliedNames ? [...v.appliedNames] : null,
		appliedFingerprint: v.appliedFingerprint,
		cooldownRemaining: v.cooldownRemaining,
		cacheHitStreak: v.cacheHitStreak,
		fingerprintChanges: v.fingerprintChanges,
		effectiveToolBudget: v.effectiveToolBudget,
		effectiveTokenBudget: v.effectiveTokenBudget,
		adapterMode: v.adapterMode,
		callCounts: sanitizeCallCounts(v.callCounts)
	};
}
/** 内容指纹（忽略 updatedAt）：用于跳过仅时间戳变化的重复快照写盘。 */
function snapshotDigest(s) {
	return JSON.stringify([
		s.agentId,
		s.startedAt,
		s.baseSet,
		s.activeSet,
		s.suspended,
		s.denied,
		s.feedbackQueue,
		s.promotedTools,
		s.deactivated,
		s.manualActivated,
		s.feedbackActivated,
		s.workspaceKey,
		s.workspaceRevision,
		s.pinnedSnapshot,
		s.steps,
		s.lastStepKey,
		s.appliedNames,
		s.appliedFingerprint,
		s.cooldownRemaining,
		s.cacheHitStreak,
		s.fingerprintChanges,
		s.effectiveToolBudget,
		s.effectiveTokenBudget,
		s.adapterMode,
		s.callCounts
	]);
}
const SENSITIVE_AUDIT_KEYS = /* @__PURE__ */ new Set([
	"path",
	"canonical",
	"key",
	"workspaceKey",
	"roots",
	"raw",
	"__proto__",
	"constructor",
	"prototype"
]);
function sanitizeAuditEvent(raw) {
	if (!isRecord(raw)) return null;
	const ts = raw.ts;
	const kind = raw.kind;
	const actor = raw.actor;
	if (typeof ts !== "number" || !Number.isFinite(ts)) return null;
	if (typeof kind !== "string" || kind.length === 0 || kind.length > 80) return null;
	if (actor !== "policy" && actor !== "user" && actor !== "guard" && actor !== "system") return null;
	const ev = {
		ts,
		kind: kind.slice(0, 80),
		actor
	};
	if (typeof raw.tool === "string" && raw.tool.length <= 80) ev.tool = raw.tool;
	if (typeof raw.reasonCode === "string" && raw.reasonCode.length <= 64) ev.reasonCode = raw.reasonCode;
	if (typeof raw.workspace === "string" && raw.workspace.length <= 80) ev.workspace = raw.workspace;
	if (isRecord(raw.detail)) {
		const detail = {};
		let keys = 0;
		for (const [k, value] of Object.entries(raw.detail)) {
			if (keys >= MAX_AUDIT_DETAIL_KEYS) break;
			if (k.length === 0 || k.length > 64 || SENSITIVE_AUDIT_KEYS.has(k)) continue;
			if (typeof value === "string") {
				detail[k] = value.slice(0, 80);
				keys += 1;
			} else if (typeof value === "number" || typeof value === "boolean") {
				detail[k] = value;
				keys += 1;
			}
		}
		if (Object.keys(detail).length > 0) ev.detail = detail;
	}
	return ev;
}
function sanitizePoolCache(raw) {
	if (!isRecord(raw)) return null;
	if (typeof raw.synonymsKey !== "string" || raw.synonymsKey.length > 65536) return null;
	if (!Array.isArray(raw.derived) || !Array.isArray(raw.tokens)) return null;
	const derived = [];
	for (const e of raw.derived.slice(0, MAX_POOL_DERIVED)) {
		if (!isRecord(e)) continue;
		if (typeof e.name !== "string" || !TOOL_NAME_RE.test(e.name)) continue;
		if (typeof e.key !== "string" || e.key.length > 8192) continue;
		if (!Array.isArray(e.tags) || !Array.isArray(e.keywords)) continue;
		const tags = e.tags.filter((t) => typeof t === "string" && t.length <= 64).slice(0, 16);
		const keywords = e.keywords.filter((k) => typeof k === "string" && k.length <= 48).slice(0, 64);
		derived.push({
			name: e.name,
			key: e.key,
			tags,
			keywords
		});
	}
	const tokens = [];
	for (const pair of raw.tokens.slice(0, MAX_POOL_TOKENS)) {
		if (!Array.isArray(pair) || pair.length !== 2) continue;
		const [digest, value] = pair;
		if (typeof digest !== "string" || digest.length < 8 || digest.length > 128 || typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
		tokens.push([digest, Math.floor(value)]);
	}
	return {
		synonymsKey: raw.synonymsKey,
		derived,
		tokens
	};
}
function checksumOf(schemaVersion, updatedAt, data) {
	return sha256Hex(canonicalize({
		schemaVersion,
		updatedAt,
		data
	}));
}
function parseStateFile(text, now, ttlMs) {
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isRecord(raw) || raw.schemaVersion !== 1) return null;
	if (typeof raw.updatedAt !== "number" || !Number.isFinite(raw.updatedAt)) return null;
	if (typeof raw.checksum !== "string" || !isRecord(raw.data)) return null;
	if (checksumOf(1, raw.updatedAt, raw.data) !== raw.checksum) return null;
	const sessionsRaw = raw.data.sessions;
	const auditRaw = raw.data.audit;
	const poolCacheRaw = raw.data.poolCache;
	if (!Array.isArray(sessionsRaw) || !Array.isArray(auditRaw)) return null;
	const sessions = [];
	const seenAgents = /* @__PURE__ */ new Set();
	for (const s of sessionsRaw.slice(0, MAX_LOAD_SESSIONS)) {
		const clean = sanitizeSessionSnapshot(s, now, ttlMs);
		if (!clean || seenAgents.has(clean.agentId)) continue;
		seenAgents.add(clean.agentId);
		sessions.push(clean);
	}
	return {
		sessions,
		poolCache: sanitizePoolCache(poolCacheRaw),
		audit: auditRaw.map(sanitizeAuditEvent).filter((e) => e !== null).slice(-2e4)
	};
}
// src/storage/state-store.ts
/** v1.25：插件状态持久化（会话快照 / 工具池元数据缓存 / 审计事件），单一原子 JSON 文件 + .bak。 */
async function readSafe(path) {
	try {
		const st = await promises.lstat(path);
		if (!st.isFile() || st.isSymbolicLink() || st.size > 8388608) return null;
		const buf = await promises.readFile(path);
		if (buf.length > 8388608) return null;
		return buf.toString("utf8");
	} catch {
		return null;
	}
}
const STALE_TMP_RE = /^\.gateway-state\.\d+\.[a-z0-9]+\.tmp$/;
var StateStore = class {
	opts;
	loaded = false;
	loadPromise = null;
	loadResult = {
		loaded: false,
		degraded: "none",
		sessions: 0
	};
	sessions = /* @__PURE__ */ new Map();
	sessionDigests = /* @__PURE__ */ new Map();
	poolCache = null;
	audit = [];
	auditProvider = null;
	dirty = false;
	timer = null;
	flushing = null;
	mainKnownValid = false;
	lastWriteMs = 0;
	statsData = {
		writes: 0,
		writeFailures: 0,
		coalesced: 0,
		lastWriteMs: 0,
		bytes: 0
	};
	constructor(opts) {
		this.opts = opts;
	}
	get enabledDir() {
		return this.opts.dir;
	}
	load() {
		if (this.loadPromise) return this.loadPromise;
		this.loadPromise = this.doLoad();
		return this.loadPromise;
	}
	async doLoad() {
		this.loaded = true;
		const now = this.opts.now();
		const ttlMs = this.opts.ttlMs();
		const mainText = await readSafe(join(this.opts.dir, STATE_FILE));
		const bakText = await readSafe(join(this.opts.dir, STATE_BACKUP_FILE));
		let data = null;
		let degraded = "none";
		let mainValid = false;
		if (mainText !== null) {
			data = parseStateFile(mainText, now, ttlMs);
			if (data) mainValid = true;
		}
		if (!data && bakText !== null) {
			data = parseStateFile(bakText, now, ttlMs);
			if (data) degraded = "backup";
		}
		if (!data && (mainText !== null || bakText !== null)) degraded = "reset";
		this.mainKnownValid = mainValid;
		if (data) {
			for (const s of data.sessions) {
				this.sessions.set(s.agentId, s);
				this.sessionDigests.set(s.agentId, snapshotDigest(s));
			}
			this.poolCache = data.poolCache;
			this.audit = data.audit;
			this.pruneSnapshots();
		}
		this.loadResult = {
			loaded: true,
			degraded,
			sessions: this.sessions.size
		};
		await this.cleanupStaleTmp();
		return this.loadResult;
	}
	async cleanupStaleTmp() {
		try {
			const names = await promises.readdir(this.opts.dir);
			const cutoff = Date.now() - STALE_TMP_MS;
			for (const name of names) {
				if (!name.startsWith(".gateway-state.") || !STALE_TMP_RE.test(name)) continue;
				const path = join(this.opts.dir, name);
				try {
					const st = await promises.lstat(path);
					if (!st.isFile() || st.isSymbolicLink()) continue;
					if (st.mtimeMs >= cutoff) continue;
					await promises.rm(path, { force: true });
				} catch {}
			}
		} catch {}
	}
	loadResultInfo() {
		return this.loadResult;
	}
	stats() {
		return {
			...this.statsData,
			lastWriteMs: this.lastWriteMs
		};
	}
	getSession(agentId) {
		return this.sessions.get(agentId);
	}
	putSession(snapshot) {
		if (!isValidSessionSnapshot(snapshot, 0, 0)) return false;
		const prev = this.sessions.get(snapshot.agentId);
		const digest = snapshotDigest(snapshot);
		if (prev && this.sessionDigests.get(snapshot.agentId) === digest) {
			if (prev.updatedAt !== snapshot.updatedAt) this.sessions.set(snapshot.agentId, {
				...prev,
				updatedAt: snapshot.updatedAt
			});
			return false;
		}
		this.sessions.set(snapshot.agentId, snapshot);
		this.sessionDigests.set(snapshot.agentId, digest);
		this.pruneSnapshots();
		this.markDirty();
		return true;
	}
	deleteSession(agentId) {
		this.sessionDigests.delete(agentId);
		if (!this.sessions.delete(agentId)) return;
		this.markDirty();
	}
	pruneSnapshots() {
		const now = this.opts.now();
		const ttlMs = this.opts.ttlMs();
		for (const [id, snap] of this.sessions) if (ttlMs > 0 && snap.updatedAt < now - ttlMs) {
			this.sessions.delete(id);
			this.sessionDigests.delete(id);
		}
		const max = Math.max(1, this.opts.maxSnapshots());
		if (this.sessions.size <= max) return;
		const ordered = [...this.sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt);
		for (const snap of ordered.slice(max)) {
			this.sessions.delete(snap.agentId);
			this.sessionDigests.delete(snap.agentId);
		}
	}
	setPoolCache(cache) {
		this.poolCache = cache;
		this.markDirty();
	}
	getPoolCache() {
		return this.poolCache;
	}
	setAudit(events) {
		this.audit = events.slice(-2e4).map((e) => ({ ...e }));
		this.markDirty();
	}
	/** v1.25：按需拉取审计事件（避免每次审计 push 都复制整表）；空 provider 表示不持久化审计。 */
	setAuditProvider(provider) {
		this.auditProvider = provider;
	}
	/** 标记状态为脏并安排防抖落盘（owner 已完成内存态同步时调用）。 */
	touch() {
		if (!this.loaded) return;
		this.markDirty();
	}
	getAudit() {
		return this.audit.map((e) => ({
			...e,
			...e.detail ? { detail: { ...e.detail } } : {}
		}));
	}
	markDirty() {
		this.dirty = true;
		this.schedule();
	}
	schedule() {
		if (this.timer) return;
		const base = Math.max(50, this.opts.debounceMs());
		const adaptive = this.lastWriteMs > 0 ? Math.min(ADAPTIVE_DEBOUNCE_MAX_MS, Math.max(base, Math.ceil(this.lastWriteMs * 3))) : base;
		this.timer = setTimeout(() => {
			this.timer = null;
			this.flush().catch(() => {});
		}, adaptive);
		if (typeof this.timer.unref === "function") this.timer.unref();
	}
	buildData() {
		let audit = this.audit;
		if (this.auditProvider) try {
			audit = this.auditProvider();
		} catch {
			audit = this.audit;
		}
		return {
			sessions: [...this.sessions.values()].sort((a, b) => a.updatedAt - b.updatedAt),
			poolCache: this.poolCache,
			audit: audit.slice(-2e4)
		};
	}
	flush() {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		if (this.flushing) {
			if (this.dirty) this.statsData.coalesced += 1;
			return this.flushing;
		}
		if (!this.dirty) return Promise.resolve();
		this.flushing = this.drainFlush().finally(() => {
			this.flushing = null;
		});
		return this.flushing;
	}
	async drainFlush() {
		let failed = null;
		while (this.dirty) {
			this.dirty = false;
			const data = this.buildData();
			const updatedAt = this.opts.now();
			const started = performance$1.now();
			const ok = await this.write(data, updatedAt);
			this.lastWriteMs = Math.round((performance$1.now() - started) * 100) / 100;
			this.statsData.lastWriteMs = this.lastWriteMs;
			if (!ok) {
				this.statsData.writeFailures += 1;
				this.dirty = true;
				this.schedule();
				failed = /* @__PURE__ */ new Error("state_persist_failed");
				try {
					this.opts.onWriteFailed?.(this.statsData.writeFailures);
				} catch {}
				break;
			}
			this.statsData.writes += 1;
		}
		if (failed) throw failed;
	}
	async write(data, updatedAt) {
		const mainPath = join(this.opts.dir, STATE_FILE);
		const bakPath = join(this.opts.dir, STATE_BACKUP_FILE);
		const tmpPath = join(this.opts.dir, `${TMP_PREFIX}${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
		try {
			const envelope = {
				schemaVersion: 1,
				updatedAt,
				data,
				checksum: checksumOf(1, updatedAt, data)
			};
			const text = JSON.stringify(envelope);
			const bytes = Buffer.byteLength(text, "utf8");
			if (bytes > 8388608) return false;
			await promises.mkdir(this.opts.dir, {
				recursive: true,
				mode: 448
			});
			try {
				const dst = await promises.lstat(this.opts.dir);
				if (!dst.isDirectory() || dst.isSymbolicLink()) return false;
			} catch {
				return false;
			}
			await promises.chmod(this.opts.dir, 448).catch(() => {});
			const fh = await promises.open(tmpPath, "wx", 384);
			try {
				await fh.writeFile(text, "utf8");
				await fh.sync();
			} finally {
				await fh.close();
			}
			if (this.mainKnownValid) try {
				try {
					const bst = await promises.lstat(bakPath);
					if (bst.isSymbolicLink() || !bst.isFile()) await promises.rm(bakPath, { force: true });
				} catch {}
				await promises.copyFile(mainPath, bakPath);
				await promises.chmod(bakPath, 384).catch(() => {});
			} catch {}
			await promises.rename(tmpPath, mainPath);
			await promises.chmod(mainPath, 384).catch(() => {});
			this.mainKnownValid = true;
			this.statsData.bytes = bytes;
			return true;
		} catch {
			await promises.rm(tmpPath, { force: true }).catch(() => {});
			return false;
		}
	}
};
// src/gateway/core-base.ts
var GatewayCoreBase = class {
	apiVersion = API_VERSION;
	cfg;
	auditLog;
	metrics = new Metrics();
	/** v1.27：统一结构化日志（级别/脱敏/限流/环形缓冲）。 */
	log;
	/** v1.27：步骤摘要环形缓冲与 churn 告警（GW-FR-011）。 */
	stepBuffer;
	errors = /* @__PURE__ */ new Map();
	pool;
	sessions;
	workspace;
	/** v1.39：会话级最小工具集覆盖存储（session-toolsets.json）。 */
	sessionToolsets = new SessionToolsetStore();
	adapter;
	now;
	toolsSource;
	/** v1.22：宿主各 Agent Preset 作用域直接可见的工具名（由异步采集刷新）。 */
	hostPresetTools = {};
	hostRootTools = /* @__PURE__ */ new Set();
	resolvePresetId;
	/** v1.8：deferLoading 为观测能力位，观察到宿主工具声明后置 true。 */
	capabilities;
	deferredSeen = /* @__PURE__ */ new Set();
	guidanceUnreadableSeen = /* @__PURE__ */ new Set();
	hostOn;
	/** v1.42：插件级唯一全局 tools/pre-execute 订阅 disposer（hot reload/dispose 时释放）。 */
	hostPreExecuteDisposer = null;
	agentRefs = /* @__PURE__ */ new Map();
	lastDecisions = /* @__PURE__ */ new Map();
	views = /* @__PURE__ */ new Map();
	/** v1.19：宿主已安装插件目录（由 index.ts 从 pluginInventory/bundles/loader 动态采集）。 */
	hostPluginCatalog = emptyHostPluginCatalog();
	configRevision = 1;
	poolVersionChecked = -1;
	/** v1.13：未观测到 tools/change 时的每步快照轮询兜底（GW-FR-001 / 12 A1，50 ms 节流）。 */
	toolsChangeSeen = false;
	toolsPollAt = null;
	usageCounter = 0;
	inited = null;
	cfgApplyHook;
	configUpdatedHooks = [];
	adapterDegraded = false;
	degradedReason;
	nextProbeAt = 0;
	probeAttempt = 0;
	/** v1.10：生命周期静默门禁 —— dispose 后拒绝新任务，并等待在途任务/写盘收敛。 */
	disposed = false;
	disposePromise = null;
	pendingTasks = /* @__PURE__ */ new Set();
	/** v1.25：状态持久化存储（stateDir 缺省时为 null，所有写盘路径自动降级为纯内存）。 */
	stateStore;
	/** v1.28：持久化存储实际完成加载尝试（成功或降级失败）；禁用态保持 false，支持运行期热启用后加载。 */
	persistenceLoaded = false;
	persistenceLoading = null;
	stateStoreDegraded = "none";
	disposeBudgetMs;
	poolCacheTimer = null;
	constructor(opts = {}) {
		this.now = opts.now ?? (() => Date.now());
		this.capabilities = { ...opts.capabilities ?? DEFAULT_CAPS };
		this.hostOn = opts.hostOn;
		this.resolvePresetId = opts.resolvePresetId;
		this.disposeBudgetMs = Math.max(20, Math.min(8e3, Math.floor(opts.disposeBudgetMs ?? 4e3)));
		this.adapter = opts.adapter ?? new HostAdapter();
		const normalized = normalizeConfig(opts.config ?? {});
		this.cfg = normalized.config;
		this.log = opts.logger ?? new GatewayLogger({
			...opts.logSink ? { sink: opts.logSink } : {},
			now: this.now,
			infoEnabled: () => this.cfg.audit.logToHost
		});
		this.stepBuffer = new StepBuffer(() => this.cfg.metrics.stepBufferSize, () => this.cfg.metrics.churnWarnPer20Steps, this.now);
		const initErrors = normalized.errors;
		if (typeof opts.initialConfigRevision === "number" && Number.isFinite(opts.initialConfigRevision) && opts.initialConfigRevision >= 1) this.configRevision = Math.floor(opts.initialConfigRevision);
		this.cfgApplyHook = opts.applyConfig;
		this.auditLog = new AuditLog({
			now: this.now,
			maxEntries: () => this.cfg.audit.maxEntries,
			retentionDays: () => this.cfg.audit.retentionDays,
			onEvent: (ev) => {
				if (!this.cfg.audit.logToHost) return;
				if (ev.kind !== "active_set_changed") this.log.info("audit", {
					kind: ev.kind,
					...ev.tool ? { tool: ev.tool } : {},
					...ev.reasonCode ? { reason: ev.reasonCode } : {},
					...ev.workspace ? { workspace: ev.workspace } : {}
				});
				opts.onAudit?.(ev);
			},
			onChange: () => this.scheduleStatePersist()
		});
		this.pool = new PoolRegistry(this.cfg, {
			now: this.now,
			onAudit: (ev) => this.auditLog.push(ev),
			onCacheDirty: () => this.schedulePoolCachePersist()
		});
		this.stateStore = opts.stateDir ? new StateStore({
			dir: opts.stateDir,
			now: this.now,
			debounceMs: () => this.cfg.persistence.flushDebounceMs,
			ttlMs: () => this.cfg.persistence.sessionTtlHours * 36e5,
			maxSnapshots: () => this.cfg.persistence.maxSessionSnapshots,
			onWriteFailed: (failures) => {
				this.recordError("state_store_write", /* @__PURE__ */ new Error("state_persist_failed"), void 0);
				this.log.warn("state_write_failed", { failures }, { throttleKey: "state_write_failed" });
			}
		}) : null;
		for (const e of initErrors) this.auditLog.push({
			kind: "config_invalid",
			actor: "system",
			reasonCode: "GW-E-601",
			detail: { path: e.slice(0, 60) }
		});
		this.sessions = new SessionStore({
			maxSessions: () => this.cfg.maxSessions,
			now: this.now,
			onEvict: (entry) => this.cleanupEntry(entry, "evicted")
		});
		this.workspace = new WorkspaceManager({
			getConfig: () => this.cfg,
			getPool: () => this.pool.current(),
			now: this.now,
			audit: (ev) => this.auditLog.push(ev),
			onCommitted: (evt) => this.onWorkspaceCommitted(evt),
			env: opts.env,
			homeDir: opts.homeDir,
			hostWorkspaces: opts.hostWorkspaces
		});
		this.toolsSource = opts.toolsSource;
		if (this.hostOn) try {
			const dispose = this.hostOn("tools/pre-execute", ((exec, next) => this.handleHostPreExecute(exec, next)));
			this.hostPreExecuteDisposer = typeof dispose === "function" ? dispose : null;
		} catch (err) {
			this.capabilities.preExecute = false;
			this.metrics.inc("pre_execute_subscribe_failed_total");
			this.recordError("pre_execute_subscribe", err);
		}
	}
	/** v1.42：释放插件级全局 pre-execute 监听，确保热重载/退出不留残余回调。 */
	disposeHostPreExecute() {
		const dispose = this.hostPreExecuteDisposer;
		this.hostPreExecuteDisposer = null;
		if (!dispose) return;
		try {
			dispose();
		} catch (err) {
			this.metrics.inc("hook_dispose_failed_total");
			this.recordError("pre_execute_dispose", err);
		}
	}
	/** v1.39：从独立覆盖存储读取会话 delta（不存在时返回继承默认 revision 0）。 */
	sessionOverrideOf(ref) {
		const e = this.sessionToolsets.view(ref);
		return {
			mode: e.mode,
			revision: e.revision,
			added: e.added,
			removed: e.removed
		};
	}
	init() {
		if (!this.inited) this.inited = (async () => {
			await this.initPersistence();
			await this.workspace.init();
			try {
				await this.sessionToolsets.load(this.workspace.dataDir());
			} catch (err) {
				this.recordError("session_toolset_store", err);
				this.log.warn("session_toolset_store_failed", { error: redactText(err, 80) }, { throttleKey: "session_toolset_store" });
			}
		})().catch((err) => {
			this.metrics.inc("workspace_init_failed_total");
			this.recordError("workspace_init", err);
			this.auditLog.push({
				kind: "workspace_init_failed",
				actor: "system",
				detail: { error: redactText(err, 60) }
			});
			this.inited = null;
		});
		return this.inited;
	}
	/**
	* v1.28：持久化加载入口（幂等，不抛错）。
	* - 禁用态直接返回且不置 loaded：运行期经 patchConfig 热启用时可再次进入并真正从磁盘加载；
	* - 并发调用复用同一在途 Promise，避免重复读盘/重复恢复。
	*/
	initPersistence() {
		if (!this.stateStore) return Promise.resolve();
		if (!this.cfg.persistence.enabled) return Promise.resolve();
		if (this.persistenceLoaded) return Promise.resolve();
		if (this.persistenceLoading) return this.persistenceLoading;
		this.persistenceLoading = this.loadPersistence().finally(() => {
			this.persistenceLoading = null;
		});
		return this.persistenceLoading;
	}
	async loadPersistence() {
		const store = this.stateStore;
		if (!store) return;
		try {
			const res = await store.load();
			this.persistenceLoaded = true;
			this.stateStoreDegraded = res.degraded;
			if (res.degraded !== "none") {
				this.metrics.inc("state_store_degraded_total");
				this.auditLog.push({
					kind: "state_store_degraded",
					actor: "system",
					detail: {
						degraded: res.degraded,
						sessions: res.sessions
					}
				});
			}
			if (this.cfg.persistence.cacheEnabled) {
				const cache = store.getPoolCache();
				if (cache) this.pool.loadCache(cache);
			}
			if (this.cfg.persistence.auditEnabled) {
				const restored = this.auditLog.restore(store.getAudit());
				if (restored > 0) this.metrics.inc("audit_restored_total", void 0, restored);
			}
			const loadedAudit = store.getAudit();
			store.setAuditProvider(() => {
				if (!this.cfg.persistence.enabled) return [];
				if (this.cfg.persistence.auditEnabled) return this.auditLog.allEvents();
				return loadedAudit;
			});
			const live = this.sessions.list();
			for (const entry of live) {
				entry.runtime.restoreChecked = true;
				this.persistSessionEntry(entry);
			}
			if (res.loaded) this.metrics.inc("state_store_loaded_total", void 0, res.sessions);
		} catch (err) {
			this.persistenceLoaded = true;
			this.stateStoreDegraded = "reset";
			this.metrics.inc("state_store_load_failed_total");
			this.recordError("state_store_load", err);
		}
	}
	/** v1.25：审计/会话状态变化 → 防抖落盘（未加载完成前不写，避免覆盖磁盘旧状态）。 */
	scheduleStatePersist() {
		if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return;
		this.stateStore.touch();
	}
	/** v1.25：池元数据/token 缓存变化 → 更新状态存储并防抖落盘。 */
	schedulePoolCachePersist() {
		if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return;
		if (!this.cfg.persistence.cacheEnabled) return;
		if (this.poolCacheTimer) return;
		this.poolCacheTimer = setTimeout(() => {
			this.poolCacheTimer = null;
			if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return;
			if (!this.cfg.persistence.cacheEnabled) return;
			try {
				this.stateStore.setPoolCache(this.pool.exportCache());
			} catch (err) {
				this.metrics.inc("pool_cache_persist_failed_total");
				this.recordError("pool_cache_persist", err);
			}
		}, 50);
		if (typeof this.poolCacheTimer.unref === "function") this.poolCacheTimer.unref();
	}
	persistSessionEntry(entry) {
		if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return;
		try {
			const snap = sessionToSnapshot(entry.state, entry.runtime.callCounts, this.now());
			this.stateStore.putSession(snap);
		} catch (err) {
			this.metrics.inc("session_persist_failed_total");
			this.recordError("session_persist", err);
		}
	}
	/** v1.25：会话首次创建时尝试从持久化快照恢复状态（内存淘汰/热重载/重启续跑闭环）。 */
	restoreSessionIfPossible(entry) {
		const rt = entry.runtime;
		if (rt.restoreChecked) return;
		if (!this.stateStore || !this.persistenceLoaded || !this.cfg.persistence.enabled) return;
		rt.restoreChecked = true;
		const snap = this.stateStore.getSession(entry.agentId);
		if (!snap) return;
		const ttlMs = this.cfg.persistence.sessionTtlHours * 36e5;
		if (!isValidSessionSnapshot(snap, this.now(), ttlMs)) return;
		const st = entry.state;
		st.baseSet = [...snap.baseSet];
		st.activeSet = new Set(snap.activeSet);
		st.suspended = new Set(snap.suspended);
		st.denied = new Set(snap.denied);
		st.feedbackQueue = [...snap.feedbackQueue];
		st.promotedTools = new Set(snap.promotedTools);
		st.deactivated = new Set(snap.deactivated);
		st.manualActivated = new Set(snap.manualActivated);
		st.feedbackActivated = new Set(snap.feedbackActivated);
		st.workspaceKey = snap.workspaceKey;
		st.workspaceRevision = snap.workspaceRevision;
		st.pinnedSnapshot = [...snap.pinnedSnapshot];
		st.steps = snap.steps;
		st.lastStepKey = snap.lastStepKey;
		st.appliedNames = snap.appliedNames ? [...snap.appliedNames] : null;
		st.appliedFingerprint = snap.appliedFingerprint;
		st.cooldownRemaining = snap.cooldownRemaining;
		st.cacheHitStreak = snap.cacheHitStreak;
		st.fingerprintChanges = snap.fingerprintChanges;
		st.effectiveToolBudget = snap.effectiveToolBudget;
		st.effectiveTokenBudget = snap.effectiveTokenBudget;
		st.adapterMode = snap.adapterMode;
		st.needBaseResolve = true;
		st.basePoolVersion = -1;
		rt.callCounts = new Map(snap.callCounts.map(([name, count]) => [name, count]));
		rt.restoredFromDisk = true;
		this.metrics.inc("session_restored_total");
		try {
			this.auditLog.push({
				kind: "session_restored",
				actor: "system",
				detail: {
					steps: snap.steps,
					active: snap.activeSet.length
				}
			});
		} catch {}
	}
	/** v1.10：冷启动预热/面板桥等待存储加载完成（幂等，不抛错）；v1.28：同时等待持久化热启用加载完成。 */
	async ready() {
		await this.init();
		await this.initPersistence();
	}
	track(task) {
		this.pendingTasks.add(task);
		const remove = () => {
			this.pendingTasks.delete(task);
		};
		task.then(remove, remove);
		return task;
	}
};
// src/gateway/core-config-pool.ts
var GatewayCoreConfigPool = class extends GatewayCoreBase {
	config() {
		return this.cfg;
	}
	configRevisionNumber() {
		return this.configRevision;
	}
	/** 启动/热更新配置（内部：已校验）。 */
	applyNormalizedConfig(next, revision) {
		const workspaceChanged = JSON.stringify(this.cfg.workspace) !== JSON.stringify(next.workspace);
		const modeChanged = this.effectiveModeOf(this.cfg) !== this.effectiveModeOf(next);
		const prevPersistence = this.cfg.persistence;
		this.cfg = next;
		this.configRevision = revision;
		this.pool.setConfig(next);
		this.onConfigApplied(workspaceChanged, modeChanged);
		this.syncPersistenceConfig(prevPersistence);
	}
	/**
	* v1.28：持久化配置热切换闭环。
	* - 禁用态 → 启用：异步加载磁盘状态（已存在的活跃会话以内存为准，不回盖）；
	* - 启用 → 禁用：先把已累积的脏状态尽力落盘一次，再停止后续写盘；
	* - cacheEnabled / auditEnabled 热开启：从已加载状态生效，避免必须重启。
	*/
	syncPersistenceConfig(prev) {
		if (this.disposed) return;
		const next = this.cfg.persistence;
		if (next.enabled && !this.persistenceLoaded && !this.persistenceLoading) {
			this.track(this.initPersistence());
			return;
		}
		if (!next.enabled && prev.enabled && this.persistenceLoaded && this.stateStore) {
			this.track(this.stateStore.flush().catch((err) => {
				this.metrics.inc("state_flush_failed_total");
				this.recordError("state_flush", err);
			}));
			return;
		}
		if (!next.enabled || !this.persistenceLoaded || !this.stateStore) return;
		if (next.cacheEnabled && !prev.cacheEnabled) {
			const cache = this.stateStore.getPoolCache();
			if (cache) this.pool.loadCache(cache);
		}
		if (next.auditEnabled && !prev.auditEnabled) try {
			const restored = this.auditLog.restore([...this.auditLog.allEvents(), ...this.stateStore.getAudit()]);
			if (restored > 0) this.metrics.inc("audit_restored_total", void 0, restored);
		} catch (err) {
			this.recordError("audit_restore", err);
		}
	}
	/** v1.9：dispatch-proxy 尚未实现（v2.0 路线），执行层明确回退为 scope-restrict，避免状态与实际不一致。 */
	effectiveModeOf(cfg) {
		return cfg.mode === "observe-only" ? "observe-only" : "scope-restrict";
	}
	effectiveMode() {
		return this.effectiveModeOf(this.cfg);
	}
	/** 面板 PUT /config：合并→校验→应用；返回错误路径列表（失败不改动）。 */
	patchConfig(patch) {
		const prevStoreDir = this.cfg.workspace.storeDir;
		const prevConfig = this.cfg;
		const res = normalizeConfig(patch, this.cfg);
		if (!res.ok) return {
			ok: false,
			errors: res.errors
		};
		this.configRevision += 1;
		this.applyNormalizedConfig(res.config, this.configRevision);
		this.auditLog.push({
			kind: "config_updated",
			actor: "user",
			detail: { revision: this.configRevision }
		});
		const warnings = [];
		if (prevStoreDir !== res.config.workspace.storeDir) {
			warnings.push("WORKSPACE_STORE_DIR_RESTART_REQUIRED");
			this.auditLog.push({
				kind: "config_restart_required",
				actor: "system",
				detail: { field: "workspace.storeDir" }
			});
		}
		try {
			this.cfgApplyHook?.(res.config);
		} catch {
			this.metrics.inc("config_apply_hook_failed_total");
		}
		const hooks = this.configUpdatedHooks.slice();
		for (const hook of hooks) try {
			hook(res.config, prevConfig);
		} catch {
			this.metrics.inc("config_apply_hook_failed_total");
		}
		return {
			ok: true,
			errors: [],
			config: res.config,
			...warnings.length > 0 ? { warnings } : {}
		};
	}
	/** v1.9：订阅热更新后的配置（用于 statusToolEnabled 等需要动态注册/注销宿主能力的字段）。 */
	onConfigUpdated(fn) {
		this.configUpdatedHooks.push(fn);
		return () => {
			const i = this.configUpdatedHooks.indexOf(fn);
			if (i >= 0) this.configUpdatedHooks.splice(i, 1);
		};
	}
	declare(manifest) {
		const dispose = this.pool.declare(manifest);
		this.metrics.inc("manifest_declared_total");
		if (this.cfg.statusToolEnabled) this.refreshPoolFromTools();
		return dispose;
	}
	reportAvailability(report) {
		return this.pool.reportAvailability(report);
	}
	reportAvailabilityBatch(reports) {
		return this.pool.reportAvailabilityBatch(reports);
	}
	/** v1.13：index.ts 收到 tools/change 时标记事件通道已生效，关闭每步轮询兜底。 */
	noteToolsChange() {
		this.toolsChangeSeen = true;
	}
	/** 宿主无 tools/change 或事件尚未到达时，按 50 ms 节流在 pre-step 比对一次池快照。 */
	pollPoolIfDue() {
		const now = this.now();
		if (this.toolsPollAt !== null && now - this.toolsPollAt < 50) return;
		this.toolsPollAt = now;
		this.metrics.inc("pool_poll_total");
		this.refreshPoolFromTools();
	}
	/**
	* v1.13：消费宿主 session/event(workspace-root/change) 提示位（GW-FR-023）。
	* 每步解析仍直接读取 workingDirectory/header.cwd 兜底；事件仅作下一步刷新标记与可观测计数。
	*/
	onSessionEvent(session, event) {
		if (this.disposed) return;
		const ev = event;
		if (!ev || typeof ev !== "object" || ev.type !== "workspace-root/change") return;
		this.metrics.inc("workspace_root_change_events_total");
		const sid = sessionIdOf(session);
		if (!sid) return;
		let matched = false;
		for (const entry of this.sessions.list()) {
			const agent = this.agentRefs.get(entry.agentId);
			if (entry.agentId !== sid && (!agent || agentKeyOf(agent) !== sid)) continue;
			entry.runtime.workspaceRootPending = true;
			matched = true;
		}
		if (!matched) this.metrics.inc("workspace_root_change_unmatched_total");
	}
	/** 从宿主 tools.getAll() 拉取定义并重建池（异常保留旧快照）。 */
	refreshPoolFromTools() {
		if (this.toolsSource) try {
			const defs = this.toolsSource();
			this.pool.rebuild(defs);
			this.observeHostDefs(defs);
		} catch (err) {
			this.metrics.inc("pool_rebuild_failed_total");
			this.recordError("pool_rebuild", err, "GW-E-201");
			this.auditLog.push({
				kind: "pool_rebuild_failed",
				actor: "system",
				reasonCode: "GW-E-201",
				detail: { error: redactText(err, 60) }
			});
		}
		this.sweepPending();
		this.poolVersionChecked = this.pool.current().version;
		return this.pool.current();
	}
	/**
	* v1.17：应用异步采集合并后的完整工具定义（根 ∪ 预设作用域 ∪ 活跃 Agent）。
	* index.ts 在启动/tools/change/agent 生命周期事件后调用；核心内部同步路径仍走 toolsSource 缓存。
	*/
	applyToolDefs(defs) {
		if (this.disposed) return this.pool.current();
		try {
			this.pool.rebuild(defs);
			this.observeHostDefs(defs);
		} catch (err) {
			this.metrics.inc("pool_rebuild_failed_total");
			this.recordError("pool_rebuild", err, "GW-E-201");
			this.auditLog.push({
				kind: "pool_rebuild_failed",
				actor: "system",
				reasonCode: "GW-E-201",
				detail: { error: redactText(err, 60) }
			});
		}
		this.sweepPending();
		this.poolVersionChecked = this.pool.current().version;
		return this.pool.current();
	}
	/** v1.20：同步网关内部工具名（如 gateway_tools/gateway_status），始终优先常驻。 */
	setInternalTools(names) {
		if (this.disposed) return;
		this.pool.setInternalTools(names);
	}
	/**
	* v1.22：更新宿主 Agent Preset → 作用域工具名映射（由 index.ts 异步采集后调用）。
	* 仅保留合法 presets id / 工具名并限制数量；映射变化时让会话在下一步按新作用域重算基础集。
	*/
	setHostPresetTools(map, rootTools) {
		if (this.disposed) return;
		const next = {};
		if (map && typeof map === "object") for (const id of Object.keys(map).slice(0, 64)) {
			if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) continue;
			const raw = map[id];
			if (!Array.isArray(raw)) continue;
			next[id] = dedupe(raw.filter((n) => typeof n === "string" && TOOL_NAME_RE.test(n))).slice(0, 512);
		}
		const nextRoot = new Set(Array.isArray(rootTools) ? rootTools.filter((n) => typeof n === "string" && TOOL_NAME_RE.test(n)).slice(0, 512) : []);
		const sameRoot = nextRoot.size === this.hostRootTools.size && [...nextRoot].every((n) => this.hostRootTools.has(n));
		const prevPresetTools = this.hostPresetTools;
		if (JSON.stringify(next) === JSON.stringify(prevPresetTools) && sameRoot) return;
		this.hostPresetTools = next;
		this.hostRootTools = nextRoot;
		if (!this.cfg.presetAwareEnabled) return;
		for (const entry of this.sessions.list()) {
			const id = entry.runtime.presetId;
			const nextTools = id !== null ? next[id] : void 0;
			const presetChanged = id !== null && nextTools !== void 0 && JSON.stringify(nextTools) !== JSON.stringify(prevPresetTools[id]);
			const universeChanged = !sameRoot && entry.runtime.universeKnown;
			if (!presetChanged && !universeChanged) continue;
			entry.state.needBaseResolve = true;
			if (!presetChanged || entry.state.steps > 0) continue;
			const rt = entry.runtime;
			if (rt.presetScopeNames !== null) for (const n of nextTools ?? []) rt.presetScopeNames.add(n);
			const agent = this.agentRefs.get(entry.agentId);
			if (!agent) continue;
			if (this.cfg.unmanagedPolicy === "pass-through" || this.effectiveMode() === "observe-only" || !this.capabilities.restrict || this.adapterDegraded) continue;
			if (rt.restrictionActive) this.disposeAdapter(rt);
			this.primeSessionRestriction(entry, agent);
			if (rt.restrictionActive) this.metrics.inc("preset_toolset_reprime_total");
		}
	}
};
// src/gateway/core-preset.ts
/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：预设作用域与工具变更观测。 */
var GatewayCorePreset = class extends GatewayCoreConfigPool {
	/** v1.30：组装预设作用域纯函数域输入（宿主作用域快照 + 内部入口 + 开关）。 */
	presetSources() {
		return {
			presetAwareEnabled: this.cfg.presetAwareEnabled,
			hasPresetResolver: this.resolvePresetId !== void 0,
			hostPresetTools: this.hostPresetTools,
			hostRootTools: this.hostRootTools,
			internalNames: this.pool.current().internalNames
		};
	}
	/** v1.22：宿主是否具备预设感知条件（委托 preset-scope 纯函数域）。 */
	presetAwareActive() {
		return isPresetAwareActive(this.presetSources());
	}
	/** v1.29：会话 Agent Preset 包含的官方工具集（最小常驻集锚点，委托 preset-scope 纯函数域）。 */
	presetToolsetFor(entry) {
		return derivePresetToolset(entry.runtime, this.presetSources());
	}
	/** v1.29：当前配置下是否启用「预设官方工具集作为最小常驻集」（open 准入 + progressive + 开关开启）。 */
	presetToolsetBaseActive() {
		return isPresetToolsetBaseEnabled(this.cfg);
	}
	/** v1.22：解析并更新会话预设 id；返回是否发生变化。 */
	refreshSessionPreset(entry, agent) {
		if (!this.resolvePresetId) return false;
		let id = null;
		try {
			id = this.resolvePresetId(agent);
		} catch {
			id = null;
		}
		if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) return false;
		if (entry.runtime.presetId === id) return false;
		if (entry.state.steps > 0 && entry.runtime.presetId !== null) return false;
		entry.runtime.presetId = id;
		entry.state.needBaseResolve = true;
		return true;
	}
	/** v1.23：进入 PTC 直通状态（只记一次指标与审计，幂等）。 */
	markPtcBypass(entry) {
		if (entry.runtime.ptcBypass) return;
		entry.runtime.ptcBypass = true;
		this.metrics.inc("preset_ptc_bypass_total");
		this.auditLog.push({
			kind: "preset_ptc_bypass",
			actor: "policy",
			detail: { preset: entry.runtime.presetId ?? "" }
		});
	}
	/** v1.22：记录首次 restrict 前 Agent 真实可见工具（预设感知工作集锚点）。 */
	captureSessionUniverse(entry, names) {
		if (!this.presetAwareActive()) return;
		const rt = entry.runtime;
		if (!rt.universeKnown || rt.presetScopeNames === null) {
			rt.presetScopeNames = new Set(names);
			rt.universeKnown = true;
			if (this.isPtcProjection(entry)) this.markPtcBypass(entry);
		} else for (const n of names) rt.presetScopeNames.add(n);
	}
	/**
	* v1.23：判定会话是否为 PTC 投影（预设专属工具仅 `run_code` 程序入口；委托 preset-scope 纯函数域）。
	*/
	isPtcProjection(entry) {
		return isPtcProjectionModel(entry.runtime, this.presetSources());
	}
	/**
	* v1.22：计算会话预设真实作用域（委托 preset-scope 纯函数域）；null 表示不做预设过滤。
	*/
	sessionUniverseFor(entry) {
		return deriveSessionUniverse(entry.runtime, this.presetSources());
	}
	/** v1.22：工具是否在本会话预设作用域内（无作用域过滤时恒为真）。 */
	isInSessionUniverse(entry, name) {
		const universe = this.sessionUniverseFor(entry);
		if (universe === null) return true;
		if (universe.has(name)) return true;
		return this.pool.current().internalNames.includes(name);
	}
	/**
	* v1.22：宿主 `agent-preset/selected` 事件回调（会话在首次启动前切换/确认预设）。
	* 首步前若已按旧预设预置 restrict，则撤销后按新预设的全量可见工具重新捕获并预置。
	*/
	onAgentPresetSelected(sessionId, presetId) {
		if (this.disposed || !this.cfg.enabled) return;
		if (typeof presetId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(presetId)) return;
		const entry = this.sessions.get(sessionId) ?? this.sessions.list().find((e) => e.index === sessionId || e.agentId === sessionId);
		if (!entry || entry.runtime.presetId === presetId) return;
		if (entry.state.steps > 0 && entry.runtime.presetId !== null) return;
		this.metrics.inc("preset_selected_total");
		const rt = entry.runtime;
		if (entry.state.steps === 0) {
			const agent = this.agentRefs.get(entry.agentId);
			if (rt.restrictionActive) {
				this.disposeAdapter(rt);
				rt.restrictionActive = false;
				rt.appliedDenyKey = null;
				rt.appliedUniverseKey = null;
			}
			rt.presetId = presetId;
			rt.observedHostNames = null;
			rt.hostExemptNames.clear();
			rt.seenHostNames.clear();
			rt.presetScopeNames = null;
			rt.universeKnown = false;
			rt.ptcBypass = false;
			rt.callCounts.clear();
			rt.verifyPending = null;
			entry.state.baseSet = [];
			entry.state.activeSet = /* @__PURE__ */ new Set();
			entry.state.promotedTools = /* @__PURE__ */ new Set();
			entry.state.deactivated = /* @__PURE__ */ new Set();
			entry.state.manualActivated = /* @__PURE__ */ new Set();
			entry.state.feedbackActivated = /* @__PURE__ */ new Set();
			entry.state.effectiveToolBudget = 0;
			entry.state.effectiveTokenBudget = 0;
			entry.state.overBudget = false;
			entry.state.needBaseResolve = true;
			entry.state.basePoolVersion = -1;
			if (agent) {
				const pre = this.readHostVisibleNames(agent);
				if (pre) {
					rt.observedHostNames = new Set(pre);
					for (const n of pre) rt.seenHostNames.add(n);
					this.captureSessionUniverse(entry, pre);
				}
				this.primeSessionRestriction(entry, agent);
			}
		} else {
			rt.presetId = presetId;
			entry.state.needBaseResolve = true;
		}
	}
	/**
	* v1.20：宿主工具全集变化后（tools/change / 异步作用域采集完成），对已施加 restrict 的活跃会话
	* 立即重施约束。避免新注册工具在下一步前处于 deny 名单之外而泄漏可见；universeKey 去重防事件回环。
	*/
	onHostToolsChanged() {
		if (this.disposed || !this.cfg.enabled) return;
		if (this.effectiveMode() === "observe-only" || this.adapterDegraded) return;
		for (const entry of this.sessions.list()) {
			const rt = entry.runtime;
			if (rt.ptcBypass) continue;
			const agent = this.agentRefs.get(entry.agentId);
			if (!agent) continue;
			if (!rt.restrictionActive) {
				if (isOpenAdmission(this.cfg) && entry.state.steps === 0 && !rt.restrictionActive) this.primeSessionRestriction(entry, agent);
				continue;
			}
			const key = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames);
			if (rt.appliedUniverseKey === key) continue;
			const view = this.views.get(entry.agentId) ?? null;
			try {
				if (this.applyVisibility(entry, agent, view)) this.metrics.inc("restrict_reapplied_total");
			} catch {
				this.metrics.inc("restrict_reapply_failed_total");
			}
		}
	}
	/** v1.20：观测宿主定义中的 guidance 可读性与 deferLoading（首见记指标，不改变策略）。 */
	observeHostDefs(defs) {
		for (const d of defs) {
			if (!d || typeof d.name !== "string") continue;
			if (d.deferLoading === true && !this.deferredSeen.has(d.name)) {
				this.deferredSeen.add(d.name);
				this.metrics.inc("defer_loading_observed");
			}
			if (d.guidanceUnreadable === true && !this.guidanceUnreadableSeen.has(d.name)) {
				this.guidanceUnreadableSeen.add(d.name);
				this.metrics.inc("guidance_unmeasured_total");
			}
		}
		if (this.deferredSeen.size > 0) this.capabilities.deferLoading = true;
	}
	sweepPending() {
		const removed = this.pool.sweepPending();
		if (removed > 0) this.metrics.inc("manifest_pending_expired_total", void 0, removed);
	}
};
// src/gateway/core-pre-step.ts
/** v1.36：网关核心分层（从 gateway/core.ts 按领域拆分）：pre-step 评估主流程。 */
var GatewayCorePreStep = class extends GatewayCorePreset {
	onPreStep(agent, payload) {
		if (this.disposed) return Promise.resolve();
		return this.track(this.runPreStep(agent, payload));
	}
	async runPreStep(agent, payload) {
		if (this.disposed || !this.cfg.enabled) return;
		const started = performance.now();
		await this.init();
		if (this.disposed) return;
		const key = agentKeyOf(agent);
		const entry = this.sessions.ensure(key);
		this.restoreSessionIfPossible(entry);
		this.agentRefs.set(key, agent);
		this.sessions.touch(entry);
		const stepKey = deriveStepKey(payload);
		if (stepKey && entry.state.lastStepKey === stepKey) {
			this.metrics.inc("pre_step_duplicate_total");
			return;
		}
		this.attachAgent(entry, agent);
		this.refreshSessionPreset(entry, agent);
		if (isOpenAdmission(this.cfg) && !entry.runtime.restrictionActive && (entry.state.steps === 0 || entry.runtime.restoredFromDisk)) this.primeSessionRestriction(entry, agent);
		if (entry.runtime.observedHostNames === null) {
			const pre = this.readHostVisibleNames(agent);
			if (pre) {
				entry.runtime.observedHostNames = new Set(pre);
				for (const n of pre) entry.runtime.seenHostNames.add(n);
				this.captureSessionUniverse(entry, pre);
			}
		} else if (!entry.runtime.universeKnown) this.captureSessionUniverse(entry, [...entry.runtime.observedHostNames]);
		if (this.poolVersionChecked !== this.pool.current().version || entry.state.steps === 0) this.refreshPoolFromTools();
		else {
			if (this.pool.pendingCount() > 0) this.sweepPending();
			if (!this.capabilities.toolsChange || !this.toolsChangeSeen) this.pollPoolIfDue();
		}
		const ptcBypass = entry.runtime.ptcBypass || this.isPtcProjection(entry);
		const wasPtcBypass = entry.runtime.ptcBypass;
		if (ptcBypass) {
			if (entry.runtime.restrictionActive || entry.runtime.adapterDisposer) this.disposeAdapter(entry.runtime);
			this.markPtcBypass(entry);
			entry.runtime.adapterMode = null;
			entry.state.adapterMode = null;
			entry.runtime.mismatchRetries = 0;
		} else if (wasPtcBypass) {
			entry.runtime.ptcBypass = false;
			entry.state.needBaseResolve = true;
		}
		this.verifyAppliedSet(agent, entry);
		const pool = this.pool.current();
		const fact = this.readWorkspaceFact(agent);
		let ws;
		try {
			ws = this.workspace.resolveFact(fact.raw, fact.source, {
				hostId: fact.hostId,
				sessionId: entry.agentId,
				previousKey: entry.runtime.boundKey
			});
		} catch {
			ws = this.workspace.resolveFact(null, "none", {
				sessionId: entry.agentId,
				previousKey: entry.runtime.boundKey
			});
			this.metrics.inc("workspace_resolve_failed_total");
		}
		const state = entry.state;
		const rt = entry.runtime;
		const firstStep = !rt.snapshotFrozen;
		const switched = state.workspaceKey !== ws.keyString;
		const refreezeNow = !firstStep && !switched && (ws.view.mode !== "custom" || state.workspaceRevision !== ws.view.revision && (this.cfg.workspace.applyMode === "immediate" && ws.profile || ws.profile === null));
		const freezeView = (view) => {
			rt.frozenView = view;
			rt.frozenAvailable = new Set(pool.availableNames);
			rt.snapshotWorkspaceRevision = view.revision;
		};
		let effectiveView;
		let wsPatch = {};
		if (firstStep || switched) {
			effectiveView = ws.view;
			freezeView(effectiveView);
			wsPatch = {
				workspaceKey: ws.keyString,
				pinnedSnapshot: ws.view.mode === "custom" ? [...ws.view.pinnedEff] : [],
				workspaceRevision: ws.view.revision,
				cooldownRemaining: 0
			};
			if (!firstStep && switched) {
				this.metrics.inc("workspace_switches_total");
				this.auditLog.push({
					kind: "workspace_switched",
					actor: "policy",
					workspace: ws.index ?? void 0
				});
			}
		} else if (refreezeNow) {
			effectiveView = ws.view;
			freezeView(effectiveView);
			wsPatch = {
				pinnedSnapshot: ws.view.mode === "custom" ? [...ws.view.pinnedEff] : [],
				workspaceRevision: ws.view.revision
			};
		} else {
			const frozen = rt.frozenView;
			effectiveView = frozen && ws.view.mode === "custom" ? mergeDeferredWorkspaceView(frozen, ws.view, rt.frozenAvailable ?? new Set(pool.availableNames), pool, this.cfg) : ws.view;
		}
		if (rt.workspaceRootPending) {
			rt.workspaceRootPending = false;
			this.metrics.inc("workspace_root_change_refreshed_total");
		}
		this.views.set(key, effectiveView);
		let probed = false;
		if (this.adapterDegraded && this.cfg.enabled && this.effectiveMode() !== "observe-only") {
			if (this.now() >= this.nextProbeAt) probed = this.tryProbeDegraded(agent, entry, effectiveView);
		}
		const prepared = {
			...entry.state,
			...wsPatch,
			workspaceOverBudget: effectiveView.overBudget
		};
		const msg = extractMessageText(payload?.messages);
		let userText = "";
		if (typeof payload?.userText === "string") userText = payload.userText;
		else if (typeof payload?.text === "string") userText = payload.text;
		const texts = userText ? [...msg.texts, userText] : msg.texts;
		const wsFacts = ws.key ? ws.key.canonical.split("/").filter((s) => s.length >= 2).slice(-4) : [];
		const ref = sessionRefOf(entry.agentId);
		const sessionToolset = ref ? this.sessionOverrideOf(ref) : null;
		const ctx = {
			stepKey,
			messages: texts,
			workspaceFacts: wsFacts,
			now: this.now(),
			ptc: Boolean(payload?.ptc || payload?.ptcActive),
			workspaceView: effectiveView,
			workspaceSwitched: !firstStep && switched,
			presetUniverse: this.sessionUniverseFor(entry),
			presetTools: this.presetToolsetFor(entry),
			sessionToolset
		};
		const t0 = performance.now();
		const decision = decideStep({
			state: prepared,
			pool,
			texts,
			cfg: this.cfg,
			ctx
		});
		this.metrics.observe("filter_ms", performance.now() - t0);
		this.metrics.observe("step_ms", performance.now() - started);
		const merged = {
			...prepared,
			...decision.nextState
		};
		if (ptcBypass) {
			const visibleNow = this.readHostVisibleNames(agent) ?? [];
			const hostVisible = /* @__PURE__ */ new Set();
			for (const n of [...rt.presetScopeNames ?? [], ...visibleNow]) if (pool.byName.get(n)?.registered) hostVisible.add(n);
			for (const n of pool.internalNames) if (pool.byName.get(n)?.registered) hostVisible.add(n);
			merged.baseSet = [];
			merged.activeSet = hostVisible;
			merged.suspended = /* @__PURE__ */ new Set();
			merged.feedbackQueue = [];
			merged.promotedTools = /* @__PURE__ */ new Set();
			merged.effectiveToolBudget = 0;
			merged.effectiveTokenBudget = 0;
			merged.overBudget = false;
			merged.cooldownRemaining = 0;
			merged.needBaseResolve = false;
			merged.lastChange = {
				step: merged.steps,
				reasons: [],
				blocked: [],
				at: this.now()
			};
			merged.appliedNames = null;
			merged.appliedFingerprint = null;
			merged.fingerprintChanges = state.fingerprintChanges;
			merged.cacheHitStreak = 0;
			this.metrics.inc("ptc_bypass_steps_total");
		}
		const effectiveChanged = !ptcBypass && decision.changed;
		entry.state = merged;
		this.lastDecisions.set(key, decision);
		const needsApply = !ptcBypass && !this.adapterDegraded && (effectiveChanged || firstStep || switched || !rt.restrictionActive || rt.appliedUniverseKey !== this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames) || rt.adapterMode !== this.effectiveMode());
		let applied = probed;
		if (needsApply) applied = this.applyVisibility(entry, agent, effectiveView);
		if ((needsApply && !applied || this.adapterDegraded && !probed) && this.effectiveMode() !== "observe-only") {
			merged.appliedFingerprint = state.appliedFingerprint;
			merged.appliedNames = state.appliedNames ? [...state.appliedNames] : null;
			merged.fingerprintChanges = state.fingerprintChanges;
			merged.cacheHitStreak = state.cacheHitStreak;
		}
		rt.snapshotFrozen = true;
		rt.pendingReconcile = false;
		rt.boundKey = ws.keyString;
		rt.boundIndex = ws.index;
		rt.boundSource = ws.source;
		rt.lastObservedCanonical = ws.key?.canonical ?? null;
		this.metrics.inc("steps_total");
		if (effectiveChanged) {
			this.metrics.inc("active_set_changed_total");
			this.metrics.inc("unlock_total", void 0, decision.diff.added.length);
			this.metrics.inc("lock_total", void 0, decision.diff.removed.length);
			this.auditLog.push({
				kind: "active_set_changed",
				actor: "policy",
				workspace: ws.index ?? void 0,
				detail: {
					added: decision.diff.added.length,
					removed: decision.diff.removed.length,
					reasons: decision.reasons.map((r) => r.type).join(",")
				}
			});
		}
		if (decision.nextState.cacheHitStreak !== void 0 && decision.nextState.cacheHitStreak > (state.cacheHitStreak ?? 0)) this.metrics.inc("fingerprint_cache_hit_total");
		if (decision.blocked.length > 0) this.metrics.inc("tools_blocked_total", void 0, decision.blocked.length);
		if (decision.warnings.includes("TOKEN_WARN")) this.metrics.inc("token_warn_total");
		if (decision.warnings.includes("EMPTY_BASE_FALLBACK")) this.metrics.inc("empty_base_fallback_total");
		const unmanagedReconciled = decision.reasons.filter((r) => r.type === "unmanaged_reconcile").length;
		if (unmanagedReconciled > 0) this.metrics.inc("unmanaged_reconciled_total", void 0, unmanagedReconciled);
		if (decision.reasons.some((r) => r.type === "workspace_reconcile")) this.auditLog.push({
			kind: "workspace_reconciled",
			actor: "policy",
			workspace: ws.index ?? void 0,
			detail: { reason: "step" }
		});
		const stepVisible = this.visibleSetOf(merged, effectiveView, pool);
		let stepTokens = 0;
		for (const n of stepVisible) stepTokens += pool.byName.get(n)?.tokens ?? 0;
		this.stepBuffer.record({
			changed: effectiveChanged,
			visible: stepVisible.size,
			tokens: stepTokens,
			fingerprint: merged.appliedFingerprint ?? "",
			added: decision.diff.added.length,
			removed: decision.diff.removed.length,
			blocked: decision.blocked.length,
			candidates: decision.candidates.length,
			...ws.index ? { workspace: ws.index } : {}
		}, (info) => {
			this.metrics.inc("churn_warning_total");
			this.auditLog.push({
				kind: "churn_warning",
				actor: "policy",
				workspace: ws.index ?? void 0,
				detail: {
					changes: info.changes,
					threshold: info.threshold,
					window: info.window
				}
			});
			this.log.warn("churn_warning", { ...info }, { throttleKey: "churn_warning" });
		});
		this.persistSessionEntry(entry);
	}
};
// src/gateway/core-agent.ts
var GatewayCoreAgent = class extends GatewayCorePreStep {
	/** 由 index.ts 在 agent/created 时调用（可选：提前挂 hook 并在首次模型请求前预置基础可见集）。 */
	onAgentCreated(agent) {
		if (this.disposed || !this.cfg.enabled) return;
		const key = agentKeyOf(agent);
		const entry = this.sessions.ensure(key);
		this.restoreSessionIfPossible(entry);
		this.agentRefs.set(key, agent);
		this.attachAgent(entry, agent);
		const rt = entry.runtime;
		this.refreshSessionPreset(entry, agent);
		if (rt.observedHostNames === null) {
			const pre = this.readHostVisibleNames(agent);
			if (pre) {
				rt.observedHostNames = new Set(pre);
				for (const n of pre) rt.seenHostNames.add(n);
				this.captureSessionUniverse(entry, pre);
			}
		} else this.captureSessionUniverse(entry, [...rt.observedHostNames]);
		this.primeSessionRestriction(entry, agent);
	}
	/** 记录施加 restrict 后仍可见的隐藏集合成员（host own/include 注册不受 restrict 约束）。 */
	refreshHostExemptNames(entry, agent, visible, _allNames) {
		const names = this.readHostVisibleNames(agent);
		if (names === null) return;
		for (const n of names) entry.runtime.seenHostNames.add(n);
		if (entry.runtime.universeKnown && entry.runtime.presetScopeNames !== null) for (const n of names) entry.runtime.presetScopeNames.add(n);
		const exempt = /* @__PURE__ */ new Set();
		for (const n of names) if (!visible.has(n)) exempt.add(n);
		entry.runtime.hostExemptNames = exempt;
	}
	/**
	* v1.21：在 agent/created 时预置首次模型请求的 restrict 可见集。
	* 宿主 Driver 在 agent/pre-step 之前就完成 ToolStep 捕获，因此只在 pre-step 施加 restrict
	* 会让每个新会话的第一次请求仍暴露全部工具（单轮问答零收益）。此处按当前池的 base ∪ 内部入口
	* 与工作空间视图预置首步约束并同步 activeSet/baseSet；首次 pre-step 仍以 steps===0 权威重算。
	* 任何失败只计数，不影响 agent 创建（由 pre-step 正常重试）。
	*/
	primeSessionRestriction(entry, agent) {
		if (this.cfg.unmanagedPolicy === "pass-through" || this.effectiveMode() === "observe-only" || !this.capabilities.restrict || this.adapterDegraded) return;
		const rt = entry.runtime;
		if (this.isPtcProjection(entry)) {
			this.markPtcBypass(entry);
			return;
		}
		if (entry.state.steps > 0 && !rt.restoredFromDisk || rt.restrictionActive) return;
		try {
			let pool = this.pool.current();
			if (this.poolVersionChecked !== pool.version) pool = this.refreshPoolFromTools();
			if (pool.names.length === 0) return;
			const scopeNames = this.readHostVisibleNames(agent) ?? [];
			let sourceNames = [];
			try {
				sourceNames = this.toolsSource?.().map((d) => d.name) ?? [];
			} catch {}
			const allNames = dedupe([
				...pool.names,
				...pool.overflowNames,
				...sourceNames,
				...scopeNames,
				...rt.seenHostNames
			]);
			if (allNames.length === 0) return;
			const fact = this.readWorkspaceFact(agent);
			let view = null;
			try {
				view = this.workspace.resolveFact(fact.raw, fact.source, {
					hostId: fact.hostId,
					sessionId: entry.agentId,
					previousKey: rt.boundKey
				}).view;
			} catch {
				view = null;
			}
			const custom = view !== null && view.mode === "custom";
			const base = resolveBase(pool, this.cfg, {
				universe: this.sessionUniverseFor(entry),
				promoted: [...entry.state.promotedTools],
				excluded: entry.state.deactivated,
				presetTools: this.presetToolsetFor(entry)
			}).baseSet;
			const canShow = (n) => {
				if (entry.state.denied.has(n)) return false;
				if (view?.denied.has(n)) return false;
				if (custom && view && !view.allowed.has(n)) return false;
				return true;
			};
			const visible = /* @__PURE__ */ new Set();
			for (const n of dedupe([
				...base,
				...view?.pinnedEff ?? [],
				...pool.internalNames
			])) {
				if (entry.state.deactivated?.has(n) && !pool.internalNames.includes(n)) continue;
				if (!canShow(n)) continue;
				const rec = pool.byName.get(n);
				if (rec) {
					if (!rec.registered) continue;
					if (rec.availability !== null && !rec.availability.available) continue;
					if (this.cfg.unmanagedPolicy === "deny" && rec.manifestStatus !== "managed" && !pool.internalNames.includes(n)) continue;
				} else if (!pool.internalNames.includes(n)) continue;
				visible.add(n);
			}
			if (rt.restoredFromDisk) {
				const restoredNames = dedupe([
					...entry.state.activeSet,
					...entry.state.manualActivated ?? [],
					...entry.state.feedbackActivated ?? []
				]);
				for (const n of restoredNames) {
					if (visible.has(n)) continue;
					if (entry.state.deactivated?.has(n) && !pool.internalNames.includes(n)) continue;
					if (!canShow(n) || !this.isInSessionUniverse(entry, n)) continue;
					const rec = pool.byName.get(n);
					if (!rec || !rec.registered) continue;
					if (rec.availability !== null && !rec.availability.available) continue;
					if (this.cfg.unmanagedPolicy === "deny" && rec.manifestStatus !== "managed" && !pool.internalNames.includes(n)) continue;
					visible.add(n);
				}
			}
			const res = this.adapter.applyRestriction(agent.ctx?.tools, visible, allNames);
			if (!res.ok) {
				this.metrics.inc("restrict_prime_failed_total");
				return;
			}
			this.refreshHostExemptNames(entry, agent, visible, allNames);
			for (const n of allNames) rt.seenHostNames.add(n);
			rt.adapterDisposer = res.dispose;
			rt.adapterMode = res.mode;
			rt.restrictionActive = true;
			rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames);
			rt.appliedDenyKey = this.denyKeyOf(visible, allNames);
			entry.state.adapterMode = res.mode;
			entry.state.baseSet = [...base];
			entry.state.activeSet = new Set(visible);
			this.metrics.inc("restrict_primed_total");
			this.persistSessionEntry(entry);
		} catch {
			this.metrics.inc("restrict_prime_failed_total");
		}
	}
	onAgentDisposed(agent) {
		if (this.disposed) return Promise.resolve();
		return this.track(this.runAgentDisposed(agent));
	}
	async runAgentDisposed(agent) {
		const key = agentKeyOf(agent);
		const entry = this.sessions.get(key);
		if (!entry) return;
		const boundKey = entry.runtime.boundKey;
		this.cleanupEntry(entry, "disposed");
		this.agentRefs.delete(key);
		if (boundKey) {
			this.workspace.releaseSession(entry.agentId);
			try {
				const outcome = await this.workspace.evaluateAutoPull(boundKey, entry.agentId);
				if (outcome.demoted.length > 0) this.metrics.inc("auto_pull_demoted_total", void 0, outcome.demoted.length);
			} catch {
				this.metrics.inc("auto_pull_failed_total");
			}
		}
	}
	/**
	* 配置热更新：保留现有视图快照（避免重启前权限空窗）、标记 base 重算、重挂 hook，
	* 并对 enabled=false / observe-only 立即恢复宿主约束。
	* v1.13：不再因任意 workspace 配置变化解冻快照或清空超预算标记；
	* next-session 语义由 frozenView 合并实现，预算状态在下一步按有效视图重算。
	*/
	onConfigApplied(_workspaceChanged = false, modeChanged = false) {
		const observeOnly = !this.cfg.enabled || this.effectiveMode() === "observe-only";
		if (observeOnly) {
			this.adapterDegraded = false;
			this.degradedReason = void 0;
			this.probeAttempt = 0;
			this.nextProbeAt = 0;
			this.restoreAllRestrictions();
		} else {
			this.nextProbeAt = 0;
			if (modeChanged) this.restoreAllRestrictions();
		}
		for (const entry of this.sessions.list()) {
			entry.state.needBaseResolve = true;
			entry.runtime.verifyPending = null;
			entry.runtime.mismatchRetries = 0;
			if (!observeOnly) entry.runtime.restrictionActive = false;
			try {
				for (const d of entry.runtime.hookDisposers) try {
					d();
				} catch {}
			} catch {}
			entry.runtime.hookDisposers = [];
			const agent = this.agentRefs.get(entry.agentId);
			if (agent) this.attachAgent(entry, agent);
		}
	}
	disposeAdapter(rt) {
		try {
			rt.adapterDisposer?.();
		} catch {}
		rt.adapterDisposer = null;
		rt.restrictionActive = false;
		rt.appliedUniverseKey = null;
		rt.appliedDenyKey = null;
		rt.verifyPending = null;
	}
	/** 降级/关闭/observe-only 时释放全部会话的宿主 restrict，避免残留约束。 */
	restoreAllRestrictions() {
		for (const entry of this.sessions.list()) {
			this.disposeAdapter(entry.runtime);
			entry.runtime.adapterMode = "observe-only";
			entry.state.adapterMode = "observe-only";
		}
	}
	scheduleDegradedProbe() {
		this.nextProbeAt = this.now() + PROBE_BASE_MS;
	}
	/** 进入适配降级：切换 observe-only、释放既有约束、安排半开探测（60 s 起，倍增至 10 min）。 */
	enterDegraded(reason, detail, code = "GW-E-201") {
		const newly = !this.adapterDegraded;
		this.adapterDegraded = true;
		this.degradedReason = reason;
		if (newly) this.probeAttempt = 0;
		this.scheduleDegradedProbe();
		this.restoreAllRestrictions();
		if (newly) {
			this.metrics.inc("adapter_degraded_total");
			this.auditLog.push({
				kind: "adapter_degraded",
				actor: "system",
				reasonCode: code,
				detail: {
					reason: redactText(reason, 40),
					detail: redactText(detail, 60)
				}
			});
		}
	}
	cleanupEntry(entry, reason) {
		this.persistSessionEntry(entry);
		const disposers = entry.runtime.hookDisposers;
		entry.runtime.hookDisposers = [];
		for (const d of disposers) try {
			d();
		} catch {}
		try {
			entry.runtime.adapterDisposer?.();
		} catch {}
		entry.runtime.hookDisposers = [];
		entry.runtime.adapterDisposer = null;
		this.sessions.remove(entry.agentId);
		this.lastDecisions.delete(entry.agentId);
		this.views.delete(entry.agentId);
		this.agentRefs.delete(entry.agentId);
		if (reason === "evicted") {
			this.metrics.inc("session_evicted_total");
			try {
				this.workspace.releaseSession(entry.agentId);
			} catch {}
		}
		this.metrics.inc("session_cleaned_total", { reason });
	}
	attachAgent(entry, agent) {
		const rt = entry.runtime;
		if (rt.hookDisposers.length > 0) return;
		const scopeTools = agent.ctx?.tools;
		if (!scopeTools) return;
		const agentId = entry.agentId;
		const isOwnAgent = (other) => {
			if (!other || typeof other !== "object") return true;
			const candidate = other;
			if (!candidate.ctx && !candidate.session && !candidate.sessionId && !candidate.id) return true;
			return agentKeyOf(candidate) === agentId;
		};
		rt.hookDisposers = this.adapter.installHooks(scopeTools, {
			onHiddenCall: (name, a) => isOwnAgent(a) ? this.hiddenCallVerdict(agentId, name) : { allow: true },
			onVisibleCall: (name, a) => {
				if (isOwnAgent(a)) this.visibleCall(agentId, name);
			},
			onError: (scope, err) => {
				this.metrics.inc(scope === "guard" ? "guard_error_total" : "pre_execute_error_total");
				this.recordError(scope, err);
			}
		}, {
			guardEnabled: this.cfg.guardEnabled,
			...this.hostOn ? { listenPreExecute: false } : {},
			failClosedOnError: this.cfg.failMode === "closed"
		});
	}
};
// src/gateway/core-visible.ts
var GatewayCoreVisible = class extends GatewayCoreAgent {
	/**
	* v1.42：插件级唯一全局 tools/pre-execute 回调。
	* 按 exec.agent 路由到真实会话，禁止把其他会话的判定/计数施加到当前调用；
	* 任何内部异常只计数并返回结构化 fail-open/fail-closed，绝不向宿主抛错。
	*/
	async handleHostPreExecute(exec, next) {
		const forward = async () => typeof next === "function" ? await next() : { kind: "allow" };
		if (this.disposed || !this.cfg.enabled) return forward();
		const e = typeof exec === "object" && exec !== null ? exec : {};
		const name = typeof e.name === "string" ? e.name : "";
		if (!name) return forward();
		const agent = agentOfPayload(e.agent);
		const entry = agent ? this.sessions.get(agentKeyOf(agent)) : void 0;
		if (!entry) return forward();
		let denial = null;
		try {
			const verdict = this.hiddenCallVerdict(entry.agentId, name);
			if (verdict.allow) this.visibleCall(entry.agentId, name);
			else denial = hiddenToolDenial(verdict);
		} catch (err) {
			this.metrics.inc("pre_execute_error_total");
			this.recordError("pre_execute", err);
			if (this.cfg.failMode === "closed") denial = {
				reason: "Gateway pre-execute check failed.",
				info: {
					name: HIDDEN_TOOL_ERROR_NAME,
					code: "INTERNAL_ERROR"
				}
			};
		}
		if (denial) return {
			kind: "deny",
			...denial
		};
		return forward();
	}
	hiddenCallVerdict(agentId, name) {
		if (this.disposed) return { allow: true };
		if (!this.cfg.enabled) return { allow: true };
		const entry = this.sessions.get(agentId);
		if (!entry) return { allow: true };
		const state = entry.state;
		const pool = this.pool.current();
		const view = this.views.get(agentId) ?? null;
		const custom = view !== null && view.mode === "custom";
		if (!entry.runtime.ptcBypass && state.activeSet.has(name)) return { allow: true };
		if (entry.runtime.restrictionActive && !entry.runtime.ptcBypass) {
			const agent = this.agentRefs.get(agentId);
			if (agent) this.refreshHostExemptNames(entry, agent, this.visibleSetOf(state, view, pool), pool.names);
		}
		const verdict = computeHiddenCallVerdict({
			cfg: this.cfg,
			effectiveMode: this.effectiveMode(),
			pool,
			state,
			ptcBypass: entry.runtime.ptcBypass,
			hostExemptNames: entry.runtime.hostExemptNames,
			toolName: name,
			custom,
			viewDenied: view ? view.denied : null,
			viewAllowed: view ? view.allowed : null,
			inUniverse: this.isInSessionUniverse(entry, name)
		});
		if (verdict.allow) return { allow: true };
		const code = verdict.code ?? "NOT_ACTIVE";
		const canRelease = verdict.enqueueable === true && (verdict.enqueue || verdict.alreadyQueued) === true;
		if (verdict.enqueue) state.feedbackQueue.push(name);
		this.metrics.inc("hidden_calls_blocked_total", { code });
		this.auditLog.push({
			kind: "hidden_call_blocked",
			actor: "guard",
			tool: name,
			reasonCode: code,
			workspace: view?.index ?? void 0
		});
		let released = false;
		if (canRelease && this.promoteFeedbackToolNow(entry, name)) {
			released = true;
			this.recordToolDemand(agentId, name);
		}
		if (verdict.bypass) return {
			allow: false,
			code,
			reason: `工具「${name}」被用户或工作空间策略禁止（${code}）。`
		};
		return {
			allow: false,
			code,
			reason: `工具「${name}」当前不在本会话可见工具集中（${code}）。${verdict.enqueueable && (verdict.enqueue || verdict.alreadyQueued) ? released ? "已记录为解锁候选并立即放行，后续调用将成功；如为禁止项请调整工作空间策略。" : "已记录为解锁候选；如为禁止项请调整工作空间策略。" : "未加入自动解锁候选；如为禁止项请调整工作空间策略，或手动解锁。"}`
		};
	}
	/** v1.41：统一记录工具需求（放行调用与隐藏反馈共用，按工作空间桶隔离统计）。 */
	recordToolDemand(agentId, name) {
		const boundKey = this.sessions.get(agentId)?.runtime.boundKey;
		if (!boundKey) return;
		this.workspace.usage.recordUsage(hashKey(boundKey), sessionHash(agentId), name, this.now());
		this.usageCounter += 1;
		if (this.usageCounter % 20 === 0) {
			const flushing = this.flushUsage();
			this.track(flushing);
		}
	}
	visibleCall(agentId, name) {
		const entry = this.sessions.get(agentId);
		if (!entry || !this.cfg.enabled) return;
		if (name === "gateway_status" || name === "gateway_tools") return;
		this.recordCallFrequency(entry, name);
		this.recordToolDemand(agentId, name);
		this.metrics.inc("tool_calls_total");
	}
	/**
	* v1.22：会话级工具调用频率计数与动态晋升。
	* - 计数表容量 128，按插入序淘汰最旧键；单工具计数封顶 1e6；
	* - 达 promoteAfterCalls 时，把作用域内、已注册、非 manual-only、非基础集常驻的工具加入
	*   `promotedTools` 并置 `needBaseResolve=true`，下一步 resolveBase 将其并入基础集（若配额未满）；
	* - 晋升后仍受用户/工作空间禁止、可用性与工作空间 scope 约束；只影响本会话，不写回配置。
	*/
	recordCallFrequency(entry, name) {
		if (entry.runtime.ptcBypass) return;
		if (isOpenAdmission(this.cfg)) return;
		if (!this.cfg.dynamicBaseEnabled || !isProgressive(this.cfg)) return;
		const pool = this.pool.current();
		if (pool.internalNames.includes(name)) return;
		const rec = pool.byName.get(name);
		if (!rec || !rec.registered) return;
		if (entry.runtime.hostExemptNames.has(name)) return;
		if (entry.state.denied.has(name) || isManualOnly(rec, this.cfg)) return;
		if (!this.isInSessionUniverse(entry, name)) return;
		const counts = entry.runtime.callCounts;
		const prev = counts.get(name) ?? 0;
		if (prev === 0 && counts.size >= effectiveSessionCallCountLimit(pool.names.length)) {
			const oldest = counts.keys().next().value;
			if (oldest !== void 0) counts.delete(oldest);
		}
		const next = Math.min(1e6, prev + 1);
		counts.set(name, next);
		if (next < this.cfg.promoteAfterCalls) return;
		const promoted = entry.state.promotedTools;
		if (promoted.has(name) || entry.state.baseSet.includes(name)) return;
		if (promoted.size >= effectiveSessionPromotedLimit(pool.names.length)) {
			this.metrics.inc("dynamic_base_promoted_capped_total");
			return;
		}
		promoted.add(name);
		entry.state.needBaseResolve = true;
		this.metrics.inc("dynamic_base_promoted_total");
		this.auditLog.push({
			kind: "dynamic_promote",
			actor: "policy",
			tool: name,
			workspace: entry.runtime.boundIndex ?? void 0,
			detail: {
				calls: next,
				threshold: this.cfg.promoteAfterCalls
			}
		});
	}
	visibleSetOf(state, view, pool) {
		return computeVisibleSet(state, view, pool, this.cfg.unmanagedPolicy);
	}
	hostUniverseKey(agent, exempt, extraSeen) {
		let sourceNames = [];
		try {
			sourceNames = this.toolsSource?.().map((d) => d.name) ?? [];
		} catch {}
		const scopeNames = agent ? this.readHostVisibleNames(agent) ?? [] : [];
		return buildHostUniverseKey({
			pool: this.pool.current(),
			sourceNames,
			scopeNames,
			extraSeen,
			exempt
		});
	}
	denyKeyOf(visible, allNames) {
		return buildDenyKey(visible, allNames);
	}
	computeVisible(entry, view) {
		const pool = this.pool.current();
		const visible = this.visibleSetOf(entry.state, view, pool);
		let sourceNames = [];
		try {
			sourceNames = this.toolsSource?.().map((d) => d.name) ?? [];
		} catch {}
		const agent = this.agentRefs.get(entry.agentId);
		const scopeNames = agent ? this.readHostVisibleNames(agent) ?? [] : [];
		if (entry.runtime.universeKnown && entry.runtime.presetScopeNames !== null) for (const n of scopeNames) entry.runtime.presetScopeNames.add(n);
		for (const n of scopeNames) entry.runtime.seenHostNames.add(n);
		const allNames = mergeVisibleNames(pool, sourceNames, scopeNames, entry.runtime.seenHostNames);
		for (const n of allNames) entry.runtime.seenHostNames.add(n);
		if (this.cfg.unmanagedPolicy === "pass-through") addPassThroughScopeVisible(visible, entry.state, view, pool, scopeNames);
		return {
			visible,
			allNames
		};
	}
	readHostVisibleNames(agent) {
		return readHostVisibleNamesFromTools(agent.ctx?.tools);
	}
	/** E-03：校验上一步 restrict 效果；不匹配先重试一次，再次不匹配进入降级并等待半开探测。 */
	verifyAppliedSet(agent, entry) {
		const rt = entry.runtime;
		const pending = rt.verifyPending;
		if (!pending) return;
		rt.verifyPending = null;
		if (this.adapterDegraded || rt.adapterMode !== "scope-restrict" || this.effectiveMode() === "observe-only") return;
		const hostNames = this.readHostVisibleNames(agent);
		if (!hostNames || hostNames.length === 0) return;
		const hostSet = new Set(hostNames);
		const poolNames = this.pool.current().names;
		if (pending.hidden.length > 0 && poolNames.length > 0 && poolNames.every((n) => hostSet.has(n))) return;
		const exempt = rt.hostExemptNames;
		const observed = rt.observedHostNames;
		const leaked = pending.hidden.filter((n) => hostSet.has(n) && !exempt.has(n));
		const missing = pending.expected.filter((n) => !hostSet.has(n) && !exempt.has(n) && (observed === null || observed.has(n)));
		if (leaked.length === 0 && missing.length === 0) {
			rt.mismatchRetries = 0;
			return;
		}
		if (leaked.length > 0 || missing.length > 0) {
			this.metrics.inc("apply_mismatch_total");
			this.auditLog.push({
				kind: "apply_mismatch",
				actor: "system",
				reasonCode: "GW-E-204",
				detail: {
					leaked: leaked.length,
					missing: missing.length
				}
			});
			rt.mismatchRetries += 1;
			this.disposeAdapter(rt);
			rt.adapterMode = "observe-only";
			entry.state.adapterMode = "observe-only";
			if (rt.mismatchRetries > 1) this.enterDegraded("APPLY_MISMATCH", `leaked=${leaked.length},missing=${missing.length}`);
			else this.metrics.inc("apply_mismatch_retry_total");
		}
	}
	degradeProbeFailed(entry) {
		entry.runtime.adapterMode = "observe-only";
		entry.state.adapterMode = "observe-only";
		entry.runtime.restrictionActive = false;
		entry.runtime.verifyPending = null;
		this.probeAttempt += 1;
		this.nextProbeAt = this.now() + Math.min(PROBE_MAX_MS, PROBE_BASE_MS * 2 ** Math.min(this.probeAttempt, 4));
		this.metrics.inc("probe_total", { result: "fail" });
	}
	/** 半开探测：退避到期后重试 restrict；成功恢复并让其他会话下一步重施约束。 */
	tryProbeDegraded(agent, entry, view) {
		if (!this.capabilities.restrict) {
			this.degradeProbeFailed(entry);
			return false;
		}
		const rt = entry.runtime;
		const { visible, allNames } = this.computeVisible(entry, view);
		const denyKey = this.denyKeyOf(visible, allNames);
		if (rt.restrictionActive && rt.adapterMode === "scope-restrict" && rt.appliedDenyKey === denyKey && (denyKey === "" || rt.adapterDisposer !== null)) {
			this.refreshHostExemptNames(entry, agent, visible, allNames);
			rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames);
			return true;
		}
		const res = this.adapter.applyRestriction(agent.ctx?.tools, visible, allNames);
		if (!res.ok) {
			this.degradeProbeFailed(entry);
			return false;
		}
		this.refreshHostExemptNames(entry, agent, visible, allNames);
		for (const n of allNames) rt.seenHostNames.add(n);
		const attempts = this.probeAttempt + 1;
		this.disposeAdapter(rt);
		rt.adapterDisposer = res.dispose;
		rt.adapterMode = res.mode;
		rt.restrictionActive = true;
		rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames);
		rt.appliedDenyKey = denyKey;
		entry.state.adapterMode = res.mode;
		const hidden = allNames.filter((n) => !visible.has(n) && !NON_DENIABLE$1.has(n));
		rt.verifyPending = hidden.length > 0 ? {
			expected: [...visible].sort(),
			hidden: [...hidden].sort()
		} : null;
		rt.mismatchRetries = 0;
		this.adapterDegraded = false;
		this.degradedReason = void 0;
		this.probeAttempt = 0;
		this.nextProbeAt = 0;
		this.metrics.inc("adapter_restored_total");
		this.metrics.inc("probe_total", { result: "ok" });
		this.auditLog.push({
			kind: "adapter_restored",
			actor: "system",
			detail: { attempts }
		});
		for (const other of this.sessions.list()) {
			if (other === entry) continue;
			other.runtime.restrictionActive = false;
			other.runtime.verifyPending = null;
		}
		return true;
	}
};
// src/gateway/core-policy.ts
var GatewayCorePolicy = class extends GatewayCoreVisible {
	applyVisibility(entry, agent, view) {
		const rt = entry.runtime;
		if (rt.ptcBypass) {
			this.disposeAdapter(rt);
			rt.adapterMode = null;
			entry.state.adapterMode = null;
			return true;
		}
		if (!this.cfg.enabled || this.effectiveMode() === "observe-only") {
			this.disposeAdapter(rt);
			rt.adapterMode = "observe-only";
			entry.state.adapterMode = "observe-only";
			return true;
		}
		if (!this.capabilities.restrict) {
			rt.adapterMode = "observe-only";
			entry.state.adapterMode = "observe-only";
			this.enterDegraded("HOST_CAPABILITY_MISSING", "restrict-unavailable");
			return false;
		}
		const { visible, allNames } = this.computeVisible(entry, view);
		const denyKey = this.denyKeyOf(visible, allNames);
		if (rt.restrictionActive && rt.adapterMode === "scope-restrict" && rt.appliedDenyKey === denyKey && (denyKey === "" || rt.adapterDisposer !== null)) {
			this.refreshHostExemptNames(entry, agent, visible, allNames);
			rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames);
			if (rt.verifyPending === null && allNames.length > 0) {
				const hidden = buildDenyList(visible, allNames);
				rt.verifyPending = hidden.length > 0 ? {
					expected: [...visible].sort(),
					hidden: [...hidden].sort()
				} : null;
			}
			return true;
		}
		const res = this.adapter.applyRestriction(agent.ctx?.tools, visible, allNames);
		if (res.ok) {
			this.disposeAdapter(rt);
			this.refreshHostExemptNames(entry, agent, visible, allNames);
			for (const n of allNames) rt.seenHostNames.add(n);
			rt.adapterDisposer = res.dispose;
			rt.adapterMode = res.mode;
			rt.restrictionActive = true;
			rt.appliedUniverseKey = this.hostUniverseKey(agent, rt.hostExemptNames, rt.seenHostNames);
			rt.appliedDenyKey = denyKey;
			entry.state.adapterMode = res.mode;
			const hidden = allNames.filter((n) => !visible.has(n) && !NON_DENIABLE$1.has(n));
			rt.verifyPending = hidden.length > 0 ? {
				expected: [...visible].sort(),
				hidden: [...hidden].sort()
			} : null;
			rt.mismatchRetries = 0;
			if (res.dispose !== null) this.metrics.inc("restrict_applied_total");
			return true;
		}
		this.disposeAdapter(rt);
		rt.adapterMode = "observe-only";
		entry.state.adapterMode = "observe-only";
		this.enterDegraded("RESTRICT_FAILED", res.reason ?? "restrict-failed");
		return false;
	}
	readWorkspaceFact(agent) {
		return readWorkspaceFactFromHost(agent, () => this.metrics.inc("workspace_resolve_failed_total"));
	}
	onWorkspaceCommitted(evt) {
		for (const entry of this.sessions.list()) {
			if (!(entry.state.workspaceKey === evt.key || entry.runtime.boundKey === evt.key)) continue;
			if (evt.tighten) {
				entry.runtime.pendingReconcile = true;
				this.metrics.inc("workspace_reconcile_marked_total");
			}
			if (this.cfg.workspace.applyMode === "immediate" && !evt.tighten) entry.runtime.snapshotFrozen = false;
		}
	}
	entryOrError(agentId) {
		if (!agentId) return { error: {
			ok: false,
			code: "GW-E-504"
		} };
		const entry = this.sessions.get(agentId);
		if (!entry) return { error: {
			ok: false,
			code: "GW-E-504"
		} };
		return { entry };
	}
	unlock(agentId, toolName) {
		const { entry, error } = this.entryOrError(agentId);
		if (!entry) return error;
		const pool = this.pool.current();
		const rec = pool.byName.get(toolName);
		if (!rec || !rec.registered) return {
			ok: false,
			code: "GW-E-305"
		};
		if (rec.availability !== null && !rec.availability.available) return {
			ok: false,
			code: "GW-E-302"
		};
		const view = this.views.get(entry.agentId) ?? null;
		const custom = view !== null && view.mode === "custom";
		if (custom && view && view.denied.has(toolName)) return {
			ok: false,
			code: "GW-E-307"
		};
		if (entry.state.denied.has(toolName)) return {
			ok: false,
			code: "GW-E-303"
		};
		if (custom && view && !view.allowed.has(toolName)) return {
			ok: false,
			code: "GW-E-308"
		};
		if (entry.state.activeSet.has(toolName)) {
			if (isOpenAdmission(this.cfg)) {
				entry.state.manualActivated?.add(toolName);
				entry.state.deactivated?.delete(toolName);
			}
			return {
				ok: true,
				activeSetSize: entry.state.activeSet.size
			};
		}
		if (!isOpenAdmission(this.cfg)) {
			if (entry.state.activeSet.size >= this.cfg.maxActiveTools) return {
				ok: false,
				code: "GW-E-401"
			};
			if ([...entry.state.activeSet].reduce((s, n) => s + (pool.byName.get(n)?.tokens ?? 0), 0) + (rec.tokens ?? 0) > this.cfg.maxActiveTokens) return {
				ok: false,
				code: "GW-E-402"
			};
		}
		entry.state.activeSet.add(toolName);
		entry.state.suspended.delete(toolName);
		entry.state.deactivated?.delete(toolName);
		entry.state.manualActivated?.add(toolName);
		entry.state.feedbackActivated?.delete(toolName);
		entry.state.feedbackQueue = entry.state.feedbackQueue.filter((n) => n !== toolName);
		this.reapplyAfterManual(entry);
		this.auditLog.push({
			kind: "manual_unlock",
			actor: "user",
			tool: toolName,
			workspace: view?.index ?? void 0
		});
		return {
			ok: true,
			activeSetSize: entry.state.activeSet.size
		};
	}
	deny(agentId, toolName) {
		const { entry, error } = this.entryOrError(agentId);
		if (!entry) return error;
		const rec = this.pool.current().byName.get(toolName);
		if (!rec || !rec.registered) return {
			ok: false,
			code: "GW-E-305"
		};
		if (rec.availability !== null && !rec.availability.available) return {
			ok: false,
			code: "GW-E-302"
		};
		const denyLimit = effectiveSessionDeniedLimit(this.pool.current().names.length);
		if (!entry.state.denied.has(toolName) && entry.state.denied.size >= denyLimit) return {
			ok: false,
			code: "GW-E-306"
		};
		entry.state.denied.add(toolName);
		entry.state.activeSet.delete(toolName);
		entry.state.suspended.delete(toolName);
		entry.state.feedbackQueue = entry.state.feedbackQueue.filter((n) => n !== toolName);
		entry.state.feedbackActivated?.delete(toolName);
		entry.state.manualActivated?.delete(toolName);
		this.reapplyAfterManual(entry);
		this.auditLog.push({
			kind: "manual_deny",
			actor: "user",
			tool: toolName
		});
		return {
			ok: true,
			activeSetSize: entry.state.activeSet.size
		};
	}
	undeny(agentId, toolName) {
		const { entry, error } = this.entryOrError(agentId);
		if (!entry) return error;
		if (!entry.state.denied.has(toolName)) {
			const view = this.views.get(entry.agentId) ?? null;
			if (view !== null && view.mode === "custom" && view.denied.has(toolName)) return {
				ok: false,
				code: "GW-E-307",
				activeSetSize: entry.state.activeSet.size
			};
			return {
				ok: true,
				activeSetSize: entry.state.activeSet.size
			};
		}
		entry.state.denied.delete(toolName);
		entry.state.needBaseResolve = true;
		this.reapplyAfterManual(entry);
		this.auditLog.push({
			kind: "manual_undeny",
			actor: "user",
			tool: toolName
		});
		return {
			ok: true,
			activeSetSize: entry.state.activeSet.size
		};
	}
	/**
	* v1.41：首次隐藏调用反馈后立即放行该工具。
	* 首调仍由 guard 返回 NOT_ACTIVE；满足自动解锁条件的工具在此立即写入 activeSet/feedbackActivated
	* 并通过 v1.42 微任务合并刷新 restrict 与持久化，使同一步并行调用及后续步骤直接放行，不再依赖下一次 pre-step 才释放。
	*/
	promoteFeedbackToolNow(entry, toolName) {
		if (this.disposed || !this.cfg.enabled) return false;
		const state = entry.state;
		const pool = this.pool.current();
		const view = this.views.get(entry.agentId) ?? null;
		if (!canPromoteFeedbackNow({
			cfg: this.cfg,
			pool,
			state,
			toolName,
			view,
			inUniverse: this.isInSessionUniverse(entry, toolName)
		})) return false;
		markFeedbackActivated(state, toolName);
		this.scheduleFeedbackVisibility(entry);
		this.auditLog.push({
			kind: "feedback_unlock",
			actor: "policy",
			tool: toolName,
			workspace: view?.index ?? void 0,
			detail: { mode: "immediate" }
		});
		this.metrics.inc("feedback_immediate_unlock_total");
		this.persistSessionEntry(entry);
		return true;
	}
	/** v1.42：guard/pre-execute 唤醒栈内不同步改宿主 restrict，微任务合并刷新当前激活集。 */
	scheduleFeedbackVisibility(entry) {
		scheduleVisibilityOnce(entry, () => {
			if (this.disposed || this.sessions.get(entry.agentId) !== entry) return;
			const agent = this.agentRefs.get(entry.agentId);
			if (!agent) return;
			const view = this.views.get(entry.agentId) ?? null;
			if (!this.applyVisibility(entry, agent, view)) return;
			const pool = this.pool.current();
			const finalNames = pool.names.filter((n) => entry.state.activeSet.has(n));
			entry.state.appliedNames = finalNames;
			entry.state.appliedFingerprint = fingerprint(pool, [...finalNames].sort(cmpStr));
			this.persistSessionEntry(entry);
		}, (err) => {
			this.metrics.inc("visibility_sync_failed_total");
			this.recordError("visibility_sync", err);
		});
	}
	reapplyAfterManual(entry) {
		const agent = this.agentRefs.get(entry.agentId);
		const view = this.views.get(entry.agentId) ?? null;
		const pool = this.pool.current();
		const finalNames = pool.names.filter((n) => entry.state.activeSet.has(n));
		const fp = fingerprint(pool, [...finalNames].sort(cmpStr));
		let applied = false;
		if (agent) applied = this.applyVisibility(entry, agent, view);
		if (applied) {
			entry.state.appliedNames = finalNames;
			entry.state.appliedFingerprint = fp;
		}
		this.lastDecisions.set(entry.agentId, buildResyncedDecision(entry.state, fp));
		this.persistSessionEntry(entry);
	}
	evaluate(agentId) {
		if (this.disposed) return {
			ok: false,
			code: "GW-E-504"
		};
		const entry = this.sessions.get(agentId);
		if (!entry) return {
			ok: false,
			code: "GW-E-504"
		};
		const agent = this.agentRefs.get(agentId);
		if (!agent) return {
			ok: false,
			code: "GW-E-504"
		};
		this.onPreStep(agent, {
			stepKey: null,
			messages: []
		}).catch(() => {
			this.metrics.inc("pre_step_error_total");
		});
		return {
			ok: true,
			activeSetSize: entry.state.activeSet.size
		};
	}
	explain(agentId, toolName) {
		const entry = this.sessions.get(agentId);
		if (!entry) return null;
		const pool = this.pool.current();
		const view = this.views.get(agentId) ?? null;
		const state = entry.state;
		const decision = this.lastDecisions.get(agentId);
		const baseIncluded = resolveBase(pool, this.cfg, {
			universe: this.sessionUniverseFor(entry),
			promoted: [...state.promotedTools],
			excluded: state.deactivated,
			presetTools: this.presetToolsetFor(entry)
		}).baseSet.includes(toolName);
		return buildToolExplain({
			cfg: this.cfg,
			pool,
			state,
			view,
			decision,
			toolName,
			baseIncluded
		});
	}
	resolveWorkspace(agentId) {
		const entry = this.sessions.get(agentId);
		if (!entry) return null;
		const rt = entry.runtime;
		if (rt.boundSource === "none" && !rt.boundIndex) return null;
		const profile = rt.boundKey ? this.workspace.storeState().profiles.find((p) => p.key === rt.boundKey) ?? null : null;
		const res = {
			index: rt.boundIndex ?? "",
			mode: profile?.mode ?? "inherit",
			source: rt.boundSource
		};
		const entryIdx = rt.boundIndex;
		if (entryIdx) {
			const e = this.workspace.storeState().index.get(entryIdx);
			if (e?.hostId) res.hostId = e.hostId;
		}
		return res;
	}
	listWorkspaces() {
		return this.workspace.listWorkspaces();
	}
	/** v1.17：宿主工作区同步能力与数量。 */
	hostWorkspaceStatus() {
		return this.workspace.hostStatus();
	}
	getWorkspace(index) {
		return this.workspace.getWorkspace(index);
	}
	async putWorkspace(index, patch, opts) {
		await this.init();
		return await this.workspace.putWorkspace(index, patch, opts);
	}
	async deleteWorkspace(index, opts) {
		await this.init();
		return await this.workspace.deleteWorkspace(index, opts);
	}
	async actWorkspaceSuggestion(index, toolName, action, opts) {
		await this.init();
		return await this.workspace.actWorkspaceSuggestion(index, toolName, action, opts);
	}
	/** 保存前预览（纯计算，不落盘）。 */
	previewWorkspace(index, patch) {
		return this.workspace.previewWorkspace(index, patch);
	}
	/** v1.20：会话级可发现性过滤——已用户/工作空间禁止或范围外的工具不出现在发现结果中，避免诱导无效激活。 */
	isDiscoverableInSession(rec, entry, view) {
		if (!entry) return true;
		if (entry.state.denied.has(rec.name)) return false;
		if (view && view.mode === "custom" && (view.denied.has(rec.name) || !view.allowed.has(rec.name))) return false;
		if (entry.runtime.ptcBypass) return entry.state.activeSet.has(rec.name);
		if (!this.isInSessionUniverse(entry, rec.name)) return false;
		return true;
	}
	/** v1.30：工具搜索（打分排序委托 discover 纯函数域；核心提供会话可见集与可发现性过滤）。 */
	searchGatewayTools(entry, query, limit) {
		const pool = this.pool.current();
		const view = entry ? this.views.get(entry.agentId) ?? null : null;
		const visible = entry ? this.visibleSetOf(entry.state, view, pool) : /* @__PURE__ */ new Set();
		return searchDiscoverItems({
			cfg: this.cfg,
			pool,
			visible,
			query,
			limit,
			isDiscoverable: (rec) => this.isDiscoverableInSession(rec, entry, view)
		});
	}
	/** v1.30：工具列表（无关键词；按插件/名称稳定排序，委托 discover 纯函数域）。 */
	listGatewayTools(entry, limit) {
		const pool = this.pool.current();
		const view = entry ? this.views.get(entry.agentId) ?? null : null;
		const visible = entry ? this.visibleSetOf(entry.state, view, pool) : /* @__PURE__ */ new Set();
		return listDiscoverItems({
			cfg: this.cfg,
			pool,
			visible,
			limit,
			isDiscoverable: (rec) => this.isDiscoverableInSession(rec, entry, view)
		});
	}
};
// src/gateway/core-service.ts
var GatewayCoreService = class extends GatewayCorePolicy {
	/**
	* v1.20：gateway_tools 的执行入口（search/list/activate/status）。
	* 失败以值返回（不抛出）；严格校验参数键；激活遵守 manual/denied/scope/suspended/预算约束。
	*/
	handleGatewayTools(agentId, rawArgs) {
		if (this.disposed) return {
			ok: false,
			action: "invalid",
			error: {
				code: "GATEWAY_DISPOSED",
				message: "gateway is disposed"
			}
		};
		if (!this.cfg.enabled) return {
			ok: false,
			action: "invalid",
			error: {
				code: "GATEWAY_DISABLED",
				message: "gateway is disabled"
			}
		};
		try {
			return runGatewayToolsCommand(this.toolsCommandHost(), agentId, rawArgs);
		} catch {
			return {
				ok: false,
				action: "invalid",
				error: {
					code: "INTERNAL_ERROR",
					message: "gateway_tools failed"
				}
			};
		}
	}
	/** v1.30：组装 gateway_tools 命令域宿主接口（拆分自 runGatewayTools，行为与 v1.29 一致）。 */
	toolsCommandHost() {
		const pool = this.pool.current();
		return {
			cfg: this.cfg,
			pool,
			sessionOf: (agentId) => agentId ? this.sessions.get(agentId) : void 0,
			viewOf: (agentId) => this.views.get(agentId) ?? null,
			visible: (entry, view) => this.visibleSetOf(entry.state, view, pool),
			isInSessionUniverse: (entry, name) => this.isInSessionUniverse(entry, name),
			search: (entry, query, limit) => this.searchGatewayTools(entry, query, limit),
			list: (entry, limit) => this.listGatewayTools(entry, limit),
			reapplyAfterManual: (entry) => this.reapplyAfterManual(entry),
			onDiscovery: (kind, _entry, outcome) => {
				if (kind === "deactivate") {
					this.metrics.inc("discovery_deactivate_total", { result: outcome.resultKind });
					this.auditLog.push({
						kind: "discovery_deactivate",
						actor: "policy",
						workspace: outcome.viewIndex,
						detail: {
							requested: outcome.requested,
							deactivated: outcome.changed,
							refused: outcome.requested - outcome.changed,
							result: outcome.resultKind,
							...outcome.changed > 0 ? { tools: outcome.tools.join(",").slice(0, 120) } : {}
						}
					});
				} else {
					this.metrics.inc("discovery_activate_total", { result: outcome.resultKind });
					this.auditLog.push({
						kind: "discovery_activate",
						actor: "policy",
						workspace: outcome.viewIndex,
						detail: {
							requested: outcome.requested,
							activated: outcome.changed,
							refused: outcome.requested - outcome.changed,
							result: outcome.resultKind,
							...outcome.changed > 0 ? { tools: outcome.tools.join(",").slice(0, 120) } : {}
						}
					});
				}
			}
		};
	}
	poolEntries(agentId) {
		const pool = this.pool.current();
		const entry = agentId ? this.sessions.get(agentId) : void 0;
		const view = agentId ? this.views.get(agentId) ?? null : null;
		const baseSet = new Set(entry?.runtime.ptcBypass ? [] : resolveBase(pool, this.cfg, {
			universe: entry ? this.sessionUniverseFor(entry) : null,
			promoted: entry ? [...entry.state.promotedTools] : [],
			excluded: entry?.state.deactivated,
			presetTools: entry ? this.presetToolsetFor(entry) : null
		}).baseSet);
		return buildPoolEntries({
			cfg: this.cfg,
			pool,
			entry,
			view,
			baseSet
		});
	}
	/**
	* v1.19：更新宿主插件目录快照（只读替换；不重置工具池或会话状态）。
	* plugin-apply.ts 在初始化、tools/change 与插件清单变更事件后调用。
	*/
	setHostPluginCatalog(catalog) {
		if (this.disposed) return;
		this.hostPluginCatalog = sanitizeHostPluginCatalog(catalog);
		const officialPlugins = /* @__PURE__ */ new Set();
		for (const record of this.hostPluginCatalog.plugins) if (record.origin === "official") {
			if (typeof record.pluginId === "string" && record.pluginId.length > 0) officialPlugins.add(record.pluginId);
		}
		this.pool.setOfficialPlugins(officialPlugins);
	}
	/** 面板工具池插件目录：宿主已安装插件元数据 + 当前工具池分组计数（v1.19；v1.30 投影委托 pool-view）。 */
	poolPlugins(agentId) {
		return buildPoolPlugins(this.poolEntries(agentId), this.hostPluginCatalog);
	}
	/** 会话短索引 → agentId（HTTP 桥内部用）。 */
	agentIdOfSessionIndex(index) {
		return this.sessions.byIndex(index)?.agentId ?? null;
	}
	/** 面板审计列表（最新在前；kind 前缀过滤）。 */
	auditEvents(limit = 100, kind) {
		return this.auditLog.list(limit, kind);
	}
	/** v1.17：审计服务端查询（过滤/分页/统计/分面）。 */
	auditQuery(filter = {}) {
		return this.auditLog.query(filter);
	}
	/** v1.17：审计导出（CSV/JSON，有界 + 公式注入防护）。 */
	auditExport(format, filter = {}) {
		return this.auditLog.exportAudit(format, filter);
	}
	/** 面板 GET /config：返回 revision 与生效配置的只读副本。 */
	getConfig() {
		return {
			revision: this.configRevision,
			config: cloneJson(this.cfg)
		};
	}
	/**
	* 面板 PUT /config：If-Match 必须等于当前 revision（否则 GW-E-605）；
	* Schema 校验失败保留旧值并返回 GW-E-601；成功时 revision 递增。
	*/
	updateConfig(patch, opts) {
		if (!Number.isInteger(opts.ifMatch) || opts.ifMatch !== this.configRevision) return {
			ok: false,
			code: "GW-E-605",
			revision: this.configRevision
		};
		const res = this.patchConfig(patch);
		if (!res.ok) return {
			ok: false,
			code: "GW-E-601",
			errors: res.errors.slice(0, 30)
		};
		return {
			ok: true,
			revision: this.configRevision,
			config: cloneJson(this.cfg),
			...res.warnings ? { warnings: res.warnings } : {}
		};
	}
	sessionIndexes() {
		return this.sessions.list().map((e) => e.index);
	}
	/**
	* v1.27：统一错误登记 —— 指标（errors_total{scope}）+ 脱敏日志（限流）+ 最近错误摘要（有界 32 组）。
	* 不保存 agentId、工作区路径或原始错误堆栈；调用方负责将业务审计事件另行写入 auditLog。
	*/
	recordError(scope, err, code) {
		try {
			const scopeKey = safeToken(scope, 32) || "unknown";
			const codeKey = code ? safeToken(code, 24) : void 0;
			const key = `${scopeKey}|${codeKey ?? ""}`;
			const summary = redactText(err, 140);
			const at = this.now();
			const prev = this.errors.get(key);
			const rec = {
				scope: scopeKey,
				...codeKey ? { code: codeKey } : {},
				count: (prev?.count ?? 0) + 1,
				lastAt: at,
				summary
			};
			this.errors.set(key, rec);
			if (this.errors.size > 32) {
				let oldestKey = null;
				let oldestAt = Number.POSITIVE_INFINITY;
				for (const [k, v] of this.errors) if (v.lastAt < oldestAt) {
					oldestAt = v.lastAt;
					oldestKey = k;
				}
				if (oldestKey !== null) this.errors.delete(oldestKey);
			}
			this.metrics.inc("errors_total", { scope: scopeKey });
			this.log.warn("error_recorded", {
				scope: scopeKey,
				...codeKey ? { code: codeKey } : {},
				summary,
				count: rec.count
			}, { throttleKey: `error:${key}` });
		} catch {}
	}
	errorSummary(limit = 8) {
		const n = Math.max(1, Math.min(32, Math.floor(limit)));
		return [...this.errors.values()].sort((a, b) => b.lastAt - a.lastAt || b.count - a.count).slice(0, n).map((e) => ({ ...e }));
	}
	/** 持久化使用统计（dispose 时）。 */
	flushUsage() {
		return this.workspace.usage.flush(this.now(), this.cfg.workspace.autoPull.windowDays + 2);
	}
	dispose() {
		if (this.disposePromise) return this.disposePromise;
		this.disposed = true;
		this.disposeHostPreExecute();
		if (this.poolCacheTimer) {
			clearTimeout(this.poolCacheTimer);
			this.poolCacheTimer = null;
		}
		this.auditLog.push({
			kind: "gateway_disposed",
			actor: "system"
		});
		for (const entry of this.sessions.list()) {
			this.workspace.releaseSession(entry.agentId);
			this.cleanupEntry(entry, "disposed");
		}
		this.adapterDegraded = false;
		this.degradedReason = void 0;
		this.disposePromise = this.disposeWithinBudget();
		return this.disposePromise;
	}
	async disposeWithinBudget() {
		const started = performance.now();
		const budget = this.disposeBudgetMs;
		const deadline = started + budget;
		let timedOut = false;
		const drainDeadline = started + Math.floor(budget * .5);
		let drainTimedOut = false;
		while (this.pendingTasks.size > 0) {
			const remain = drainDeadline - performance.now();
			if (remain <= 0) {
				drainTimedOut = true;
				break;
			}
			if (await settleWithin(Promise.allSettled(this.pendingTasks), remain) === "timeout") {
				drainTimedOut = true;
				break;
			}
		}
		if (drainTimedOut) {
			timedOut = true;
			this.metrics.inc("dispose_pending_timeout_total");
		}
		const flushes = [this.flushUsage().catch((err) => {
			this.metrics.inc("usage_flush_failed_total");
			this.recordError("usage_flush", err);
		})];
		if (this.stateStore && this.persistenceLoaded && this.cfg.persistence.enabled) flushes.push((async () => {
			try {
				if (this.cfg.persistence.cacheEnabled) this.stateStore.setPoolCache(this.pool.exportCache());
				await this.stateStore.flush();
			} catch (err) {
				this.metrics.inc("state_flush_failed_total");
				this.recordError("state_flush", err);
			}
		})());
		const remain = Math.max(0, deadline - performance.now());
		if (await settleWithin(Promise.allSettled(flushes), remain) === "timeout") {
			timedOut = true;
			this.metrics.inc("dispose_flush_timeout_total");
		}
		if (drainTimedOut) this.log.warn("dispose_pending_timeout", { budget_ms: budget });
		if (timedOut) {
			this.metrics.inc("dispose_timeout_total");
			this.log.warn("dispose_flush_timeout", { budget_ms: budget });
		}
		const elapsed = performance.now() - started;
		this.metrics.observe("dispose_ms", elapsed);
		this.log.info("dispose_complete", {
			ms: elapsed,
			budget_ms: budget,
			timed_out: timedOut,
			pending: this.pendingTasks.size
		});
	}
	/** 测试辅助：当前会话内部状态（只读）。 */
	sessionState(agentId) {
		return this.sessions.get(agentId)?.state;
	}
	/** 测试辅助：最近一次决策。 */
	lastDecision(agentId) {
		return this.lastDecisions.get(agentId);
	}
	/** 测试辅助：某会话视图。 */
	sessionView(agentId) {
		return this.views.get(agentId) ?? null;
	}
	/** 测试辅助：关键词估算文本长度（保留导出用途）。 */
	estimateTokenText(text) {
		return estimateTokens(text);
	}
};
// src/gateway/core-session.ts
var GatewayCoreSession = class extends GatewayCoreService {
	runtimeStateOf(entry) {
		if (this.agentRefs.has(entry.agentId)) return "live";
		return entry.runtime.restoredFromDisk ? "restored" : "snapshot";
	}
	runtimeEntriesByRef() {
		const map = /* @__PURE__ */ new Map();
		for (const entry of this.sessions.list()) {
			const ref = sessionRefOf(entry.agentId);
			if (ref && !map.has(ref)) map.set(ref, entry);
		}
		return map;
	}
	/** 解析某 sessionRef 的上下文：宿主成员/观测归属 + 运行时会话 + 预设默认工具集。 */
	resolveSessionContext(ref, runtimeMap = this.runtimeEntriesByRef()) {
		const entry = runtimeMap.get(ref) ?? null;
		const location = this.workspace.locateSessionMember(ref);
		if (!entry && !location) return null;
		const boundIndex = entry?.runtime.boundIndex ?? null;
		const workspaceIndex = location?.index ?? boundIndex;
		const entryMeta = workspaceIndex ? this.workspace.storeState().index.get(workspaceIndex) ?? null : null;
		const workspaceTitle = location?.workspaceTitle ?? entryMeta?.displayName;
		const hostWorkspaceId = location?.hostWorkspaceId ?? entryMeta?.hostWorkspace?.id;
		const source = location?.source ?? (entry ? "runtime" : "observed");
		let presetId = location?.presetId ?? null;
		let presetTools = [];
		let presetKnown = false;
		if (entry) {
			presetId = entry.runtime.presetId ?? presetId;
			presetTools = this.presetToolsetFor(entry);
			presetKnown = presetId !== null;
		} else if (presetId !== null && Array.isArray(this.hostPresetTools[presetId])) {
			presetTools = [...new Set(this.hostPresetTools[presetId])];
			presetKnown = true;
		}
		return {
			ref,
			member: location ? {
				ref,
				source: location.source,
				...location.presetId ? { presetId: location.presetId } : {},
				...location.createdAt ? { createdAt: location.createdAt } : {}
			} : null,
			location,
			entry,
			workspaceIndex,
			...workspaceTitle ? { workspaceTitle } : {},
			...hostWorkspaceId ? { hostWorkspaceId } : {},
			source,
			presetId,
			presetKnown,
			presetTools
		};
	}
	/**
	* 获取某会话的当前有效工作空间视图。
	* v1.38：以当前已提交的工作空间档案实时合成（denied/scope/pinned 始终是硬上界，
	* 不被运行期旧冻结视图滞后遮蔽；运行期实际应用仍由 pre-step 的收紧/对账流程完成）。
	*/
	sessionViewFor(ctx) {
		const idx = ctx.workspaceIndex ?? ctx.entry?.runtime.boundIndex ?? null;
		if (!idx) return null;
		const state = this.workspace.storeState();
		const indexEntry = state.index.get(idx);
		if (!indexEntry) return null;
		return composeWorkspaceView(idx, state.profiles.find((p) => p.key === indexEntry.key) ?? null, state.revision, this.pool.current(), this.cfg);
	}
	solveForContext(ctx) {
		const pool = this.pool.current();
		const view = this.sessionViewFor(ctx);
		const entry = ctx.entry;
		const universe = entry ? this.sessionUniverseFor(entry) : ctx.presetKnown || ctx.presetId ? deriveSessionUniverse({
			presetId: ctx.presetId,
			universeKnown: true,
			presetScopeNames: null,
			hostExemptNames: /* @__PURE__ */ new Set(),
			ptcBypass: false
		}, this.presetSources()) : null;
		const baseActive = this.presetToolsetBaseActive();
		const inherited = solveInheritedToolset({
			presetId: ctx.presetId,
			presetKnown: ctx.presetKnown,
			presetTools: ctx.presetTools,
			universe,
			view,
			pool,
			cfg: this.cfg,
			baseActive
		});
		const override = this.sessionOverrideOf(ctx.ref);
		return {
			solution: solveSessionToolset({
				presetId: ctx.presetId,
				presetKnown: ctx.presetKnown,
				presetTools: ctx.presetTools,
				universe,
				view,
				pool,
				cfg: this.cfg,
				override,
				baseActive,
				inherited
			}),
			override,
			view
		};
	}
	summaryOfContext(ctx, listedIndex) {
		const { solution, override } = this.solveForContext(ctx);
		const entry = ctx.entry;
		const state = entry ? this.runtimeStateOf(entry) : "unseen";
		const bound = entry?.runtime.boundIndex ?? void 0;
		return {
			ref: ctx.ref,
			...ctx.presetId ? { presetId: ctx.presetId } : {},
			...ctx.member?.createdAt ? { createdAt: ctx.member.createdAt } : {},
			source: ctx.location?.source === "host" ? "host" : "observed",
			...entry ? { runtimeIndex: entry.index } : {},
			runtimeState: state,
			...entry?.runtime.ptcBypass ? { ptcBypass: true } : {},
			workspaceIndex: listedIndex,
			...bound && bound !== listedIndex ? { boundWorkspaceIndex: bound } : {},
			toolset: {
				mode: override.mode,
				revision: override.revision,
				inheritedCount: solution.inheritedCount,
				effectiveCount: solution.effectiveCount,
				addedCount: solution.effective.addedTools.length,
				removedCount: solution.effective.removedTools.length,
				conflictCount: solution.conflictCount
			}
		};
	}
	/** v1.38：GET /workspaces/:idx/sessions（分页成员摘要，不暴露原始会话标识）。 */
	listWorkspaceSessions(index, opts = {}) {
		const snapshot = this.workspace.workspaceSessionMembers(index);
		if (!snapshot) return null;
		const total = snapshot.members.length;
		const offset = Math.max(0, Math.min(1e6, Math.floor(opts.offset ?? 0)));
		const limit = Math.max(1, Math.min(200, Math.floor(opts.limit ?? 20)));
		const page = snapshot.members.slice(offset, offset + limit);
		const runtimeMap = this.runtimeEntriesByRef();
		const sessions = [];
		for (const member of page) {
			const ctx = this.resolveSessionContext(member.ref, runtimeMap);
			if (!ctx) continue;
			sessions.push(this.summaryOfContext(ctx, index));
		}
		return {
			index,
			workspaceTitle: snapshot.workspaceTitle,
			total,
			offset,
			limit,
			observedCount: snapshot.observedCount,
			...snapshot.hostWorkspace ? { hostWorkspace: {
				id: snapshot.hostWorkspace.id,
				sessionCount: snapshot.hostWorkspace.sessionCount
			} } : {},
			sessions
		};
	}
	/** v1.38：GET /session/:ref（当前会话继承默认最小工具集与运行态只读投影）。 */
	getSessionToolset(ref) {
		const ctx = this.resolveSessionContext(ref);
		if (!ctx) return null;
		const { solution, override, view } = this.solveForContext(ctx);
		const entry = ctx.entry;
		let runtime = null;
		if (entry) {
			const state = this.runtimeStateOf(entry);
			const pool = this.pool.current();
			const visible = this.visibleSetOf(entry.state, view, pool);
			runtime = {
				index: entry.index,
				state,
				steps: entry.state.steps,
				baseCount: entry.state.baseSet.length,
				activeCount: entry.state.activeSet.size,
				visibleCount: visible.size,
				...entry.runtime.ptcBypass ? { ptcBypass: true } : {}
			};
		}
		return {
			ref,
			workspaceIndex: ctx.workspaceIndex,
			...ctx.workspaceTitle ? { workspaceTitle: ctx.workspaceTitle } : {},
			...ctx.hostWorkspaceId ? { hostWorkspaceId: ctx.hostWorkspaceId } : {},
			source: ctx.source,
			...ctx.presetId ? { presetId: ctx.presetId } : {},
			presetKnown: ctx.presetKnown,
			runtime,
			inherited: solution.inherited,
			override,
			effective: solution.effective,
			tools: solution.tools,
			revision: override.revision
		};
	}
	/** v1.39：PUT /session/:ref/toolset —— 校验 If-Match、持久化 delta、审计并触发在途会话下一步重算。 */
	async putSessionToolset(ref, patch, opts) {
		const ctx = this.resolveSessionContext(ref);
		if (!ctx) return {
			ok: false,
			code: "GW-E-504"
		};
		const normalized = normalizeSessionToolsetPatch(patch);
		if (!normalized) return {
			ok: false,
			code: "GW-E-614"
		};
		const before = this.sessionOverrideOf(ref);
		const res = await this.sessionToolsets.put(ref, normalized, opts.ifMatch, this.now());
		if (!res.ok) return res;
		const nextAdded = new Set(normalized.added ?? []);
		const nextRemoved = new Set(normalized.removed ?? []);
		for (const entry of this.sessions.list()) {
			if (sessionRefOf(entry.agentId) !== ref) continue;
			entry.state.needBaseResolve = true;
			for (const tool of before.added) if (!nextAdded.has(tool)) entry.state.activeSet.delete(tool);
			for (const tool of nextRemoved) {
				entry.state.activeSet.delete(tool);
				entry.state.feedbackActivated?.delete(tool);
				entry.state.manualActivated?.delete(tool);
			}
			if (nextRemoved.size > 0) entry.state.feedbackQueue = entry.state.feedbackQueue.filter((n) => !nextRemoved.has(n));
			this.reapplyAfterManual(entry);
		}
		this.auditLog.push({
			kind: "session_toolset_changed",
			actor: "user",
			workspace: ctx.workspaceIndex ?? void 0,
			detail: {
				mode: normalized.mode,
				added: normalized.added?.length ?? 0,
				removed: normalized.removed?.length ?? 0,
				revision: res.entry.revision
			}
		});
		const detail = this.getSessionToolset(ref);
		return detail ? {
			ok: true,
			detail
		} : {
			ok: false,
			code: "GW-E-504"
		};
	}
};
// src/gateway/core.ts
const VERSION = "1.44.0";
/**
* 网关核心编排：事件驱动、策略纯函数、宿主适配、审计与指标、工作空间策略。
* 不依赖 Cordis 运行时（index.ts 负责事件接入），可脱离宿主在测试中驱动。
*/
var GatewayCore = class extends GatewayCoreSession {
	status(agentId) {
		const pool = this.pool.current();
		const wsState = this.workspace.storeState();
		const adapterDegradedActive = this.adapterDegraded && this.cfg.enabled && this.effectiveMode() !== "observe-only";
		const wsDegraded = wsState.degraded !== "none";
		const degradedReason = adapterDegradedActive ? this.degradedReason ?? "RESTRICT_FAILED" : wsDegraded ? `workspace_store_${wsState.degraded}` : void 0;
		const sessionEntry = agentId ? this.sessions.get(agentId) : void 0;
		const sessionView = agentId ? this.views.get(agentId) : void 0;
		const stats = this.stateStore?.stats();
		return buildGatewayStatus({
			version: VERSION,
			apiVersion: this.apiVersion,
			cfg: this.cfg,
			pool,
			entries: this.sessions.list(),
			wsState,
			hostWs: this.workspace.hostStatus(),
			adapterDegradedActive,
			degradedReason,
			effectiveMode: this.effectiveMode(),
			nextProbeAt: this.nextProbeAt,
			nowMs: this.now(),
			configRevision: this.configRevision,
			capabilities: this.capabilities,
			persistence: {
				configured: this.stateStore !== null,
				enabled: Boolean(this.stateStore && this.cfg.persistence.enabled),
				loaded: this.persistenceLoaded,
				degraded: this.stateStoreDegraded,
				cacheEnabled: Boolean(this.cfg.persistence.cacheEnabled),
				auditEnabled: Boolean(this.cfg.persistence.auditEnabled),
				snapshots: this.stateStore && this.persistenceLoaded ? this.stateStore.loadResultInfo().sessions : 0,
				...stats ? { stats: {
					writes: stats.writes,
					writeFailures: stats.writeFailures,
					coalesced: stats.coalesced,
					lastWriteMs: stats.lastWriteMs,
					bytes: stats.bytes
				} } : {}
			},
			errors: this.errorSummary(5),
			sessionEntry,
			sessionView,
			lastDecision: sessionEntry ? this.lastDecisions.get(sessionEntry.agentId) : void 0,
			visibleSet: sessionEntry ? this.visibleSetOf(sessionEntry.state, sessionView ?? null, pool) : /* @__PURE__ */ new Set(),
			universe: sessionEntry ? this.sessionUniverseFor(sessionEntry) : null,
			presetToolset: sessionEntry ? this.presetToolsetFor(sessionEntry) : [],
			presetToolsetBaseActive: this.presetToolsetBaseActive()
		});
	}
	/** v1.27：完整诊断快照（GET /api/tool-gateway/diagnostics）。 */
	diagnostics() {
		const p = this.stateStore?.stats();
		return {
			version: VERSION,
			apiVersion: API_VERSION,
			now: this.now(),
			metrics: this.metrics.snapshot(),
			errors: this.errorSummary(32),
			steps: {
				stats: this.stepBuffer.stats(),
				recent: this.stepBuffer.recent(50)
			},
			logs: this.log.recent(100),
			logStats: this.log.stats(),
			...p ? { persistence: {
				writes: p.writes,
				writeFailures: p.writeFailures,
				coalesced: p.coalesced,
				lastWriteMs: p.lastWriteMs,
				bytes: p.bytes
			} } : {}
		};
	}
};
// src/host/tool-scopes.ts
const MAX_PRESET_SCOPES = 64;
/** 推断工具显式归属插件；显式 pluginId 优先，未显式声明时返回 null（等待动态归属）。 */
function inferToolPluginId(def) {
	if (typeof def.pluginId === "string") {
		const explicit = def.pluginId.trim();
		if (explicit.length > 0) return explicit.slice(0, 128);
	}
	return null;
}
/** 纯转换：宿主 ToolDefinition[] → 池 HostToolDef[]（v1.19 不再做静态目录推断）。 */
function parseHostToolDefs(list) {
	const allNames = [];
	for (const item of list) if (typeof item === "object" && item !== null) {
		const n = item.name;
		if (typeof n === "string") allNames.push(n);
	}
	const defs = [];
	for (const item of list) {
		if (typeof item !== "object" || item === null) continue;
		const t = item;
		if (typeof t.name !== "string") continue;
		const def = {
			name: t.name,
			parameters: t.parameters ?? {}
		};
		if (typeof t.description === "string") def.description = t.description;
		if (Array.isArray(t.tags)) def.tags = t.tags.filter((x) => typeof x === "string");
		if (typeof t.pluginId === "string" && t.pluginId.trim().length > 0) {
			def.pluginId = t.pluginId.trim().slice(0, 128);
			def.explicitPluginId = def.pluginId;
		}
		if (t.deferLoading === true) def.deferLoading = true;
		if (t.guidance !== void 0 && t.guidance !== null) {
			const g = t.guidance;
			const textSrc = typeof g === "string" || typeof g === "function" ? g : g !== null && typeof g === "object" ? g.text : void 0;
			if (typeof textSrc === "string") def.guidance = textSrc.slice(0, 8e3);
			else if (typeof textSrc === "function") try {
				const out = textSrc(allNames);
				if (typeof out === "string") def.guidance = out.slice(0, 8e3);
				else def.guidanceUnreadable = true;
			} catch {
				def.guidanceUnreadable = true;
			}
			else def.guidanceUnreadable = true;
		}
		def.pluginId = inferToolPluginId(def);
		defs.push(def);
	}
	return defs;
}
/** 读取单个作用域（undefined=根；ScopeKey/Agent=对应作用域）的工具。 */
function readHostToolScope(tools, scope) {
	if (!tools || typeof tools.getAll !== "function") return [];
	const list = tools.getAll(scope);
	if (!Array.isArray(list)) return [];
	return parseHostToolDefs(list);
}
/** 同步读取根作用域（向后兼容测试/旧宿主）；吞掉 TOOL_REGISTRY_UNAVAILABLE 返回空。 */
function readHostToolDefs(tools, scope) {
	try {
		return readHostToolScope(tools, scope);
	} catch {
		return [];
	}
}
/**
* 合并采集：根作用域 ∪ 每个可用预设作用域 ∪ 活跃 Agent 作用域。
* 同名工具保留首次出现（显式/根优先），避免跨预设重复计数。
*/
async function collectHostToolDefs(sources) {
	const tools = sources.tools;
	const byName = /* @__PURE__ */ new Map();
	let scopes = 0;
	let failedScopes = 0;
	let presetCount = 0;
	const presetTools = {};
	let rootTools = [];
	const add = (defs) => {
		for (const def of defs) if (!byName.has(def.name)) byName.set(def.name, def);
	};
	if (tools && typeof tools.getAll === "function") try {
		const rootDefs = readHostToolScope(tools, void 0);
		add(rootDefs);
		rootTools = rootDefs.map((d) => d.name).slice(0, 512);
		scopes += 1;
	} catch {
		failedScopes += 1;
	}
	const presets = sources.agentPresets;
	if (presets && typeof presets.list === "function" && typeof presets.acquireScope === "function" && tools && typeof tools.getAll === "function") {
		let rows = [];
		try {
			rows = await presets.list();
		} catch {
			failedScopes += 1;
		}
		if (Array.isArray(rows)) for (const raw of rows) {
			if (presetCount >= MAX_PRESET_SCOPES) break;
			if (!raw || typeof raw !== "object") continue;
			const row = raw;
			if (typeof row.id !== "string" || !PRESET_ID_RE$1.test(row.id)) continue;
			if (typeof row.broken === "string") continue;
			presetCount += 1;
			let lease = null;
			try {
				lease = await presets.acquireScope(row.id);
				const key = lease?.key;
				if (key !== void 0 && key !== null) {
					const scopedDefs = readHostToolScope(tools, key);
					add(scopedDefs);
					presetTools[row.id] = scopedDefs.map((d) => d.name).slice(0, 512);
					scopes += 1;
				} else failedScopes += 1;
			} catch {
				failedScopes += 1;
			} finally {
				try {
					if (lease && typeof lease[Symbol.asyncDispose] === "function") await lease[Symbol.asyncDispose]();
				} catch {}
			}
		}
	}
	if (tools && typeof tools.getAll === "function" && typeof sources.agents === "function") {
		let agents = [];
		try {
			agents = sources.agents();
		} catch {
			agents = [];
		}
		for (const agent of agents) {
			if (!agent || typeof agent !== "object") continue;
			try {
				add(readHostToolScope(tools, agent));
				scopes += 1;
			} catch {
				failedScopes += 1;
			}
		}
	}
	const defs = [...byName.values()];
	const hasOwnership = !!sources.ownership && (!!sources.ownership.loader || !!sources.ownership.registry);
	const hasCatalog = Array.isArray(sources.catalog) && sources.catalog.length > 0;
	if ((hasOwnership || hasCatalog) && defs.length > 0) try {
		const unknown = defs.filter((d) => !(typeof d.explicitPluginId === "string" && d.explicitPluginId.trim().length > 0));
		if (unknown.length > 0) {
			const owners = resolveHostToolOwners(unknown.map((d) => ({
				name: d.name,
				description: d.description,
				explicitPluginId: d.explicitPluginId ?? null,
				nameInCatalog: false
			})), sources.ownership, sources.catalog);
			for (const def of defs) {
				if (typeof def.explicitPluginId === "string" && def.explicitPluginId.trim().length > 0) continue;
				const owner = owners.get(def.name);
				if (owner) def.pluginId = owner.slice(0, 128);
			}
		}
	} catch {}
	const internalOwners = sources.internalOwners;
	if (internalOwners && defs.length > 0) for (const def of defs) {
		if (typeof def.explicitPluginId === "string" && def.explicitPluginId.trim().length > 0) continue;
		const owner = Object.hasOwn(internalOwners, def.name) ? internalOwners[def.name] : void 0;
		if (typeof owner === "string" && owner.trim().length > 0) def.pluginId = owner.trim().slice(0, 128);
	}
	return {
		defs,
		scopes,
		failedScopes,
		presetCount,
		presetTools,
		rootTools
	};
}
const PRESET_ID_RE$1 = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/**
* v1.22：解析活跃 Agent 的预设 id（只读、容错）。
* 优先级：实时组合 `composedPreset(agent.ctx)` → 会话记录 `presetForSession(agent.session)`
* → 常见对象字段（兼容旧宿主 / 测试替身）。
*/
function resolveAgentPresetId(presets, agent) {
	const clean = (v) => typeof v === "string" && PRESET_ID_RE$1.test(v.trim()) ? v.trim() : null;
	if (presets) {
		try {
			if (typeof presets.composedPreset === "function") {
				const id = clean(presets.composedPreset(agent?.ctx));
				if (id) return id;
			}
		} catch {}
		try {
			if (typeof presets.presetForSession === "function") {
				const id = clean(presets.presetForSession(agent?.session));
				if (id) return id;
			}
		} catch {}
	}
	if (!agent || typeof agent !== "object") return null;
	const a = agent;
	const options = a.options && typeof a.options === "object" ? a.options : null;
	const header = a.session && typeof a.session === "object" ? a.session.header : void 0;
	for (const candidate of [
		a.agentPreset,
		a.presetId,
		options?.agentPreset,
		options?.preset,
		header?.agentPreset,
		header?.preset
	]) {
		const id = clean(candidate);
		if (id) return id;
	}
	return null;
}
/** 从宿主配置抓取可见的 agentPresets 服务（缺失返回 null）。 */
function resolveAgentPresets(host) {
	const usable = (svc) => {
		if (!svc || typeof svc !== "object") return null;
		const face = svc;
		const canCollect = typeof face.list === "function" && typeof face.acquireScope === "function";
		const canResolve = typeof face.composedPreset === "function" || typeof face.presetForSession === "function";
		return canCollect || canResolve ? face : null;
	};
	try {
		if (typeof host.get === "function") {
			const viaGet = usable(host.get("agentPresets", false));
			if (viaGet) return viaGet;
		}
	} catch {}
	try {
		return usable(host.agentPresets);
	} catch {
		return null;
	}
}
const PRESET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function resolveRegistry(host) {
	const usable = (svc) => svc && typeof svc === "object" && typeof svc.list === "function" ? svc : null;
	try {
		if (typeof host.get === "function") {
			const viaGet = usable(host.get("workspaceRegistry", false));
			if (viaGet) return viaGet;
		}
	} catch {}
	try {
		return usable(host.workspaceRegistry);
	} catch {
		return null;
	}
}
function cleanIso(value) {
	if (typeof value !== "string") return void 0;
	const s = value.trim();
	if (s.length === 0 || s.length > 64) return void 0;
	const t = Date.parse(s);
	return Number.isFinite(t) ? s : void 0;
}
function cleanText(value, max) {
	if (typeof value !== "string") return void 0;
	const s = value.trim();
	if (s.length === 0) return void 0;
	return s.slice(0, max);
}
function pathFromResult(value) {
	if (typeof value === "string") return cleanText(value, 2048);
	if (!value || typeof value !== "object") return void 0;
	const rec = value;
	for (const key of [
		"path",
		"cwd",
		"uri",
		"href"
	]) {
		const v = cleanText(rec[key], 2048);
		if (v) return v;
	}
}
/** 解析宿主工作区主目录：优先 v3 环境服务，回退旧版 `path`；失败返回 undefined。 */
function resolveMainDirectory(registry, row) {
	const legacy = cleanText(row.path, 2048);
	if (legacy) return legacy;
	const envId = cleanText(row.defaultEnvironmentId, 128);
	if (!envId) return void 0;
	try {
		const environments = registry.environments;
		if (environments && typeof environments.mainDirectory === "function") {
			const resolved = pathFromResult(environments.mainDirectory(envId));
			if (resolved) return resolved;
		}
	} catch {}
	return pathFromResult(row.mainDirectory);
}
function readSessionMembers(row) {
	const declaredIds = Array.isArray(row.sessionIds) ? row.sessionIds : [];
	let headers = null;
	try {
		if (typeof row.getSessionHeaders === "function") {
			const out = row.getSessionHeaders();
			if (Array.isArray(out)) headers = out;
		}
	} catch {
		headers = null;
	}
	const sessions = [];
	const seen = /* @__PURE__ */ new Set();
	let totalCount = 0;
	const pushSession = (idRaw, presetRaw, createdRaw) => {
		if (typeof idRaw !== "string") return;
		const ref = sessionRefOf(idRaw);
		if (!ref || seen.has(ref)) return;
		seen.add(ref);
		if (totalCount < 1e5) totalCount += 1;
		if (sessions.length >= 2e3) return;
		const preset = cleanText(presetRaw, 64);
		const createdAt = cleanIso(createdRaw);
		sessions.push({
			ref,
			...preset && PRESET_ID_RE.test(preset) ? { presetId: preset } : {},
			...createdAt ? { createdAt } : {}
		});
	};
	if (headers !== null) for (const h of headers) {
		if (!h || typeof h !== "object") continue;
		const rec = h;
		const origin = cleanText(rec.origin, 16);
		if (origin === "subagent" || origin === "side") continue;
		pushSession(rec.id, rec.agentPreset ?? rec.presetId, rec.createdAt);
	}
	else {
		for (const id of declaredIds) pushSession(id, void 0, void 0);
		totalCount = Math.min(declaredIds.length, 1e5);
	}
	return {
		sessionCount: totalCount,
		sessions
	};
}
function readHostWorkspaces(host) {
	const registry = resolveRegistry(host);
	if (!registry?.list) return [];
	let rows;
	try {
		const out = registry.list();
		if (!Array.isArray(out)) return [];
		rows = out;
	} catch {
		return [];
	}
	const seen = /* @__PURE__ */ new Set();
	const facts = [];
	for (const raw of rows) {
		if (!raw || typeof raw !== "object") continue;
		const row = raw;
		const id = cleanText(row.id, 128);
		if (!id || seen.has(id)) continue;
		const path = resolveMainDirectory(registry, row);
		if (!path) continue;
		seen.add(id);
		const { sessionCount, sessions } = readSessionMembers(row);
		const title = cleanText(row.title, 256) ?? path;
		const createdAt = cleanIso(row.createdAt);
		const updatedAt = cleanIso(row.updatedAt);
		facts.push({
			id,
			path,
			title,
			sessionCount,
			sessions,
			...createdAt ? { createdAt } : {},
			...updatedAt ? { updatedAt } : {}
		});
	}
	return facts;
}
function createHostWorkspaceSource(host) {
	return {
		supported: () => resolveRegistry(host) !== null,
		read: () => readHostWorkspaces(host)
	};
}
// src/bridge/http.ts
/**
* HTTP 桥底层工具：固定文案、状态码映射、安全头、ETag/304、请求体限长、令牌桶。
* 本模块不依赖 Cordis / 网关运行时，可被路由与单测直接引用。
*/
/** 固定错误文案表（GW-E-xxx → 固定英文文案，绝不回显用户输入）。 */
const ERROR_MESSAGES = {
	"GW-E-101": "Tool manifest is invalid",
	"GW-E-102": "Tool manifest is too large",
	"GW-E-103": "Tool manifest schema version is unsupported",
	"GW-E-104": "Declared tool did not register in time",
	"GW-E-105": "Availability report is stale",
	"GW-E-201": "Tool restriction failed",
	"GW-E-202": "Empty allow list was rejected by the host",
	"GW-E-203": "Required host capability is missing",
	"GW-E-204": "Applied tool set does not match the target",
	"GW-E-301": "Tool is not visible in the current scope",
	"GW-E-302": "Tool is currently unavailable",
	"GW-E-303": "Tool is denied by the user",
	"GW-E-304": "Tool only allows manual unlock",
	"GW-E-305": "Tool is not in the gateway pool",
	"GW-E-306": "Denied tool limit reached",
	"GW-E-307": "Tool is denied by the workspace policy",
	"GW-E-308": "Tool is outside the workspace allowed scope",
	"GW-E-309": "Workspace policy limit reached",
	"GW-E-401": "Active tool limit reached",
	"GW-E-402": "Active token budget reached",
	"GW-E-403": "Per-step unlock limit reached",
	"GW-E-404": "Tool is in unlock cooldown",
	"GW-E-501": "Policy evaluation failed",
	"GW-E-502": "Tool pool rebuild failed",
	"GW-E-503": "Tool gateway is degraded",
	"GW-E-504": "Session not found",
	"GW-E-601": "Request or configuration is invalid",
	"GW-E-602": "Request body is too large",
	"GW-E-603": "HTTP method is not allowed",
	"GW-E-604": "Tool gateway service is unavailable",
	"GW-E-605": "Configuration revision conflict",
	"GW-E-606": "Request origin is not allowed",
	"GW-E-607": "Request rate limit exceeded",
	"GW-E-608": "Content-Type must be application/json",
	"GW-E-609": "Workspace revision conflict",
	"GW-E-610": "Workspace policy patch is invalid",
	"GW-E-611": "Workspace store is degraded",
	"GW-E-612": "Workspace index not found",
	"GW-E-613": "Session toolset revision conflict",
	"GW-E-614": "Session toolset patch is invalid",
	"GW-E-615": "Session toolset store is degraded"
};
function fixedMessage(code) {
	return ERROR_MESSAGES[code] ?? "Request failed";
}
const STATUS_BY_CODE = {
	"GW-E-301": 403,
	"GW-E-302": 409,
	"GW-E-303": 409,
	"GW-E-304": 409,
	"GW-E-305": 404,
	"GW-E-306": 409,
	"GW-E-307": 409,
	"GW-E-308": 409,
	"GW-E-309": 400,
	"GW-E-401": 409,
	"GW-E-402": 409,
	"GW-E-403": 429,
	"GW-E-404": 429,
	"GW-E-503": 503,
	"GW-E-504": 404,
	"GW-E-601": 400,
	"GW-E-602": 413,
	"GW-E-603": 405,
	"GW-E-604": 503,
	"GW-E-605": 409,
	"GW-E-606": 403,
	"GW-E-607": 429,
	"GW-E-608": 415,
	"GW-E-609": 409,
	"GW-E-610": 400,
	"GW-E-611": 503,
	"GW-E-612": 404,
	"GW-E-613": 409,
	"GW-E-614": 400,
	"GW-E-615": 503
};
function httpStatusOfCode(code, fallback = 400) {
	if (!code) return fallback;
	return STATUS_BY_CODE[code] ?? fallback;
}
/** 读取请求头（兼容 string[] 与缺失）。 */
function headerOf(req, name) {
	const headers = req.headers;
	if (!headers) return void 0;
	const value = headers[name.toLowerCase()];
	if (Array.isArray(value)) return value[0];
	return typeof value === "string" ? value : void 0;
}
/** 所有响应统一附带的安全头（不开启 CORS，不新开端口）。 */
function securityHeaders() {
	return {
		"x-content-type-options": "nosniff",
		"x-frame-options": "DENY",
		"referrer-policy": "no-referrer",
		"cross-origin-resource-policy": "same-origin",
		"cross-origin-opener-policy": "same-origin",
		"x-permitted-cross-domain-policies": "none",
		"content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
	};
}
function sendRaw(res, status, headers, body) {
	try {
		if (res.writableEnded || res.headersSent) return;
		res.statusCode = status;
		for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
		if (body === void 0) res.end();
		else res.end(body);
	} catch {}
}
function sendNotModified(res, etag) {
	sendRaw(res, 304, {
		...securityHeaders(),
		"cache-control": "no-store",
		etag
	});
}
function etagOfText(text) {
	return `"${createHash("sha256").update(text).digest("hex").slice(0, 16)}"`;
}
function sendOk(req, res, data, etag) {
	const isGet = (req.method ?? "GET").toUpperCase() === "GET";
	let tag = etag;
	let dataText;
	let serialized = false;
	if (tag === void 0) {
		if (isGet) {
			dataText = JSON.stringify(data);
			serialized = true;
			tag = etagOfText(dataText === void 0 ? "null" : dataText);
		} else tag = "";
	}
	if (tag !== "" && isGet && ifNoneMatch(req, tag)) {
		sendNotModified(res, tag);
		return;
	}
	if (!serialized) dataText = JSON.stringify(data);
	const body = dataText === void 0 ? JSON.stringify({
		ok: true,
		data
	}) : `{"ok":true,"data":${dataText}}`;
	const headers = {
		...securityHeaders(),
		"cache-control": "no-store",
		"content-type": "application/json; charset=utf-8",
		"content-length": String(Buffer.byteLength(body))
	};
	if (tag !== "" && isGet) headers.etag = tag;
	sendRaw(res, 200, headers, body);
}
function sendError(res, code, status, extraHeaders, errors) {
	const safeErrors = Array.isArray(errors) ? errors.filter((e) => typeof e === "string").slice(0, 30).map((e) => e.slice(0, 120)) : [];
	const body = JSON.stringify({
		ok: false,
		code,
		message: fixedMessage(code),
		...safeErrors.length > 0 ? { errors: safeErrors } : {}
	});
	sendRaw(res, status ?? httpStatusOfCode(code, 500), {
		...securityHeaders(),
		"cache-control": "no-store",
		"content-type": "application/json; charset=utf-8",
		"content-length": String(Buffer.byteLength(body)),
		...extraHeaders
	}, body);
}
/** 修订号 ETag：`"<revision>"`（/config 与 /workspaces/:idx 约定）。 */
function revisionEtag(revision) {
	return `"${String(revision)}"`;
}
function normalizeEtagToken(token) {
	let t = token.trim();
	if (t.startsWith("W/") || t.startsWith("w/")) t = t.slice(2).trim();
	if (t.startsWith("\"") && t.endsWith("\"")) t = t.slice(1, -1);
	return t;
}
/** If-None-Match 是否命中（支持 `*`、逗号列表、弱比较、带/不带引号）。 */
function ifNoneMatch(req, etag) {
	const raw = headerOf(req, "if-none-match");
	if (!raw) return false;
	const target = normalizeEtagToken(etag);
	for (const part of raw.split(",")) {
		const token = part.trim();
		if (token === "*") return true;
		if (normalizeEtagToken(token) === target) return true;
	}
	return false;
}
/** 解析 If-Match：仅接受非负整数（允许带引号或 W/ 前缀），否则返回 null。 */
function parseIfMatch(req) {
	const raw = headerOf(req, "if-match");
	if (raw === void 0) return null;
	const token = normalizeEtagToken(raw);
	if (!/^\d{1,12}$/.test(token)) return null;
	const value = Number(token);
	return Number.isSafeInteger(value) ? value : null;
}
function peerAddress(req) {
	const raw = req.socket?.remoteAddress ?? "";
	return raw.startsWith("::ffff:") ? raw.slice(7) : raw;
}
/**
* 解析 Host 头（host[:port]，支持 IPv6 方括号）；非法返回 null。
* v1.9：同源比较改为「主机名 + 有效端口」精确匹配，避免 `Host: localhost:80` 被 `https://localhost`（443）误判同源。
*/
function parseHostHeader(raw) {
	const low = raw.trim().toLowerCase();
	if (!low) return null;
	let host;
	let port = "";
	if (low.startsWith("[")) {
		const end = low.indexOf("]");
		if (end < 0) return null;
		host = low.slice(1, end);
		const rest = low.slice(end + 1);
		if (rest !== "") {
			if (!/^:\d{1,5}$/.test(rest)) return null;
			port = rest.slice(1);
		}
	} else {
		const first = low.indexOf(":");
		if (first >= 0) {
			if (first !== low.lastIndexOf(":")) return null;
			host = low.slice(0, first);
			port = low.slice(first + 1);
			if (!/^\d{1,5}$/.test(port)) return null;
		} else host = low;
	}
	if (!host) return null;
	if (port && (Number(port) < 1 || Number(port) > 65535)) return null;
	return {
		hostname: host,
		port,
		hasPort: port !== ""
	};
}
function stripBrackets(hostname) {
	const low = hostname.toLowerCase();
	return low.startsWith("[") && low.endsWith("]") ? low.slice(1, -1) : low;
}
function effectivePort(url) {
	if (url.port) return url.port;
	if (url.protocol === "https:") return "443";
	if (url.protocol === "http:") return "80";
	return "";
}
/** 仅接受本机回环连接（不新开端口、不暴露到局域网）。 */
function isLoopback(req) {
	const address = peerAddress(req);
	return address === "::1" || address === "127.0.0.1" || address.startsWith("127.");
}
/** Host 头仅允许回环名称（防 DNS rebinding）。 */
function isAllowedHost(req) {
	const raw = headerOf(req, "host");
	if (!raw) return false;
	const parsed = parseHostHeader(raw);
	if (!parsed) return false;
	const host = parsed.hostname;
	if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
	const octets = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
	return octets !== null && octets.slice(1).every((part) => Number(part) <= 255);
}
/** 面板在 DSH Desktop 的 dsh-app:// 协议下附加的标记（跨站表单/普通 fetch 无法设置）。 */
const DESKTOP_MARKER = "x-dsh-tg-desktop";
/**
* 同源校验：
* - `Sec-Fetch-Site`（存在时）必须为 same-origin / none；
* - 有 `Origin` 时必须与 `Host` 同源（主机名大小写无关 + 有效端口一致；桌面端仅放行 dsh-app://app）；
* - 写路由无 `Origin` 时必须带桌面标记（浏览器跨站表单移除不了该自定义头）。
*/
function isSameOrigin(req, requireOrigin) {
	const fetchSite = headerOf(req, "sec-fetch-site");
	if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
	const origin = headerOf(req, "origin");
	if (!origin) {
		if (!requireOrigin) return true;
		return headerOf(req, DESKTOP_MARKER) === "1";
	}
	try {
		const parsed = new URL(origin);
		if (parsed.protocol === "dsh-app:" && parsed.host === "app") return true;
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
		const hostHeader = headerOf(req, "host");
		if (!hostHeader) return false;
		const hostParsed = parseHostHeader(hostHeader);
		if (!hostParsed) return false;
		const encrypted = req.socket?.encrypted === true;
		const hostPort = hostParsed.hasPort ? hostParsed.port : encrypted ? "443" : "80";
		return stripBrackets(parsed.hostname) === hostParsed.hostname && effectivePort(parsed) === hostPort;
	} catch {
		return false;
	}
}
/** 写路由令牌桶（全局单一桶，默认 10/s 突发 20）。 */
var TokenBucket = class {
	ratePerSec;
	burst;
	now;
	tokens;
	last;
	constructor(ratePerSec, burst, now = () => Date.now()) {
		this.ratePerSec = ratePerSec;
		this.burst = burst;
		this.now = now;
		this.tokens = Math.max(1, burst);
		this.last = this.now();
	}
	take() {
		const now = this.now();
		const elapsed = Math.max(0, now - this.last) / 1e3;
		this.last = now;
		this.tokens = Math.min(this.burst, this.tokens + elapsed * this.ratePerSec);
		if (this.tokens >= 1) {
			this.tokens -= 1;
			return {
				ok: true,
				retryAfterSec: 0
			};
		}
		return {
			ok: false,
			retryAfterSec: Math.max(1, Math.ceil((1 - this.tokens) / Math.max(.001, this.ratePerSec)))
		};
	}
};
/** 读取并解析 JSON 请求体：超 maxBytes → 413 GW-E-602；非法 JSON → 400 GW-E-601。 */
function readJsonBody(req, maxBytes, allowEmpty = false) {
	return new Promise((resolve) => {
		let done = false;
		const finish = (result) => {
			if (done) return;
			done = true;
			resolve(result);
		};
		req.on("error", () => finish({
			ok: false,
			code: "GW-E-601"
		}));
		req.on("aborted", () => finish({
			ok: false,
			code: "GW-E-601"
		}));
		req.on("close", () => {
			if (!done && req.complete !== true) finish({
				ok: false,
				code: "GW-E-601"
			});
		});
		const lengthHeader = headerOf(req, "content-length");
		if (lengthHeader !== void 0) {
			const declared = Number(lengthHeader);
			if (Number.isFinite(declared) && declared > maxBytes) {
				try {
					req.resume?.();
				} catch {}
				finish({
					ok: false,
					code: "GW-E-602"
				});
				return;
			}
		}
		const chunks = [];
		let size = 0;
		req.on("data", (chunk) => {
			if (done) return;
			const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
			size += buf.length;
			if (size > maxBytes) {
				try {
					req.resume?.();
				} catch {}
				finish({
					ok: false,
					code: "GW-E-602"
				});
				return;
			}
			chunks.push(buf);
		});
		req.on("end", () => {
			if (done) return;
			const text = Buffer.concat(chunks).toString("utf8").trim();
			if (text === "") {
				if (allowEmpty) finish({
					ok: true,
					value: void 0
				});
				else finish({
					ok: false,
					code: "GW-E-601"
				});
				return;
			}
			try {
				finish({
					ok: true,
					value: JSON.parse(text)
				});
			} catch {
				finish({
					ok: false,
					code: "GW-E-601"
				});
			}
		});
	});
}
// src/bridge/route-types.ts
const API_BASE = "/api/tool-gateway";
const WORKSPACES_BASE = `${API_BASE}/workspaces`;
/** v1.38：会话级只读/配置前缀（避免与 exact /sessions 冲突）。 */
const SESSION_BASE = `${API_BASE}/session`;
var BridgeError = class extends Error {
	code;
	status;
	headers;
	errors;
	constructor(code, status, headers, errors) {
		super(code);
		this.code = code;
		this.status = status;
		this.headers = headers;
		this.errors = errors;
		this.name = "BridgeError";
	}
};
// src/bridge/route-parsers.ts
const SESSION_INDEX_RE = /^s\d{1,9}$/;
const POOL_STATES = /* @__PURE__ */ new Set([
	"active",
	"suspended",
	"denied",
	"absent",
	"manual"
]);
const AUDIT_ACTORS = /* @__PURE__ */ new Set([
	"policy",
	"user",
	"guard",
	"system"
]);
function asObject(body) {
	if (typeof body !== "object" || body === null || Array.isArray(body)) throw new BridgeError("GW-E-601", 400);
	return body;
}
function parseToolName(raw) {
	if (typeof raw !== "string") throw new BridgeError("GW-E-601", 400);
	const tool = raw.trim();
	if (!TOOL_NAME_RE.test(tool)) throw new BridgeError("GW-E-601", 400);
	return tool;
}
function parseLimit(url, def, max) {
	const raw = url.searchParams.get("limit");
	if (raw === null || raw.trim() === "") return def;
	const n = Number(raw);
	if (!Number.isFinite(n)) return def;
	return Math.min(max, Math.max(1, Math.floor(n)));
}
function parseFiniteInt(raw) {
	if (raw === null || raw.trim() === "") return void 0;
	const n = Number(raw);
	if (!Number.isFinite(n)) return void 0;
	return Math.floor(n);
}
function parseAuditFilters(url) {
	const text = (key, max) => {
		const raw = url.searchParams.get(key);
		if (raw === null) return void 0;
		const s = raw.trim().slice(0, max);
		return s.length > 0 ? s : void 0;
	};
	const query = {};
	const kind = text("kind", 64);
	if (kind) query.kind = kind;
	const tool = text("tool", 64);
	if (tool) query.tool = tool;
	const actor = text("actor", 16);
	if (actor && AUDIT_ACTORS.has(actor)) query.actor = actor;
	const workspace = text("workspace", 64);
	if (workspace) query.workspace = workspace;
	const reasonCode = text("reasonCode", 64);
	if (reasonCode) query.reasonCode = reasonCode;
	const q = text("q", 128);
	if (q) query.q = q;
	const since = parseFiniteInt(url.searchParams.get("since"));
	if (since !== void 0) query.since = since;
	const until = parseFiniteInt(url.searchParams.get("until"));
	if (until !== void 0) query.until = until;
	const offset = parseFiniteInt(url.searchParams.get("offset"));
	if (offset !== void 0 && offset >= 0) query.offset = Math.min(offset, 1e6);
	const limit = parseFiniteInt(url.searchParams.get("limit"));
	if (limit !== void 0) query.limit = Math.min(500, Math.max(1, limit));
	const order = text("order", 8);
	if (order === "asc" || order === "desc") query.order = order;
	return query;
}
function resolveSession(service, raw) {
	if (raw === null || raw === "") return void 0;
	const index = raw.trim();
	if (!SESSION_INDEX_RE.test(index)) throw new BridgeError("GW-E-504", 404);
	if (typeof service.agentIdOfSessionIndex !== "function") throw new BridgeError("GW-E-604", 503);
	const agentId = service.agentIdOfSessionIndex(index);
	if (!agentId) throw new BridgeError("GW-E-504", 404);
	return agentId;
}
function sessionQuery(url) {
	const raw = url.searchParams.get("session");
	if (raw === null) return null;
	const trimmed = raw.trim();
	return trimmed === "" ? null : trimmed;
}
function makeManualHandler(kind) {
	return {
		write: true,
		handle: ({ service, body }) => {
			const rec = asObject(body);
			const tool = parseToolName(rec.tool);
			let session = null;
			if (rec.session !== void 0 && rec.session !== null) {
				if (typeof rec.session !== "string") throw new BridgeError("GW-E-601", 400);
				session = rec.session.trim() === "" ? null : rec.session.trim();
			}
			const agentId = resolveSession(service, session);
			const fn = service[kind];
			if (typeof fn !== "function") throw new BridgeError("GW-E-604", 503);
			return { data: fn.call(service, agentId, tool) };
		}
	};
}
// src/bridge/route-workspaces.ts
function workspaceSummaryOf(detail) {
	return {
		index: detail.index,
		displayName: detail.displayName,
		pathTail: detail.pathTail,
		...detail.hostId !== void 0 ? { hostId: detail.hostId } : {},
		...detail.hostWorkspace !== void 0 ? { hostWorkspace: detail.hostWorkspace } : {},
		configured: detail.configured,
		mode: detail.mode,
		revision: detail.revision,
		sessionCount: detail.sessionCount,
		pinnedCount: detail.pinnedCount,
		deniedCount: detail.deniedCount,
		pendingSuggestions: detail.pendingSuggestions
	};
}
function classifyWorkspaces(pathname) {
	if (pathname === "/api/tool-gateway/workspaces" || pathname === `/api/tool-gateway/workspaces/`) return {
		kind: "list",
		allowed: ["GET"],
		write: false
	};
	if (!pathname.startsWith(`/api/tool-gateway/workspaces/`)) return null;
	const rest = pathname.slice(WORKSPACES_BASE.length + 1);
	const m = /^(w\d{1,6})(\/suggestions|\/preview|\/sessions)?$/.exec(rest);
	if (!m) return null;
	const idx = m[1];
	if (m[2] === "/suggestions") return {
		kind: "suggestion",
		idx,
		allowed: ["POST"],
		write: true
	};
	if (m[2] === "/preview") return {
		kind: "preview",
		idx,
		allowed: ["POST"],
		write: true
	};
	if (m[2] === "/sessions") return {
		kind: "sessions",
		idx,
		allowed: ["GET"],
		write: false
	};
	return {
		kind: "detail",
		idx,
		allowed: [
			"GET",
			"PUT",
			"DELETE"
		],
		write: false
	};
}
function intParam(raw, fallback) {
	const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
	return Number.isFinite(n) ? Math.floor(n) : fallback;
}
function allowHeader(allowed) {
	return { allow: allowed.join(", ") };
}
async function handleWorkspaces(ws, ctx) {
	const { service, body } = ctx;
	if (ws.kind === "list") {
		if (typeof service.listWorkspaces !== "function") throw new BridgeError("GW-E-604", 503);
		const workspaces = service.listWorkspaces();
		let hostSync = {
			supported: false,
			synced: 0
		};
		if (typeof service.hostWorkspaceStatus === "function") {
			const st = service.hostWorkspaceStatus();
			hostSync = {
				supported: st.supported === true,
				synced: Math.max(0, Math.floor(st.synced))
			};
		} else hostSync = {
			supported: false,
			synced: workspaces.filter((w) => w.hostWorkspace).length
		};
		return { data: {
			workspaces,
			hostSync
		} };
	}
	const idx = ws.idx;
	if (ws.kind === "sessions") {
		if (typeof service.listWorkspaceSessions !== "function") throw new BridgeError("GW-E-604", 503);
		const q = ctx.url.searchParams;
		const data = service.listWorkspaceSessions(idx, {
			offset: Math.max(0, intParam(q.get("offset"), 0)),
			limit: Math.max(1, intParam(q.get("limit"), 20))
		});
		if (!data) throw new BridgeError("GW-E-612", 404);
		return {
			data,
			etag: ""
		};
	}
	if (ws.kind === "detail") {
		if (ctx.mode === "GET") {
			if (typeof service.getWorkspace !== "function") throw new BridgeError("GW-E-604", 503);
			const detail = service.getWorkspace(idx);
			if (!detail) throw new BridgeError("GW-E-612", 404);
			return {
				data: detail,
				etag: revisionEtag(detail.revision)
			};
		}
		const ifMatch = parseIfMatch(ctx.req);
		if (ifMatch === null) throw new BridgeError("GW-E-601", 400);
		if (ctx.mode === "PUT") {
			if (typeof service.putWorkspace !== "function") throw new BridgeError("GW-E-604", 503);
			const patch = asObject(body);
			const result = await service.putWorkspace(idx, patch, { ifMatch });
			if (!result.ok) throw new BridgeError(result.code ?? "GW-E-604");
			const detail = result.detail ?? (typeof service.getWorkspace === "function" ? service.getWorkspace(idx) : null);
			if (!detail) throw new BridgeError("GW-E-612", 404);
			return {
				data: detail,
				etag: revisionEtag(detail.revision)
			};
		}
		if (typeof service.deleteWorkspace !== "function") throw new BridgeError("GW-E-604", 503);
		const result = await service.deleteWorkspace(idx, { ifMatch });
		if (!result.ok) throw new BridgeError(result.code ?? "GW-E-604");
		if (result.detail) return {
			data: workspaceSummaryOf(result.detail),
			etag: ""
		};
		if (result.summary) return {
			data: result.summary,
			etag: ""
		};
		const found = typeof service.listWorkspaces === "function" ? service.listWorkspaces().find((w) => w.index === idx) : void 0;
		if (!found) throw new BridgeError("GW-E-612", 404);
		return {
			data: found,
			etag: ""
		};
	}
	if (ws.kind === "preview") {
		if (typeof service.previewWorkspace !== "function") throw new BridgeError("GW-E-604", 503);
		const patch = asObject(body);
		const result = service.previewWorkspace(idx, patch);
		if (!result.ok) {
			const missing = result.message === "workspace: not found";
			throw new BridgeError(missing ? "GW-E-612" : "GW-E-610", missing ? 404 : 400, void 0, result.message ? [result.message] : void 0);
		}
		return {
			data: result.preview ?? null,
			etag: ""
		};
	}
	if (typeof service.actWorkspaceSuggestion !== "function") throw new BridgeError("GW-E-604", 503);
	const rec = asObject(body);
	const ifMatch = parseIfMatch(ctx.req);
	if (ifMatch === null) throw new BridgeError("GW-E-601", 400);
	const tool = typeof rec.tool === "string" ? rec.tool.trim() : "";
	if (!tool || tool.length > 64) throw new BridgeError("GW-E-610", 400);
	if (rec.action !== "accept" && rec.action !== "dismiss") throw new BridgeError("GW-E-610", 400);
	const result = await service.actWorkspaceSuggestion(idx, tool, rec.action, { ifMatch });
	if (!result.ok) throw new BridgeError(result.code ?? "GW-E-604");
	const detail = result.detail ?? (typeof service.getWorkspace === "function" ? service.getWorkspace(idx) : null);
	if (!detail) throw new BridgeError("GW-E-612", 404);
	return {
		data: detail,
		etag: revisionEtag(detail.revision)
	};
}
// src/bridge/route-sessions.ts
/**
* v1.39：会话前缀路由（/api/tool-gateway/session/:ref 与 /session/:ref/toolset）。
* 只接受不透明 sessionRef（sr_<16hex>），不接收原始会话 ID；GET 返回只读投影，PUT 写入会话最小工具集 delta。
*/
function classifySession(pathname) {
	if (!pathname.startsWith(`/api/tool-gateway/session/`)) return null;
	const rest = pathname.slice(SESSION_BASE.length + 1);
	const m = /^([^/]{1,64})(\/toolset)?$/.exec(rest);
	if (!m) return null;
	const ref = m[1];
	if (m[2] === "/toolset") return {
		kind: "toolset",
		ref,
		allowed: ["PUT"],
		write: true
	};
	return {
		kind: "detail",
		ref,
		allowed: ["GET"],
		write: false
	};
}
async function handleSession(sc, ctx) {
	if (!isSessionRef(sc.ref)) throw new BridgeError("GW-E-601", 400);
	if (sc.kind === "detail") {
		if (typeof ctx.service.getSessionToolset !== "function") throw new BridgeError("GW-E-604", 503);
		const detail = ctx.service.getSessionToolset(sc.ref);
		if (!detail) throw new BridgeError("GW-E-504", 404);
		return {
			data: detail,
			etag: revisionEtag(detail.revision)
		};
	}
	if (typeof ctx.service.putSessionToolset !== "function") throw new BridgeError("GW-E-604", 503);
	const ifMatch = parseIfMatch(ctx.req);
	if (ifMatch === null) throw new BridgeError("GW-E-601", 400);
	const patch = normalizeSessionToolsetPatch(ctx.body);
	if (!patch) throw new BridgeError("GW-E-614", 400);
	const result = await ctx.service.putSessionToolset(sc.ref, patch, { ifMatch });
	if (!result.ok || !result.detail) throw new BridgeError(result.code ?? "GW-E-604");
	return {
		data: result.detail,
		etag: revisionEtag(result.detail.revision)
	};
}
// src/bridge/route-table.ts
/**
* v1.32：HTTP 桥 exact 路由表构建与查找域（v1.33 进一步拆出 route-types/route-parsers/route-workspaces）。
* 仅保留 13 组 exact 路由定义、EXACT_GROUPS/EXACT_BY_PATH 查找表，并兼容再导出原 route-table 公开 API。
*/
function buildExactGroups() {
	const p = (tail) => `${API_BASE}${tail}`;
	return [
		{
			path: p("/status"),
			methods: { GET: {
				write: false,
				handle: ({ service, url }) => {
					const agentId = resolveSession(service, sessionQuery(url));
					return { data: service.status(agentId) };
				}
			} }
		},
		{
			path: p("/diagnostics"),
			methods: { GET: {
				write: false,
				handle: ({ service }) => {
					if (typeof service.diagnostics !== "function") throw new BridgeError("GW-E-604", 503);
					return { data: service.diagnostics() };
				}
			} }
		},
		{
			path: p("/sessions"),
			methods: { GET: {
				write: false,
				handle: ({ service }) => ({ data: { sessions: service.status().sessions } })
			} }
		},
		{
			path: p("/pool/plugins"),
			methods: { GET: {
				write: false,
				handle: ({ service, url }) => {
					if (typeof service.poolPlugins !== "function") throw new BridgeError("GW-E-604", 503);
					const agentId = resolveSession(service, sessionQuery(url));
					return { data: service.poolPlugins(agentId) };
				}
			} }
		},
		{
			path: p("/pool"),
			methods: { GET: {
				write: false,
				handle: ({ service, url }) => {
					if (typeof service.poolEntries !== "function") throw new BridgeError("GW-E-604", 503);
					const agentId = resolveSession(service, sessionQuery(url));
					let entries = service.poolEntries(agentId);
					const state = (url.searchParams.get("state") ?? "").trim();
					if (state !== "" && POOL_STATES.has(state)) entries = entries.filter((e) => e.state === state);
					const q = (url.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 100);
					if (q !== "") entries = entries.filter((e) => {
						if (e.name.toLowerCase().includes(q)) return true;
						if (e.pluginId && e.pluginId.toLowerCase().includes(q)) return true;
						return e.tags.some((tag) => tag.toLowerCase().includes(q));
					});
					return { data: entries.slice(0, parseLimit(url, 200, 500)) };
				}
			} }
		},
		{
			path: p("/explain"),
			methods: { GET: {
				write: false,
				handle: ({ service, url }) => {
					const session = sessionQuery(url);
					if (session === null) throw new BridgeError("GW-E-601", 400);
					const agentId = resolveSession(service, session);
					const tool = parseToolName(url.searchParams.get("tool") ?? "");
					const data = service.explain(agentId, tool);
					if (!data) throw new BridgeError("GW-E-504", 404);
					return { data };
				}
			} }
		},
		{
			path: p("/unlock"),
			methods: { POST: makeManualHandler("unlock") }
		},
		{
			path: p("/deny"),
			methods: { POST: makeManualHandler("deny") }
		},
		{
			path: p("/undeny"),
			methods: { POST: makeManualHandler("undeny") }
		},
		{
			path: p("/audit"),
			methods: { GET: {
				write: false,
				handle: ({ service, url }) => {
					const limit = parseLimit(url, 100, 500);
					const kindRaw = (url.searchParams.get("kind") ?? "").trim().slice(0, 64);
					if (typeof service.auditQuery === "function") {
						const filter = parseAuditFilters(url);
						filter.limit = limit;
						filter.order = "desc";
						return { data: service.auditQuery(filter).items };
					}
					if (typeof service.auditEvents !== "function") throw new BridgeError("GW-E-604", 503);
					return { data: service.auditEvents(limit, kindRaw === "" ? void 0 : kindRaw) };
				}
			} }
		},
		{
			path: p("/audit/query"),
			methods: { GET: {
				write: false,
				handle: ({ service, url }) => {
					if (typeof service.auditQuery !== "function") throw new BridgeError("GW-E-604", 503);
					const filter = parseAuditFilters(url);
					if (filter.limit === void 0) filter.limit = 50;
					if (filter.offset === void 0) filter.offset = 0;
					if (filter.order === void 0) filter.order = "desc";
					return { data: service.auditQuery(filter) };
				}
			} }
		},
		{
			path: p("/audit/export"),
			methods: { GET: {
				write: false,
				handle: ({ service, url }) => {
					if (typeof service.auditExport !== "function") throw new BridgeError("GW-E-604", 503);
					const formatRaw = (url.searchParams.get("format") ?? "json").trim().toLowerCase();
					if (formatRaw !== "csv" && formatRaw !== "json") throw new BridgeError("GW-E-601", 400);
					const filter = parseAuditFilters(url);
					delete filter.limit;
					delete filter.offset;
					if (filter.order === void 0) filter.order = "desc";
					return {
						data: service.auditExport(formatRaw, filter),
						etag: ""
					};
				}
			} }
		},
		{
			path: p("/config"),
			methods: {
				GET: {
					write: false,
					handle: ({ service, persistence }) => {
						if (typeof service.getConfig !== "function") throw new BridgeError("GW-E-604", 503);
						const env = service.getConfig();
						return {
							data: {
								...env,
								persistence: { supported: persistence?.info().supported === true }
							},
							etag: revisionEtag(env.revision)
						};
					}
				},
				PUT: {
					write: true,
					handle: async ({ service, body, req, persistence }) => {
						if (typeof service.updateConfig !== "function") throw new BridgeError("GW-E-604", 503);
						const ifMatch = parseIfMatch(req);
						if (ifMatch === null) throw new BridgeError("GW-E-601", 400);
						const patch = asObject(body);
						const res = await service.updateConfig(patch, { ifMatch });
						if (!res.ok) throw new BridgeError(res.code ?? "GW-E-601", httpStatusOfCode(res.code, 400), void 0, res.errors);
						let warnings = res.warnings ? [...res.warnings] : [];
						let persisted = false;
						let reason;
						if (persistence) {
							try {
								const saved = await persistence.persist(res.config);
								persisted = saved.persisted === true;
								if (!persisted) reason = saved.reason ?? "failed";
							} catch {
								reason = "failed";
							}
							if (persisted) warnings = warnings.filter((w) => w !== "WORKSPACE_STORE_DIR_RESTART_REQUIRED");
						} else reason = "unavailable";
						return { data: {
							revision: res.revision,
							config: res.config,
							...warnings.length > 0 ? { warnings } : {},
							persistence: {
								supported: persistence?.info().supported === true,
								persisted,
								...reason ? { reason } : {}
							}
						} };
					}
				}
			}
		}
	];
}
const EXACT_GROUPS = buildExactGroups();
const EXACT_BY_PATH = new Map(EXACT_GROUPS.map((g) => [g.path, g]));
// src/bridge/routes.ts
/** v1.27：全部对外路由注册清单：13 条 exact 注册 + 1 条 workspaces 前缀（共 20 条逻辑路由）。 */
function bridgeRoutes(handle) {
	const routes = EXACT_GROUPS.map((g) => ({
		kind: "exact",
		path: g.path,
		auth: "anonymous",
		handler: handle
	}));
	routes.push({
		kind: "prefix",
		path: WORKSPACES_BASE,
		auth: "anonymous",
		handler: handle
	});
	routes.push({
		kind: "prefix",
		path: SESSION_BASE,
		auth: "anonymous",
		handler: handle
	});
	return routes;
}
async function withTimeout(work, timeoutMs) {
	let timer;
	try {
		return await Promise.race([work, new Promise((_, reject) => {
			timer = setTimeout(() => reject(new BridgeError("GW-E-604", 503)), Math.max(1, timeoutMs));
		})]);
	} finally {
		if (timer !== void 0) clearTimeout(timer);
	}
}
/** 创建 HTTP 桥（纯函数式装配，不依赖 Cordis，便于单测）。 */
function createBridge(deps) {
	let cfg = normalizeBridgeConfig(deps.config);
	let limiter = new TokenBucket(cfg.writeRatePerSec, cfg.writeRateBurst, deps.now);
	let readLimiter = new TokenBucket(cfg.readRatePerSec, cfg.readRateBurst, deps.now);
	const syncConfig = () => {
		if (!deps.getConfig) return cfg;
		const next = normalizeBridgeConfig(deps.getConfig());
		if (next.writeRatePerSec !== cfg.writeRatePerSec || next.writeRateBurst !== cfg.writeRateBurst) limiter = new TokenBucket(next.writeRatePerSec, next.writeRateBurst, deps.now);
		if (next.readRatePerSec !== cfg.readRatePerSec || next.readRateBurst !== cfg.readRateBurst) readLimiter = new TokenBucket(next.readRatePerSec, next.readRateBurst, deps.now);
		cfg = next;
		return cfg;
	};
	const handle = async (req, res) => {
		const cfg = syncConfig();
		let url;
		try {
			url = new URL(req.url ?? "/", "http://localhost");
		} catch {
			sendError(res, "GW-E-601", 400);
			return;
		}
		const methodRaw = (req.method ?? "GET").toUpperCase();
		const pathname = url.pathname;
		const rid = randomBytes(4).toString("hex");
		try {
			res.setHeader("x-request-id", rid);
		} catch {}
		const fail = (code, status, headers, errors, err) => {
			const st = status ?? httpStatusOfCode(code, 500);
			try {
				deps.onHttpError?.({
					rid,
					method: methodRaw,
					path: pathname.slice(0, 96),
					status: st,
					code,
					...err !== void 0 ? { err } : {}
				});
			} catch {}
			sendError(res, code, st, headers, errors);
		};
		if (!isLoopback(req) || !isAllowedHost(req)) {
			fail("GW-E-606", 403);
			return;
		}
		if (!cfg.enabled) {
			fail("GW-E-604", 503);
			return;
		}
		let exact = EXACT_BY_PATH.get(pathname);
		let ws = null;
		let isWorkspaces = false;
		let sc = null;
		let isSession = false;
		if (!exact && (pathname === "/api/tool-gateway/workspaces" || pathname.startsWith(`/api/tool-gateway/workspaces/`))) {
			isWorkspaces = true;
			ws = classifyWorkspaces(pathname);
		}
		if (!exact && pathname.startsWith(`/api/tool-gateway/session/`)) {
			isSession = true;
			sc = classifySession(pathname);
		}
		if (!exact && !isWorkspaces && !isSession) {
			fail("GW-E-604", 404);
			return;
		}
		if (isWorkspaces && !ws) {
			fail("GW-E-612", 404);
			return;
		}
		if (isSession && !sc) {
			fail("GW-E-604", 404);
			return;
		}
		const allowed = exact ? Object.keys(exact.methods) : isWorkspaces ? ws.allowed : sc.allowed;
		if (!allowed.includes(methodRaw)) {
			fail("GW-E-603", 405, allowHeader(allowed));
			return;
		}
		const endpoint = exact ? exact.methods[methodRaw] : void 0;
		const write = exact ? endpoint?.write === true : isWorkspaces && ws ? ws.kind === "suggestion" || ws.kind === "preview" || ws.kind === "detail" && methodRaw !== "GET" : sc ? sc.write : false;
		if (!isSameOrigin(req, write)) {
			fail("GW-E-606", 403);
			return;
		}
		if (write && (methodRaw === "POST" || methodRaw === "PUT")) {
			const contentType = (headerOf(req, "content-type") ?? "").toLowerCase();
			if (!/^application\/json(?:\s*;|$)/.test(contentType)) {
				fail("GW-E-608", 415);
				return;
			}
		}
		const bucket = (write ? limiter : readLimiter).take();
		if (!bucket.ok) {
			fail("GW-E-607", 429, { "retry-after": String(bucket.retryAfterSec) });
			return;
		}
		let service;
		try {
			service = deps.getService();
		} catch (err) {
			service = null;
			fail("GW-E-604", 503, void 0, void 0, err);
			return;
		}
		if (!service || typeof service !== "object") {
			fail("GW-E-604", 503);
			return;
		}
		const work = (async () => {
			if (typeof service.ready === "function") try {
				await service.ready();
			} catch {}
			let body;
			if (write && (methodRaw === "POST" || methodRaw === "PUT")) {
				const parsed = await readJsonBody(req, cfg.maxBodyBytes, false);
				if (!parsed.ok) throw new BridgeError(parsed.code, httpStatusOfCode(parsed.code, 400));
				body = parsed.value;
			}
			if (sc) return handleSession(sc, {
				req,
				url,
				service,
				cfg,
				body,
				mode: methodRaw,
				...deps.persistence ? { persistence: deps.persistence } : {}
			});
			if (ws) return handleWorkspaces(ws, {
				req,
				url,
				service,
				cfg,
				body,
				mode: methodRaw,
				...deps.persistence ? { persistence: deps.persistence } : {}
			});
			return endpoint.handle({
				req,
				url,
				service,
				cfg,
				body,
				mode: methodRaw,
				...deps.persistence ? { persistence: deps.persistence } : {}
			});
		})();
		try {
			const reply = await withTimeout(work, cfg.timeoutMs);
			if (res.headersSent || res.writableEnded) return;
			if (methodRaw === "GET") sendOk(req, res, reply.data, reply.etag);
			else {
				const body = JSON.stringify({
					ok: true,
					data: reply.data
				});
				sendRaw(res, 200, {
					...securityHeaders(),
					"cache-control": "no-store",
					"content-type": "application/json; charset=utf-8",
					"content-length": String(Buffer.byteLength(body))
				}, body);
			}
		} catch (err) {
			if (res.headersSent || res.writableEnded) return;
			if (err instanceof BridgeError) fail(err.code, err.status ?? httpStatusOfCode(err.code, 500), err.headers, err.errors);
			else {
				try {
					service.recordError?.("http_bridge", err, "GW-E-604");
				} catch {}
				fail("GW-E-604", 500, void 0, void 0, err);
			}
		}
	};
	return {
		get config() {
			return cfg;
		},
		get limiter() {
			return limiter;
		},
		get readLimiter() {
			return readLimiter;
		},
		handle,
		routes: bridgeRoutes(handle)
	};
}
/** 把路由挂到宿主 webServer：单对象签名；单条失败不影响其余；返回统一 disposer。 */
function registerBridge(webServer, bridge, onRouteError) {
	const register = webServer.register;
	if (typeof register !== "function") return () => void 0;
	const disposers = [];
	for (const route of bridge.routes) try {
		const d = register.call(webServer, route);
		if (typeof d === "function") disposers.push(d);
	} catch (err) {
		try {
			onRouteError?.(err, route.path);
		} catch {}
	}
	return () => {
		for (const d of disposers.reverse()) try {
			d();
		} catch {}
		disposers.length = 0;
	};
}
// src/bridge/mount.ts
function webServerOf(host) {
	try {
		const viaGet = host.get?.("webServer", false);
		if (viaGet && typeof viaGet === "object") return viaGet;
	} catch {}
	const direct = host.webServer;
	return direct && typeof direct === "object" ? direct : void 0;
}
/** 挂载面板桥；无 webServer 或 bridge.enabled=false 时返回 null。 */
function mountBridge(host, opts) {
	if (!opts.config.enabled) return null;
	const webServer = webServerOf(host);
	if (!webServer) return null;
	return registerBridge(webServer, createBridge({
		getService: opts.getService,
		config: opts.config,
		...opts.getConfig ? { getConfig: opts.getConfig } : {},
		...opts.persistence ? { persistence: opts.persistence } : {},
		...opts.onHttpError ? { onHttpError: opts.onHttpError } : {}
	}), opts.onRouteError);
}
function editorOf(host) {
	let svc;
	try {
		svc = typeof host.get === "function" ? host.get("configEditor", false) : void 0;
	} catch {
		svc = void 0;
	}
	if ((typeof svc !== "object" || svc === null) && host.configEditor) svc = host.configEditor;
	return typeof svc === "object" && svc !== null ? svc : void 0;
}
function entryOf(host, editor) {
	if (typeof editor.entries !== "function") return null;
	let list;
	try {
		list = editor.entries();
	} catch {
		return null;
	}
	if (!Array.isArray(list)) return null;
	const own = host.fiber?.entry;
	if (own !== void 0 && list.includes(own)) return own;
	const named = list.filter((item) => {
		const options = item?.options;
		return options?.name === "dsh-plugin-anicgate" || options?.id === "dsh-plugin-anicgate";
	});
	return named.length === 1 ? named[0] : null;
}
function resolveTarget(host) {
	const editor = editorOf(host);
	if (!editor || typeof editor.edit !== "function") return null;
	const entry = entryOf(host, editor);
	if (entry === null) return null;
	return {
		editor,
		entry
	};
}
function clonePlain(value) {
	return JSON.parse(JSON.stringify(value));
}
/** 创建宿主配置持久化适配器；返回对象可安全传给面板桥。 */
function createHostConfigPersistence(host) {
	let tail = Promise.resolve();
	const persistOne = async (nextConfig) => {
		const target = resolveTarget(host);
		if (!target) return {
			persisted: false,
			reason: "unavailable"
		};
		let raw;
		try {
			raw = clonePlain(nextConfig);
		} catch {
			return {
				persisted: false,
				reason: "failed"
			};
		}
		try {
			await target.editor.edit?.(target.entry, () => raw);
			return { persisted: true };
		} catch (err) {
			try {
				const name = err?.name;
				host.logger?.warn?.(`[dsh-plugin-anicgate] config persistence failed: ${typeof name === "string" ? name.slice(0, 48) : "Error"}`);
			} catch {}
			return {
				persisted: false,
				reason: "failed"
			};
		}
	};
	return {
		info() {
			return { supported: resolveTarget(host) !== null };
		},
		persist(nextConfig) {
			const run = tail.then(() => persistOne(nextConfig));
			tail = run.then(() => void 0, () => void 0);
			return run;
		}
	};
}
// src/shared/tool-render.ts
/**
* v1.20：工具输出 JSON 预算器——保证 render 文本始终是合法 JSON 且不超过字符上限。
* 对 { items: [...] } 结构按二分裁剪条目并标记 truncated/rendered；其他结构退化为最小错误信封。
*/
function renderJsonBounded(value, maxChars = 4e3) {
	let raw;
	try {
		raw = JSON.stringify(value ?? null);
	} catch {
		return JSON.stringify({
			ok: false,
			error: { code: "SERIALIZE_FAILED" }
		});
	}
	if (raw.length <= maxChars) return raw;
	const obj = typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
	if (obj && Array.isArray(obj.items)) {
		const items = obj.items;
		let lo = 0;
		let hi = items.length;
		while (lo < hi) {
			const mid = Math.ceil((lo + hi) / 2);
			if (JSON.stringify({
				...obj,
				items: items.slice(0, mid),
				truncated: true,
				rendered: mid
			}).length <= maxChars) lo = mid;
			else hi = mid - 1;
		}
		const trimmed = JSON.stringify({
			...obj,
			items: items.slice(0, lo),
			truncated: true,
			rendered: lo
		});
		if (trimmed.length <= maxChars) return trimmed;
	}
	return JSON.stringify({
		ok: obj?.ok === true,
		action: typeof obj?.action === "string" ? obj.action : "unknown",
		...typeof obj?.total === "number" ? { total: obj.total } : {},
		truncated: true,
		error: {
			code: "OUTPUT_TRUNCATED",
			message: "Result exceeded output budget; use a narrower query or smaller limit."
		}
	});
}
// src/plugin-internal-tools.ts
/** v1.36：内嵌工具（gateway_status / gateway_tools）注册与热切换（从 index.ts 拆分）。 */
const INTERNAL_TOOL_NAMES = {
	status: "gateway_status",
	discovery: "gateway_tools"
};
function createInternalToolsSync({ core, tools, scheduleCollect }) {
	let statusToolDisposer = null;
	let discoveryToolDisposer = null;
	const disposeTool = (d) => {
		if (!d) return null;
		try {
			d();
		} catch (err) {
			core.recordError("dispose_tool", err);
		}
		return null;
	};
	const syncInternalTools = () => {
		const cfg = core.config();
		let changed = false;
		const canRegister = !!tools && typeof tools.register === "function";
		const wantStatus = cfg.statusToolEnabled && canRegister;
		if (!wantStatus && statusToolDisposer) {
			statusToolDisposer = disposeTool(statusToolDisposer);
			changed = true;
		} else if (wantStatus && !statusToolDisposer) try {
			const d = tools.register.bind(tools)({
				name: INTERNAL_TOOL_NAMES.status,
				description: "Inspect dsh-plugin-anicgate status for the current session (active tools, workspace, candidates).",
				parameters: {
					type: "object",
					properties: {},
					additionalProperties: false
				},
				output: {
					schema: {
						type: "object",
						additionalProperties: true
					},
					render: (_args, value) => [{
						type: "text",
						text: renderJsonBounded(value, 4e3)
					}]
				},
				execute: async (_args, exec) => {
					const e = exec;
					const agent = e?.agent ?? e?.ctx?.agent;
					return core.status(agent ? agentKeyOf(agent) ?? void 0 : void 0);
				}
			});
			statusToolDisposer = typeof d === "function" ? d : () => void 0;
			changed = true;
		} catch (err) {
			core.metrics.inc("status_tool_register_failed_total");
			core.recordError("register_status_tool", err);
		}
		const wantDiscovery = cfg.unmanagedPolicy === "progressive" && cfg.discoveryToolEnabled && canRegister;
		if (!wantDiscovery && discoveryToolDisposer) {
			discoveryToolDisposer = disposeTool(discoveryToolDisposer);
			changed = true;
		} else if (wantDiscovery && !discoveryToolDisposer) try {
			const d = tools.register.bind(tools)({
				name: INTERNAL_TOOL_NAMES.discovery,
				description: "Discover, activate and deactivate host tools on demand. Hidden host tools are not advertised until activated. Use action=search with a natural-language query or keywords, then action=activate with tools=[names]; activation is not limited by tool count or token budget. Activated tools become visible on the next model step. Use action=deactivate to hide a tool for this session, action=list to browse names and action=status for visibility counts. Failures return structured {ok:false,error:{code,message}}; this tool never throws.",
				parameters: {
					type: "object",
					properties: {
						action: {
							type: "string",
							enum: [
								"search",
								"activate",
								"deactivate",
								"list",
								"status"
							],
							description: "search | activate | deactivate | list | status"
						},
						query: {
							type: "string",
							description: "Natural-language need or keywords for action=search (max 240 chars)."
						},
						tools: {
							type: "array",
							items: { type: "string" },
							description: "Tool names (non-empty array; repeats allowed) for action=activate or action=deactivate."
						},
						limit: {
							type: "integer",
							minimum: 1,
							description: "Optional result limit for search (1-20) or list (1-50)."
						}
					},
					required: ["action"],
					additionalProperties: false
				},
				output: {
					schema: {
						type: "object",
						additionalProperties: true
					},
					render: (_args, value) => [{
						type: "text",
						text: renderJsonBounded(value, 4e3)
					}]
				},
				execute: async (args, exec) => {
					const e = exec;
					const agent = e?.agent ?? e?.ctx?.agent;
					return core.handleGatewayTools(agent ? agentKeyOf(agent) ?? void 0 : void 0, args ?? {});
				}
			});
			discoveryToolDisposer = typeof d === "function" ? d : () => void 0;
			changed = true;
		} catch (err) {
			core.metrics.inc("discovery_tool_register_failed_total");
			core.recordError("register_discovery_tool", err);
		}
		const names = [];
		if (statusToolDisposer) names.push(INTERNAL_TOOL_NAMES.status);
		if (discoveryToolDisposer) names.push(INTERNAL_TOOL_NAMES.discovery);
		core.setInternalTools(names);
		if (changed) {
			try {
				core.refreshPoolFromTools();
			} catch (err) {
				core.recordError("pool_refresh", err);
			}
			scheduleCollect(0);
		}
		return changed;
	};
	return {
		syncInternalTools,
		dispose: () => {
			if (statusToolDisposer) statusToolDisposer = disposeTool(statusToolDisposer);
			if (discoveryToolDisposer) discoveryToolDisposer = disposeTool(discoveryToolDisposer);
		}
	};
}
// src/plugin-identity.ts
/** v1.36：插件身份唯一来源（入口 `name`、内部工具自归属与包名保持一致）。 */
const PLUGIN_ID = "dsh-plugin-anicgate";
// src/plugin-host.ts
/** v1.36：宿主上下文类型、Agent 载荷提取与宿主事件桥接（从 index.ts 拆分）。 */
function extractAgent(payload) {
	return agentOfPayload(payload);
}
/** 注册宿主事件监听（tools/change、插件变更、预设/Agent 生命周期、session/event、pre-step 瀑布）。 */
function registerHostEvents(deps, disposers) {
	const { host, core, rememberAgent, scheduleCollect, collectTools, debounceRef, liveAgents } = deps;
	if (typeof host.on !== "function") return;
	const on = host.on.bind(host);
	const onSafe = (event, listener) => {
		try {
			const d = on(event, listener);
			if (typeof d === "function") disposers.push(d);
		} catch {}
	};
	onSafe("tools/change", (() => {
		try {
			core.noteToolsChange();
			if (debounceRef.current) clearTimeout(debounceRef.current);
			const wait = Math.max(50, Number(core.config().debounceMs) || 200);
			debounceRef.current = setTimeout(() => {
				debounceRef.current = null;
				try {
					core.refreshPoolFromTools();
					core.onHostToolsChanged();
					core.metrics.inc("tools_change_rebuilt_total");
				} catch (err) {
					core.metrics.inc("pool_rebuild_failed_total");
					core.recordError("tools_change_rebuild", err);
				}
				collectTools();
			}, wait);
			if (typeof debounceRef.current.unref === "function") debounceRef.current.unref();
		} catch (err) {
			core.metrics.inc("tools_change_error_total");
			core.recordError("tools_change_event", err);
		}
	}));
	onSafe("plugin-manager/changed", (() => {
		try {
			core.metrics.inc("plugin_catalog_change_total");
			scheduleCollect(0);
		} catch {}
	}));
	onSafe("agent-preset/selected", ((sessionId, presetId) => {
		try {
			if (typeof sessionId === "string" && typeof presetId === "string") core.onAgentPresetSelected(sessionId, presetId);
		} catch (err) {
			core.metrics.inc("preset_selected_error_total");
			core.recordError("preset_selected", err);
		}
	}));
	onSafe("agent/created", ((payload) => {
		const agent = extractAgent(payload);
		if (!agent) return;
		try {
			const added = rememberAgent(agent);
			core.onAgentCreated(agent);
			if (added) scheduleCollect(0);
		} catch (err) {
			core.metrics.inc("agent_created_error_total");
			core.recordError("agent_created", err);
		}
	}));
	onSafe("agent/disposed", ((payload) => {
		const agent = extractAgent(payload);
		if (!agent) return;
		try {
			liveAgents.delete(agentKeyOf(agent));
			core.onAgentDisposed(agent).catch((err) => {
				core.metrics.inc("dispose_error_total");
				core.recordError("agent_disposed", err);
			});
			scheduleCollect(0);
		} catch (err) {
			core.metrics.inc("dispose_error_total");
			core.recordError("agent_disposed", err);
		}
	}));
	onSafe("session/event", ((session, event) => {
		try {
			core.onSessionEvent(session, event);
		} catch (err) {
			core.metrics.inc("session_event_error_total");
			core.recordError("session_event", err);
		}
	}));
	onSafe("agent/pre-step", (async (payload, next) => {
		const decision = await next();
		if (decision && decision.kind === "reject") return decision;
		const agent = extractAgent(payload);
		if (agent) try {
			if (rememberAgent(agent)) scheduleCollect(0);
			await core.onPreStep(agent, typeof payload === "object" && payload !== null ? payload : {});
		} catch (err) {
			core.metrics.inc("pre_step_error_total");
			core.recordError("pre_step", err, core.config().failMode === "closed" ? "GW-E-501" : void 0);
			if (core.config().failMode === "closed") throw err;
		}
		return decision;
	}));
}
// src/plugin-apply.ts
let configRevisionSeed = 0;
/**
* 单包插件宿主入口：装配网关核心（宿主事件监听 + `toolGateway` 服务 + 可选 `gateway_status`）
* 与同包内嵌面板桥（可选 webServer 的 19 条逻辑 `/api/tool-gateway/*` 路由）。
* 所有宿主能力缺失都按能力探测降级；整个生命周期由单个 `ctx.effect` 统一清理。
*/
function applyPlugin(ctx, config) {
	const rawConfig = config;
	const host = ctx;
	const tools = host.tools ?? (typeof host.get === "function" ? host.get("tools", false) : void 0);
	const capabilities = detectCapabilities({
		tools,
		on: host.on,
		get: host.get
	});
	let agentPresets = resolveAgentPresets(host);
	const getAgentPresets = () => {
		if (!agentPresets) agentPresets = resolveAgentPresets(host);
		return agentPresets;
	};
	const ownership = resolveHostOwnershipSources(host);
	const workspaceSource = createHostWorkspaceSource(host);
	const normalized = normalizeConfig(rawConfig ?? {}, DEFAULT_CONFIG);
	const bridgeConfig = normalized.config.bridge;
	const debounceRef = { current: null };
	let cachedDefs = readHostToolDefs(tools);
	const liveAgents = /* @__PURE__ */ new Map();
	let collectTimer = null;
	let collectGeneration = 0;
	let disposed = false;
	let catalogSig = "";
	let lastCatalog = emptyHostPluginCatalog();
	let defsSig = "";
	const internalOwners = {
		[INTERNAL_TOOL_NAMES.status]: PLUGIN_ID,
		[INTERNAL_TOOL_NAMES.discovery]: PLUGIN_ID
	};
	const core = new GatewayCore({
		config: rawConfig ?? normalized.config,
		capabilities,
		initialConfigRevision: ++configRevisionSeed,
		toolsSource: () => cachedDefs,
		hostOn: typeof host.on === "function" ? host.on.bind(ctx) : void 0,
		hostWorkspaces: workspaceSource,
		resolvePresetId: (agent) => resolveAgentPresetId(getAgentPresets(), agent),
		stateDir: resolveStoreDir(normalized.config.workspace.storeDir, process.env),
		...host.logger ? { logSink: host.logger } : {}
	});
	const rememberAgent = (agent) => {
		const key = agentKeyOf(agent);
		if (!key) return false;
		if (liveAgents.has(key)) {
			liveAgents.set(key, agent);
			return false;
		}
		liveAgents.set(key, agent);
		return true;
	};
	/** v1.17：异步合并采集根 ∪ 预设 scopes ∪ 活跃 Agent 工具；v1.19 同时刷新宿主插件目录。 */
	const collectTools = async () => {
		if (disposed) return;
		const gen = ++collectGeneration;
		try {
			const catalog = await collectHostPluginCatalog(resolveHostCatalogSources(host));
			if (disposed || gen !== collectGeneration) return;
			const nextCatalogSig = JSON.stringify({
				supported: catalog.supported,
				sources: catalog.sources,
				totalHostPlugins: catalog.totalHostPlugins,
				activeHostPlugins: catalog.activeHostPlugins,
				installedHostPlugins: catalog.installedHostPlugins,
				plugins: catalog.plugins
			});
			if (nextCatalogSig !== catalogSig) {
				catalogSig = nextCatalogSig;
				lastCatalog = catalog;
				core.setHostPluginCatalog(catalog);
				core.metrics.inc("host_plugin_catalog_updates_total");
			} else if (catalog.capturedAt !== lastCatalog.capturedAt) {}
			const catalogHints = catalog.supported ? catalog.plugins.map((p) => ({
				pluginId: p.pluginId,
				enabled: p.enabled,
				phase: p.phase
			})) : null;
			const res = await collectHostToolDefs({
				tools,
				agentPresets: getAgentPresets(),
				agents: () => [...liveAgents.values()],
				ownership,
				catalog: catalogHints,
				internalOwners
			});
			if (disposed || gen !== collectGeneration) return;
			core.setHostPresetTools(res.presetTools, res.rootTools);
			if (res.failedScopes > 0) core.metrics.inc("pool_scope_failed_total", void 0, res.failedScopes);
			core.metrics.inc("pool_scope_collect_total");
			if (res.defs.length === 0 && cachedDefs.length > 0) {
				core.metrics.inc("pool_collect_empty_skipped_total");
				return;
			}
			const nextDefsSig = JSON.stringify(res.defs);
			if (nextDefsSig !== defsSig) {
				defsSig = nextDefsSig;
				cachedDefs = res.defs;
				core.applyToolDefs(cachedDefs);
				core.onHostToolsChanged();
			}
		} catch (err) {
			core.metrics.inc("pool_scope_collect_failed_total");
			core.recordError("pool_collect", err);
		}
	};
	const scheduleCollect = (delay = 0) => {
		if (disposed) return;
		if (collectTimer) clearTimeout(collectTimer);
		collectTimer = setTimeout(() => {
			collectTimer = null;
			collectTools();
		}, Math.max(0, delay));
		if (typeof collectTimer.unref === "function") collectTimer.unref();
	};
	const setup = () => {
		const disposers = [];
		const bootstrap = () => {
			if (disposed) return;
			try {
				core.refreshPoolFromTools();
			} catch (err) {
				core.recordError("pool_bootstrap", err);
			}
		};
		core.ready().then(bootstrap, bootstrap);
		core.log.info("gateway_started", {
			version: core.apiVersion,
			policy: normalized.config.unmanagedPolicy,
			mode: normalized.config.mode,
			bridge: capabilities.webServer === true
		});
		scheduleCollect(0);
		const onCatalogServiceReady = (service) => {
			if (typeof host.inject !== "function") return;
			try {
				host.inject([service], () => {
					if (!disposed) scheduleCollect(0);
				});
			} catch {}
		};
		onCatalogServiceReady("pluginInventory");
		onCatalogServiceReady("pluginManager");
		onCatalogServiceReady("agentPresets");
		registerHostEvents({
			host,
			core,
			rememberAgent,
			scheduleCollect,
			collectTools,
			debounceRef,
			liveAgents
		}, disposers);
		try {
			if (typeof host.provide === "function") {
				const d = host.provide("toolGateway", core);
				if (typeof d === "function") disposers.push(d);
			}
		} catch (err) {
			core.recordError("provide_service", err);
		}
		const internalTools = createInternalToolsSync({
			core,
			tools,
			scheduleCollect
		});
		internalTools.syncInternalTools();
		const offConfigUpdated = core.onConfigUpdated(() => {
			internalTools.syncInternalTools();
		});
		disposers.push(offConfigUpdated);
		try {
			const persistence = createHostConfigPersistence(host);
			const disposeBridge = mountBridge(host, {
				config: bridgeConfig,
				getConfig: () => core.config().bridge,
				getService: () => core,
				persistence,
				onHttpError: (info) => {
					core.metrics.inc("http_errors_total", {
						code: info.code,
						status: String(info.status)
					});
					if (info.status >= 500) {
						const fields = {
							rid: info.rid,
							method: info.method,
							path: info.path,
							code: info.code,
							status: info.status,
							...info.err !== void 0 ? { error: info.err } : {}
						};
						if (info.err !== void 0) core.log.error("http_request_failed", fields, { throttleKey: "http_500" });
						else core.log.warn("http_request_failed", fields, { throttleKey: `http:${info.code}` });
					}
				},
				onRouteError: (err, path) => {
					core.recordError("bridge_route_register", err, "GW-E-604");
					core.log.warn("bridge_route_register_failed", { path }, { throttleKey: "bridge_route_register" });
				}
			});
			if (typeof disposeBridge === "function") disposers.push(disposeBridge);
		} catch (err) {
			core.recordError("bridge_mount", err, "GW-E-604");
		}
		return async () => {
			disposed = true;
			collectGeneration += 1;
			if (debounceRef.current) clearTimeout(debounceRef.current);
			if (collectTimer) clearTimeout(collectTimer);
			internalTools.dispose();
			for (const d of disposers.reverse()) try {
				d();
			} catch {}
			await core.dispose();
			core.log.info("gateway_stopped");
		};
	};
	if (typeof host.effect === "function") host.effect(setup, "dsh-plugin-anicgate");
	else setup();
}
// src/plugin-schema.ts
/** v1.36：插件配置契约与 Schemastery Schema（从 index.ts 拆分，由 index.ts 重导出保持公开入口不变）。 */
/** 插件配置 Schema（网关核心字段 + 内嵌 `bridge` 面板桥子树；深层对象由 normalizeConfig 严格校验）。 */
const Config = Schema.object({
	enabled: Schema.boolean().default(true).description("是否启用工具网关"),
	mode: Schema.string().default("scope-restrict").description("scope-restrict | dispatch-proxy | observe-only"),
	failMode: Schema.string().default("open").description("异常降级：open 透传 / closed 拒绝"),
	unmanagedPolicy: Schema.string().default("progressive").description("未纳管工具策略 progressive | pass-through | deny"),
	admissionPolicy: Schema.string().default("open").description("准入策略 open（默认，激活不受工具数/token 限制）| legacy-cap（旧硬上限兼容）"),
	discoveryToolEnabled: Schema.boolean().default(true).description("progressive 模式下注册 gateway_tools 按需发现/激活入口"),
	autoBaseEnabled: Schema.boolean().default(true).description("progressive 模式下官方核心最小初始注入（open）；legacy-cap 保留旧只读自动常驻"),
	presetAwareEnabled: Schema.boolean().default(true).description("继承会话 Agent Preset 真实工具作用域配置最小工具集与发现范围"),
	presetToolsetBaseEnabled: Schema.boolean().default(true).description("open 准入下把会话 Agent Preset 包含的官方工具集作为最小常驻集（其余工具保持动态方案）"),
	dynamicBaseEnabled: Schema.boolean().default(true).description("legacy-cap 模式下会话调用频率晋升基础常驻集（open 无容量压力时不生效）"),
	promoteAfterCalls: Schema.number().default(3),
	dynamicBudgetEnabled: Schema.boolean().default(true).description("legacy-cap 模式下按基础集体量动态计算预算（open 仅作观测参考）"),
	dynamicBudgetReserveRatio: Schema.number().default(.5),
	maxPoolTools: Schema.number().default(0).description("工具池软容量：0=不设上限（默认）；正数仅作软下限并自动扩容，永不截断"),
	baseTools: Schema.array(Schema.string()).default([]),
	maxBaseTools: Schema.number().default(24),
	allowEmptyBase: Schema.boolean().default(true),
	maxActiveTools: Schema.number().default(60),
	maxActiveTokens: Schema.number().default(12e3),
	maxUnlockPerStep: Schema.number().default(3),
	tokenWarnRatio: Schema.number().default(.8),
	filterEnabled: Schema.boolean().default(true),
	filterMode: Schema.string().default("rules+keywords"),
	autoUnlock: Schema.boolean().default(true),
	autoUnlockThreshold: Schema.number().default(.75),
	unlockCooldownSteps: Schema.number().default(2),
	synonyms: Schema.any().description("标签同义词表"),
	toolKeywords: Schema.any().description("按工具名追加关键词"),
	guardEnabled: Schema.boolean().default(true),
	fallbackGuard: Schema.string().default("pre-execute"),
	ptcPolicy: Schema.string().default("relax"),
	debounceMs: Schema.number().default(200),
	maxSessions: Schema.number().default(64),
	audit: Schema.any().description("审计配置 { retentionDays, maxEntries, logToHost }"),
	metrics: Schema.any().description("指标配置 { stepBufferSize, churnWarnPer20Steps }"),
	statusToolEnabled: Schema.boolean().default(false),
	workspace: Schema.any().description("工作空间策略配置"),
	persistence: Schema.any().description("持久化与缓存配置 { enabled, cacheEnabled, auditEnabled, sessionTtlHours, maxSessionSnapshots, flushDebounceMs }"),
	bridge: Schema.object({
		enabled: Schema.boolean().default(true).description("是否挂载面板 HTTP 桥（需宿主 webServer）"),
		maxBodyBytes: Schema.number().default(262144).description("请求体上限（1024–4194304）"),
		timeoutMs: Schema.number().default(6e4).description("单请求超时（100–120000）"),
		writeRatePerSec: Schema.number().default(10).description("写路由令牌桶速率"),
		writeRateBurst: Schema.number().default(20).description("写路由突发容量"),
		readRatePerSec: Schema.number().default(50).description("读路由令牌桶速率"),
		readRateBurst: Schema.number().default(100).description("读路由突发容量")
	}).description("内嵌面板 HTTP 桥配置（单包统一配置面）")
});
// src/index.ts
/** Cordis 插件名：与包名、dsh-plugin.json#id、cordis.patch.yml#id 一致（DSH 单包插件规范）。 */
const name = PLUGIN_ID;
/** 宿主 tools 是硬依赖；webServer / workingDirectory 由能力探测决定，缺失时逐面降级。 */
const inject = ["tools"];
/** 单包插件宿主入口（v1.36：实现拆至 plugin-apply/plugin-host/plugin-internal-tools/plugin-schema）。 */
function apply(ctx, config) {
	applyPlugin(ctx, config);
}
export { Config, apply, inject, name };
