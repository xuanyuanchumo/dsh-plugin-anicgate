/** v1.44：总览「闭环工作流」导览卡——把配置→工作空间→当前会话→工具池→审计/诊断串成一条可操作路径。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Badge, Button, Card } from '../../ui.js'
import type { ConfigEnvelope, GatewayStatus } from '../../types.js'
import type { OverviewNavTab } from './budget.js'

export interface WorkflowStepModel {
  id: 'config' | 'workspaces' | 'session' | 'pool' | 'audit'
  titleKey: string
  desc: string
  badgeKind: 'success' | 'warning' | 'danger' | 'muted' | 'info'
  badge: string
  action?: { tab: OverviewNavTab; labelKey: string }
  pickSession?: boolean
  extra?: { tab: OverviewNavTab; labelKey: string }
}

export interface WorkflowCardProps {
  status: GatewayStatus
  cfg: ConfigEnvelope | null
  sessionsCount?: number
  defaultSessionIdx?: string
  onPickSession?: () => void
  onNavigate?: (tab: OverviewNavTab) => void
}

/** 纯函数：由当前状态派生 5 步闭环模型（不读宿主、不产生副作用，便于测试）。 */
export function buildWorkflowSteps(input: {
  status: GatewayStatus
  cfg: ConfigEnvelope | null
  sessionsCount?: number
  defaultSessionIdx?: string
}): WorkflowStepModel[] {
  const gw = input.status.gateway
  const session = input.status.session
  const ws = gw.workspaces
  const pool = input.status.pool
  const sessions = input.sessionsCount ?? input.status.sessions?.length ?? 0
  const steps: WorkflowStepModel[] = []
  if (input.cfg !== null) {
    const mode = gw.effectiveMode ?? gw.mode
    steps.push({
      id: 'config',
      titleKey: 'gateway.workflow.step.config',
      desc: t('gateway.workflow.step.config.desc', {
        revision: input.cfg.revision ?? 0,
        mode: t(`gateway.mode.${mode}`),
      }),
      badgeKind: gw.enabled ? 'success' : 'muted',
      badge: gw.enabled ? t('gateway.workflow.badge.ready') : t('gateway.state.disabled'),
      action: { tab: 'config', labelKey: 'gateway.workflow.open' },
    })
  } else {
    steps.push({
      id: 'config',
      titleKey: 'gateway.workflow.step.config',
      desc: t('gateway.workflow.step.config.missing'),
      badgeKind: 'warning',
      badge: t('gateway.workflow.badge.todo'),
      action: { tab: 'config', labelKey: 'gateway.workflow.open' },
    })
  }
  steps.push({
    id: 'workspaces',
    titleKey: 'gateway.workflow.step.workspaces',
    desc: ws?.degraded
      ? t('gateway.workflow.step.workspaces.degraded', { reason: ws.degraded })
      : t('gateway.workflow.step.workspaces.desc', {
          configured: ws?.configured ?? 0,
          total: ws?.total ?? 0,
          synced: ws?.hostSynced ?? 0,
        }),
    badgeKind: ws?.degraded ? 'danger' : 'success',
    badge: ws?.degraded ? t('gateway.workflow.badge.warn') : t('gateway.workflow.badge.ready'),
    action: { tab: 'workspaces', labelKey: 'gateway.workflow.open' },
  })
  if (session) {
    steps.push({
      id: 'session',
      titleKey: 'gateway.workflow.step.session',
      desc: t('gateway.workflow.step.session.desc', {
        index: session.index,
        steps: session.steps,
        visible: session.visibleCount ?? session.activeSet.length,
        active: session.activeSet.length,
      }),
      badgeKind: 'success',
      badge: t('gateway.workflow.badge.ready'),
      action: { tab: 'session', labelKey: 'gateway.workflow.open' },
    })
  } else if (sessions > 0 && input.defaultSessionIdx) {
    steps.push({
      id: 'session',
      titleKey: 'gateway.workflow.step.session',
      desc: t('gateway.workflow.step.session.pick', {
        index: input.defaultSessionIdx,
        count: sessions,
      }),
      badgeKind: 'warning',
      badge: t('gateway.workflow.badge.todo'),
      pickSession: true,
      action: { tab: 'session', labelKey: 'gateway.workflow.open' },
    })
  } else {
    steps.push({
      id: 'session',
      titleKey: 'gateway.workflow.step.session',
      desc: t('gateway.workflow.step.session.none'),
      badgeKind: 'muted',
      badge: t('gateway.workflow.badge.todo'),
      action: { tab: 'session', labelKey: 'gateway.workflow.open' },
    })
  }
  steps.push({
    id: 'pool',
    titleKey: 'gateway.workflow.step.pool',
    desc: t('gateway.workflow.step.pool.desc', {
      available: pool.available,
      managed: pool.managed,
      unmanaged: pool.unmanaged,
    }),
    badgeKind: pool.available > 0 ? 'info' : 'warning',
    badge:
      pool.available > 0 ? t('gateway.workflow.badge.ready') : t('gateway.workflow.badge.todo'),
    action: { tab: 'pool', labelKey: 'gateway.workflow.open' },
  })
  const attention = gw.degraded || Boolean(ws?.degraded) || !gw.enabled
  steps.push({
    id: 'audit',
    titleKey: 'gateway.workflow.step.audit',
    desc: attention
      ? t('gateway.workflow.step.audit.desc', {
          enabled: gw.enabled ? t('gateway.common.yes') : t('gateway.common.no'),
          degraded: gw.degraded || ws?.degraded ? t('gateway.common.yes') : t('gateway.common.no'),
        })
      : t('gateway.workflow.step.audit.ok'),
    badgeKind: attention ? 'danger' : 'success',
    badge: attention ? t('gateway.workflow.badge.warn') : t('gateway.workflow.badge.ready'),
    action: { tab: 'audit', labelKey: 'gateway.workflow.openAudit' },
    extra: { tab: 'diagnostics', labelKey: 'gateway.workflow.openDiag' },
  })
  return steps
}

export function WorkflowCard(props: WorkflowCardProps): ReactElement {
  const steps = buildWorkflowSteps({
    status: props.status,
    cfg: props.cfg,
    sessionsCount: props.sessionsCount,
    defaultSessionIdx: props.defaultSessionIdx,
  })
  const nav = props.onNavigate
  const stepButton = (key: string, tab: OverviewNavTab, labelKey: string): ReactElement | null =>
    nav ? h(Button, { key, variant: 'ghost', onClick: () => nav(tab) }, t(labelKey)) : null
  return h(
    Card,
    {
      title: t('gateway.workflow.title'),
      actions: h(Badge, { kind: 'info' }, `v${props.status.gateway.version}`),
    },
    h(
      'p',
      { className: 'tg-inline-note', style: { marginBottom: '8px' } },
      t('gateway.workflow.subtitle'),
    ),
    h(
      'ol',
      { className: 'tg-workflow', 'aria-label': t('gateway.workflow.title') },
      steps.map((step, i) =>
        h(
          'li',
          {
            key: step.id,
            className: 'tg-workflow-step',
            'data-workflow-step': step.id,
            'data-workflow-badge': step.badgeKind,
          },
          h('span', { className: 'tg-workflow-index', 'aria-hidden': 'true' }, String(i + 1)),
          h(
            'div',
            { className: 'tg-workflow-body' },
            h(
              'div',
              { className: 'tg-workflow-head' },
              h('span', { className: 'tg-workflow-name' }, t(step.titleKey)),
              h(Badge, { kind: step.badgeKind }, step.badge),
            ),
            h('p', { className: 'tg-workflow-desc' }, step.desc),
            step.pickSession && props.onPickSession && props.defaultSessionIdx
              ? h(
                  Button,
                  { variant: 'primary', onClick: props.onPickSession },
                  t('gateway.workflow.pick', { index: props.defaultSessionIdx }),
                )
              : null,
            step.action || step.extra
              ? h(
                  'div',
                  { className: 'tg-row-actions' },
                  step.action ? stepButton('go', step.action.tab, step.action.labelKey) : null,
                  step.extra ? stepButton('extra', step.extra.tab, step.extra.labelKey) : null,
                )
              : null,
          ),
        ),
      ),
    ),
  )
}
