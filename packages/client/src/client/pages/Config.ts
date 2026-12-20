/** 配置页：分组展示 + 结构化编辑（数值范围 / 枚举 / 布尔 / 常驻集多选），If-Match 并发保存。 */
import { h, useE, useM, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, apiWrite, errorText, isAborted } from '../api.js'
import { Badge, Button, Card, ErrorBox, Skeleton, type ToastMessage } from '../ui.js'
import type { ConfigEnvelope, ConfigUpdateResult, PoolEntry } from '../types.js'

type Obj = Record<string, unknown>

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
  const [pool, setPool] = useS<PoolEntry[]>([])
  const [baseQuery, setBaseQuery] = useS('')

  const dirty = useM(
    () => env !== null && draft !== null && JSON.stringify(env.config) !== JSON.stringify(draft),
    [env, draft],
  )
  const dirtyRef = { current: dirty }

  useE(() => {
    const ctrl = new AbortController()
    apiGet<ConfigEnvelope>(API.config, { signal: ctrl.signal, force: conflict })
      .then((res) => {
        setEnv(res)
        setDraft(JSON.parse(JSON.stringify(res.config)) as Obj)
        setError(null)
        if (conflict) setConflict(false)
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
    setConflict(true)
    setLocalKey((k) => k + 1)
  }

  // 外部刷新到达：无草稿时同步草稿；有未保存修改时忽略（不覆盖用户输入）
  useE(() => {
    if (env === null || dirtyRef.current) return
    setDraft(JSON.parse(JSON.stringify(env.config)) as Obj)
  }, [env])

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
        props.notify('success', t('gateway.config.saved', { revision: res.revision }))
      })
      .catch((err) => {
        const { code } = errorText(err)
        if (code === 'GW-E-605') setConflict(true)
        else
          props.notify(
            'error',
            code === 'GW-E-601'
              ? t('gateway.config.invalid', { errors: code })
              : `${t('gateway.config.invalid', { errors: code })}`,
          )
      })
      .finally(() => setSaving(false))
  }

  const dirtyGuardRef = { current: dirty }

  useE(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault()
        if (dirtyGuardRef.current && !saving && !conflict) save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [draft, env, saving, conflict])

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
          selectField('failMode', 'failMode', ['open', 'closed']),
          selectField('unmanagedPolicy', 'unmanagedPolicy', ['pass-through', 'deny']),
          numField('maxPoolTools', 'maxPoolTools', 10, 2000),
        ),
        h(
          Card,
          { title: t('gateway.config.group.base') },
          numField('maxBaseTools', 'maxBaseTools', 0, 64),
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
          numField('maxActiveTools', 'maxActiveTools', 1, 500),
          numField('maxActiveTokens', 'maxActiveTokens', 500, 200000),
          numField('maxUnlockPerStep', 'maxUnlockPerStep', 0, 20),
          numField('tokenWarnRatio', 'tokenWarnRatio', 0, 1, 0.05),
        ),
        h(
          Card,
          { title: t('gateway.config.group.filter') },
          boolField('filterEnabled', 'filterEnabled'),
          selectField('filterMode', 'filterMode', ['rules', 'rules+keywords']),
          boolField('autoUnlock', 'autoUnlock'),
          numField('autoUnlockThreshold', 'autoUnlockThreshold', 0, 1, 0.05),
          numField('unlockCooldownSteps', 'unlockCooldownSteps', 0, 20),
          readonly('synonyms'),
          readonly('toolKeywords'),
        ),
        h(
          Card,
          { title: t('gateway.config.group.host') },
          boolField('guardEnabled', 'guardEnabled'),
          selectField('fallbackGuard', 'fallbackGuard', ['pre-execute', 'none']),
          selectField('ptcPolicy', 'ptcPolicy', ['relax', 'ignore']),
          numField('debounceMs', 'debounceMs', 0, 5000),
          numField('maxSessions', 'maxSessions', 1, 512),
          boolField('statusToolEnabled', 'statusToolEnabled'),
        ),
        h(
          Card,
          { title: t('gateway.config.group.audit') },
          numField('audit.retentionDays', 'audit.retentionDays', 1, 90),
          numField('audit.maxEntries', 'audit.maxEntries', 100, 100000),
          boolField('audit.logToHost', 'audit.logToHost'),
          numField('metrics.stepBufferSize', 'metrics.stepBufferSize', 10, 10000),
          numField('metrics.churnWarnPer20Steps', 'metrics.churnWarnPer20Steps', 1, 20),
        ),
        h(
          Card,
          { title: t('gateway.config.group.workspace') },
          boolField('workspace.enabled', 'workspace.enabled'),
          selectField('workspace.matchMode', 'workspace.matchMode', ['exact', 'nearest-ancestor']),
          textField('workspace.storeDir', 'workspace.storeDir'),
          numField('workspace.maxWorkspaces', 'workspace.maxWorkspaces', 1, 256),
          numField('workspace.maxPinnedTools', 'workspace.maxPinnedTools', 1, 128),
          numField('workspace.maxDeniedTools', 'workspace.maxDeniedTools', 1, 1024),
          selectField('workspace.applyMode', 'workspace.applyMode', ['next-session', 'immediate']),
          selectField('workspace.autoPull.mode', 'workspace.autoPull.mode', [
            'off',
            'suggest',
            'auto',
          ]),
          numField('workspace.autoPull.minCalls', 'workspace.autoPull.minCalls', 1, 100),
          numField('workspace.autoPull.minSessions', 'workspace.autoPull.minSessions', 1, 20),
          numField('workspace.autoPull.windowDays', 'workspace.autoPull.windowDays', 1, 90),
          numField('workspace.autoPull.cooldownDays', 'workspace.autoPull.cooldownDays', 1, 90),
          numField('workspace.autoPull.maxPerWeek', 'workspace.autoPull.maxPerWeek', 1, 20),
          numField('workspace.autoPull.idleDemoteDays', 'workspace.autoPull.idleDemoteDays', 0, 90),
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
