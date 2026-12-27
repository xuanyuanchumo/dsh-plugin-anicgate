/** 将宿主 sessionId 归一化为稳定不透明 sessionRef；空/非法输入返回 null。 */
export declare function sessionRefOf(sessionId: string | null | undefined): string | null;
/** 严格校验 sessionRef 形状（不接受原始 sessionId）。 */
export declare function isSessionRef(value: unknown): value is string;
