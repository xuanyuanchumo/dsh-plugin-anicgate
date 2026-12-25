// scripts/lib/eval-ab-metrics.mjs — A/B 评估指标提取、聚合、格式化与输出
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export function median(values) {
  const nums = values
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b)
  if (nums.length === 0) return null
  const mid = Math.floor(nums.length / 2)
  return nums.length % 2 === 1
    ? nums[mid]
    : Math.round(((nums[mid - 1] + nums[mid]) / 2) * 100) / 100
}

export function minOf(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v))
  return nums.length ? Math.min(...nums) : null
}

export function maxOf(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v))
  return nums.length ? Math.max(...nums) : null
}

export function pctDelta(from, to) {
  if (typeof from !== 'number' || typeof to !== 'number' || from === 0) return null
  return Math.round(((to - from) / from) * 10000) / 100
}

export function extractMetrics(record) {
  const scenarios = record.result?.scenarios ?? {}
  const exposure = scenarios.exposure ?? { requests: [] }
  const exposureReq0 = exposure.requests?.[0] ?? null
  const exposureReq1 = exposure.requests?.[1] ?? null
  const exposureReq2 = exposure.requests?.[2] ?? null
  const exposureReq3 = exposure.requests?.[3] ?? null
  const sameToolSet = (a, b) =>
    Boolean(a && b) && a.toolsFingerprint === b.toolsFingerprint && a.toolCount === b.toolCount
  const adaptive = scenarios['adaptive-task'] ?? { requests: [] }
  const guard = scenarios['direct-call-guard'] ?? { requests: [] }
  const allToolResults = (scenario) =>
    (scenario.requests ?? []).flatMap((request) => request.toolResults ?? [])
  const adaptiveResults = allToolResults(adaptive)
  const guardResults = allToolResults(guard)
  const adaptiveTokenSums = (scenario, field) =>
    (scenario.requests ?? []).reduce((sum, request) => sum + (request[field] ?? 0), 0)
  const searchFoundEcho = adaptiveResults.some((result) => result.text.includes('anic_eval_echo'))
  const activationAccepted = adaptiveResults.some(
    (result) =>
      result.text.includes('"ACTIVATED"') ||
      result.text.includes('"ALREADY_ACTIVE"') ||
      result.text.includes('ACTIVATED') ||
      result.text.includes('ALREADY_ACTIVE'),
  )
  const guardBlockedResult =
    guardResults.find((result) => result.isError) ?? guardResults[0] ?? null
  return {
    arm: record.arm,
    set: record.set,
    run: record.run,
    startupMs: record.startupMs,
    suiteDurationMs: record.result?.durationMs ?? null,
    hostVersion: record.hostVersion,
    host: record.result?.host ?? null,
    memory: record.result?.memory ?? null,
    exposure: {
      requestCount: exposure.requestCount ?? 0,
      toolCount: exposureReq0?.toolCount ?? null,
      toolTokensHeuristic: exposureReq0?.toolTokensHeuristic ?? null,
      toolTokensTiktoken: exposureReq0?.toolTokensTiktoken ?? null,
      toolSchemaChars: exposureReq0?.toolSchemaChars ?? null,
      toolSchemaBytes: exposureReq0?.toolSchemaBytes ?? null,
      requestTokensHeuristic: exposureReq0?.requestTokensHeuristic ?? null,
      nonToolTokensHeuristic: exposureReq0?.nonToolTokensHeuristic ?? null,
      systemMessageChars: exposureReq0?.systemMessageChars ?? null,
      hasGatewayTools: exposureReq0?.hasGatewayTools ?? false,
      hasGatewayStatus: exposureReq0?.hasGatewayStatus ?? false,
      hasEcho: exposureReq0?.hasEcho ?? false,
      // A host may add or retire route-dependent tools (for example web search/fetch) during
      // startup; measure settled stability from turn 3 to turn 4 and record earlier pairs.
      firstTurnStable: sameToolSet(exposureReq0, exposureReq1),
      secondTurnStable: sameToolSet(exposureReq1, exposureReq2),
      stableAcrossTurns: sameToolSet(exposureReq2, exposureReq3),
      fingerprint:
        exposureReq3?.toolsFingerprint ??
        exposureReq2?.toolsFingerprint ??
        exposureReq0?.toolsFingerprint ??
        null,
      toolNames: exposureReq0?.toolNames ?? [],
      toolNamesSecondTurn: exposureReq1?.toolNames ?? [],
      settledToolCount: exposureReq3?.toolCount ?? exposureReq2?.toolCount ?? null,
      settledToolTokensHeuristic:
        exposureReq3?.toolTokensHeuristic ?? exposureReq2?.toolTokensHeuristic ?? null,
      settledToolTokensTiktoken:
        exposureReq3?.toolTokensTiktoken ?? exposureReq2?.toolTokensTiktoken ?? null,
      toolNamesSettled: exposureReq3?.toolNames ?? [],
    },
    adaptive: {
      requestCount: adaptive.requestCount ?? 0,
      echoExecuted: adaptive.echoExecuted ?? 0,
      echoExecutions: adaptive.echoExecutions ?? [],
      toolTokensSumHeuristic: adaptiveTokenSums(adaptive, 'toolTokensHeuristic'),
      toolTokensSumTiktoken:
        (adaptive.requests ?? []).length > 0 &&
        (adaptive.requests ?? []).every((r) => typeof r.toolTokensTiktoken === 'number')
          ? adaptiveTokenSums(adaptive, 'toolTokensTiktoken')
          : null,
      requestTokensSumHeuristic: adaptiveTokenSums(adaptive, 'requestTokensHeuristic'),
      searchFoundEcho,
      activationAccepted,
      durationMs: adaptive.durationMs ?? null,
      turnDurationsMs: adaptive.turnDurationsMs ?? [],
      errors: adaptive.errors ?? [],
      toolResults: adaptiveResults.map((result) => ({
        isError: result.isError,
        text: result.text.slice(0, 500),
      })),
    },
    guard: {
      requestCount: guard.requestCount ?? 0,
      echoExecuted: guard.echoExecuted ?? 0,
      echoExecutions: guard.echoExecutions ?? [],
      blocked: (guard.echoExecuted ?? 0) === 0,
      result: guardBlockedResult
        ? { isError: guardBlockedResult.isError, text: guardBlockedResult.text.slice(0, 600) }
        : null,
      errors: guard.errors ?? [],
      durationMs: guard.durationMs ?? null,
    },
  }
}

export function parseHostVersion(versionOut) {
  return (
    /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/u.exec(
      versionOut.replace(/^\[[^\n]*\n/gmu, ''),
    )?.[1] ?? ''
  )
}

export function aggregate(records) {
  const groups = new Map()
  for (const record of records) {
    const key = `${record.set}|${record.arm}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(extractMetrics(record))
  }
  const agg = {}
  for (const [key, metrics] of groups) {
    const [set, arm] = key.split('|')
    const pick = (fn) => ({
      median: median(metrics.map(fn)),
      min: minOf(metrics.map(fn)),
      max: maxOf(metrics.map(fn)),
    })
    agg[key] = {
      set,
      arm,
      runs: metrics.length,
      startupMs: pick((m) => m.startupMs),
      exposureToolCount: pick((m) => m.exposure.toolCount),
      exposureToolTokensHeuristic: pick((m) => m.exposure.toolTokensHeuristic),
      exposureToolTokensTiktoken: pick((m) => m.exposure.toolTokensTiktoken),
      settledToolCount: pick((m) => m.exposure.settledToolCount),
      settledToolTokensHeuristic: pick((m) => m.exposure.settledToolTokensHeuristic),
      settledToolTokensTiktoken: pick((m) => m.exposure.settledToolTokensTiktoken),
      exposureRequestTokensHeuristic: pick((m) => m.exposure.requestTokensHeuristic),
      exposureNonToolTokensHeuristic: pick((m) => m.exposure.nonToolTokensHeuristic),
      adaptiveRequestCount: pick((m) => m.adaptive.requestCount),
      adaptiveToolTokensSumHeuristic: pick((m) => m.adaptive.toolTokensSumHeuristic),
      adaptiveToolTokensSumTiktoken: pick((m) => m.adaptive.toolTokensSumTiktoken),
      adaptiveDurationMs: pick((m) => m.adaptive.durationMs),
      guardEchoExecuted: pick((m) => m.guard.echoExecuted),
      stable: metrics.every((m) => m.exposure.stableAcrossTurns),
      allWorkflowOk: metrics.every(
        (m) => m.adaptive.echoExecuted >= 1 && m.guard.errors.length === 0,
      ),
      toolNames: metrics[0]?.exposure.toolNames ?? [],
      metrics,
    }
  }
  return agg
}

export function fmtRange(p) {
  if (!p || p.median === null || p.median === undefined) return 'n/a'
  if (p.min === p.max) return String(p.median)
  return `${p.median} [${p.min}–${p.max}]`
}

export function printSummary(records, agg) {
  console.log('\n=== A/B evaluation metrics (median [min–max] across runs) ===')
  const rows = Object.values(agg).sort((a, b) => {
    const setOrder = { minimal: 0, realistic: 1 }
    return (setOrder[a.set] ?? 9) - (setOrder[b.set] ?? 9) || a.arm.localeCompare(b.arm)
  })
  for (const row of rows) {
    const first = row.metrics[0]
    console.log(
      [
        `[${row.set}/${row.arm}]`,
        `tools=${fmtRange(row.exposureToolCount)}`,
        `settledTools=${fmtRange(row.settledToolCount)}`,
        `toolTok(heuristic)=${fmtRange(row.exposureToolTokensHeuristic)}`,
        `toolTok(cl100k)=${fmtRange(row.exposureToolTokensTiktoken)}`,
        `settledToolTok(cl100k)=${fmtRange(row.settledToolTokensTiktoken)}`,
        `reqTok=${fmtRange(row.exposureRequestTokensHeuristic)}`,
        `stable=${row.stable}`,
        `workflowReqs=${fmtRange(row.adaptiveRequestCount)}`,
        `workflowTokSum=${fmtRange(row.adaptiveToolTokensSumHeuristic)}`,
        `workflowOk=${row.allWorkflowOk}`,
        `guardEcho=${fmtRange(row.guardEchoExecuted)}`,
        `startupMs=${fmtRange(row.startupMs)}`,
      ].join(' '),
    )
    if (first) {
      console.log(
        `  adaptive: searchFoundEcho=${first.adaptive.searchFoundEcho} activationAccepted=${first.adaptive.activationAccepted} errors=${JSON.stringify(first.adaptive.errors)}`,
      )
      console.log(
        `  guard: blocked=${first.guard.blocked} result=${JSON.stringify(first.guard.result).slice(0, 300)}`,
      )
    }
  }
  console.log(`total runs=${records.length}`)
}

export async function writeOutputs(outDir, summary) {
  await mkdir(outDir, { recursive: true })
  await writeFile(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8')
  const lines = []
  lines.push('# A/B evaluation summary')
  lines.push('')
  lines.push(`- generatedAt: ${summary.generatedAt}`)
  lines.push(`- hostVersion: ${summary.hostVersion}`)
  lines.push(`- pluginVersion: ${summary.pluginVersion}`)
  lines.push(`- runsPerArm: ${summary.runs}`)
  lines.push(
    `- tokenizers: heuristic = gateway 03 §5.1; tiktoken = ${summary.tiktoken.encoding ?? 'unavailable'}`,
  )
  lines.push('')
  lines.push(
    '| set | arm | runs | startupMs | tools | settled tools | toolTok heuristic | toolTok cl100k | settled toolTok cl100k | reqTok heuristic | stable | workflow reqs | workflow toolTok sum | guard echo executed | workflow ok |',
  )
  lines.push(
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  )
  for (const row of Object.values(summary.aggregate)) {
    lines.push(
      `| ${row.set} | ${row.arm} | ${row.runs} | ${fmtRange(row.startupMs)} | ${fmtRange(row.exposureToolCount)} | ${fmtRange(row.settledToolCount)} | ${fmtRange(row.exposureToolTokensHeuristic)} | ${fmtRange(row.exposureToolTokensTiktoken)} | ${fmtRange(row.settledToolTokensTiktoken)} | ${fmtRange(row.exposureRequestTokensHeuristic)} | ${row.stable} | ${fmtRange(row.adaptiveRequestCount)} | ${fmtRange(row.adaptiveToolTokensSumHeuristic)} | ${fmtRange(row.guardEchoExecuted)} | ${row.allWorkflowOk} |`,
    )
  }
  lines.push('')
  lines.push(`checks: ${summary.checks.filter((c) => c.ok).length}/${summary.checks.length} passed`)
  for (const c of summary.checks.filter((c) => !c.ok))
    lines.push(`- FAIL: ${c.name} :: ${c.detail}`)
  await writeFile(join(outDir, 'summary.md'), lines.join('\n') + '\n', 'utf8')
}