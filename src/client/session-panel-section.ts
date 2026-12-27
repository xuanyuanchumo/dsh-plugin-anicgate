/**
 * v1.40：会话面板分区（conversation.session.panel.section）。
 * 显示当前会话的最小工具集摘要与快速编辑；无内容时返回 null 让宿主隐藏分区标题。
 */
import { h, type ReactElement } from './react.js'
import { t } from './i18n/dict.js'
import { sessionRefOf } from '../shared/session-ref.js'
import {
  SessionToolsetEditorView,
  useSessionToolsetEditor,
} from './pages/workspaces/session-toolsets.js'

export function SessionPanelSection(props: Record<string, unknown>): ReactElement | null {
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
  const refVal = sessionRefOf(sessionId)
  const editor = useSessionToolsetEditor(refVal, 0)
  if (!refVal) return null
  if (!editor.detail && !editor.error) return null
  const overlay = props.presentation === 'overlay'
  return h(
    'div',
    {
      'data-tool-gateway-panel-section': 'true',
      'aria-label': t('gateway.panel.section'),
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: overlay ? '4px' : '6px',
        minWidth: 0,
      },
    },
    h(SessionToolsetEditorView, { editor }),
  )
}
