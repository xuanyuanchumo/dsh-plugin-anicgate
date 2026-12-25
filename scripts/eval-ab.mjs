#!/usr/bin/env node
/**
 * scripts/eval-ab.mjs — real DSH host A/B evaluation for dsh-plugin-anicgate.
 *
 * Compares real isolated DSH web profiles:
 *   baseline      = plugin NOT installed
 *   progressive   = plugin installed with v1.24 default config (progressive + open admission)
 *   pass-through  = plugin installed with explicit unmanagedPolicy: pass-through (control)
 *
 * Every arm loads eval/probe-plugin (deterministic fake LLM adapter + synthetic
 * echo tool). The probe drives real agent sessions through the real DSH loop,
 * system-prompt assembly, tool pipeline and Gateway hooks, then records every
 * provider-visible request. Nothing touches the real ~/.dsh profiles or data.
 *
 * Usage:
 *   node scripts/eval-ab.mjs [--runs=3] [--sets=minimal,realistic]
 *                            [--arms=baseline,progressive,pass-through]
 *                            [--out=.tmp/eval-ab-<timestamp>]
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  aggregate,
  extractMetrics,
  parseHostVersion,
  pctDelta,
  printSummary,
  writeOutputs,
} from './lib/eval-ab-metrics.mjs'
import {
  createEvalHost,
  createTokenizer,
  detectRealisticPlugins,
  normalizeOptions,
  parseArgs,
  runOne,
} from './lib/eval-ab-runtime.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const probeDir = join(root, 'eval', 'probe-plugin')
const PLUGIN_VERSION = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
const options = normalizeOptions(parseArgs(process.argv.slice(2), root))
const { runtime, dsh } = createEvalHost(root)
const checks = []
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 800) })
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${String(detail).slice(0, 800)}` : ''}`,
  )
}

async function main() {
  await mkdir(options.outDir, { recursive: true })
  console.log(
    `dsh=${runtime.label}\nplugin=${root}\npluginVersion=${PLUGIN_VERSION}\nout=${options.outDir}`,
  )
  check('built lib/index.js exists', existsSync(join(root, 'lib', 'index.js')))
  check('built client.js exists', existsSync(join(root, 'client.js')))
  check('probe plugin exists', existsSync(join(probeDir, 'index.js')))
  const { tiktoken, tokenizeRequestTools } = createTokenizer()
  const realisticPlugins = detectRealisticPlugins()
  let hostVersion = ''
  try {
    hostVersion = parseHostVersion(
      await dsh(['--version'], { ...process.env, ELECTRON_RUN_AS_NODE: '1' }),
    )
  } catch (error) {
    console.log(`WARN host --version failed: ${error.message}`)
  }
  console.log(
    `hostVersion=${hostVersion} tiktoken=${tiktoken.available ? tiktoken.encoding : 'unavailable'} realisticPlugins=${realisticPlugins.length}`,
  )
  const ctx = { root, probeDir, runtime, dsh, tokenizeRequestTools }

  const records = []
  for (const set of options.sets) {
    if (set === 'realistic' && realisticPlugins.length === 0) {
      console.log('SKIP set=realistic (no real third-party plugins found)')
      continue
    }
    for (const arm of options.arms) {
      for (let run = 1; run <= options.runs; run++) {
        console.log(`\n--- ${set}/${arm}/run${run} ---`)
        try {
          const record = await runOne(ctx, { set, arm, run, realisticPlugins })
          record.hostVersion = record.hostVersion || hostVersion
          const metrics = extractMetrics(record)
          const exp = metrics.exposure
          console.log(
            `ok tools=${exp.toolCount} toolTok=${exp.toolTokensHeuristic} cl100k=${exp.toolTokensTiktoken} reqTok=${exp.requestTokensHeuristic} stable=${exp.stableAcrossTurns} gateway_tools=${exp.hasGatewayTools} echo=${exp.hasEcho} adaptiveReqs=${metrics.adaptive.requestCount} echoExec=${metrics.adaptive.echoExecuted} guardEcho=${metrics.guard.echoExecuted} startupMs=${record.startupMs}`,
          )
          if (metrics.adaptive.errors.length)
            console.log('adaptive errors:', metrics.adaptive.errors)
          if (metrics.guard.errors.length) console.log('guard errors:', metrics.guard.errors)
          await writeFile(
            join(options.outDir, `raw-${set}-${arm}-run${run}.json`),
            JSON.stringify(record, null, 2),
            'utf8',
          )
          records.push(record)
        } catch (error) {
          check(
            `${set}/${arm}/run${run} completed`,
            false,
            error instanceof Error ? error.message : String(error),
          )
        }
      }
    }
  }

  // Invariant checks derived from real-host observations.
  for (const record of records) {
    const m = extractMetrics(record)
    const tag = `${record.set}/${record.arm}/run${record.run}`
    const isPtcProjection =
      m.exposure.toolNames.length === 1 && m.exposure.toolNames[0] === 'run_code'
    check(`${tag} exposure captured four turns`, m.exposure.requestCount === 4)
    check(
      `${tag} settled tool set stable across turns 3-4`,
      m.exposure.stableAcrossTurns,
      `fp=${m.exposure.fingerprint}`,
    )
    if (!isPtcProjection) {
      check(
        `${tag} adaptive workflow echoed exactly once`,
        m.adaptive.echoExecuted === 1,
        `echoExecuted=${m.adaptive.echoExecuted}`,
      )
    }
    check(
      `${tag} probe errors empty`,
      m.adaptive.errors.length === 0 && m.guard.errors.length === 0,
      JSON.stringify([...m.adaptive.errors, ...m.guard.errors]),
    )
    if (isPtcProjection) {
      // PTC presets expose only run_code (program entry); synthetic probe tools stay hidden
      // behind the host preset scope, so both arms must show identical run_code-only exposure
      // and the gateway must not inject gateway_tools or clamp run_code away.
      check(
        `${tag} ptc projection exposes run_code`,
        m.exposure.toolNames.includes('run_code') &&
          m.exposure.toolNamesSettled.includes('run_code'),
        JSON.stringify(m.exposure.toolNames),
      )
      check(
        `${tag} ptc projection keeps host preset scope only`,
        !m.exposure.hasEcho &&
          !m.exposure.hasGatewayTools &&
          m.exposure.toolNamesSettled.length === 1 &&
          m.exposure.toolNamesSettled[0] === 'run_code',
        JSON.stringify(m.exposure.toolNamesSettled),
      )
      check(
        `${tag} ptc probe stays within host preset scope`,
        m.adaptive.echoExecuted === 0 && m.guard.echoExecuted === 0,
        `adaptive=${m.adaptive.echoExecuted} guard=${m.guard.echoExecuted}`,
      )
      check(
        `${tag} ptc probe stays bounded`,
        m.adaptive.requestCount === 1 && m.guard.requestCount >= 1 && m.guard.requestCount <= 2,
        `adaptive=${m.adaptive.requestCount} guard=${m.guard.requestCount}`,
      )
    } else if (record.arm === 'baseline') {
      check(
        `${tag} baseline exposes echo directly`,
        m.exposure.hasEcho && !m.exposure.hasGatewayTools,
      )
      check(
        `${tag} baseline adaptive takes 2 requests`,
        m.adaptive.requestCount === 2,
        `requests=${m.adaptive.requestCount}`,
      )
      check(
        `${tag} baseline direct call executes echo`,
        m.guard.echoExecuted === 1,
        `echoExecuted=${m.guard.echoExecuted}`,
      )
    } else if (record.arm === 'pass-through') {
      check(
        `${tag} pass-through exposes echo directly`,
        m.exposure.hasEcho && !m.exposure.hasGatewayTools,
      )
      check(
        `${tag} pass-through adaptive takes 2 requests`,
        m.adaptive.requestCount === 2,
        `requests=${m.adaptive.requestCount}`,
      )
      check(
        `${tag} pass-through direct call executes echo`,
        m.guard.echoExecuted === 1,
        `echoExecuted=${m.guard.echoExecuted}`,
      )
    } else if (record.arm === 'progressive') {
      check(`${tag} progressive exposes gateway_tools`, m.exposure.hasGatewayTools)
      check(`${tag} progressive hides echo in initial exposure`, !m.exposure.hasEcho)
      check(`${tag} progressive adaptive discovers echo via search`, m.adaptive.searchFoundEcho)
      check(`${tag} progressive adaptive activation accepted`, m.adaptive.activationAccepted)
      check(
        `${tag} progressive adaptive takes 4 requests`,
        m.adaptive.requestCount === 4,
        `requests=${m.adaptive.requestCount}`,
      )
      check(
        `${tag} progressive guard blocks unactivated direct call`,
        m.guard.echoExecuted === 0,
        `echoExecuted=${m.guard.echoExecuted}`,
      )
      const errorResult = m.guard.result
      check(
        `${tag} progressive guard returns tool error on unactivated call`,
        Boolean(errorResult) && errorResult.isError === true,
        JSON.stringify(errorResult),
      )
    }
  }

  // Cross-arm deltas per set against baseline medians.
  const agg = aggregate(records)
  const deltas = {}
  for (const set of options.sets) {
    const base = agg[`${set}|baseline`]
    const prog = agg[`${set}|progressive`]
    if (!base || !prog) continue
    const baseTools = base.exposureToolCount.median
    const progTools = prog.exposureToolCount.median
    const baseHeur = base.exposureToolTokensHeuristic.median
    const progHeur = prog.exposureToolTokensHeuristic.median
    const baseTik = base.exposureToolTokensTiktoken.median
    const progTik = prog.exposureToolTokensTiktoken.median
    const baseReq = base.exposureRequestTokensHeuristic.median
    const progReq = prog.exposureRequestTokensHeuristic.median
    const baseSettledTik = base.settledToolTokensTiktoken.median
    const progSettledTik = prog.settledToolTokensTiktoken.median
    const baseAdaptive = base.adaptiveToolTokensSumHeuristic.median
    const progAdaptive = prog.adaptiveToolTokensSumHeuristic.median
    deltas[set] = {
      toolCountSaved: baseTools !== null && progTools !== null ? baseTools - progTools : null,
      toolCountSavedPct: pctDelta(baseTools, progTools),
      toolTokensHeuristicSaved: baseHeur !== null && progHeur !== null ? baseHeur - progHeur : null,
      toolTokensHeuristicSavedPct: pctDelta(baseHeur, progHeur),
      toolTokensTiktokenSaved: baseTik !== null && progTik !== null ? baseTik - progTik : null,
      toolTokensTiktokenSavedPct: pctDelta(baseTik, progTik),
      requestTokensHeuristicSaved: baseReq !== null && progReq !== null ? baseReq - progReq : null,
      requestTokensHeuristicSavedPct: pctDelta(baseReq, progReq),
      settledToolTokensTiktokenSaved:
        baseSettledTik !== null && progSettledTik !== null ? baseSettledTik - progSettledTik : null,
      settledToolTokensTiktokenSavedPct: pctDelta(baseSettledTik, progSettledTik),
      adaptiveToolTokensSumRatio:
        baseAdaptive && progAdaptive
          ? Math.round((progAdaptive / baseAdaptive) * 1000) / 1000
          : null,
      addedTools: prog.toolNames.filter((name) => !base.toolNames.includes(name)),
      removedTools: base.toolNames.filter((name) => !prog.toolNames.includes(name)),
    }
    if (set === 'realistic') {
      check(
        `${set} progressive exposes fewer tools than baseline`,
        baseTools !== null && progTools !== null && progTools < baseTools,
        `baseline=${baseTools} progressive=${progTools}`,
      )
      check(
        `${set} progressive initial tool tokens lower than baseline (heuristic)`,
        baseHeur !== null && progHeur !== null && progHeur < baseHeur,
        `baseline=${baseHeur} progressive=${progHeur}`,
      )
      if (baseTik !== null && progTik !== null) {
        check(
          `${set} progressive initial tool tokens lower than baseline (cl100k_base)`,
          progTik < baseTik,
          `baseline=${baseTik} progressive=${progTik}`,
        )
      }
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    hostVersion,
    pluginVersion: PLUGIN_VERSION,
    runs: options.runs,
    sets: options.sets,
    arms: options.arms,
    tiktoken,
    realisticPlugins: realisticPlugins.map((p) => p.spec),
    deltas,
    aggregate: agg,
    checks,
    ok: checks.every((c) => c.ok),
  }
  await writeOutputs(options.outDir, summary)
  printSummary(records, agg)
  console.log('\nDeltas vs baseline:', JSON.stringify(deltas, null, 2))
  const failed = checks.filter((c) => !c.ok)
  console.log(
    `\nchecks: ${checks.length - failed.length}/${checks.length} passed; summary=${join(options.outDir, 'summary.json')}`,
  )
  if (failed.length > 0) process.exitCode = 1
}

await main()
