/** 国际化：中文为基准、英文补齐；可作为宿主 locale 字典注册（命名空间 dsh.tool-gateway）。 */
import { EN_MESSAGES } from './messages.en.js'
import { ZH_MESSAGES } from './messages.zh.js'

export type Locale = 'zh' | 'en'

export const MESSAGES: Record<Locale, Record<string, string>> = {
  zh: ZH_MESSAGES,
  en: EN_MESSAGES,
}

let activeLocale: Locale = 'zh'
let hostTranslate: ((key: string, vars?: Record<string, string | number>) => string) | null = null
let localeVersion = 0
const localeListeners = new Set<() => void>()

/** 订阅活动语言/宿主翻译器变化：App 用其触发重渲染，使 slot 内文案随语言切换即时更新。 */
export function subscribeLocaleChange(listener: () => void): () => void {
  localeListeners.add(listener)
  return () => {
    localeListeners.delete(listener)
  }
}

export function getLocaleVersion(): number {
  return localeVersion
}

function notifyLocaleChange(): void {
  localeVersion += 1
  for (const listener of Array.from(localeListeners)) {
    try {
      listener()
    } catch {
      // 单个订阅方异常不影响其他订阅方
    }
  }
}

export function setLocale(locale: Locale): void {
  if (activeLocale === locale) return
  activeLocale = locale
  notifyLocaleChange()
}

export function getLocale(): Locale {
  return activeLocale
}

export function setHostTranslator(
  fn: ((key: string, vars?: Record<string, string | number>) => string) | null,
): void {
  if (hostTranslate === fn) return
  hostTranslate = fn
  notifyLocaleChange()
}

function interpolate(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text
  let out = text
  for (const [key, value] of Object.entries(vars)) {
    out = out.split(`{${key}}`).join(String(value))
  }
  return out
}

export function t(key: string, vars?: Record<string, string | number>): string {
  if (hostTranslate) {
    try {
      const viaHost = hostTranslate(key, vars)
      if (viaHost && viaHost !== key) return viaHost
    } catch {
      // 宿主字典异常回退本地字典
    }
  }
  const table = MESSAGES[activeLocale] ?? MESSAGES.zh
  const raw = table[key] ?? MESSAGES.zh[key] ?? key
  return interpolate(raw, vars)
}

export function normalizeLocale(raw: unknown): Locale {
  return typeof raw === 'string' && raw.toLowerCase().startsWith('en') ? 'en' : 'zh'
}
