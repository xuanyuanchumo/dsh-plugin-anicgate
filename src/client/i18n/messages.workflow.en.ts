/** v1.44: overview closed-loop workflow and cross-page linking messages (English pure data). */
export const EN_WORKFLOW_MESSAGES: Record<string, string> = {
  'gateway.workflow.title': 'Closed-loop workflow',
  'gateway.workflow.subtitle':
    'Config → policy → session → pool → audit, in order, for a traceable loop.',
  'gateway.workflow.step.config': 'Configuration',
  'gateway.workflow.step.config.desc': 'revision r{revision} · {mode}',
  'gateway.workflow.step.config.missing': 'Configuration unavailable',
  'gateway.workflow.step.workspaces': 'Workspace policy',
  'gateway.workflow.step.workspaces.desc': '{configured}/{total} configured · host synced {synced}',
  'gateway.workflow.step.workspaces.degraded': 'Degraded: {reason}',
  'gateway.workflow.step.session': 'Session minimal toolset',
  'gateway.workflow.step.session.desc':
    '{index} · {steps} steps · {visible} visible · {active} active',
  'gateway.workflow.step.session.pick': 'Session {index} not selected ({count} sessions)',
  'gateway.workflow.step.session.none': 'No sessions yet — start a chat to bind',
  'gateway.workflow.step.pool': 'Tool pool & on-demand unlock',
  'gateway.workflow.step.pool.desc':
    '{available} available · {managed} managed · {unmanaged} unmanaged',
  'gateway.workflow.step.audit': 'Audit & diagnostics',
  'gateway.workflow.step.audit.desc': '{enabled} enabled · {degraded} degraded',
  'gateway.workflow.step.audit.ok': 'Healthy, no degradation',
  'gateway.workflow.open': 'Open',
  'gateway.workflow.pick': 'Use session {index}',
  'gateway.workflow.openAudit': 'View audit',
  'gateway.workflow.openDiag': 'View diagnostics',
  'gateway.workflow.badge.ready': 'Ready',
  'gateway.workflow.badge.todo': 'Pending',
  'gateway.workflow.badge.warn': 'Attention',
  'gateway.session.notSelected':
    'Global view is active — select a session to inspect runtime visibility and the minimal toolset.',
  'gateway.session.pickDefault': 'Use latest session {idx}',
  'gateway.session.toolset.title': 'Session minimal toolset',
  'gateway.session.openAudit': 'View audit',
  'gateway.config.idleHint': 'No unsaved changes',
  'gateway.drawer.emptyDetail': 'No session data yet — try refreshing.',
}
