/**
 * @module dex/authorityService
 * Authority is data, not code. Every Dex/specialist/CEO action that could
 * require approval is resolved via `authority_rules` — a cascade of
 * project > role > global rules with a default-escalate fail-closed behaviour.
 *
 * Callers:
 *   - runTask / tier resolver — pre-dispatch check on 'tier_downgrade', 'tier_upgrade'
 *   - gate advancement — 'approve_gate', 'gate_advance_if_target_stage_queued'
 *   - specialist sub-agents — 'veto_quality_floor', 'file_proposal'
 *   - deliverable review — 'approve_deliverable_when_stage_manual'
 *   - budget gate — 'budget_throttle_reached', 'budget_stop_reached'
 *   - retry logic — 'retry_task_same_tier', 'retry_task_upgrade_tier'
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §2
 */
import { randomUUID } from 'node:crypto'
import * as repo from '../../repos/authorityRulesRepo.js'

/** @typedef {import('../../repos/authorityRulesRepo.js').AuthorityRule} AuthorityRule */

/**
 * @typedef {Object} ResolveResult
 * @property {'auto'|'escalate'|'block'|'log_only'} resolution
 * @property {AuthorityRule|null} rule            the matched rule, or null if no match
 * @property {'project_role'|'project'|'role'|'global'|'default'} matched_via
 * @property {Object|null} condition              parsed condition_json, or null
 */

/**
 * Resolve an action against the authority cascade. Returns the most-specific
 * matching rule's resolution. If nothing matches, returns `escalate` (fail-closed).
 *
 * @param {Object} ctx
 * @param {string} ctx.action                     the action being taken (e.g. 'tier_downgrade')
 * @param {string|null} [ctx.projectId]           project context; null for system-level actions
 * @param {string|null} [ctx.role]                caller role: 'dex' | 'ceo' | 'specialist' | sub-agent key
 * @returns {ResolveResult}
 */
export function resolve({ action, projectId = null, role = null }) {
  if (!action) throw new Error('authorityService.resolve: action is required')

  // Hard floor — a GLOBAL-scope rule with resolution='block' is a governance
  // floor that more-specific rules CANNOT bypass. This matches the Danger
  // Zone UX contract: `block` means "never", not "default-block that any
  // project can opt past". Applied to role-matched globals first, then
  // role-less globals, to cover both `global+role='dex'+action` rows (what
  // the Danger Zone tab writes) and any legacy `global+role=null+action`
  // rows. Auto / escalate / log_only at global stay as soft defaults —
  // only `block` is hardened.
  const hardBlock = findGlobalBlock({ action, role })
  if (hardBlock) {
    return {
      resolution: 'block',
      rule: hardBlock,
      matched_via: 'global',
      condition: parseCondition(hardBlock.condition_json),
    }
  }

  const rule = repo.findMostSpecific({ action, projectId, role })
  if (!rule) {
    return { resolution: 'escalate', rule: null, matched_via: 'default', condition: null }
  }

  return {
    resolution: rule.resolution,
    rule,
    matched_via: specificityLabel(rule, projectId, role),
    condition: parseCondition(rule.condition_json),
  }
}

/**
 * Look up a global-scope block on `action`. Prefers a role-specific global
 * (e.g. scope='global', role='dex') when a role is supplied, falling back
 * to a role-less global. Returns null when no global block exists.
 */
function findGlobalBlock({ action, role }) {
  if (role) {
    const roleGlobal = repo.findByComposite({ scope: 'global', project_id: null, role, action })
    if (roleGlobal?.resolution === 'block') return roleGlobal
  }
  const anyGlobal = repo.findByComposite({ scope: 'global', project_id: null, role: null, action })
  if (anyGlobal?.resolution === 'block') return anyGlobal
  return null
}

/**
 * List all rules, optionally filtered. Used by the Settings UI (Authority tab).
 * @param {Object} [filter]
 * @param {string} [filter.scope]
 * @param {string} [filter.projectId]
 * @param {string} [filter.role]
 * @returns {AuthorityRule[]}
 */
export function list(filter = {}) {
  const all = repo.listAll()
  return all.filter(r => {
    if (filter.scope && r.scope !== filter.scope) return false
    if (filter.projectId !== undefined && r.project_id !== filter.projectId) return false
    if (filter.role !== undefined && r.role !== filter.role) return false
    return true
  })
}

/** @returns {AuthorityRule|null} */
export function get(id) {
  return repo.findById(id)
}

/**
 * Create a new rule. Caller (route layer) is responsible for enforcing that
 * only CEO can add rules (per §01 §5: unrestricted authority).
 *
 * @param {Object} input
 * @param {string} input.id                       unique identifier (caller-supplied; UI can use a slug)
 * @param {'global'|'project'|'role'} input.scope
 * @param {string|null} [input.project_id]
 * @param {string|null} [input.role]
 * @param {string} input.action                   action name or '*'
 * @param {Object|null} [input.condition]         structured condition (object, serialised by us)
 * @param {'auto'|'escalate'|'block'|'log_only'} input.resolution
 * @param {string|null} [input.rationale]
 * @param {string} input.created_by               'ceo' | 'dex' (who added it)
 * @returns {AuthorityRule}
 */
export function create(input) {
  validateInput(input, { requireId: true })
  const rule = {
    id: input.id,
    scope: input.scope,
    project_id: input.project_id ?? null,
    role: input.role ?? null,
    action: input.action,
    condition_json: input.condition == null ? null : JSON.stringify(input.condition),
    resolution: input.resolution,
    rationale: input.rationale ?? null,
    created_by: input.created_by,
  }
  return repo.insert(rule)
}

/**
 * Patch an existing rule. `id` and `created_by` cannot be changed.
 * Pass `condition` as an object (we stringify) or omit to leave unchanged.
 *
 * @returns {AuthorityRule|null}
 */
export function update(id, patch) {
  const repoPatch = {}
  if ('scope' in patch) repoPatch.scope = patch.scope
  if ('project_id' in patch) repoPatch.project_id = patch.project_id
  if ('role' in patch) repoPatch.role = patch.role
  if ('action' in patch) repoPatch.action = patch.action
  if ('resolution' in patch) repoPatch.resolution = patch.resolution
  if ('rationale' in patch) repoPatch.rationale = patch.rationale
  if ('condition' in patch) {
    repoPatch.condition_json = patch.condition == null ? null : JSON.stringify(patch.condition)
  }
  if (Object.keys(repoPatch).length > 0) {
    validateSubset(repoPatch)
  }
  return repo.updateById(id, repoPatch)
}

/** @returns {boolean} */
export function remove(id) {
  return repo.deleteById(id)
}

/**
 * Idempotent upsert keyed by the composite (scope, project_id, role, action).
 * Used by the Dex HQ Projects tab so each toggle writes to the same row
 * instead of accumulating duplicates — the route doesn't need to track rule
 * ids across requests. Existing rows get their resolution/rationale/condition
 * updated; missing rows get inserted with a fresh UUID.
 *
 * @param {Object} input
 * @param {'global'|'project'|'role'} input.scope
 * @param {string|null} [input.project_id]
 * @param {string|null} [input.role]
 * @param {string} input.action
 * @param {'auto'|'escalate'|'block'|'log_only'} input.resolution
 * @param {string|null} [input.rationale]
 * @param {Object|null} [input.condition]
 * @param {string} input.created_by         'ceo' | 'dex' (only used on insert)
 * @returns {AuthorityRule}
 */
export function upsertByCompositeKey(input) {
  validateInput(input, { requireId: false })
  const { scope, project_id = null, role = null, action, resolution, rationale = null, condition = null, created_by } = input
  const condition_json = condition == null ? null : JSON.stringify(condition)

  const existing = repo.findByComposite({ scope, project_id, role, action })
  if (existing) {
    return repo.updateById(existing.id, { resolution, rationale, condition_json })
  }
  return repo.insert({
    id: randomUUID(),
    scope,
    project_id,
    role,
    action,
    condition_json,
    resolution,
    rationale,
    created_by,
  })
}

// ─── Internal ──────────────────────────────────────────────────────────────

const VALID_SCOPES = new Set(['global', 'project', 'role'])
const VALID_RESOLUTIONS = new Set(['auto', 'escalate', 'block', 'log_only'])

function validateInput(input, { requireId }) {
  if (requireId && !input.id) throw new Error('authorityService: id is required')
  if (!input.scope || !VALID_SCOPES.has(input.scope)) {
    throw new Error(`authorityService: scope must be one of ${[...VALID_SCOPES].join(', ')}`)
  }
  if (!input.action) throw new Error('authorityService: action is required')
  if (!input.resolution || !VALID_RESOLUTIONS.has(input.resolution)) {
    throw new Error(`authorityService: resolution must be one of ${[...VALID_RESOLUTIONS].join(', ')}`)
  }
  if (!input.created_by) throw new Error('authorityService: created_by is required')
  if (input.scope === 'project' && !input.project_id) {
    throw new Error('authorityService: project_id required when scope=project')
  }
}

function validateSubset(patch) {
  if ('scope' in patch && !VALID_SCOPES.has(patch.scope)) {
    throw new Error(`authorityService: scope must be one of ${[...VALID_SCOPES].join(', ')}`)
  }
  if ('resolution' in patch && !VALID_RESOLUTIONS.has(patch.resolution)) {
    throw new Error(`authorityService: resolution must be one of ${[...VALID_RESOLUTIONS].join(', ')}`)
  }
}

function parseCondition(json) {
  if (!json) return null
  try { return JSON.parse(json) } catch { return null }
}

function specificityLabel(rule, projectId, role) {
  const hasProject = rule.project_id !== null && rule.project_id === projectId
  const hasRole = rule.role !== null && rule.role === role
  if (hasProject && hasRole) return 'project_role'
  if (hasProject) return 'project'
  if (hasRole) return 'role'
  return 'global'
}
