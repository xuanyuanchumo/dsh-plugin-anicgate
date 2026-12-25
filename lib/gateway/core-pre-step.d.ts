import { type AgentLike } from './core-helpers.js';
import { GatewayCorePreset } from './core-preset.js';
export declare abstract class GatewayCorePreStep extends GatewayCorePreset {
    onPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void>;
    protected runPreStep(agent: AgentLike, payload?: Record<string, unknown>): Promise<void>;
}
