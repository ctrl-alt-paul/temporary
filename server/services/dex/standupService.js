/**
 * @module dex/standupService
 * §04 §6 — stage-boundary standup post. Fires after every gate approval.
 * Templated (no LLM) — pulls shipped tasks + decisions from the stage just
 * completed and previews the first pending task in the new stage.
 *
 * Idempotent per (projectId, toStage) — repeated gate approvals (should not
 * happen given VALID_TRANSITIONS, but guarded anyway) do not duplicate the
 * chat message.
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §6
 */
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import * as sessionService from './sessionService.js'

/**
 * Post a stage standup. Safe to call multiple times for the same transition —
 * subsequent calls are no-ops.
 *
 * @param {string} projectId
 * @param {string} fromStage
 * @param {string} toStage
 * @returns {{status: 'posted'|'skipped', reason?: string, shipped?: number, risks?: number}}
 */
export function postStageStandup(projectId, fromStage, toStage) {
  if (!projectId || !fromStage || !toStage) {
    throw new Error('postStageStandup: projectId, fromStage, toStage all required')
  }

  if (hasStandupBeenPosted(projectId, toStage)) {
    return { status: 'skipped', reason: 'already_posted' }
  }

  const db = getDb()
  const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(projectId)
  if (!project) {
    return { status: 'skipped', reason: 'project_not_found' }
  }

  const shippedTasks = listShippedTasks(projectId, fromStage)
  const nextTask = findNextPendingTask(projectId, toStage)
  const risks = deriveRisks(shippedTasks)
  const stageCost = sumStageCost(shippedTasks)

  const body = render({
    projectName: project.name,
    fromStage,
    toStage,
    shippedTasks,
    stageCost,
    risks,
    nextTask,
  })

  const session = sessionService.ensureProjectSession(projectId)
  sessionService.addMessage(session.id, {
    role: 'dex',
    body,
    meta_json: JSON.stringify({
      kind: 'stage_standup',
      from_stage: fromStage,
      to_stage: toStage,
    }),
  })

  logAudit(
    db,
    'STAGE_STANDUP',
    'project',
    projectId,
    projectId,
    `Stage standup: ${fromStage} → ${toStage}`,
    {
      from_stage: fromStage,
      to_stage: toStage,
      shipped: shippedTasks.length,
      risks: risks.length,
    },
    'dex',
  )

  return { status: 'posted', shipped: shippedTasks.length, risks: risks.length }
}

// ─── Data ─────────────────────────────────────────────────────────────────

function hasStandupBeenPosted(projectId, toStage) {
  const row = getDb().prepare(`
    SELECT id FROM audit_log
    WHERE event_type = 'STAGE_STANDUP'
      AND project_id = ?
      AND json_extract(metadata_json, '$.to_stage') = ?
    LIMIT 1
  `).get(projectId, toStage)
  return !!row
}

function listShippedTasks(projectId, fromStage) {
  // tasks.status enum is 'done' (set by taskRepo.markDone). Earlier 'completed'
  // filter never matched any row → "Shipped: 0 tasks" forever (concern #006).
  return getDb().prepare(`
    SELECT id, title, task_type, department_id, completed_at
    FROM tasks
    WHERE project_id = ? AND stage = ? AND status = 'done'
    ORDER BY completed_at ASC
  `).all(projectId, fromStage)
}

function findNextPendingTask(projectId, toStage) {
  return getDb().prepare(`
    SELECT id, title, task_type, department_id, estimated_duration_min
    FROM tasks
    WHERE project_id = ? AND stage = ? AND status IN ('queued', 'scheduled')
    ORDER BY priority DESC, created_at ASC
    LIMIT 1
  `).get(projectId, toStage)
}

function deriveRisks(shippedTasks) {
  // Pull risk signals from the latest attempt's decision_json for each task.
  // A task is flagged when the attempt ran at its effective floor (no more
  // downgrade headroom) or was resolved via a quality-floor veto override.
  const risks = []
  const stmt = getDb().prepare(`
    SELECT decision_json FROM task_run_attempts
    WHERE task_id = ? AND decision_json IS NOT NULL
    ORDER BY started_at DESC LIMIT 1
  `)
  for (const task of shippedTasks) {
    const row = stmt.get(task.id)
    if (!row?.decision_json) continue
    try {
      const decision = JSON.parse(row.decision_json)
      if (decision?.override?.type === 'ceo_forced') {
        risks.push(`Task "${task.title}" ran under a CEO override of a quality-floor veto`)
        continue
      }
      const chosenTier = decision?.chosen?.tier
      if (chosenTier != null && chosenTier === decision?.effective_floor) {
        risks.push(`Task "${task.title}" ran at tier floor (${chosenTier})`)
      }
    } catch {
      // Malformed decision_json — skip silently; audit log is the source of truth.
    }
  }
  return risks
}

function sumStageCost(shippedTasks) {
  // §11 wires real cost_usd per attempt; until then the column is null. Sum
  // defensively — always a number, zero when unknown.
  if (shippedTasks.length === 0) return 0
  const ids = shippedTasks.map(t => t.id)
  const placeholders = ids.map(() => '?').join(',')
  const row = getDb().prepare(`
    SELECT COALESCE(SUM(cost_usd), 0) as total
    FROM task_run_attempts
    WHERE task_id IN (${placeholders})
  `).get(...ids)
  return row?.total || 0
}

// ─── Render ───────────────────────────────────────────────────────────────

function render({ projectName, fromStage, toStage, shippedTasks, stageCost, risks, nextTask }) {
  const lines = []
  lines.push(`## Stage standup — ${fromStage} complete → ${toStage}`)
  lines.push(`Project: **${projectName}**`)
  lines.push('')
  const shippedLine = shippedTasks.length === 0
    ? '- Shipped: 0 tasks'
    : `- Shipped: ${shippedTasks.length} task(s) (${shippedTasks.map(t => t.title).join(', ')})`
  lines.push(shippedLine)
  lines.push(`- Cost: $${stageCost.toFixed(2)}`)
  if (risks.length === 0) {
    lines.push('- Risks flagged: none')
  } else {
    lines.push('- Risks flagged:')
    for (const r of risks) lines.push(`  - ${r}`)
  }
  if (nextTask) {
    const duration = nextTask.estimated_duration_min ?? '?'
    lines.push(`- Next: ${nextTask.title} (${nextTask.department_id || 'unknown'}, est ${duration}m)`)
  } else {
    lines.push(`- Next: (no pending tasks in ${toStage})`)
  }
  return lines.join('\n')
}

export const __test__ = { hasStandupBeenPosted, render, deriveRisks }
