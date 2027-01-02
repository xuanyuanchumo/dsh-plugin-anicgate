/** v1.44：当前会话页内嵌「会话最小工具集」编辑卡片（复用共享编辑器，与抽屉/工作空间面板同源）。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Card, type ToastMessage } from '../../ui.js'
import {
  SessionToolsetEditorView,
  useSessionToolsetEditor,
} from '../workspaces/session-toolsets.js'

export function SessionToolsetCard(props: {
  sessionRef: string
  refreshKey: number
  notify: (kind: ToastMessage['kind'], text: string) => void
}): ReactElement {
  const editor = useSessionToolsetEditor(props.sessionRef, props.refreshKey, props.notify)
  return h(
    Card,
    { title: t('gateway.session.toolset.title') },
    h(SessionToolsetEditorView, { editor }),
  )
}
