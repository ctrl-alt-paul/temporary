/**
 * @module osWorkflowQueryService
 * Read-only query service that turns the static workflow registry into
 * fully-populated workflow records by looking up the underlying definition
 * rows. Powers GET /api/os/workflows and GET /api/os/workflows/:id.
 *
 * Phase 4 hardening Piece B1.
 *
 * Each workflow returns:
 *   - id, category, title, emoji, description, member_count
 *   - members: full list of constituent definitions, each with a `role`
 *     ('primary', 'shared', 'task_prompt', 'cli_prompt', 'runtime_module',
 *      'cross_cutting_validation', 'parser_contract', 'governance', 'member')
 *     and a `missing` flag when the definition isn't seeded
 *   - For task workflows: department, task_type, runtime_modules
 *   - For meta workflows whose `member_query` is dynamic, members are
 *     resolved from defRepo.listAll(query) at request time
 *
 * Missing definitions become placeholder rows so the workflow stays
 * visible on a partially-seeded DB. The UI renders them with a warning.
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as contractRepo from '../repos/osContractRepo.js'
import { getDb } from '../db/sqlite.js'
import { NotFoundError } from '../utils/errors.js'
import {
  ALL_WORKFLOWS,
  TASK_WORKFLOWS,
  OPERATIONAL_WORKFLOWS,
  META_WORKFLOWS,
  DEPARTMENT_DEFAULTS,
  TASK_CROSS_CUTTING_VALIDATIONS,
  TASK_CROSS_CUTTING_CONTRACTS,
  findWorkflowById,
} from './osWorkflowRegistry.js'

// ─── public API ───────────────────────────────────────────────────────────

/** Return summary info for every workflow in display order. */
export function listWorkflows() {
  const evidenceIndex = buildEvidenceIndex()
  const workflows = ALL_WORKFLOWS.map((entry) => {
    const expanded = expandWorkflow(entry)
    return toSummary(entry, expanded, evidenceIndex)
  })
  return {
    workflows,
    counts: {
      task: workflows.filter((w) => w.category === 'task').length,
      operational: workflows.filter((w) => w.category === 'operational').length,
      meta: workflows.filter((w) => w.category === 'meta').length,
    },
  }
}

/** Full detail for a single workflow. */
export function getWorkflowDetail(id) {
  const entry = findWorkflowById(id)
  if (!entry) throw new NotFoundError('workflow', id)
  const expanded = expandWorkflow(entry)
  const evidenceIndex = buildEvidenceIndex()
  return {
    workflow: {
      ...toSummary(entry, expanded, evidenceIndex),
      members: expanded.members,
    },
  }
}

// ─── expansion (registry entry → full member list) ───────────────────────

function expandWorkflow(entry) {
  switch (entry.category) {
    case 'task':        return expandTaskWorkflow(entry)
    case 'operational': return expandOperationalWorkflow(entry)
    case 'meta':        return expandMetaWorkflow(entry)
    default:            return { members: [] }
  }
}

function expandTaskWorkflow(entry) {
  const dept = DEPARTMENT_DEFAULTS[entry.department] ?? {}
  const members = []

  // 1) Primary playbook — always included
  pushDefinitionByKey(members, entry.primary_playbook, 'primary', { condition: 'always' })

  // 2) Department common playbook — always included
  if (dept.common_playbook) {
    pushDefinitionByKey(members, dept.common_playbook, 'shared_common', { condition: 'always' })
  }

  // 3) Prompt alternatives — one is selected based on engine type
  if (dept.task_prompt) {
    pushDefinitionByKey(members, dept.task_prompt, 'task_prompt', {
      condition: 'engine = OC Gateway',
      variant_group: 'prompt_engine',
    })
  }
  if (dept.cli_prompt) {
    pushDefinitionByKey(members, dept.cli_prompt, 'cli_prompt', {
      condition: 'engine = CLI (Claude Code / Codex / Cursor)',
      variant_group: 'prompt_engine',
    })
  }

  // 4) Runtime-conditional modules — one is selected based on runtime type
  if (dept.runtime_modules) {
    for (const [runtime, key] of Object.entries(dept.runtime_modules)) {
      pushDefinitionByKey(members, key, 'runtime_module', {
        runtime,
        condition: `runtime = ${runtime}`,
        variant_group: 'runtime_testing',
      })
    }
  }

  // 5) Cross-cutting validations — always run after completion
  for (const key of TASK_CROSS_CUTTING_VALIDATIONS) {
    pushDefinitionByKey(members, key, 'cross_cutting_validation', { condition: 'always (post-completion)' })
  }

  // 6) Cross-cutting parser contracts
  for (const contractKey of TASK_CROSS_CUTTING_CONTRACTS) {
    pushContractByKey(members, contractKey, {
      condition: contractKey === 'TASK_COMPLETE'
        ? 'OC engine only (CLI engine strips this marker)'
        : 'always',
    })
  }

  return { members }
}

function expandOperationalWorkflow(entry) {
  const members = []
  if (Array.isArray(entry.members)) {
    for (const key of entry.members) {
      pushDefinitionByKey(members, key, 'member')
    }
  }
  if (Array.isArray(entry.contracts)) {
    for (const contractKey of entry.contracts) {
      pushContractByKey(members, contractKey)
    }
  }
  return { members }
}

function expandMetaWorkflow(entry) {
  const members = []
  if (Array.isArray(entry.members)) {
    for (const key of entry.members) {
      pushDefinitionByKey(members, key, 'member')
    }
  }
  if (entry.member_query) {
    const rows = defRepo.listAll(entry.member_query)
    for (const def of rows) {
      members.push(toMemberFromDefinition(def, 'member'))
    }
  }
  return { members }
}

// ─── member shape helpers ─────────────────────────────────────────────────

function pushDefinitionByKey(members, key, role, extra = {}) {
  if (!key) return
  const def = defRepo.findByKey(key)
  if (!def) {
    members.push({
      key,
      role,
      missing: true,
      ...extra,
    })
    return
  }
  members.push(toMemberFromDefinition(def, role, extra))
}

function pushContractByKey(members, contractKey, extra = {}) {
  const row = contractRepo.findActiveByKey(contractKey)
  if (!row) {
    members.push({
      key: `parser-contract/${contractKey.toLowerCase()}`,
      role: 'parser_contract',
      contract_key: contractKey,
      missing: true,
      ...extra,
    })
    return
  }
  const def = defRepo.findById(row.definition_id)
  if (!def) {
    members.push({
      key: `parser-contract/${contractKey.toLowerCase()}`,
      role: 'parser_contract',
      contract_key: contractKey,
      missing: true,
      ...extra,
    })
    return
  }
  members.push({
    ...toMemberFromDefinition(def, 'parser_contract', extra),
    contract_key: contractKey,
  })
}

function toMemberFromDefinition(def, role, extra = {}) {
  let versionNumber = null
  let sourcePath = null
  if (def.current_version_id) {
    const ver = defRepo.findVersionById(def.current_version_id)
    if (ver) {
      versionNumber = ver.version_number
      // Extract source_path from version metadata for direct file links
      try { sourcePath = ver.metadata_json ? JSON.parse(ver.metadata_json).source_path ?? null : null }
      catch { sourcePath = null }
    }
  }
  return {
    definition_id: def.id,
    key: def.key,
    title: def.title,
    type: def.definition_type,
    domain: def.owner_domain,
    status: def.status,
    current_version_number: versionNumber,
    source_path: sourcePath,
    role,
    missing: false,
    ...extra,
  }
}

// ─── evidence summary ─────────────────────────────────────────────────────

/**
 * Aggregate canonical evidence by (department_id, task_type) in a single
 * pass so listWorkflows() can attach per-workflow counts without an N+1
 * query storm. Task workflows are scoped by dept+task_type; operational
 * and meta workflows share a global evidence bucket keyed by workflow id,
 * reserved for future use (currently empty).
 *
 * Returned shape:
 *   {
 *     task: Map<`${dept}::${task_type}`, {
 *       attempts: number,
 *       failed: number,
 *       blocked: number,
 *       last_attempt_at: string | null,
 *       validation_pass: number,
 *       validation_fail: number,
 *       validation_not_evaluable: number,
 *     }>
 *   }
 *
 * Guarded: if the evidence tables are not yet seeded the whole index is
 * empty and toSummary() falls back to zero counts.
 */
function buildEvidenceIndex() {
  const index = { task: new Map() }
  let db
  try { db = getDb() } catch { return index }

  // os_attempts keyed by (department_id, task_type) resolved via task join.
  // task_type lives on tasks, not os_attempts, so we have to join through.
  let rows = []
  try {
    rows = db.prepare(`
      SELECT
        t.department_id AS department_id,
        t.task_type     AS task_type,
        oa.status       AS status,
        oa.finished_at  AS finished_at
      FROM os_attempts oa
      JOIN task_run_attempts tra ON tra.id = oa.source_id
      JOIN tasks t ON t.id = tra.task_id
      WHERE oa.source_type = 'task'
        AND t.department_id IS NOT NULL
        AND t.task_type IS NOT NULL
    `).all()
  } catch {
    return index
  }

  for (const row of rows) {
    const key = `${row.department_id}::${row.task_type}`
    let bucket = index.task.get(key)
    if (!bucket) {
      bucket = {
        attempts: 0,
        failed: 0,
        blocked: 0,
        last_attempt_at: null,
        validation_pass: 0,
        validation_fail: 0,
        validation_not_evaluable: 0,
      }
      index.task.set(key, bucket)
    }
    bucket.attempts++
    if (row.status === 'failed') bucket.failed++
    if (row.status === 'cancelled' || row.status === 'blocked') bucket.blocked++
    if (row.finished_at && (!bucket.last_attempt_at || row.finished_at > bucket.last_attempt_at)) {
      bucket.last_attempt_at = row.finished_at
    }
  }

  // Overlay validation_result counts. Same join path — os_validation_results
  // → os_attempts → task_run_attempts → tasks.
  let vrows = []
  try {
    vrows = db.prepare(`
      SELECT
        t.department_id AS department_id,
        t.task_type     AS task_type,
        vr.status       AS status
      FROM os_validation_results vr
      JOIN os_attempts oa ON oa.id = vr.attempt_id
      JOIN task_run_attempts tra ON tra.id = oa.source_id
      JOIN tasks t ON t.id = tra.task_id
      WHERE oa.source_type = 'task'
        AND t.department_id IS NOT NULL
        AND t.task_type IS NOT NULL
    `).all()
  } catch {
    return index
  }

  for (const row of vrows) {
    const key = `${row.department_id}::${row.task_type}`
    const bucket = index.task.get(key)
    if (!bucket) continue
    if (row.status === 'pass') bucket.validation_pass++
    else if (row.status === 'fail') bucket.validation_fail++
    else if (row.status === 'not_evaluable') bucket.validation_not_evaluable++
  }

  return index
}

function pickEvidenceForEntry(entry, evidenceIndex) {
  if (entry.category === 'task' && entry.department && entry.task_type) {
    const bucket = evidenceIndex.task.get(`${entry.department}::${entry.task_type}`)
    if (bucket) return bucket
  }
  return {
    attempts: 0,
    failed: 0,
    blocked: 0,
    last_attempt_at: null,
    validation_pass: 0,
    validation_fail: 0,
    validation_not_evaluable: 0,
  }
}

// ─── summary mapping ──────────────────────────────────────────────────────

function toSummary(entry, expanded, evidenceIndex) {
  const memberCount = expanded.members.filter((m) => !m.missing).length
  const missingCount = expanded.members.filter((m) => m.missing).length
  const evidence = pickEvidenceForEntry(entry, evidenceIndex ?? { task: new Map() })
  return {
    id: entry.id,
    category: entry.category,
    title: entry.title,
    emoji: entry.emoji,
    description: entry.description,
    department: entry.department ?? null,
    task_type: entry.task_type ?? null,
    execution_flow: entry.execution_flow ?? null,
    connections: entry.connections ?? [],
    member_count: memberCount,
    missing_count: missingCount,
    member_types: countMembersByType(expanded.members),
    evidence,
  }
}

function countMembersByType(members) {
  const counts = {}
  for (const m of members) {
    if (m.missing) continue
    counts[m.type] = (counts[m.type] ?? 0) + 1
  }
  return counts
}

export const _expandWorkflow = expandWorkflow
