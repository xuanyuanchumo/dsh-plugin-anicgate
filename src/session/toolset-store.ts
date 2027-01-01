/**
 * v1.39：会话级最小工具集覆盖存储（独立 session-toolsets.json，key 为不透明 sessionRef）。
 * 仅保存 delta（added/removed）与 revision/updatedAt，不保存原始 sessionId/cwd/标题/路径。
 * 原子写 + .bak + sha256 校验和 + 上限护栏 + LRU 淘汰；写失败内存不变。
 */
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import {
  SESSION_OVERRIDE_MAX_ADDED,
  SESSION_OVERRIDE_MAX_ENTRIES,
  SESSION_OVERRIDE_MAX_REMOVED,
  SESSION_OVERRIDE_MAX_TOTAL,
} from '../shared/limits.js'
import { isSessionRef } from '../shared/session-ref.js'
import { sha256Hex } from '../shared/sha256.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'

export const SESSION_TOOLSET_FILE = 'session-toolsets.json'
export const SESSION_TOOLSET_BACKUP = 'session-toolsets.json.bak'
const MAX_FILE_BYTES = 8 * 1024 * 1024
const MAX_TOOL_NAME_LEN = 128

export interface StoredSessionToolset {
  mode: 'inherit' | 'custom'
  added: string[]
  removed: string[]
  revision: number
  updatedAt: number
}

export interface SessionToolsetPatchInput {
  mode: 'inherit' | 'custom'
  added?: readonly string[]
  removed?: readonly string[]
}

export type SessionToolsetPutResult =
  | { ok: true; entry: StoredSessionToolset }
  | { ok: false; code: 'GW-E-613' | 'GW-E-614' | 'GW-E-615' }

export interface SessionToolsetStoreState {
  entries: number
  degraded: 'none' | 'backup' | 'reset'
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function cleanToolList(raw: unknown, max: number): string[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return null
  if (raw.length > max) return null
  const out = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string' || item.length === 0 || item.length > MAX_TOOL_NAME_LEN)
      return null
    if (!TOOL_NAME_RE.test(item)) return null
    out.add(item)
  }
  return [...out].sort()
}

/** 校验并规范化 PUT 负载（纯函数，供路由与存储共用）。 */
export function normalizeSessionToolsetPatch(raw: unknown): SessionToolsetPatchInput | null {
  if (!isRecord(raw)) return null
  if (raw.mode !== 'inherit' && raw.mode !== 'custom') return null
  const added = cleanToolList(raw.added, SESSION_OVERRIDE_MAX_ADDED)
  const removed = cleanToolList(raw.removed, SESSION_OVERRIDE_MAX_REMOVED)
  if (added === null || removed === null) return null
  if (added.length > 0 && removed.length > 0) {
    for (const n of added) if (removed.includes(n)) return null
  }
  if (added.length + removed.length > SESSION_OVERRIDE_MAX_TOTAL) return null
  if (raw.mode === 'inherit') {
    if (added.length > 0 || removed.length > 0) return { mode: 'inherit', added: [], removed: [] }
    return { mode: 'inherit', added: [], removed: [] }
  }
  return { mode: 'custom', added, removed }
}

function checksumOf(entries: StoredSessionToolset[], updatedAt: number): string {
  return sha256Hex(
    JSON.stringify({ version: 1, updatedAt, entries: entries.map((e) => ({ ...e })) }),
  )
}

function validateEntry(v: unknown): (StoredSessionToolset & { ref: string }) | null {
  if (!isRecord(v)) return null
  if (typeof v.ref !== 'string' || !isSessionRef(v.ref)) return null
  if (v.mode !== 'inherit' && v.mode !== 'custom') return null
  const added = cleanToolList(v.added, SESSION_OVERRIDE_MAX_ADDED)
  const removed = cleanToolList(v.removed, SESSION_OVERRIDE_MAX_REMOVED)
  if (added === null || removed === null) return null
  if (v.mode === 'inherit' && (added.length > 0 || removed.length > 0)) return null
  if (added.length + removed.length > SESSION_OVERRIDE_MAX_TOTAL) return null
  for (const n of added) if (removed.includes(n)) return null
  if (typeof v.revision !== 'number' || !Number.isInteger(v.revision) || v.revision < 1) return null
  if (typeof v.updatedAt !== 'number' || !Number.isFinite(v.updatedAt)) return null
  return { ref: v.ref, mode: v.mode, added, removed, revision: v.revision, updatedAt: v.updatedAt }
}

export function parseSessionToolsetsFile(
  text: string,
):
  | { ok: true; entries: Array<StoredSessionToolset & { ref: string }>; updatedAt: number }
  | { ok: false } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false }
  }
  if (!isRecord(raw) || raw.version !== 1) return { ok: false }
  if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt)) return { ok: false }
  if (!Array.isArray(raw.entries) || raw.entries.length > SESSION_OVERRIDE_MAX_ENTRIES)
    return { ok: false }
  if (typeof raw.checksum !== 'string') return { ok: false }
  const entries: Array<StoredSessionToolset & { ref: string }> = []
  const seen = new Set<string>()
  for (const item of raw.entries) {
    const e = validateEntry(item)
    if (!e || seen.has(e.ref)) return { ok: false }
    seen.add(e.ref)
    entries.push(e)
  }
  const expected = checksumOf(entries, raw.updatedAt)
  if (expected !== raw.checksum) return { ok: false }
  return { ok: true, entries, updatedAt: raw.updatedAt }
}

async function readCandidate(path: string): Promise<{ text: string | null; bad: boolean }> {
  try {
    const st = await fs.lstat(path)
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_FILE_BYTES)
      return { text: null, bad: true }
    return { text: await fs.readFile(path, 'utf8'), bad: false }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { text: null, bad: false }
    return { text: null, bad: true }
  }
}

export class SessionToolsetStore {
  private entries = new Map<string, StoredSessionToolset>()
  private dir: string | null = null
  private loaded = false
  private loadedState: SessionToolsetStoreState['degraded'] = 'none'
  private chain: Promise<unknown> = Promise.resolve()

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task)
    this.chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  state(): SessionToolsetStoreState {
    return { entries: this.entries.size, degraded: this.loadedState }
  }

  /** 加载持久化文件；未加载/失败时按空表处理（继承默认），会尝试 .bak 回退。 */
  async load(dir: string): Promise<void> {
    this.dir = dir
    const mainRes = await readCandidate(join(dir, SESSION_TOOLSET_FILE))
    const bakRes = await readCandidate(join(dir, SESSION_TOOLSET_BACKUP))
    const tryParse = (text: string | null) =>
      text !== null ? parseSessionToolsetsFile(text) : ({ ok: false } as const)
    const main = tryParse(mainRes.text)
    if (main.ok) {
      this.applyLoaded(main.entries, 'none')
      return
    }
    const bak = tryParse(bakRes.text)
    if (bak.ok) {
      this.applyLoaded(bak.entries, 'backup')
      return
    }
    const existed = mainRes.text !== null || bakRes.text !== null || mainRes.bad || bakRes.bad
    this.applyLoaded([], existed ? 'reset' : 'none')
  }

  private applyLoaded(
    entries: Array<StoredSessionToolset & { ref: string }>,
    degraded: SessionToolsetStoreState['degraded'],
  ): void {
    const map = new Map<string, StoredSessionToolset>()
    for (const e of entries) {
      map.set(e.ref, {
        mode: e.mode,
        added: [...e.added],
        removed: [...e.removed],
        revision: e.revision,
        updatedAt: e.updatedAt,
      })
    }
    this.entries = map
    this.loaded = true
    this.loadedState = degraded
  }

  /** 读取某会话覆盖视图；不存在或未加载返回继承默认 revision 0。 */
  view(ref: string): StoredSessionToolset {
    if (!isSessionRef(ref))
      return { mode: 'inherit', added: [], removed: [], revision: 0, updatedAt: 0 }
    const e = this.entries.get(ref)
    if (!e) return { mode: 'inherit', added: [], removed: [], revision: 0, updatedAt: 0 }
    return {
      mode: e.mode,
      added: [...e.added],
      removed: [...e.removed],
      revision: e.revision,
      updatedAt: e.updatedAt,
    }
  }

  private async persist(
    next: Map<string, StoredSessionToolset>,
    updatedAt: number,
  ): Promise<boolean> {
    const dir = this.dir
    if (!dir) return false
    const list = [...next.entries()]
      .map(([ref, e]) => ({ ref, ...e }))
      .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
    const payload = { version: 1, updatedAt, entries: list, checksum: checksumOf(list, updatedAt) }
    const text = JSON.stringify(payload)
    if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) return false
    const mainPath = join(dir, SESSION_TOOLSET_FILE)
    const bakPath = join(dir, SESSION_TOOLSET_BACKUP)
    const tmpPath = join(dir, `${SESSION_TOOLSET_FILE}.${process.pid}.${Date.now()}.tmp`)
    try {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 })
      try {
        const st = await fs.lstat(mainPath)
        if (st.isFile() && !st.isSymbolicLink()) await fs.copyFile(mainPath, bakPath)
      } catch {
        // 首次写入无旧文件
      }
      const fh = await fs.open(tmpPath, 'wx', 0o600)
      try {
        await fh.writeFile(text, 'utf8')
        await fh.sync().catch(() => undefined)
      } finally {
        await fh.close()
      }
      await fs.rename(tmpPath, mainPath)
      return true
    } catch {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined)
      return false
    }
  }

  /** 写入覆盖：If-Match revision 必须等于当前 revision（不存在视为 0）；成功递增 revision。 */
  put(
    ref: string,
    patch: SessionToolsetPatchInput,
    ifMatch: number,
    now: number,
  ): Promise<SessionToolsetPutResult> {
    return this.enqueue(async (): Promise<SessionToolsetPutResult> => {
      if (!isSessionRef(ref)) return { ok: false, code: 'GW-E-614' }
      if (!Number.isInteger(ifMatch) || ifMatch < 0) return { ok: false, code: 'GW-E-614' }
      const normalized = normalizeSessionToolsetPatch(patch)
      if (!normalized) return { ok: false, code: 'GW-E-614' }
      const existing = this.entries.get(ref)
      const currentRev = existing?.revision ?? 0
      if (ifMatch !== currentRev) return { ok: false, code: 'GW-E-613' }
      if (!existing && normalized.mode === 'inherit') return { ok: true, entry: this.view(ref) }
      const added = normalized.added ?? []
      const removed = normalized.removed ?? []
      if (added.length + removed.length > SESSION_OVERRIDE_MAX_TOTAL)
        return { ok: false, code: 'GW-E-614' }
      const next = new Map(this.entries)
      // LRU：新键且达到上限时淘汰最久未更新条目（按 updatedAt 再按 ref 稳定排序）
      if (!existing && next.size >= SESSION_OVERRIDE_MAX_ENTRIES) {
        let oldestRef: string | null = null
        let oldestAt = Number.POSITIVE_INFINITY
        for (const [k, e] of next) {
          if (
            e.updatedAt < oldestAt ||
            (e.updatedAt === oldestAt && (oldestRef === null || k < oldestRef))
          ) {
            oldestAt = e.updatedAt
            oldestRef = k
          }
        }
        if (oldestRef !== null) next.delete(oldestRef)
      }
      const entry: StoredSessionToolset = {
        mode: normalized.mode,
        added: [...added],
        removed: [...removed],
        revision: currentRev + 1,
        updatedAt: now,
      }
      next.set(ref, entry)
      if (!this.dir) {
        this.entries = next
        return { ok: true, entry: this.view(ref) }
      }
      const ok = await this.persist(next, now)
      if (!ok) {
        this.loadedState = 'reset'
        return { ok: false, code: 'GW-E-615' }
      }
      this.entries = next
      this.loaded = true
      return { ok: true, entry: this.view(ref) }
    })
  }
}
