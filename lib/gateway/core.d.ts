/** v1.36：网关核心对外入口（领域实现分层于 core-base ~ core-service 与 core-helpers）。 */
import { sha256Hex } from '../cache/sha256.js';
import type { DiagnosticsSnapshot, GatewayStatus, ToolGatewayService } from '../contracts.js';
import { GatewayCoreSession } from './core-session.js';
/**
 * 网关核心编排：事件驱动、策略纯函数、宿主适配、审计与指标、工作空间策略。
 * 不依赖 Cordis 运行时（index.ts 负责事件接入），可脱离宿主在测试中驱动。
 */
export declare class GatewayCore extends GatewayCoreSession implements ToolGatewayService {
    status(agentId?: string): GatewayStatus;
    /** v1.27：完整诊断快照（GET /api/tool-gateway/diagnostics）。 */
    diagnostics(): DiagnosticsSnapshot;
}
export { buildKeywords } from '../pool/pool.js';
export declare const __test: {
    sha256Hex: typeof sha256Hex;
};
export { type AgentLike, type GatewayCoreOptions, agentOfPayload, agentKeyOf, sessionIdOf, deriveStepKey, extractMessageText, } from './core-helpers.js';
