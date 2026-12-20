/**
 * 规范化序列化（03 §6.1 / 12 A7）：
 * - 对象键按 UTF-16 排序；过滤原型污染键
 * - `-0`→`0`，NaN/Infinity→`null`；函数/Symbol/undefined 省略（数组内记 null）
 * - 最大深度 32（超出 `"<depth>"`）；环引用 `"<cycle>"`（路径栈语义）
 */
export declare function canonicalize(value: unknown): string;
/** 若序列化异常则返回占位串，不中断决策（C-05）。 */
export declare function safeCanonicalize(value: unknown): {
    text: string;
    partial: boolean;
};
