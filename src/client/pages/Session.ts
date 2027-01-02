/** 当前会话页：工作空间归属、四组集合、指纹、最近决策原因链与最小工具集编辑入口。 */
import { h, memo, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { reasonLabel } from '../i18n/reasons.js'
import { Badge, Button, Card, type ToastMessage } from '../ui.js'
import type { GatewayStatus } from '../types.js'
import { SessionToolsetCard } from './session/toolset-card.js'

const noopNotify = (): void => undefined

function nameList(names: string[] | undefined): ReactElement[] {
  if (!names || names.length === 0)
    return [h('span', { key: 'empty', className: 'tg-muted' }, t('gateway.session.emptyList'))]
  return names.map((n) => h(Badge, { key: n, kind: 'muted', title: n }, n))
}

function SessionPageImpl(props: {
  status: GatewayStatus
  refreshKey?: number
  notify?: (kind: ToastMessage['kind'], text: string) => void
  sessionsCount?: number
  defaultSessionIdx?: string
  onPickSession?: () => void
  onNavigate?: (tab: 'pool' | 'workspaces' | 'audit') => void
}): ReactElement {
  const actions = props.onNavigate
    ? [
        h(
          Button,
          { key: 'pool', variant: 'ghost', onClick: () => props.onNavigate?.('pool') },
          t('gateway.session.openPool'),
        ),
        h(
          Button,
          { key: 'workspaces', variant: 'ghost', onClick: () => props.onNavigate?.('workspaces') },
          t('gateway.session.openWorkspaces'),
        ),
        h(
          Button,
          { key: 'audit', variant: 'ghost', onClick: () => props.onNavigate?.('audit') },
          t('gateway.session.openAudit'),
        ),
      ]
    : undefined
  const s = props.status.session
  if (!s) {
    const defaultIdx = props.defaultSessionIdx ?? ''
    const count = props.sessionsCount ?? props.status.sessions?.length ?? 0
    return h(
      Card,
      { title: t('gateway.session.title'), actions },
      h(
        'div',
        { className: 'tg-empty' },
        h(
          'p',
          { className: 'tg-empty-text' },
          t(count > 0 ? 'gateway.session.notSelected' : 'gateway.session.none'),
        ),
        count > 0 && defaultIdx !== '' && props.onPickSession
          ? h(
              Button,
              { variant: 'primary', onClick: props.onPickSession },
              t('gateway.session.pickDefault', { idx: defaultIdx }),
            )
          : null,
      ),
    )
  }
  const ws = s.workspace
  const promoted = s.promotedTools ?? []
  return h(
    'div',
    null,
    h(
      Card,
      { title: t('gateway.session.title'), actions },
      h(
        'div',
        { className: 'tg-row-actions', style: { marginBottom: '8px' } },
        h(Badge, { key: 'idx', kind: 'info' }, s.index),
        s.presetId
          ? h(
              Badge,
              { key: 'preset', kind: 'info', title: s.presetId },
              t(s.ptcBypass ? 'gateway.session.presetBypass' : 'gateway.session.preset', {
                preset: s.presetId,
                count: s.presetToolCount ?? '—',
              }),
            )
          : null,
        s.presetId &&
          s.presetToolsetApplied &&
          typeof s.presetToolsetCount === 'number' &&
          s.presetToolsetCount > 0
          ? h(
              Badge,
              {
                key: 'presetToolset',
                kind: 'success',
                title: t('gateway.session.presetToolsetNote'),
              },
              t('gateway.session.presetToolset', {
                count: s.presetToolsetBaseCount ?? s.presetToolsetCount,
                total: s.presetToolsetCount,
              }),
            )
          : null,
        !s.ptcBypass && typeof s.budgetTools === 'number'
          ? h(
              Badge,
              { key: 'budget', kind: 'muted' },
              t(
                s.budgetDynamic ? 'gateway.session.dynamicBudget' : 'gateway.session.staticBudget',
                {
                  tools: s.budgetTools,
                  tokens: s.budgetTokens ?? 0,
                },
              ),
            )
          : null,
        s.ptcBypass
          ? h(
              Badge,
              { key: 'ptcBypass', kind: 'warning', title: t('gateway.session.ptcBypassNote') },
              t('gateway.session.ptcBypass'),
            )
          : null,
        h(
          Badge,
          { key: 'fp', kind: 'muted', title: s.fingerprint },
          `fp ${s.fingerprint ? s.fingerprint.slice(0, 12) : '—'}`,
        ),
        s.overBudget
          ? h(Badge, { key: 'over', kind: 'danger' }, t('gateway.session.overBudget'))
          : null,
        typeof s.tokenSavedRatio === 'number' && typeof s.visibleCount === 'number'
          ? h(
              Badge,
              { key: 'savings', kind: 'success' },
              t('gateway.session.visibleSavings', {
                visible: s.visibleCount,
                saved: Math.round(s.tokenSavedRatio * 100),
              }),
            )
          : null,
      ),
      h(
        'p',
        { className: 'tg-muted' },
        t('gateway.session.fingerprint', {
          fp: s.fingerprint ? s.fingerprint.slice(0, 12) : '—',
          changes: s.fingerprintChanges,
          streak: s.cacheHitStreak,
          cooldown: s.cooldownRemaining,
          tokens: s.tokenEstimate,
          steps: s.steps,
        }),
      ),
      h(
        'div',
        { className: 'tg-kv' },
        h('span', { className: 'tg-kv-k' }, t('gateway.session.workspace')),
        h(
          'span',
          { className: 'tg-kv-v' },
          ws
            ? `${ws.index || '—'} · ${ws.mode === 'custom' ? t('gateway.ws.custom') : t('gateway.ws.inherit')} · pinned ${ws.pinnedCount} · denied ${ws.deniedCount}`
            : t('gateway.session.inherit'),
        ),
      ),
      ws
        ? h(
            'p',
            { className: 'tg-inline-note' },
            t('gateway.session.workspaceMeta', {
              source: t(`gateway.session.source.${ws.source}`),
              revision: ws.reconciledRevision ?? '—',
            }),
          )
        : null,
    ),
    s.sessionRef
      ? h(SessionToolsetCard, {
          sessionRef: s.sessionRef,
          refreshKey: props.refreshKey ?? 0,
          notify: props.notify ?? noopNotify,
        })
      : null,
    h(
      'div',
      { className: 'tg-grid' },
      h(
        Card,
        { title: t('gateway.session.baseSet') },
        h('div', { className: 'tg-chips' }, nameList(s.baseSet)),
      ),
      h(
        Card,
        { title: t('gateway.session.promotedTools') },
        s.ptcBypass
          ? h('p', { className: 'tg-muted' }, t('gateway.session.ptcBypassNote'))
          : h('div', { className: 'tg-chips' }, nameList(promoted)),
      ),
      h(Card, { title: t('gateway.session.hostExempt') }, [
        h(
          'p',
          { key: 'visible' },
          t('gateway.overview.modelVisible', {
            count: s.modelVisibleCount ?? s.visibleCount ?? s.activeSet.length,
            exempt: s.hostExemptVisibleCount ?? 0,
          }),
        ),
        h('div', { key: 'names', className: 'tg-chips' }, nameList(s.hostExemptVisibleNames ?? [])),
      ]),
      h(
        Card,
        { title: t('gateway.session.pinnedSnapshot') },
        h('div', { className: 'tg-chips' }, nameList(s.pinnedSnapshot)),
      ),
      h(
        Card,
        { title: t('gateway.session.activeSet') },
        h('div', { className: 'tg-chips' }, nameList(s.activeSet)),
      ),
      h(
        Card,
        { title: t('gateway.session.suspended') },
        h('div', { className: 'tg-chips' }, nameList(s.suspended)),
      ),
      h(
        Card,
        { title: t('gateway.session.denied') },
        h('div', { className: 'tg-chips' }, nameList(s.denied)),
      ),
      h(
        Card,
        { title: t('gateway.session.candidateHint') },
        h('div', { className: 'tg-chips' }, nameList(s.candidateHint)),
      ),
    ),
    h(
      Card,
      { title: t('gateway.session.lastChange') },
      !s.lastChange
        ? h('p', { className: 'tg-muted' }, t('gateway.session.lastChange.none'))
        : [
            h(
              'p',
              { key: 'meta', className: 'tg-muted' },
              `step ${s.lastChange.step} · ${new Date(s.lastChange.at).toLocaleString()}`,
            ),
            h('h4', { key: 'r', className: 'tg-section-title' }, t('gateway.session.reasons')),
            h(
              'ul',
              { key: 'rl', className: 'tg-list' },
              s.lastChange.reasons.length === 0
                ? h('li', { key: 'none', className: 'tg-muted' }, t('gateway.common.none'))
                : s.lastChange.reasons.map((r, i) =>
                    h(
                      'li',
                      { key: `r-${i}` },
                      `${r.type}${r.tool ? ` · ${r.tool}` : ''}${r.score !== undefined ? ` · ${r.score.toFixed(2)}` : ''}${r.detail ? ` · ${r.detail}` : ''}`,
                    ),
                  ),
            ),
            h('h4', { key: 'b', className: 'tg-section-title' }, t('gateway.session.blocked')),
            s.lastChange.blocked.length === 0
              ? h('p', { key: 'bn', className: 'tg-muted' }, t('gateway.common.none'))
              : h(
                  'ul',
                  { key: 'bl', className: 'tg-list' },
                  s.lastChange.blocked.map((b, i) =>
                    h('li', { key: `b-${i}` }, `${b.name} — ${reasonLabel(b.code)}`),
                  ),
                ),
          ],
    ),
  )
}

export const SessionPage = memo(SessionPageImpl)
