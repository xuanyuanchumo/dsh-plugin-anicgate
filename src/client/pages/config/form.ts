/** v1.34：配置页表单展示域（从 pages/Config.ts 拆分）：字段渲染器、常驻集多选与分组表单；状态与保存动作由页面注入。 */
import { h, type ReactElement } from '../../react.js'
import { t } from '../../i18n/dict.js'
import { Card } from '../../ui.js'
import type { PoolEntry } from '../../types.js'
import { PROFILE_MAX_DENIED } from '../../../shared/limits.js'
import { L, asText, getPath, type Obj } from './model.js'

export interface ConfigFormProps {
  draft: Obj
  update: (path: string, value: unknown) => void
  pool: PoolEntry[]
  baseQuery: string
  onBaseQuery: (value: string) => void
  notify: (kind: 'info' | 'success' | 'error', text: string) => void
}

export function ConfigForm(props: ConfigFormProps): ReactElement {
  const { draft, update, pool, baseQuery, onBaseQuery, notify } = props

  const boolField = (label: string, path: string): ReactElement =>
    h(
      'label',
      { className: 'tg-field', key: path },
      h('span', { className: 'tg-field-label' }, label),
      h('input', {
        type: 'checkbox',
        checked: getPath(draft, path) === true,
        onChange: (ev: { target: { checked: boolean } }) => update(path, ev.target.checked),
      }),
    )

  const numField = (
    label: string,
    path: string,
    min: number,
    max: number,
    step = 1,
    hint = '',
  ): ReactElement => {
    const rawValue = getPath(draft, path)
    const invalid =
      typeof rawValue !== 'number' &&
      !(typeof rawValue === 'string' && rawValue.trim() !== '' && Number.isFinite(Number(rawValue)))
    return h(
      'label',
      { className: 'tg-field', key: path },
      h('span', { className: 'tg-field-label' }, `${label}（${min}–${max}）`),
      h('input', {
        className: invalid ? 'tg-input tg-input--invalid' : 'tg-input',
        type: 'number',
        inputMode: step === 1 ? 'numeric' : 'decimal',
        min,
        max,
        step,
        value: asText(rawValue),
        'aria-invalid': invalid ? 'true' : undefined,
        onChange: (ev: { target: { value: string } }) => {
          // v1.10：保留原始输入字符串（允许小数输入、清空与负号中间态），保存前统一解析校验
          update(path, ev.target.value)
        },
        onBlur: (ev: { target: { value: string } }) => {
          const text = ev.target.value.trim()
          if (text === '') return
          const n = Number(text)
          if (Number.isFinite(n)) update(path, n)
        },
      }),
      hint ? h('span', { className: 'tg-inline-note' }, hint) : null,
    )
  }

  const selectField = (label: string, path: string, options: string[]): ReactElement =>
    h(
      'label',
      { className: 'tg-field', key: path },
      h('span', { className: 'tg-field-label' }, label),
      h(
        'select',
        {
          className: 'tg-select',
          value: asText(getPath(draft, path)),
          onChange: (ev: { target: { value: string } }) => update(path, ev.target.value),
        },
        options.map((opt) => h('option', { key: opt, value: opt }, opt)),
      ),
    )

  const textField = (label: string, path: string, placeholder = ''): ReactElement =>
    h(
      'label',
      { className: 'tg-field', key: path },
      h('span', { className: 'tg-field-label' }, label),
      h('input', {
        className: 'tg-input',
        value: asText(getPath(draft, path)),
        placeholder,
        onChange: (ev: { target: { value: string } }) => update(path, ev.target.value),
      }),
    )

  const baseTools = Array.isArray(getPath(draft, 'baseTools'))
    ? (getPath(draft, 'baseTools') as string[])
    : []
  // AL-03：禁用 localeCompare，使用 UTF-16 码元比较保证跨 locale 顺序确定。
  const poolNames = pool.map((p) => p.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const filteredNames = poolNames.filter(
    (n) => baseQuery.trim() === '' || n.toLowerCase().includes(baseQuery.trim().toLowerCase()),
  )
  const toggleBase = (name: string): void => {
    if (!baseTools.includes(name) && baseTools.length >= L.baseToolsMax) {
      notify('error', t('gateway.config.baseToolsLimit', { max: L.baseToolsMax }))
      return
    }
    const next = baseTools.includes(name)
      ? baseTools.filter((n) => n !== name)
      : [...baseTools, name]
    update('baseTools', next)
  }
  const readonly = (path: string): ReactElement =>
    h(
      'div',
      { className: 'tg-field', key: `ro-${path}`, style: { gridColumn: '1 / -1' } },
      h('span', { className: 'tg-field-label' }, `${path} · ${t('gateway.config.readonly')}`),
      h('pre', { className: 'tg-pre' }, JSON.stringify(getPath(draft, path) ?? {}, null, 2)),
    )

  return h(
    'div',
    { className: 'tg-form-grid' },
    h(
      Card,
      { title: t('gateway.config.group.basic') },
      boolField('enabled', 'enabled'),
      selectField('mode', 'mode', ['scope-restrict', 'dispatch-proxy', 'observe-only']),
      getPath(draft, 'mode') === 'dispatch-proxy'
        ? h('p', { className: 'tg-inline-note' }, t('gateway.config.mode.dispatchProxyNote'))
        : null,
      selectField('failMode', 'failMode', ['open', 'closed']),
      selectField('admissionPolicy', 'admissionPolicy', ['open', 'legacy-cap']),
      h('p', { className: 'tg-inline-note' }, t('gateway.config.admissionPolicy.note')),
      selectField('unmanagedPolicy', 'unmanagedPolicy', ['progressive', 'pass-through', 'deny']),
      getPath(draft, 'unmanagedPolicy') === 'progressive'
        ? h(
            'p',
            { className: 'tg-inline-note' },
            t('gateway.config.unmanagedPolicy.progressiveNote'),
          )
        : null,
      boolField('discoveryToolEnabled', 'discoveryToolEnabled'),
      boolField('autoBaseEnabled', 'autoBaseEnabled'),
      boolField('presetAwareEnabled', 'presetAwareEnabled'),
      boolField('presetToolsetBaseEnabled', 'presetToolsetBaseEnabled'),
      h('p', { className: 'tg-inline-note' }, t('gateway.config.presetAware.note')),
      h('p', { className: 'tg-inline-note' }, t('gateway.config.presetToolsetBase.note')),
      numField('maxPoolTools', 'maxPoolTools', L.maxPoolTools.min, L.maxPoolTools.max),
    ),
    h(
      Card,
      { title: t('gateway.config.group.base') },
      numField('maxBaseTools', 'maxBaseTools', L.maxBaseTools.min, L.maxBaseTools.max),
      boolField('allowEmptyBase', 'allowEmptyBase'),
      boolField('dynamicBaseEnabled', 'dynamicBaseEnabled'),
      numField(
        'promoteAfterCalls',
        'promoteAfterCalls',
        L.promoteAfterCalls.min,
        L.promoteAfterCalls.max,
      ),
      h('p', { className: 'tg-inline-note' }, t('gateway.config.dynamicBase.note')),
      h(
        'div',
        { className: 'tg-field', style: { gridColumn: '1 / -1' } },
        h(
          'span',
          { className: 'tg-field-label' },
          `baseTools（${baseTools.length}/${L.baseToolsMax}）`,
        ),
        h(
          'div',
          { className: 'tg-row-actions' },
          baseTools.map((name) =>
            h(
              'button',
              {
                key: name,
                type: 'button',
                className: 'tg-ws-pill',
                'aria-pressed': true,
                onClick: () => toggleBase(name),
              },
              `${name} ×`,
            ),
          ),
        ),
        h('input', {
          className: 'tg-input',
          placeholder: 'search tools…',
          value: baseQuery,
          onChange: (ev: { target: { value: string } }) => onBaseQuery(ev.target.value),
        }),
        h(
          'div',
          {
            className: 'tg-chips',
            style: { maxHeight: '120px', overflow: 'auto', marginTop: '4px' },
          },
          filteredNames.map((name) =>
            h(
              'label',
              { key: name, className: 'tg-chip' },
              h('input', {
                type: 'checkbox',
                checked: baseTools.includes(name),
                onChange: () => toggleBase(name),
              }),
              name,
            ),
          ),
        ),
      ),
    ),
    h(
      Card,
      { title: t('gateway.config.group.budget') },
      h(
        'p',
        { className: 'tg-inline-note' },
        getPath(draft, 'admissionPolicy') === 'legacy-cap'
          ? t('gateway.config.dynamicBudget.note')
          : t('gateway.config.admissionPolicy.note'),
      ),
      h(
        'details',
        {
          open: getPath(draft, 'admissionPolicy') === 'legacy-cap',
          style: {
            gridColumn: '1 / -1',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '8px',
          },
        },
        h(
          'summary',
          { className: 'tg-section-title', style: { cursor: 'pointer' } },
          t('gateway.config.budgetLegacySummary'),
        ),
        numField('maxActiveTools', 'maxActiveTools', L.maxActiveTools.min, L.maxActiveTools.max),
        numField(
          'maxActiveTokens',
          'maxActiveTokens',
          L.maxActiveTokens.min,
          L.maxActiveTokens.max,
        ),
        numField(
          'maxUnlockPerStep',
          'maxUnlockPerStep',
          L.maxUnlockPerStep.min,
          L.maxUnlockPerStep.max,
        ),
        numField(
          'tokenWarnRatio',
          'tokenWarnRatio',
          L.tokenWarnRatio.min,
          L.tokenWarnRatio.max,
          0.05,
        ),
        boolField('dynamicBudgetEnabled', 'dynamicBudgetEnabled'),
        numField(
          'dynamicBudgetReserveRatio',
          'dynamicBudgetReserveRatio',
          L.dynamicBudgetReserveRatio.min,
          L.dynamicBudgetReserveRatio.max,
          0.05,
        ),
      ),
    ),
    h(
      Card,
      { title: t('gateway.config.group.filter') },
      boolField('filterEnabled', 'filterEnabled'),
      selectField('filterMode', 'filterMode', ['rules', 'rules+keywords']),
      boolField('autoUnlock', 'autoUnlock'),
      numField(
        'autoUnlockThreshold',
        'autoUnlockThreshold',
        L.autoUnlockThreshold.min,
        L.autoUnlockThreshold.max,
        0.05,
      ),
      numField(
        'unlockCooldownSteps',
        'unlockCooldownSteps',
        L.unlockCooldownSteps.min,
        L.unlockCooldownSteps.max,
      ),
      readonly('synonyms'),
      readonly('toolKeywords'),
    ),
    h(
      Card,
      { title: t('gateway.config.group.host') },
      boolField('guardEnabled', 'guardEnabled'),
      selectField('fallbackGuard', 'fallbackGuard', ['pre-execute', 'none']),
      selectField('ptcPolicy', 'ptcPolicy', ['relax', 'ignore']),
      numField('debounceMs', 'debounceMs', L.debounceMs.min, L.debounceMs.max),
      numField('maxSessions', 'maxSessions', L.maxSessions.min, L.maxSessions.max),
      boolField('statusToolEnabled', 'statusToolEnabled'),
    ),
    h(
      Card,
      { title: t('gateway.config.group.audit') },
      numField(
        'audit.retentionDays',
        'audit.retentionDays',
        L.audit.retentionDays.min,
        L.audit.retentionDays.max,
      ),
      numField(
        'audit.maxEntries',
        'audit.maxEntries',
        L.audit.maxEntries.min,
        L.audit.maxEntries.max,
      ),
      boolField('audit.logToHost', 'audit.logToHost'),
      numField(
        'metrics.stepBufferSize',
        'metrics.stepBufferSize',
        L.metrics.stepBufferSize.min,
        L.metrics.stepBufferSize.max,
      ),
      numField(
        'metrics.churnWarnPer20Steps',
        'metrics.churnWarnPer20Steps',
        L.metrics.churnWarnPer20Steps.min,
        L.metrics.churnWarnPer20Steps.max,
      ),
    ),
    h(
      Card,
      { title: t('gateway.config.group.workspace') },
      boolField('workspace.enabled', 'workspace.enabled'),
      selectField('workspace.matchMode', 'workspace.matchMode', ['exact', 'nearest-ancestor']),
      textField('workspace.storeDir', 'workspace.storeDir'),
      numField(
        'workspace.maxWorkspaces',
        'workspace.maxWorkspaces',
        L.workspace.maxWorkspaces.min,
        L.workspace.maxWorkspaces.max,
      ),
      numField(
        'workspace.maxPinnedTools',
        'workspace.maxPinnedTools',
        L.workspace.maxPinnedTools.min,
        L.workspace.maxPinnedTools.max,
      ),
      numField(
        `workspace.maxDeniedTools（生效 ≤${PROFILE_MAX_DENIED}）`,
        'workspace.maxDeniedTools',
        L.workspace.maxDeniedTools.min,
        L.workspace.maxDeniedTools.max,
      ),
      selectField('workspace.applyMode', 'workspace.applyMode', ['next-session', 'immediate']),
      selectField('workspace.autoPull.mode', 'workspace.autoPull.mode', ['off', 'suggest', 'auto']),
      numField(
        'workspace.autoPull.minCalls',
        'workspace.autoPull.minCalls',
        L.workspace.autoPull.minCalls.min,
        L.workspace.autoPull.minCalls.max,
      ),
      numField(
        'workspace.autoPull.minSessions',
        'workspace.autoPull.minSessions',
        L.workspace.autoPull.minSessions.min,
        L.workspace.autoPull.minSessions.max,
      ),
      numField(
        'workspace.autoPull.windowDays',
        'workspace.autoPull.windowDays',
        L.workspace.autoPull.windowDays.min,
        L.workspace.autoPull.windowDays.max,
      ),
      numField(
        'workspace.autoPull.cooldownDays',
        'workspace.autoPull.cooldownDays',
        L.workspace.autoPull.cooldownDays.min,
        L.workspace.autoPull.cooldownDays.max,
      ),
      numField(
        'workspace.autoPull.maxPerWeek',
        'workspace.autoPull.maxPerWeek',
        L.workspace.autoPull.maxPerWeek.min,
        L.workspace.autoPull.maxPerWeek.max,
      ),
      numField(
        'workspace.autoPull.idleDemoteDays',
        'workspace.autoPull.idleDemoteDays',
        L.workspace.autoPull.idleDemoteDays.min,
        L.workspace.autoPull.idleDemoteDays.max,
        1,
        t('gateway.config.idleDemoteNote'),
      ),
    ),
    // v1.28：持久化与缓存策略分组（运行期热切换即时生效）
    h(
      Card,
      { title: t('gateway.config.group.persistence') },
      boolField('persistence.enabled', 'persistence.enabled'),
      boolField('persistence.cacheEnabled', 'persistence.cacheEnabled'),
      boolField('persistence.auditEnabled', 'persistence.auditEnabled'),
      numField(
        'persistence.sessionTtlHours',
        'persistence.sessionTtlHours',
        L.persistence.sessionTtlHours.min,
        L.persistence.sessionTtlHours.max,
      ),
      numField(
        'persistence.maxSessionSnapshots',
        'persistence.maxSessionSnapshots',
        L.persistence.maxSessionSnapshots.min,
        L.persistence.maxSessionSnapshots.max,
      ),
      numField(
        'persistence.flushDebounceMs',
        'persistence.flushDebounceMs',
        L.persistence.flushDebounceMs.min,
        L.persistence.flushDebounceMs.max,
      ),
      h('p', { className: 'tg-inline-note' }, t('gateway.config.persistence.note')),
    ),
  )
}
