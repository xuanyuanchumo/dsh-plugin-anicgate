import type { IncomingMessage, ServerResponse } from 'node:http';
/** 固定错误文案表（GW-E-xxx → 固定英文文案，绝不回显用户输入）。 */
export declare const ERROR_MESSAGES: Record<string, string>;
export declare function fixedMessage(code: string): string;
export declare function httpStatusOfCode(code: string | undefined, fallback?: number): number;
/** 读取请求头（兼容 string[] 与缺失）。 */
export declare function headerOf(req: IncomingMessage, name: string): string | undefined;
/** 所有响应统一附带的安全头（不开启 CORS，不新开端口）。 */
export declare function securityHeaders(): Record<string, string>;
export declare function sendRaw(res: ServerResponse, status: number, headers: Record<string, string>, body?: string): void;
export declare function sendNotModified(res: ServerResponse, etag: string): void;
export declare function sendOk(req: IncomingMessage, res: ServerResponse, data: unknown, etag?: string): void;
export declare function sendError(res: ServerResponse, code: string, status?: number, extraHeaders?: Record<string, string>, errors?: string[]): void;
/** 数据 ETag（弱等价：对序列化结果取 sha256 前 16 位）。 */
export declare function computeEtag(data: unknown): string;
/** 修订号 ETag：`"<revision>"`（/config 与 /workspaces/:idx 约定）。 */
export declare function revisionEtag(revision: number): string;
/** If-None-Match 是否命中（支持 `*`、逗号列表、弱比较、带/不带引号）。 */
export declare function ifNoneMatch(req: IncomingMessage, etag: string): boolean;
/** 解析 If-Match：仅接受非负整数（允许带引号或 W/ 前缀），否则返回 null。 */
export declare function parseIfMatch(req: IncomingMessage): number | null;
/**
 * 解析 Host 头（host[:port]，支持 IPv6 方括号）；非法返回 null。
 * v1.9：同源比较改为「主机名 + 有效端口」精确匹配，避免 `Host: localhost:80` 被 `https://localhost`（443）误判同源。
 */
export declare function parseHostHeader(raw: string): {
    hostname: string;
    port: string;
    hasPort: boolean;
} | null;
/** 仅接受本机回环连接（不新开端口、不暴露到局域网）。 */
export declare function isLoopback(req: IncomingMessage): boolean;
/** Host 头仅允许回环名称（防 DNS rebinding）。 */
export declare function isAllowedHost(req: IncomingMessage): boolean;
/** 面板在 DSH Desktop 的 dsh-app:// 协议下附加的标记（跨站表单/普通 fetch 无法设置）。 */
export declare const DESKTOP_MARKER = "x-dsh-tg-desktop";
/**
 * 同源校验：
 * - `Sec-Fetch-Site`（存在时）必须为 same-origin / none；
 * - 有 `Origin` 时必须与 `Host` 同源（主机名大小写无关 + 有效端口一致；桌面端仅放行 dsh-app://app）；
 * - 写路由无 `Origin` 时必须带桌面标记（浏览器跨站表单移除不了该自定义头）。
 */
export declare function isSameOrigin(req: IncomingMessage, requireOrigin: boolean): boolean;
/** 写路由令牌桶（全局单一桶，默认 10/s 突发 20）。 */
export declare class TokenBucket {
    private readonly ratePerSec;
    private readonly burst;
    private readonly now;
    private tokens;
    private last;
    constructor(ratePerSec: number, burst: number, now?: () => number);
    take(): {
        ok: boolean;
        retryAfterSec: number;
    };
}
export type BodyResult = {
    ok: true;
    value: unknown;
} | {
    ok: false;
    code: 'GW-E-602' | 'GW-E-601';
};
/** 读取并解析 JSON 请求体：超 maxBytes → 413 GW-E-602；非法 JSON → 400 GW-E-601。 */
export declare function readJsonBody(req: IncomingMessage, maxBytes: number, allowEmpty?: boolean): Promise<BodyResult>;
