import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { WorkspaceProfile } from '../contracts.js'
import { sha256Hex } from '../cache/sha256.js'
import {
  PROFILE_MAX_DENIED,
  PROFILE_MAX_PINNED,
  PROFILE_MAX_STRIKES,
  PROFILE_MAX_SUGGESTIONS,
  PROFILE_MAX_SUPPRESSED,
  SCOPE_MAX_PLUGINS,
  SCOPE_MAX_TAGS,
  SCOPE_MAX_TOOLS,
} from '../shared/limits.js'
import { canonicalize } from '../util/canonical.js'
import { TOOL_NAME_RE } from '../shared/tool-name.js'

export const STORE_FILE = 'workspaces.json'
export const BACKUP_FILE = 'workspaces.json.bak'
export const LOCK_FILE = 'workspaces.lock'
export const USAGE_FILE = 'workspace-usage.json'
/** v1.25：存储文件安全护栏（覆盖 300+ 工具工作空间档案；仍拒绝符号链接/超大文件）。 */
export const MAX_STORE_BYTES = 4 * 1024 * 1024
/** 工作空间档案安全护栏（与 config.workspace.maxWorkspaces 最大 256 对齐）。 */
export const MAX_PROFILES = 256
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/
const TAG_RE = /^[a-z][a-z0-9-]{0,31}$/
const LOCK_STALE_MS = 30_000
const LOCK_WAIT_MS = 1500

export type DegradedState = 'none' | 'backup' | 'reset'

export interface LoadResult {
  profiles: WorkspaceProfile[]
  degraded: DegradedState
  /** 存储目录或主文件存在（用于区分全新安装与存储丢失）。 */
  existed: boolean
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string')
}

/** 粗校验 + 安全边界校验持久化 profile（损坏/超限/非法名称回退；严格 patch 校验在 PUT 时完成）。 */
export function isValidProfile(v: unknown): v is WorkspaceProfile {
  if (!isRecord(v)) return false
  if (v.schemaVersion !== 1) return false
  if (typeof v.key !== 'string' || !(v.key.startsWith('L:') || v.key.startsWith('H:'))) return false
  if (v.key.length > 4096) return false
  if (!isStringArray(v.roots) || v.roots.length === 0 || v.roots.length > 16) return false
  if (v.roots.some((r) => r.length === 0 || r.length > 4096)) return false
  if (v.mode !== 'inherit' && v.mode !== 'custom') return false
  if (v.displayName !== undefined) {
    if (
      typeof v.displayName !== 'string' ||
      v.displayName.length > 128 ||
      // eslint-disable-next-line no-control-regex
      /[\u0000-\u001f\u007f]/.test(v.displayName)
    )
      return false
  }
  if (!isRecord(v.scope) || typeof v.scope.restrict !== 'boolean') return false
  if (
    !isStringArray(v.scope.allowPlugins) ||
    !isStringArray(v.scope.allowTools) ||
    !isStringArray(v.scope.allowTags)
  )
    return false
  if (
    v.scope.allowPlugins.length > SCOPE_MAX_PLUGINS ||
    v.scope.allowTools.length > SCOPE_MAX_TOOLS ||
    v.scope.allowTags.length > SCOPE_MAX_TAGS
  )
    return false
  if (
    !v.scope.allowPlugins.every((p) => PLUGIN_ID_RE.test(p)) ||
    !v.scope.allowTools.every((t) => TOOL_NAME_RE.test(t)) ||
    !v.scope.allowTags.every((t) => TAG_RE.test(t))
  )
    return false
  if (v.scope.restrict) {
    if (v.scope.allowPlugins.length + v.scope.allowTools.length + v.scope.allowTags.length === 0)
      return false
  }
  if (!Array.isArray(v.pinned) || v.pinned.length > PROFILE_MAX_PINNED) return false
  if (
    !v.pinned.every(
      (p) =>
        isRecord(p) &&
        typeof p.tool === 'string' &&
        TOOL_NAME_RE.test(p.tool) &&
        typeof p.since === 'number' &&
        Number.isFinite(p.since) &&
        (p.source === undefined ||
          p.source === 'manual' ||
          p.source === 'auto' ||
          p.source === 'adopted'),
    )
  )
    return false
  if (!Array.isArray(v.denied) || v.denied.length > PROFILE_MAX_DENIED) return false
  if (
    !v.denied.every(
      (p) =>
        isRecord(p) &&
        typeof p.tool === 'string' &&
        TOOL_NAME_RE.test(p.tool) &&
        (p.source === undefined || p.source === 'manual') &&
        (p.since === undefined || (typeof p.since === 'number' && Number.isFinite(p.since))),
    )
  )
    return false
  if (!Array.isArray(v.suppressed) || v.suppressed.length > PROFILE_MAX_SUPPRESSED) return false
  if (
    !v.suppressed.every(
      (p) =>
        isRecord(p) &&
        typeof p.tool === 'string' &&
        TOOL_NAME_RE.test(p.tool) &&
        typeof p.until === 'number' &&
        Number.isFinite(p.until) &&
        (p.strikes === undefined ||
          (typeof p.strikes === 'number' &&
            Number.isInteger(p.strikes) &&
            p.strikes >= 0 &&
            p.strikes <= PROFILE_MAX_STRIKES)),
    )
  )
    return false
  if (!Array.isArray(v.suggestions) || v.suggestions.length > PROFILE_MAX_SUGGESTIONS) return false
  if (
    !v.suggestions.every(
      (p) =>
        isRecord(p) &&
        typeof p.tool === 'string' &&
        TOOL_NAME_RE.test(p.tool) &&
        (p.calls === undefined ||
          (typeof p.calls === 'number' && Number.isFinite(p.calls) && p.calls >= 0)) &&
        (p.sessions === undefined ||
          (typeof p.sessions === 'number' && Number.isFinite(p.sessions) && p.sessions >= 0)) &&
        (p.at === undefined || (typeof p.at === 'number' && Number.isFinite(p.at))),
    )
  )
    return false
  if (
    !isRecord(v.autoPull) ||
    (v.autoPull.mode !== 'off' && v.autoPull.mode !== 'suggest' && v.autoPull.mode !== 'auto')
  )
    return false
  if (typeof v.revision !== 'number' || !Number.isInteger(v.revision) || v.revision < 1)
    return false
  if (typeof v.updatedAt !== 'number' || !Number.isFinite(v.updatedAt)) return false
  return true
}

export function profileChecksum(payload: {
  schemaVersion: 1
  updatedAt: number
  profiles: readonly WorkspaceProfile[]
}): string {
  return sha256Hex(
    canonicalize({
      schemaVersion: payload.schemaVersion,
      updatedAt: payload.updatedAt,
      profiles: payload.profiles,
    }),
  )
}

interface ParsedFile {
  ok: boolean
  profiles?: WorkspaceProfile[]
}

function parseStoreFile(text: string): ParsedFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false }
  }
  if (!isRecord(raw)) return { ok: false }
  if (raw.schemaVersion !== 1) return { ok: false }
  if (typeof raw.updatedAt !== 'number' || !Array.isArray(raw.profiles)) return { ok: false }
  if (raw.profiles.length > MAX_PROFILES) return { ok: false }
  if (typeof raw.checksum !== 'string') return { ok: false }
  if (!raw.profiles.every(isValidProfile)) return { ok: false }
  const expected = profileChecksum({
    schemaVersion: 1,
    updatedAt: raw.updatedAt,
    profiles: raw.profiles as WorkspaceProfile[],
  })
  if (expected !== raw.checksum) return { ok: false }
  return { ok: true, profiles: raw.profiles as WorkspaceProfile[] }
}

export function defaultBaseDir(env: NodeJS.ProcessEnv = process.env): string {
  const dshHome =
    env.DSH_HOME && env.DSH_HOME.trim() ? env.DSH_HOME.trim() : join(homedir(), '.dsh')
  return join(dshHome, 'tool-gateway')
}

/** storeDir 解析：配置目录（相对路径视为相对 ~/.dsh）或 `<DSH_HOME>/tool-gateway`。 */
export function resolveStoreDir(configured: string, env: NodeJS.ProcessEnv = process.env): string {
  if (!configured || !configured.trim()) return defaultBaseDir(env)
  const trimmed = configured.trim()
  if (isAbsolute(trimmed)) return trimmed
  const dshHome =
    env.DSH_HOME && env.DSH_HOME.trim() ? env.DSH_HOME.trim() : join(homedir(), '.dsh')
  return resolve(dshHome, trimmed)
}

async function readCandidate(path: string): Promise<{ text: string | null; bad: boolean }> {
  try {
    // v1.10：lstat 拒绝符号链接/非普通文件，防止本地链接把读取或原子替换引向目录外
    const st = await fs.lstat(path)
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_STORE_BYTES)
      return { text: null, bad: true }
    return { text: await fs.readFile(path, 'utf8'), bad: false }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { text: null, bad: false }
    return { text: null, bad: true }
  }
}

/** 加载工作空间存储：主文件 → .bak → 空（degraded 标记）；超 1 MiB / 非普通文件视为损坏候选。 */
export async function loadWorkspaceStore(dir: string): Promise<LoadResult> {
  const mainPath = join(dir, STORE_FILE)
  const bakPath = join(dir, BACKUP_FILE)
  const mainRes = await readCandidate(mainPath)
  const bakRes = await readCandidate(bakPath)
  const mainText = mainRes.text
  const bakText = bakRes.text
  const existed = mainText !== null || bakText !== null || mainRes.bad || bakRes.bad
  if (mainText !== null) {
    const parsed = parseStoreFile(mainText)
    if (parsed.ok && parsed.profiles)
      return { profiles: parsed.profiles, degraded: 'none', existed: true }
  }
  if (bakText !== null) {
    const parsed = parseStoreFile(bakText)
    if (parsed.ok && parsed.profiles)
      return { profiles: parsed.profiles, degraded: 'backup', existed: true }
  }
  if (!existed) return { profiles: [], degraded: 'none', existed: false }
  return { profiles: [], degraded: 'reset', existed: true }
}

// —— 进程内写队列（跨调用串行；多进程由 .lock 协调） ——
let writeChain: Promise<unknown> = Promise.resolve()
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task)
  writeChain = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms))
}

async function acquireLock(lockPath: string): Promise<boolean> {
  const deadline = Date.now() + LOCK_WAIT_MS
  for (;;) {
    // v1.12：所有重试分支都受 deadline 约束并退避，避免 lstat/unlink 失败时忙等或永久阻塞事件循环
    if (Date.now() >= deadline) return false
    let fh: Awaited<ReturnType<typeof fs.open>> | null = null
    try {
      fh = await fs.open(lockPath, 'wx', 0o600)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return false
      let removed = false
      try {
        const st = await fs.lstat(lockPath)
        if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
          try {
            // unlink 仅移除锁文件/符号链接本身，不递归目录、不跟随目标
            await fs.unlink(lockPath)
            removed = true
          } catch {
            // 锁路径不可移除（例如被替换为目录/权限不足）：退避等待直至超时
          }
        }
      } catch {
        // 锁刚被释放；短暂退避后重试 open
      }
      if (removed) continue
      if (Date.now() >= deadline) return false
      await sleep(25)
      continue
    }
    // v1.11：已创建锁文件后写元数据失败时必须关闭句柄并清理锁，避免永久遗留到 stale 超时
    try {
      await fh.writeFile(JSON.stringify({ pid: process.pid, ts: Date.now() }))
      await fh.close()
      return true
    } catch (err) {
      await fh.close().catch(() => {})
      await fs.rm(lockPath, { force: true }).catch(() => {})
      throw err
    }
  }
}

export type PersistResult = { ok: true } | { ok: false; reason: string }

/**
 * 原子写：tmp 写入 + fsync + 现主文件备份为 .bak + rename。
 * 失败不改动现有主文件；返回错误供上层映射 GW-E-611（不提交内存）。
 */
export function persistWorkspaceStore(
  dir: string,
  profiles: readonly WorkspaceProfile[],
  updatedAt: number,
): Promise<PersistResult> {
  return enqueue(async () => {
    const mainPath = join(dir, STORE_FILE)
    const bakPath = join(dir, BACKUP_FILE)
    const lockPath = join(dir, LOCK_FILE)
    const tmpPath = join(
      dir,
      `.workspaces.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`,
    )
    let locked = false
    try {
      // v1.9：先检查总大小上限（1 MiB），超限不落盘（由上层映射 GW-E-309 并审计）
      if (profiles.length > MAX_PROFILES) return { ok: false, reason: 'too-many-profiles' }
      const payload = {
        schemaVersion: 1 as const,
        updatedAt,
        profiles: profiles as WorkspaceProfile[],
        checksum: profileChecksum({ schemaVersion: 1, updatedAt, profiles }),
      }
      const text = JSON.stringify(payload, null, 2)
      if (Buffer.byteLength(text, 'utf8') > MAX_STORE_BYTES)
        return { ok: false, reason: 'store-too-large' }
      await fs.mkdir(dirname(mainPath), { recursive: true, mode: 0o700 })
      // POSIX 权限收紧（Windows 忽略 mode；失败不阻断）
      await fs.chmod(dirname(mainPath), 0o700).catch(() => {})
      locked = await acquireLock(lockPath)
      if (!locked) return { ok: false, reason: 'lock-timeout' }
      const fh = await fs.open(tmpPath, 'w', 0o600)
      try {
        await fh.writeFile(text, 'utf8')
        await fh.sync()
      } finally {
        await fh.close()
      }
      // 备份当前主文件（若主文件有效）；主文件损坏时保留已有 .bak，避免把最后可用备份覆盖为坏文件
      let mainValid = false
      try {
        const current = await readCandidate(mainPath)
        mainValid = current.text !== null && parseStoreFile(current.text).ok
      } catch {
        mainValid = false
      }
      if (mainValid) {
        try {
          await fs.copyFile(mainPath, bakPath)
          await fs.chmod(bakPath, 0o600).catch(() => {})
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
            // 备份失败仍可继续：主文件替换后由校验保证有效性
          }
        }
      }
      await fs.rename(tmpPath, mainPath)
      await fs.chmod(mainPath, 0o600).catch(() => {})
      return { ok: true }
    } catch (err) {
      await fs.rm(tmpPath, { force: true }).catch(() => {})
      return { ok: false, reason: (err as NodeJS.ErrnoException).code ?? 'write-failed' }
    } finally {
      if (locked) await fs.rm(lockPath, { force: true }).catch(() => {})
    }
  })
}
