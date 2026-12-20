/** 配置页：分组展示 + 结构化编辑（数值范围 / 枚举 / 布尔 / 常驻集多选），If-Match 并发保存。 */
import { h, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, apiWrite, errorText, isAborted } from '../api.js'
import { Badge, Button, Card, ErrorBox, Skeleton, type ToastMessage } from '../ui.js'
import type { ConfigEnvelope, ConfigUpdateResult, PoolEntry } from '../types.js'
import { CONFIG_LIMITS, PROFILE_MAX_DENIED } from '../../shared/limits.js'

type Obj = Record<string, unknown>
const L = CONFIG_LIMITS

function getPath(obj: Obj, path: string): unknown {
  let cur: unknown = obj
  for (const key of path.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined
    cur = (cur as Obj)[key]
  }
  return cur
}

function asText(v: unknown): string {
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return ''
}

function setPath(obj: Obj, path: string, value: unknown): Obj {
  const next = JSON.parse(JSON.stringify(obj)) as Obj
  const parts = path.split('.')
  let cur: Obj = next
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i] as string
    if (typeof cur[key] !== 'object' || cur[key] === null) cur[key] = {}
    cur = cur[key] as Obj
  }
  cur[parts[parts.length - 1] as string] = value
  return next
}

export function ConfigPage(props: {
  refreshKey: number
  notify: (kind: ToastMessage['kind'], text: string) => void
}): ReactElement {
  const [env, setEnv] = useS<ConfigEnvelope | null>(null)
  const [draft, setDraft] = useS<Obj | null>(null)
  const [error, setError] = useS<string | null>(null)
  const [conflict, setConflict] = useS(false)
  const [saving, setSaving] = useS(false)
  const [localKey, setLocalKey] = useS(0)
  const [remoteRevision, setRemoteRevision] = useS<number | null>(null)
  const [pool, setPool] = useS<PoolEntry[]>([])
  const [baseQuery, setBaseQuery] = useS('')

  const dirty = useM(
    () => env !== null && draft !== null && JSON.stringify(env.config) !== JSON.stringify(draft),
    [env, draft],
  )
  const envRef = useR<ConfigEnvelope | null>(null)
  envRef.current = env
  const dirtyRef = useR(false)
  dirtyRef.current = dirty
  const savingRef = useR(false)
  savingRef.current = saving
  const conflictRef = useR(false)
  conflictRef.current = conflict
  const overwriteRef = useR(false)
  const forceNextRef = useR(false)

  // v1.9：轮询不再覆盖未保存草稿；仅无草稿时同步服务端配置，有草稿且服务端 revision 变化时提示冲突。
  useE(() => {
    const ctrl = new AbortController()
    const overwrite = overwriteRef.current
    const force = forceNextRef.current
    overwriteRef.current = false
    forceNextRef.current = false
    apiGet<ConfigEnvelope>(API.config, { signal: ctrl.signal, force })
      .then((res) => {
        const prev = envRef.current
        if (overwrite || !dirtyRef.current || prev === null) {
          setEnv(res)
          setDraft(JSON.parse(JSON.stringify(res.config)) as Obj)
          setError(null)
          setConflict(false)
          setRemoteRevision(null)
          return
        }
        // 有未保存修改：保留草稿，仅记录外部 revision 变化
        setError(null)
        setRemoteRevision((cur) => (prev.revision !== res.revision ? res.revision : cur))
      })
      .catch((err) => {
        if (!isAborted(err)) setError(errorText(err).code)
      })
    return () => ctrl.abort()
  }, [props.refreshKey, localKey])

  useE(() => {
    const ctrl = new AbortController()
    apiGet<PoolEntry[]>(`${API.pool}?limit=500`, { signal: ctrl.signal })
      .then((list) => setPool(list))
      .catch(() => undefined)
    return () => ctrl.abort()
  }, [])

  const reload = (): void => {
    overwriteRef.current = true
    forceNextRef.current = true
    setLocalKey((k) => k + 1)
  }

  const update = (path: string, value: unknown): void => {
    setDraft((prev) => (prev === null ? prev : setPath(prev, path, value)))
  }

  const save = (): void => {
    if (!env || !draft || saving) return
    setSaving(true)
    apiWrite<ConfigUpdateResult>('PUT', API.config, draft, { ifMatch: env.revision })
      .then((res) => {
        const nextEnv: ConfigEnvelope = { revision: res.revision, config: res.config }
        setEnv(nextEnv)
        setDraft(JSON.parse(JSON.stringify(res.config)) as Obj)
        setConflict(false)
        setRemoteRevision(null)
        props.notify('success', t('gateway.config.saved', { revision: res.revision }))
        for (const w of res.warnings ?? []) {
          props.notify(
            'info',
            w === 'WORKSPACE_STORE_DIR_RESTART_REQUIRED'
              ? t('gateway.config.warning.restartRequired')
              : w,
          )
        }
      })
      .catch((err) => {
        const { code, errors } = errorText(err)
        if (code === 'GW-E-605') setConflict(true)
        else {
          const detail = errors && errors.length > 0 ? `${errors.slice(0, 3).join('; ')}` : code
          props.notify('error', t('gateway.config.invalid', { errors: detail }))
        }
      })
      .finally(() => setSaving(false))
  }
  const saveRef = useR<() => void>(() => undefined)
  saveRef.current = save

  useE(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault()
        if (dirtyRef.current && !savingRef.current && !conflictRef.current) saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (error && !env) return h(ErrorBox, { code: error, onRetry: () => setLocalKey((k) => k + 1) })
  if (!env || !draft) return h(Skeleton, { cards: 3 })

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
  ): ReactElement =>
    h(
      'label',
      { className: 'tg-field', key: path },
      h('span', { className: 'tg-field-label' }, `${label}（${min}–${max}）`),
      h('input', {
        className: 'tg-input',
        type: 'number',
        min,
        max,
        step,
        value: asText(getPath(draft, path)),
        onChange: (ev: { target: { value: string } }) => {
          const n = Number(ev.target.value)
          update(path, Number.isFinite(n) ? n : getPath(draft, path))
        },
      }),
    )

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
  const poolNames = pool.map((p) => p.name).sort((a, b) => a.localeCompare(b))
  const filteredNames = poolNames.filter(
    (n) => baseQuery.trim() === '' || n.toLowerCase().includes(baseQuery.trim().toLowerCase()),
  )
  const toggleBase = (name: string): void => {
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
    null,
    conflict
      ? h(
          'div',
          { className: 'tg-banner', role: 'alert' },
          h('span', null, t('gateway.config.conflict')),
          h(
            Button,
            { key: 'reload', variant: 'default', onClick: reload },
            t('gateway.config.reload'),
          ),
        )
      : remoteRevision !== null
        ? h(
            'div',
            { className: 'tg-banner tg-banner--info', role: 'status' },
            h('span', null, t('gateway.config.remoteChanged', { revision: remoteRevision })),
            h(
              Button,
              { key: 'reload', variant: 'default', onClick: reload },
              t('gateway.config.reload'),
            ),
          )
        : null,
    h(
      Card,
      {
        title: t('gateway.config.title'),
        actions: h(
          Badge,
          { kind: 'info' },
          t('gateway.config.revision', { revision: env.revision }),
        ),
      },
      h(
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
          selectField('unmanagedPolicy', 'unmanagedPolicy', ['pass-through', 'deny']),
          numField('maxPoolTools', 'maxPoolTools', L.maxPoolTools.min, L.maxPoolTools.max),
        ),
        h(
          Card,
          { title: t('gateway.config.group.base') },
          numField('maxBaseTools', 'maxBaseTools', L.maxBaseTools.min, L.maxBaseTools.max),
          boolField('allowEmptyBase', 'allowEmptyBase'),
          h(
            'div',
            { className: 'tg-field', style: { gridColumn: '1 / -1' } },
            h('span', { className: 'tg-field-label' }, `baseTools（${baseTools.length}）`),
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
              onChange: (ev: { target: { value: string } }) => setBaseQuery(ev.target.value),
            }),
            h(
              'div',
              {
                className: 'tg-chips',
                style: { maxHeight: '120px', overflow: 'auto', marginTop: '4px' },
              },
              filteredNames.slice(0, 80).map((name) =>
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
          selectField('workspace.autoPull.mode', 'workspace.autoPull.mode', [
            'off',
            'suggest',
            'auto',
          ]),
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
          ),
        ),
      ),
      h(
        'div',
        { className: 'tg-savebar' },
        h(
          Button,
          { variant: 'primary', disabled: !dirty || saving || conflict, onClick: save },
          t('gateway.config.save'),
        ),
        h(
          'span',
          { className: 'tg-savebar-hint' },
          dirty ? t('gateway.ws.save.paused') : t('gateway.overview.ws.normal'),
        ),
        h(
          Button,
          {
            variant: 'default',
            disabled: !dirty || saving,
            onClick: () => setDraft(JSON.parse(JSON.stringify(env.config)) as Obj),
          },
          t('gateway.action.reset'),
        ),
      ),
    ),
  )
}
