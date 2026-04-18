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

// `approve_gate` and `send_back_stage` are never-allowlistable per spec
// 05 §9 and 08h §3.1 — gate advancement and stage-back both always require
// CEO approval regardless of autonomy. Deliverable auto-approval is
// governed by stage `approval_mode='auto'`, NOT by a danger-zone grant
// (spec 08 §6.2). A short-lived Gloworm 2.1 attempt to make approve_gate
// allowlistable was reverted in migration 083 after re-reading the specs.
const DEFAULT_ALLOWLIST = {
  global: {},
  projects: {},
  never_allowlistable: ['approve_gate', 'send_back_stage'],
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
