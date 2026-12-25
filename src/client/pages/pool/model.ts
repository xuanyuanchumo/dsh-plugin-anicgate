/** v1.35：工具池页纯模型域（从 pages/Pool.ts 拆分）：状态/来源徽章映射与插件文案本地化。 */
import type { Locale } from '../../i18n/dict.js'
import type { BadgeKind } from '../../ui.js'
import type { LocalizedPluginText, PoolEntry, PoolPluginInfo } from '../../types.js'

export const STATE_ORDER = ['active', 'manual', 'suspended', 'denied', 'absent'] as const

export type ActionKind = 'unlock' | 'deny' | 'undeny'

export function stateKind(state: PoolEntry['state']): BadgeKind {
  if (state === 'active') return 'success'
  if (state === 'suspended') return 'warning'
  if (state === 'denied') return 'danger'
  if (state === 'manual') return 'info'
  return 'muted'
}

export function localizedPluginText(text: LocalizedPluginText | undefined, locale: Locale): string {
  if (!text) return ''
  return (locale === 'en' ? (text.en ?? text.zh) : (text.zh ?? text.en)) ?? ''
}

export function pluginTitle(
  plugin: PoolPluginInfo | undefined,
  fallback: string,
  locale: Locale,
): string {
  const title = localizedPluginText(plugin?.title, locale)
  return title || fallback
}

export function originKind(origin: PoolPluginInfo['origin']): BadgeKind {
  if (origin === 'official') return 'info'
  if (origin === 'installed') return 'success'
  if (origin === 'preset') return 'muted'
  return 'warning'
}
