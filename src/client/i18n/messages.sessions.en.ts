/** v1.39：会话与最小工具集英文文案（从 messages.en.ts 按领域拆出的纯数据域）。 */
import { EN_SESSION_DRAWER_MESSAGES } from './messages.session-drawer.en.js'

export const EN_SESSION_MESSAGES: Record<string, string> = {
  ...EN_SESSION_DRAWER_MESSAGES,
  'gateway.ws.sessions.title': 'Sessions & minimal toolset',
  'gateway.ws.sessions.empty': 'No sessions in this workspace yet',
  'gateway.ws.sessions.loading': 'Loading sessions…',
  'gateway.ws.sessions.listError': 'Failed to refresh sessions: {code}',
  'gateway.ws.sessions.loadError': 'Failed to load session detail: {code}',
  'gateway.ws.sessions.runtime.live': 'Live',
  'gateway.ws.sessions.runtime.restored': 'Restored',
  'gateway.ws.sessions.runtime.snapshot': 'Snapshot',
  'gateway.ws.sessions.runtime.unseen': 'Not started',
  'gateway.ws.sessions.presetUnknown': 'Unknown preset',
  'gateway.ws.sessions.mode': 'Minimal toolset mode',
  'gateway.ws.sessions.mode.inherit': 'Inherit preset',
  'gateway.ws.sessions.mode.custom': 'Custom',
  'gateway.ws.sessions.inheritNote':
    'Inherit: use the current session agent preset official toolset under workspace policy bounds.',
  'gateway.ws.sessions.customNote':
    'Custom: add or remove tools relative to the inherited default. Removal only affects the minimal resident set (on-demand unlock still applies); workspace denies and internal entries cannot be bypassed.',
  'gateway.ws.sessions.save': 'Save session config',
  'gateway.ws.sessions.saved': 'Session config saved (revision {revision})',
  'gateway.ws.sessions.saveError': 'Failed to save session config: {code}',
  'gateway.ws.sessions.discard': 'Discard changes',
  'gateway.ws.sessions.refresh': 'Refresh',
  'gateway.ws.sessions.conflicts': 'Conflicts (not applied)',
  'gateway.ws.sessions.summary': 'Effective summary',
  'gateway.ws.sessions.summaryCounts': 'inherited {inherited} · added {added} · removed {removed}',
  'gateway.ws.sessions.tools': 'Related tools',
  'gateway.ws.sessions.internal': 'Internal entry',
  'gateway.ws.sessions.unavailable': 'Unavailable',
}
