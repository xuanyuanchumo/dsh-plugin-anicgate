/**
 * v1.20：宿主工具名与插件声明的统一命名契约（单一事实来源）。
 * - 宿主真实工具名允许 camelCase（例如 `analyzeImage`），旧版仅小写正则会静默丢弃这类工具；
 * - 首字符必须为小写 ASCII 字母（宿主/插件命名惯例），后续允许大小写字母/数字/下划线/点/连字符（支持 `analyzeImage`），
 *   长度 1..64，避免原型污染键与空白歧义；
 * - 展示与检索时大小写保持原样（host registry 区分大小写），仅在匹配时做大小写无关处理。
 */
export declare const TOOL_NAME_RE: RegExp;
export declare function isValidToolName(value: unknown): value is string;
/**
 * 把工具名拆为小写检索词：支持 camelCase、snake_case、kebab-case、点分命名空间。
 * 例：`analyzeImage` → ['analyze', 'image']；`vault_list` → ['vault', 'list']。
 */
export declare function toolNameTokens(name: string): string[];
