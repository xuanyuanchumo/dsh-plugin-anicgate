import { describe, expect, it } from 'vitest'

import {
  attributeToolOwners,
  hasRegistrationStyleMatch,
  hasToolDefinitionLiteral,
  hasToolLabelEvidence,
  mergeCatalogOwnerCandidates,
  normalizePluginId,
  resolveHostToolOwners,
  stripComments,
  type PluginOwnerCandidate,
} from '../src/host/plugin-owners.js'
import {
  collectHostToolDefs,
  inferToolPluginId,
  parseHostToolDefs,
} from '../src/host/tool-scopes.js'

describe('dynamic tool ownership without static tables (v1.19)', () => {
  it('strips JS comments while preserving string and template literals', () => {
    const source = [
      "const url = 'http://example.com/read_image'",
      '// read_image in a line comment',
      'const tpl = `/* applyReadImageTool */ keep`',
      '/* block registerWaitAgent() */',
      'const s = "a\\"b // still string"',
      'const re = /not-a-comment/',
    ].join('\n')
    const out = stripComments(source)
    expect(out).toContain("'http://example.com/read_image'")
    expect(out).not.toContain('in a line comment')
    expect(out).toContain('`/* applyReadImageTool */ keep`')
    expect(out).not.toContain('block registerWaitAgent')
    expect(out).toContain('"a\\"b // still string"')
    expect(out).toContain('/not-a-comment/')
    expect(stripComments('')).toBe('')
  })

  it('recognizes registration-style helper identifiers with identifier boundaries', () => {
    expect(hasRegistrationStyleMatch('function applyReadTool() {}', 'read')).toBe(true)
    expect(hasRegistrationStyleMatch('function applyReadImageTool() {}', 'read_image')).toBe(true)
    expect(hasRegistrationStyleMatch('const registerWaitAgent = 1', 'wait_agent')).toBe(true)
    expect(hasRegistrationStyleMatch('applyApplyPatchTool(ctx)', 'apply_patch')).toBe(true)
    expect(hasRegistrationStyleMatch('function applyReader() {}', 'read')).toBe(false)
    expect(hasRegistrationStyleMatch('function preapplyReadTool() {}', 'read')).toBe(false)
    expect(hasRegistrationStyleMatch('', 'read')).toBe(false)
    expect(hasRegistrationStyleMatch('applyTool()', '')).toBe(false)
    // 真实宿主回归：register 可直连，泛动词必须带工具语义后缀
    expect(hasRegistrationStyleMatch('function registerListAgents(ctx) {}', 'list_agents')).toBe(
      true,
    )
    expect(
      hasRegistrationStyleMatch(
        'function registerListSubagentModels(ctx) {}',
        'list_subagent_models',
      ),
    ).toBe(true)
    expect(hasRegistrationStyleMatch('function createRunCodeTransport() {}', 'run_code')).toBe(true)
    expect(hasRegistrationStyleMatch('function createSkill() {}', 'skill')).toBe(false)
    expect(hasRegistrationStyleMatch('function makeReadImage() {}', 'read_image')).toBe(false)
    expect(hasRegistrationStyleMatch('function createWriteStream() {}', 'write')).toBe(false)
    expect(hasRegistrationStyleMatch('function createReadStream() {}', 'read')).toBe(false)
  })

  it('filters noisy effect labels and requires exact closing quotes for definition literals', () => {
    expect(hasToolLabelEvidence('tool-agent-team.team_task_create', 'team_task_create')).toBe(true)
    expect(hasToolLabelEvidence('ext: register third_tool', 'third_tool')).toBe(true)
    expect(hasToolLabelEvidence('create_skill', 'create_skill')).toBe(true)
    expect(hasToolLabelEvidence('dsh-better-sidebar: clue agent read route', 'read')).toBe(false)
    expect(hasToolLabelEvidence('ctx.on("fs/edit-intent")', 'edit')).toBe(false)
    expect(hasToolLabelEvidence('skill-filesystem watcher', 'skill')).toBe(false)
    expect(hasToolLabelEvidence('tool-pwsh-persistent', 'pwsh')).toBe(false)
    expect(hasToolLabelEvidence('ctx.on("subagent:identity")', 'subagent')).toBe(false)

    expect(hasToolDefinitionLiteral("defineTool({ name: 'get_goal' })", 'get_goal')).toBe(true)
    expect(hasToolDefinitionLiteral('const TOOL_NAME = "web_gui_login"', 'web_gui_login')).toBe(
      true,
    )
    expect(hasToolDefinitionLiteral('name: "subagent:identity"', 'subagent')).toBe(false)
    expect(hasToolDefinitionLiteral("name: 'read_only'", 'read')).toBe(false)
    expect(hasToolDefinitionLiteral('const name = "subagent"', 'subagent')).toBe(false)
    expect(
      hasToolDefinitionLiteral(
        "ctx.tools.register(loginTool(ctx)); description: 'call `web_gui_login` after restart'",
        'web_gui_login',
      ),
    ).toBe(false)
  })

  it('resolves real-host misattribution patterns without static plugin mappings', () => {
    const mk = (
      pluginId: string,
      registerCount: number,
      corpus: string,
      labels: string[] = [],
    ): PluginOwnerCandidate => ({ pluginId, entryId: pluginId, registerCount, labels, corpus })
    const candidates: PluginOwnerCandidate[] = [
      mk('dsh-skill', 0, "ctx.tools.register(buildSkillTool('skill'))"),
      mk('dsh-tool-skill', 3, "defineTool({ name: 'skill' })"),
      mk('dsh-session-projection-cache', 0, 'const cache = sessionProjectionCache'),
      mk('dsh-storage-domain', 0, 'const domain = storageDomain'),
      mk(
        'dsh-free-search',
        11,
        "defineTool({ name: 'cache_search' }); defineTool({ name: 'domain_search' })",
      ),
      mk('dsh-tool-schedule', 18, 'const name = `schedule_${op}`'),
      mk('dsh-schedule', 0, 'ctx.sessionProjections.register(scheduleProjection)'),
      mk('dsh-api-job-controller', 0, 'const controller = jobsController'),
      mk('dsh-tool-jobs', 9, "defineTool({ name: 'job_output' })"),
      mk('dsh-tool-web', 0, "fetchPage({ mode: 'web_fetch' })"),
      mk('dsh-tool-call-timeout-policy', 4, "description: 'policy for mcp tools'"),
      mk('dsh-tool-fs-search', 12, "description: 'search tools'"),
      mk('dsh-tools', 0, 'export const RUN_CODE_NAME = "run_code"'),
      mk('dsh-tool-registry-ptc', 0, 'new PtcToolRegistry(createRunCodeTransport(ctx))'),
      mk('dsh-api-workspace-files', 0, "defineTool({ name: 'read' })"),
      mk('dsh-goal', 0, "defineTool({ name: 'edit' })"),
      mk('dsh-tool-subagent-control', 9, "name: 'subagent:identity'; registerWaitAgent(ctx)"),
      mk('dsh-tool-subagent', 15, 'const name = config.toolName ?? "subagent"'),
      mk(
        '@michengai/dsh-skills-manager',
        1,
        "const toolName = 'create_skill'; defineTool({ name: toolName })",
      ),
      mk('dsh-providers-hub', 1, 'function makeReadImage() {}'),
      mk(
        '@lynn123411/dsh-web-auth-url',
        1,
        'description: "call `web_gui_login`"; ctx.tools.register(loginTool(ctx))',
      ),
      mk(
        'dsh-tool-fs',
        28,
        'function apply(){ applyReadTool(ctx); applyEditTool(ctx); applyReadImageTool(ctx) }',
      ),
      mk('dsh-subagent', 0, 'class SubagentManager {}'),
    ]
    const owners = attributeToolOwners(
      [
        { name: 'skill' },
        { name: 'cache_search' },
        { name: 'domain_search' },
        { name: 'schedule_create' },
        { name: 'job_output' },
        { name: 'web_gui_login' },
        { name: 'run_code' },
        { name: 'mcp_connector_connect' },
        { name: 'mcp_connector_policy' },
        { name: 'read' },
        { name: 'edit' },
        { name: 'subagent' },
        { name: 'wait_agent' },
        { name: 'create_skill' },
        { name: 'read_image' },
      ],
      candidates,
    )
    expect(owners.get('skill')).toBe('dsh-tool-skill')
    expect(owners.get('cache_search')).toBe('dsh-free-search')
    expect(owners.get('domain_search')).toBe('dsh-free-search')
    expect(owners.get('schedule_create')).toBe('dsh-tool-schedule')
    expect(owners.get('job_output')).toBe('dsh-tool-jobs')
    expect(owners.get('web_gui_login')).toBe('@lynn123411/dsh-web-auth-url')
    expect(owners.get('run_code')).toBe('dsh-tool-registry-ptc')
    expect(owners.get('read')).toBe('dsh-tool-fs')
    expect(owners.get('edit')).toBe('dsh-tool-fs')
    expect(owners.get('subagent')).toBe('dsh-tool-subagent')
    expect(owners.get('wait_agent')).toBe('dsh-tool-subagent-control')
    expect(owners.get('create_skill')).toBe('@michengai/dsh-skills-manager')
    expect(owners.get('read_image')).toBe('dsh-tool-fs')
    // 没有 mcp-connector 候选时，不能被 tool 包名的弱重叠（policy/search）猜测归属。
    expect(owners.has('mcp_connector_policy')).toBe(false)
    expect(owners.has('mcp_connector_connect')).toBe(false)

    // 同类真实宿主样本补齐 mcp-connector 后由包名前缀高分唯一归属。
    const withConnector = attributeToolOwners(
      [{ name: 'mcp_connector_connect' }, { name: 'mcp_connector_policy' }],
      [...candidates, mk('dsh-mcp-connector', 25, 'registerTools(ctx)')],
    )
    expect(withConnector.get('mcp_connector_connect')).toBe('dsh-mcp-connector')
    expect(withConnector.get('mcp_connector_policy')).toBe('dsh-mcp-connector')
  })

  it('does not attribute from stripped comments and prefers real registrations', () => {
    const providers: PluginOwnerCandidate = {
      pluginId: 'dsh-providers-hub',
      entryId: 'providers',
      registerCount: 1,
      labels: [],
      corpus: stripComments(
        "// 与官方 read_image 的兼容\nfunction analyzeImage(){ return 'analyze_image' }",
      ),
    }
    const fs: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-fs',
      entryId: 'fs',
      registerCount: 1,
      labels: [],
      corpus: stripComments(
        'function apply(){ applyReadTool(ctx); applyWriteTool(ctx); applyApplyPatchTool(ctx); applyReadImageTool(ctx) }',
      ),
    }
    const owners = attributeToolOwners(
      [
        { name: 'read_image' },
        { name: 'write' },
        { name: 'apply_patch' },
        { name: 'analyze_image' },
      ],
      [providers, fs],
    )
    expect(owners.get('read_image')).toBe('dsh-tool-fs')
    expect(owners.get('write')).toBe('dsh-tool-fs')
    expect(owners.get('apply_patch')).toBe('dsh-tool-fs')
    expect(owners.get('analyze_image')).toBe('dsh-providers-hub')

    // 只有注释提到 read_image 的候选不能单独造成归属。
    const alone = attributeToolOwners([{ name: 'read_image' }], [providers])
    expect(alone.has('read_image')).toBe(false)
  })

  it('weights exact package tokens over sibling packages and resolves catalog-only prefix hints', () => {
    const subagent: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-subagent',
      entryId: 'sub',
      registerCount: 1,
      labels: [],
      corpus: "const toolName = config.toolName ?? 'subagent'; register(toolName)",
    }
    const control: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-subagent-control',
      entryId: 'sub-ctl',
      registerCount: 1,
      labels: [],
      corpus: "const name = 'subagent'; listAgents(ctx); registerWaitAgent(ctx)",
    }
    const owners = attributeToolOwners(
      [{ name: 'subagent' }, { name: 'subagent_fork' }, { name: 'wait_agent' }],
      [subagent, control],
    )
    expect(owners.get('subagent')).toBe('dsh-tool-subagent')
    expect(owners.get('subagent_fork')).toBe('dsh-tool-subagent')
    expect(owners.get('wait_agent')).toBe('dsh-tool-subagent-control')

    const hints = [
      { pluginId: 'dsh-tool-web', enabled: true, phase: 'active' as const },
      { pluginId: 'dsh-tool-schedule', enabled: true, phase: 'active' as const },
      { pluginId: 'dsh-disabled-tool', enabled: false, phase: null },
      { pluginId: 'dsh-failed-tool', enabled: true, phase: 'failed' as const },
      { pluginId: 'dsh-enabled-no-phase', enabled: true, phase: null },
    ]
    const merged = mergeCatalogOwnerCandidates([], hints)
    expect(merged.map((c) => c.pluginId)).toEqual([
      'dsh-tool-web',
      'dsh-tool-schedule',
      'dsh-enabled-no-phase',
    ])
    expect(merged.every((c) => c.catalogOnly === true)).toBe(true)
    // 运行时候选优先于同名 catalog 提示。
    const runtime: PluginOwnerCandidate = {
      pluginId: 'dsh-tool-web',
      entryId: 'web-runtime',
      registerCount: 2,
      labels: [],
      corpus: '',
    }
    expect(mergeCatalogOwnerCandidates([runtime], hints)[0]).toBe(runtime)

    const resolved = resolveHostToolOwners(
      [
        { name: 'web_fetch' },
        { name: 'schedule_daily' },
        { name: 'disabled_tool' },
        { name: 'explicit_tool', explicitPluginId: 'host-explicit' },
      ],
      null,
      hints,
    )
    expect(resolved.get('web_fetch')).toBe('dsh-tool-web')
    expect(resolved.get('schedule_daily')).toBe('dsh-tool-schedule')
    expect(resolved.has('disabled_tool')).toBe(false)
    expect(resolved.has('explicit_tool')).toBe(false)

    // 两个包名判别 token 完全相同的候选冲突时保持未归属，不猜测。
    const ambiguous = attributeToolOwners(
      [{ name: 'web_fetch' }],
      [
        { ...runtime, pluginId: '@a/dsh-web', corpus: '' },
        { ...runtime, pluginId: '@b/dsh-web', entryId: 'b', corpus: '' },
      ],
    )
    expect(ambiguous.has('web_fetch')).toBe(false)
  })

  it('collects dynamic ownership with catalog hints only and leaves unknown tools unattributed', async () => {
    expect(inferToolPluginId({ name: 'web_fetch', parameters: {} })).toBeNull()
    expect(parseHostToolDefs([{ name: 'web_fetch', parameters: {} }])[0]?.pluginId).toBeNull()

    const defs = await collectHostToolDefs({
      tools: {
        getAll: () => [
          { name: 'web_fetch', parameters: {}, description: 'fetch a URL' },
          { name: 'mystery_tool', parameters: {}, description: 'no evidence anywhere' },
        ],
      },
      catalog: [
        { pluginId: 'dsh-tool-web', enabled: true, phase: 'active' },
        { pluginId: 'dsh-disabled-tool', enabled: false, phase: null },
      ],
    })
    const byName = new Map(defs.defs.map((d) => [d.name, d]))
    expect(byName.get('web_fetch')?.pluginId).toBe('dsh-tool-web')
    expect(byName.get('mystery_tool')?.pluginId).toBeNull()
    expect(normalizePluginId('dsh-tool-web')).toBe('dsh-tool-web')
  })
})
