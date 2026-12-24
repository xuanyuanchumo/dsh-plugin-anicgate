/**
 * v1.31：工具归属证据匹配纯函数域（从 host/plugin-owners.ts 拆分）。
 * 负责标识符边界匹配、工具名/包名 token 归一、注册式命名与定义字面量证据、标签/反引号证据与包名前缀打分；
 * 全部为无状态纯函数，不读取宿主服务；归属候选与合并逻辑仍位于 plugin-owners.ts。
 */
export declare function isIdentChar(code: number): boolean;
/** 在文本中查找精确标识符边界匹配（避免 `read` 命中 `thread`）。 */
export declare function containsIdentifier(text: string, needle: string): boolean;
export declare function splitTokens(value: string): string[];
/** 轻量词形归一：仅用于包名/工具名 token 匹配，避免 jobs/skills 这类复数差异。 */
export declare function stemToken(token: string): string;
export declare function toolNameTokens(toolName: string): string[];
/** 多词工具名（含 camelCase）在源码里的精确标识符噪声显著低于 read/write/edit 这类单词名。 */
export declare function isDistinctiveToolName(toolName: string): boolean;
/** 包名 → 判别 token（去掉 npm scope、`dsh-` 前缀与泛化词 tool/plugin）。 */
export declare function packageTokens(pluginId: string): string[];
export declare function prefixScore(pluginId: string, toolName: string): number;
/** 生成工具名的 PascalCase 形式（read_image → ReadImage）。 */
export declare function toolPascalName(toolName: string): string;
export declare function hasBoundaryAt(text: string, index: number): boolean;
/**
 * 识别注册式命名标识符（通用命名约定启发式，不绑定具体插件/工具）：
 * - `register` 前缀允许直接匹配（`registerWaitAgent` / `registerListAgents`）；
 * - 其余泛动词必须带工具语义后缀（`applyReadTool` / `applyApplyPatchTool` / `createRunCodeTransport`），
 *   拒绝 `createSkill`、`makeReadImage`、`createReadStream`、`createWriteStream` 这类普通业务 helper。
 */
export declare function hasRegistrationStyleMatch(corpus: string, toolName: string): boolean;
/**
 * effect 标签里的工具名证据：要求工具名位于标签尾部（标识符段），并带注册语义或结构化的
 * `插件.工具名` 形态。这样 `tool-pwsh-persistent`、`skill-filesystem watcher`、
 * `ctx.on("fs/edit-intent")`、`clue agent read route` 这类描述性标签不会被误判为工具注册证据。
 */
export declare function hasToolLabelEvidence(label: string, toolName: string): boolean;
/**
 * 源码中是否存在工具定义字面量：
 * - 对象属性 `name: 'tool'` / `toolName: "tool"`；
 * - 工具名常量 `const TOOL_NAME = 'tool'` / `const CONNECTOR_TOOL = 'tool'`。
 * 要求引号闭合（避免 `name: "tool:identity"` 这类前缀误命中）。
 */
export declare function hasToolDefinitionLiteral(corpus: string, toolName: string): boolean;
/** 描述/提示中反引号精确引用的工具名（如 `web_gui_login`）比普通空格列表中的裸词更可信。 */
export declare function hasBacktickQuotedReference(corpus: string, toolName: string): boolean;
