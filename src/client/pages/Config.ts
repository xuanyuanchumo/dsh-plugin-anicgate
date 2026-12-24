/** 配置页：分组展示 + 结构化编辑（数值范围 / 枚举 / 布尔 / 常驻集多选），If-Match 并发保存。 */
import { h, memo, useE, useM, useR, useS, type ReactElement } from '../react.js'
import { t } from '../i18n/dict.js'
import { API, apiGet, apiWrite, errorText, isAborted } from '../api.js'
import { Badge, Button, Card, ErrorBox, Skeleton, type ToastMessage } from '../ui.js'
import type { ConfigEnvelope, ConfigUpdateResult, PoolEntry } from '../types.js'
import { ConfigForm } from './config/form.js'
import { normalizeNumberDraft, setPath, type Obj } from './config/model.js'

function ConfigPageImpl(props: {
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
  const conflictRef = useR(false)
  conflictRef.current = conflict
  const overwriteRef = useR(false)
  const forceNextRef = useR(false)
  const envSigRef = useR('')
  const poolSigRef = useR('')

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
          const sig = JSON.stringify(res)
          if (!overwrite && prev !== null && sig === envSigRef.current) {
            setError(null)
            return
          }
          envSigRef.current = sig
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
      .then((list) => {
        const sig = JSON.stringify(list)
        if (sig === poolSigRef.current) return
        poolSigRef.current = sig
        setPool(list)
      })
      .catch(() => undefined)
    return () => ctrl.abort()
  }, [props.refreshKey])

  const reload = (): void => {
    overwriteRef.current = true
    forceNextRef.current = true
    setLocalKey((k) => k + 1)
  }

  const update = (path: string, value: unknown): void => {
    setDraft((prev) => (prev === null ? prev : setPath(prev, path, value)))
  }

  const save = (): void => {
    if (!env || !draft || savingRef.current) return
    const checked = normalizeNumberDraft(draft)
    if (!checked.ok) {
      props.notify('error', t('gateway.config.invalid', { errors: checked.error }))
      return
    }
    savingRef.current = true
    setSaving(true)
    setDraft(checked.value)
    apiWrite<ConfigUpdateResult>('PUT', API.config, checked.value, { ifMatch: env.revision })
      .then((res) => {
        const nextEnv: ConfigEnvelope = {
          revision: res.revision,
          config: res.config,
          ...(res.persistence
            ? { persistence: { supported: res.persistence.supported === true } }
            : {}),
        }
        setEnv(nextEnv)
        envSigRef.current = JSON.stringify(nextEnv)
        setDraft(JSON.parse(JSON.stringify(res.config)) as Obj)
        setConflict(false)
        setRemoteRevision(null)
        setError(null)
        const persisted = res.persistence?.persisted === true
        props.notify(
          persisted ? 'success' : 'info',
          persisted
            ? t('gateway.config.saved', { revision: res.revision })
            : t(
                res.persistence?.reason === 'failed'
                  ? 'gateway.config.persistFailedToast'
                  : 'gateway.config.runtimeOnlyToast',
              ),
        )
        for (const w of res.warnings ?? []) {
          props.notify(
            'info',
            w === 'WORKSPACE_STORE_DIR_RESTART_REQUIRED'
              ? t('gateway.config.warning.restartRequired')
              : w,
          )
        }
        if (persisted) {
          // 官方配置编辑器会触发 Loader 热重载；旧实例响应后重新拉取新实例的 revision/配置
          overwriteRef.current = true
          forceNextRef.current = true
          setLocalKey((k) => k + 1)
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
      .finally(() => {
        savingRef.current = false
        setSaving(false)
      })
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

  return h(
    'div',
    null,
    error
      ? h(
          'div',
          { className: 'tg-banner', role: 'alert' },
          h('span', null, t('gateway.config.loadError', { code: error })),
          h(
            Button,
            { key: 'retry', variant: 'default', onClick: () => setLocalKey((k) => k + 1) },
            t('gateway.config.retry'),
          ),
        )
      : null,
    env.persistence?.supported === false
      ? h(
          'div',
          { className: 'tg-banner tg-banner--info', role: 'status' },
          h('span', null, t('gateway.config.runtimeOnly')),
        )
      : null,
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
      h(ConfigForm, {
        draft,
        update,
        pool,
        baseQuery,
        onBaseQuery: setBaseQuery,
        notify: props.notify,
      }),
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

export const ConfigPage = memo(ConfigPageImpl)
