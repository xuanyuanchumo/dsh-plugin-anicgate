/**
 * v1.32：HTTP 桥 exact 路由表构建与查找域（v1.33 进一步拆出 route-types/route-parsers/route-workspaces）。
 * 仅保留 13 组 exact 路由定义、EXACT_GROUPS/EXACT_BY_PATH 查找表，并兼容再导出原 route-table 公开 API。
 */
import { httpStatusOfCode, parseIfMatch, revisionEtag } from './http.js'
import {
  API_BASE,
  BridgeError,
  type BridgePersistenceResult,
  type ExactGroup,
} from './route-types.js'
import {
  POOL_STATES,
  asObject,
  makeManualHandler,
  parseAuditFilters,
  parseLimit,
  parseToolName,
  resolveSession,
  sessionQuery,
} from './route-parsers.js'

export * from './route-types.js'
export {
  allowHeader,
  classifyWorkspaces,
  handleWorkspaces,
  type WorkspaceClass,
} from './route-workspaces.js'
export { classifySession, handleSession, type SessionClass } from './route-sessions.js'

export function buildExactGroups(): ExactGroup[] {
  const p = (tail: string): string => `${API_BASE}${tail}`
  return [
    {
      path: p('/status'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            const agentId = resolveSession(service, sessionQuery(url))
            return { data: service.status(agentId) }
          },
        },
      },
    },
    {
      path: p('/diagnostics'),
      methods: {
        GET: {
          write: false,
          handle: ({ service }) => {
            if (typeof service.diagnostics !== 'function') throw new BridgeError('GW-E-604', 503)
            return { data: service.diagnostics() }
          },
        },
      },
    },
    {
      path: p('/sessions'),
      methods: {
        GET: {
          write: false,
          handle: ({ service }) => ({ data: { sessions: service.status().sessions } }),
        },
      },
    },
    {
      path: p('/pool/plugins'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.poolPlugins !== 'function') throw new BridgeError('GW-E-604', 503)
            const agentId = resolveSession(service, sessionQuery(url))
            return { data: service.poolPlugins(agentId) }
          },
        },
      },
    },
    {
      path: p('/pool'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.poolEntries !== 'function') throw new BridgeError('GW-E-604', 503)
            const agentId = resolveSession(service, sessionQuery(url))
            let entries = service.poolEntries(agentId)
            const state = (url.searchParams.get('state') ?? '').trim()
            if (state !== '' && POOL_STATES.has(state))
              entries = entries.filter((e) => e.state === state)
            const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 100)
            if (q !== '') {
              entries = entries.filter((e) => {
                if (e.name.toLowerCase().includes(q)) return true
                if (e.pluginId && e.pluginId.toLowerCase().includes(q)) return true
                return e.tags.some((tag) => tag.toLowerCase().includes(q))
              })
            }
            return { data: entries.slice(0, parseLimit(url, 200, 500)) }
          },
        },
      },
    },
    {
      path: p('/explain'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            const session = sessionQuery(url)
            if (session === null) throw new BridgeError('GW-E-601', 400)
            const agentId = resolveSession(service, session) as string
            const tool = parseToolName(url.searchParams.get('tool') ?? '')
            const data = service.explain(agentId, tool)
            if (!data) throw new BridgeError('GW-E-504', 404)
            return { data }
          },
        },
      },
    },
    { path: p('/unlock'), methods: { POST: makeManualHandler('unlock') } },
    { path: p('/deny'), methods: { POST: makeManualHandler('deny') } },
    { path: p('/undeny'), methods: { POST: makeManualHandler('undeny') } },
    {
      path: p('/audit'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            const limit = parseLimit(url, 100, 500)
            const kindRaw = (url.searchParams.get('kind') ?? '').trim().slice(0, 64)
            if (typeof service.auditQuery === 'function') {
              const filter = parseAuditFilters(url)
              filter.limit = limit
              filter.order = 'desc'
              const result = service.auditQuery(filter)
              return { data: result.items }
            }
            if (typeof service.auditEvents !== 'function') throw new BridgeError('GW-E-604', 503)
            return { data: service.auditEvents(limit, kindRaw === '' ? undefined : kindRaw) }
          },
        },
      },
    },
    {
      path: p('/audit/query'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.auditQuery !== 'function') throw new BridgeError('GW-E-604', 503)
            const filter = parseAuditFilters(url)
            if (filter.limit === undefined) filter.limit = 50
            if (filter.offset === undefined) filter.offset = 0
            if (filter.order === undefined) filter.order = 'desc'
            return { data: service.auditQuery(filter) }
          },
        },
      },
    },
    {
      path: p('/audit/export'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, url }) => {
            if (typeof service.auditExport !== 'function') throw new BridgeError('GW-E-604', 503)
            const formatRaw = (url.searchParams.get('format') ?? 'json').trim().toLowerCase()
            if (formatRaw !== 'csv' && formatRaw !== 'json') throw new BridgeError('GW-E-601', 400)
            const filter = parseAuditFilters(url)
            delete filter.limit
            delete filter.offset
            if (filter.order === undefined) filter.order = 'desc'
            return { data: service.auditExport(formatRaw, filter), etag: '' }
          },
        },
      },
    },
    {
      path: p('/config'),
      methods: {
        GET: {
          write: false,
          handle: ({ service, persistence }) => {
            if (typeof service.getConfig !== 'function') throw new BridgeError('GW-E-604', 503)
            const env = service.getConfig()
            return {
              data: {
                ...env,
                persistence: { supported: persistence?.info().supported === true },
              },
              etag: revisionEtag(env.revision),
            }
          },
        },
        PUT: {
          write: true,
          handle: async ({ service, body, req, persistence }) => {
            if (typeof service.updateConfig !== 'function') throw new BridgeError('GW-E-604', 503)
            const ifMatch = parseIfMatch(req)
            if (ifMatch === null) throw new BridgeError('GW-E-601', 400)
            const patch = asObject(body)
            const res = await service.updateConfig(patch, { ifMatch })
            if (!res.ok)
              throw new BridgeError(
                res.code ?? 'GW-E-601',
                httpStatusOfCode(res.code, 400),
                undefined,
                res.errors,
              )
            let warnings = res.warnings ? [...res.warnings] : []
            let persisted = false
            let reason: BridgePersistenceResult['reason']
            if (persistence) {
              try {
                const saved = await persistence.persist(res.config as Record<string, unknown>)
                persisted = saved.persisted === true
                if (!persisted) reason = saved.reason ?? 'failed'
              } catch {
                reason = 'failed'
              }
              // 官方热重载已完成时新实例会读取新的 storeDir，不再需要提示重启
              if (persisted) {
                warnings = warnings.filter((w) => w !== 'WORKSPACE_STORE_DIR_RESTART_REQUIRED')
              }
            } else {
              reason = 'unavailable'
            }
            return {
              data: {
                revision: res.revision,
                config: res.config,
                ...(warnings.length > 0 ? { warnings } : {}),
                persistence: {
                  supported: persistence?.info().supported === true,
                  persisted,
                  ...(reason ? { reason } : {}),
                },
              },
            }
          },
        },
      },
    },
  ]
}

export const EXACT_GROUPS: readonly ExactGroup[] = buildExactGroups()
export const EXACT_BY_PATH = new Map<string, ExactGroup>(EXACT_GROUPS.map((g) => [g.path, g]))
