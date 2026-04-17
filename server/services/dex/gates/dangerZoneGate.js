/**
 * @module dex/gates/dangerZoneGate
 * Checks whether a danger-zone tool is allowed to auto-execute in the current
 * autonomy mode, or must be queued for CEO approval.
 *
 * Allowlist is a JSON blob in dex_settings['danger_zone_allowlist']. Shape:
 *   { global: { [tool]: boolean }, projects: { [projectId]: { [tool]: boolean } },
 *     never_allowlistable: string[] }
 *
 * Spec: docs/dex/04-tools-and-ledger.md §5, docs/dex/08h-stop-and-safety.md §3
 */
import * as settingsService from '../settingsService.js'

// `approve_gate` was previously never-allowlistable (belt-and-braces
// against accidental blanket grants). Paul's direction after the Gloworm
// overnight test: CEOs should be able to allowlist it so per-stage
// approval_mode='manual' can be overridden case-by-case. `force_manual`
// stage settings still block auto-approval even when allowlisted.
// `send_back_stage` remains never-allowlistable — it's destructive and
// there's no safe stage-level escape hatch.
const DEFAULT_ALLOWLIST = {
  global: {},
  projects: {},
  never_allowlistable: ['send_back_stage'],
}

/**
 * @param {string} toolName
 * @param {Object} ctx
 * @param {string} ctx.mode           'manual' | 'supervised' | 'autonomous' | 'continuous'
 * @param {string} [ctx.projectId]
 * @returns {{ allowed: boolean, reason: 'manual_mode'|'supervised_requires_approval'|'never_allowlistable'|'not_allowlisted'|'allowlisted' }}
 */
export function check(toolName, ctx) {
  const mode = ctx.mode || 'manual'

  // Manual mode = CEO is acting, danger zone gate doesn't apply
  if (mode === 'manual') return { allowed: true, reason: 'manual_mode' }

  const config = settingsService.get('danger_zone_allowlist', DEFAULT_ALLOWLIST)

  // Never-allowlistable tools always require approval, regardless of mode or config
  if ((config.never_allowlistable || []).includes(toolName)) {
    return { allowed: false, reason: 'never_allowlistable' }
  }

  // Supervised mode: every danger-zone tool requires approval
  if (mode === 'supervised') return { allowed: false, reason: 'supervised_requires_approval' }

  // Autonomous / continuous: check allowlist
  const projectCfg = ctx.projectId ? (config.projects?.[ctx.projectId] || {}) : {}
  const globalCfg = config.global || {}
  const flag = projectCfg[toolName] ?? globalCfg[toolName] ?? false
  return flag
    ? { allowed: true, reason: 'allowlisted' }
    : { allowed: false, reason: 'not_allowlisted' }
}

/** Update one allowlist flag. Writes to settingsService. */
export function setFlag({ scope, projectId = null, toolName, enabled }) {
  const config = { ...DEFAULT_ALLOWLIST, ...settingsService.get('danger_zone_allowlist', DEFAULT_ALLOWLIST) }
  if (scope === 'global') {
    config.global = { ...(config.global || {}), [toolName]: !!enabled }
  } else if (scope === 'project' && projectId) {
    config.projects = { ...(config.projects || {}) }
    config.projects[projectId] = { ...(config.projects[projectId] || {}), [toolName]: !!enabled }
  } else {
    throw new Error(`invalid scope: ${scope}`)
  }
  settingsService.set('danger_zone_allowlist', config)
  return config
}
