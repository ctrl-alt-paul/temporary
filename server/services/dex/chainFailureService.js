/**
 * @module dex/chainFailureService
 * Phase 3b — scheduler upstream-failure handling.
 *
 * When workQueueService.markFailed pauses downstream rows, this service
 * builds the CEO-facing brief (alternatives list + action buttons) and
 * emits the PLAN_CHAIN_PAUSED audit that the notification dispatcher
 * projects to Telegram + app + chat.
 *
 * Also owns resumeDownstream — the helper both retry_failed_task and
 * skip_failed_task use to flip paused_upstream_failed rows back to
 * scheduled.
 *
 * Plan: /home/paul/.claude/plans/purrfect-finding-hinton.md
 */
import { randomUUID } from 'crypto'
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import { roleForDepartment } from '../../constants/specialistMap.js'
import * as agentConfigService from '../agentConfigService.js'
import * as sessionService from './sessionService.js'
import * as taskRepo from '../../repos/taskRepo.js'

/**
 * Build + deliver the CEO-facing pause brief.
 * Called from workQueueService.markFailed inside the transaction-wrapped
 * cascade; never throws (failures logged to console, never break the
 * underlying markFailed).
 *
 * @param {object} params
 * @param {string} params.failedRowId            work_queue row id
 * @param {string} params.failedTaskId           tasks.id
 * @param {string} params.projectId
 * @param {string} params.planId
 * @param {string} params.lastError              error text from markFailed
 * @param {number} params.pausedCount            how many downstream rows paused
 * @returns {{status: 'posted'|'skipped', reason?: string}}
 */
export function emitChainPaused({ failedRowId, failedTaskId, projectId, planId, lastError, pausedCount }) {
  if (!failedRowId || !failedTaskId || !projectId || !planId) {
    return { status: 'skipped', reason: 'missing_required_params' }
  }

  const db = getDb()
  // tasks has no role_override column — it's a runtime property on
  // synthesised review-plan tasks only. For persisted tasks the role
  // always comes from roleForDepartment(department_id).
  const task = db.prepare(
    'SELECT id, title, department_id, stage, engine_override, model_override FROM tasks WHERE id = ?',
  ).get(failedTaskId)
  if (!task) {
    return { status: 'skipped', reason: 'task_not_found' }
  }

  const project = db.prepare('SELECT id, name, stage FROM projects WHERE id = ?').get(projectId)
  const projectName = project?.name || projectId

  const role = roleForDepartment(task.department_id)
  const latestAttempt = db.prepare(`
    SELECT engine_used, model_used, decision_json
      FROM task_run_attempts
     WHERE task_id = ?
     ORDER BY started_at DESC LIMIT 1
  `).get(failedTaskId)

  const currentDecision = deriveCurrentDecision(task, latestAttempt)
  const alternatives = role ? buildAlternatives({
    role,
    currentEngine: currentDecision.engine,
    currentModel: currentDecision.model,
    currentTier: currentDecision.tier,
  }) : []

  const body = composeChainPausedMessage({
    failedTask: task,
    projectName,
    projectStage: project?.stage || task.stage,
    lastError: lastError || '(no message)',
    currentDecision,
    alternatives,
    pausedCount,
    planId,
  })

  // 1. Dex-role chat message — rich actionable brief with the alternatives
  //    table. VALID_ROLES = ['ceo', 'dex', 'system']; 'dex' is the only
  //    non-CEO choice.
  try {
    const session = sessionService.ensureProjectSession(projectId)
    sessionService.addMessage(session.id, {
      role: 'dex',
      body,
      meta_json: JSON.stringify({
        kind: 'chain_paused',
        failed_task_id: failedTaskId,
        plan_id: planId,
        paused_count: pausedCount,
      }),
    })
  } catch (e) {
    console.warn('[chainFailure] chat write failed:', e.message)
  }

  // 2. Audit — notification dispatcher projects this to plan.chain_paused
  //    on app + telegram + chat (separate assistant-role post).
  const message = `Chain paused — ${task.title} failed${pausedCount > 0 ? `, ${pausedCount} downstream task(s) paused` : ''}`
  logAudit(
    db,
    'PLAN_CHAIN_PAUSED',
    'dex_plan',
    planId,
    projectId,
    message,
    {
      failed_row_id: failedRowId,
      failed_task_id: failedTaskId,
      failed_task_title: task.title,
      project_name: projectName,
      last_error: lastError,
      paused_count: pausedCount,
      current_engine: currentDecision.engine,
      current_model: currentDecision.model,
      current_tier: currentDecision.tier,
      alternatives_count: alternatives.length,
    },
    'dex',
  )

  return { status: 'posted' }
}

/**
 * Return (engine, model, tier) triples viable for the specialist's role,
 * excluding the current combo. Upgrades (higher capability = lower tier
 * number) ranked first, laterals second.
 *
 * Note: tiers in agentConfig are tier-numbered low=stronger (tier 1 =
 * top) per Phase E convention.
 */
export function buildAlternatives({ role, currentEngine, currentModel, currentTier }) {
  if (!role) return []
  const ladder = agentConfigService.getTiers(role) || []
  return ladder
    .filter(entry => !(entry.engine === currentEngine && entry.model === currentModel))
    .map(entry => ({
      tier: entry.tier,
      engine: entry.engine,
      model: entry.model ?? null,
      label: labelFor(entry.tier, currentTier),
    }))
    .sort((a, b) => {
      // Upgrades first (lower tier number = stronger), then laterals
      if (a.tier !== b.tier) return a.tier - b.tier
      return 0
    })
}

function labelFor(candidateTier, currentTier) {
  if (candidateTier == null || currentTier == null) return 'Alternative'
  if (candidateTier < currentTier) return 'Higher capability (stronger tier)'
  if (candidateTier === currentTier) return 'Same tier, different provider'
  return 'Lower capability (cheaper)'
}

/**
 * Flip all paused_upstream_failed rows in a plan with plan_sequence >
 * fromSeq back to scheduled. Called by retry_failed_task AND
 * skip_failed_task — both want the same downstream unblock.
 *
 * @param {string} planId
 * @param {number} fromSeq
 * @returns {number} rows updated
 */
export function resumeDownstream(planId, fromSeq) {
  if (!planId) return 0
  const db = getDb()
  const result = db.prepare(`
    UPDATE work_queue
       SET status = 'scheduled', updated_at = datetime('now')
     WHERE plan_id = ?
       AND plan_sequence > ?
       AND status = 'paused_upstream_failed'
  `).run(planId, fromSeq ?? -1)
  return result.changes
}

/**
 * Render the chain-paused message body. Kept as a pure function so tests
 * can snapshot-assert the output shape.
 */
export function composeChainPausedMessage({
  failedTask,
  projectName,
  projectStage,
  lastError,
  currentDecision,
  alternatives,
  pausedCount,
  planId,
}) {
  const lines = []
  lines.push(`**Chain paused — ${failedTask.title} failed**`)
  lines.push('')
  lines.push(`Project: ${projectName}`)
  if (projectStage) lines.push(`Stage: ${projectStage}`)
  lines.push(`Last error: \`${lastError}\``)
  lines.push('')
  lines.push(`**What it was running on:** ${currentDecision.engine ?? '—'} / ${currentDecision.model ?? '—'}${currentDecision.tier != null ? ` (tier ${currentDecision.tier})` : ''}`)
  lines.push('')
  if (alternatives.length > 0) {
    lines.push('**Alternatives:**')
    lines.push('')
    lines.push('| Tier | Engine | Model | Notes |')
    lines.push('|---|---|---|---|')
    for (const alt of alternatives) {
      lines.push(`| ${alt.tier ?? '—'} | ${alt.engine} | ${alt.model ?? '—'} | ${alt.label} |`)
    }
    lines.push('')
  }
  const downstreamClause = pausedCount > 0
    ? `**${pausedCount} downstream task(s) are paused.**`
    : '**No downstream tasks (this was the last row in the plan).**'
  lines.push(`${downstreamClause} Pick an action:`)
  lines.push('')
  lines.push(`- \`retry_failed_task(task_id="${failedTask.id}")\` — try again as-is`)
  if (alternatives.length > 0) {
    const first = alternatives[0]
    lines.push(`- \`retry_failed_task(task_id="${failedTask.id}", engine="${first.engine}", model="${first.model ?? ''}")\` — try with an alternative (example above)`)
  }
  lines.push(`- \`skip_failed_task(task_id="${failedTask.id}")\` — skip this task, continue the chain`)
  lines.push(`- \`cancel_plan(plan_id="${planId}")\` — cancel the whole chain`)
  return lines.join('\n')
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function deriveCurrentDecision(task, latestAttempt) {
  // Prefer decision_json (canonical Phase E source) → fall back to
  // task.engine_override/model_override → fall back to the raw attempt
  // columns.
  let tier = null
  let engine = task.engine_override || null
  let model = task.model_override || null
  if (latestAttempt?.decision_json) {
    try {
      const decision = JSON.parse(latestAttempt.decision_json)
      tier = decision?.chosen?.tier ?? null
      engine = engine || decision?.chosen?.engine || null
      model = model || decision?.chosen?.model || null
    } catch {
      /* decision_json malformed — fall back */
    }
  }
  if (latestAttempt?.engine_used && !engine) engine = latestAttempt.engine_used
  if (latestAttempt?.model_used && !model) model = latestAttempt.model_used
  return { engine, model, tier }
}

/**
 * CEO action — retry a failed task.
 *
 * Flow:
 * 1. Validate: task exists, latest work_queue row is 'failed'. If engine/model
 *    provided, validate the combo is one of agentConfigService.getTiers(role).
 * 2. Optionally overwrite engine_override + model_override on the task.
 * 3. Reset tasks.status='queued' (clear status_reason, completed_at,
 *    validation_attempts) so taskService.startTask's guard accepts the new
 *    dispatch. Mirrors taskRepo.reopen.
 * 4. Insert a fresh work_queue row inheriting the failed row's
 *    plan_id + plan_sequence + depends_on_job_id + task context. retry_count
 *    is set to max_retries so any subsequent dispatcher failure hits
 *    markFailed immediately — no fresh 3-attempt budget.
 * 5. Resume all paused_upstream_failed downstream rows.
 * 6. Audit TASK_RETRY_REQUESTED.
 *
 * @param {string} taskId
 * @param {{ engine?: string|null, model?: string|null, actor?: string }} opts
 * @returns {{status: string, new_work_queue_id: string, resumed_downstream: number}}
 */
export function retryFailedTask(taskId, opts = {}) {
  if (!taskId) throw new Error('retryFailedTask: taskId required')
  const { engine = null, model = null, actor = 'ceo' } = opts

  const db = getDb()
  const task = db.prepare(
    'SELECT id, project_id, department_id, engine_override, model_override, title, description, stage, priority, task_type FROM tasks WHERE id = ?',
  ).get(taskId)
  if (!task) throw new Error(`retryFailedTask: task not found: ${taskId}`)

  const failedRow = db.prepare(`
    SELECT * FROM work_queue
     WHERE task_id = ? AND status = 'failed'
     ORDER BY created_at DESC LIMIT 1
  `).get(taskId)
  if (!failedRow) throw new Error(`retryFailedTask: no failed work_queue row for task: ${taskId}`)

  // Validate engine/model combo against the specialist's tier ladder.
  if (engine || model) {
    if (!engine || !model) throw new Error('retryFailedTask: engine and model must be provided together')
    const role = roleForDepartment(task.department_id)
    const ladder = role ? (agentConfigService.getTiers(role) || []) : []
    const valid = ladder.some(entry => entry.engine === engine && (entry.model ?? null) === (model ?? null))
    if (!valid) {
      throw new Error(`retryFailedTask: invalid engine/model combo (${engine}/${model}) for role ${role || '<none>'}`)
    }
    taskRepo.updateFields(taskId, { engine_override: engine, model_override: model })
  }

  // Reset the task itself so startTask accepts the new dispatch (pattern
  // copied from taskRepo.reopen). Don't use reopen() directly — it also
  // resets engine_override under certain conditions.
  taskRepo.updateFields(taskId, {
    status: 'queued',
    status_reason: null,
    completed_at: null,
    validation_attempts: 0,
  })

  // Insert the new work_queue row, inheriting the plan chain. max_retries
  // mirrors the failed row; retry_count starts at max_retries so a
  // subsequent dispatcher failure is terminal.
  const newId = randomUUID()
  const maxRetries = failedRow.max_retries ?? 3
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO work_queue (
      id, type, project_id, task_id, title, description,
      priority, status, schedule_type, scheduled_at, timezone,
      estimated_duration_min, budget_cap_usd, model_override,
      plan_id, plan_sequence, depends_on_job_id,
      config_json, next_run_at, max_retries, retry_count,
      created_at, updated_at, created_by
    ) VALUES (
      ?, 'task', ?, ?, ?, NULL,
      ?, 'queued', 'once', ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?
    )
  `).run(
    newId,
    failedRow.project_id,
    taskId,
    failedRow.title,
    failedRow.priority || 'medium',
    failedRow.scheduled_at || null,
    failedRow.timezone || 'Australia/Brisbane',
    failedRow.estimated_duration_min ?? 30,
    failedRow.budget_cap_usd ?? null,
    engine || failedRow.model_override || null, // model_override on the row carries model only; engine is a task-level pin (see applySmokePins pattern)
    failedRow.plan_id,
    failedRow.plan_sequence,
    failedRow.depends_on_job_id,
    failedRow.config_json,
    now,
    maxRetries,
    maxRetries, // Critical — retry_count pre-set to max so re-failure is terminal.
    now,
    now,
    actor,
  )

  const resumedCount = resumeDownstream(failedRow.plan_id, failedRow.plan_sequence ?? -1)

  logAudit(
    db,
    'TASK_RETRY_REQUESTED',
    'task',
    taskId,
    failedRow.project_id,
    `Retry requested${engine ? ` with override ${engine}/${model}` : ' (as-is)'}`,
    {
      task_id: taskId,
      task_title: task.title,
      prev_work_queue_id: failedRow.id,
      new_work_queue_id: newId,
      chose_overrides: engine ? { engine, model } : null,
      prev_error: failedRow.error || null,
      resumed_downstream: resumedCount,
      plan_id: failedRow.plan_id,
    },
    actor,
  )

  return { status: 'retry_requested', new_work_queue_id: newId, resumed_downstream: resumedCount }
}

/**
 * CEO action — skip a failed task. The task is marked done-with-reason so
 * the plan-gate check (predecessor must be tasks.status='done') unblocks
 * the next row. No retry is queued.
 *
 * @param {string} taskId
 * @param {{ rationale?: string, actor?: string }} opts
 * @returns {{status: string, resumed_downstream: number}}
 */
export function skipFailedTask(taskId, opts = {}) {
  if (!taskId) throw new Error('skipFailedTask: taskId required')
  const { rationale = '', actor = 'ceo' } = opts

  const db = getDb()
  const task = db.prepare('SELECT id, project_id, title FROM tasks WHERE id = ?').get(taskId)
  if (!task) throw new Error(`skipFailedTask: task not found: ${taskId}`)

  const failedRow = db.prepare(`
    SELECT * FROM work_queue
     WHERE task_id = ? AND status = 'failed'
     ORDER BY created_at DESC LIMIT 1
  `).get(taskId)
  if (!failedRow) throw new Error(`skipFailedTask: no failed work_queue row for task: ${taskId}`)

  // Critical: flip tasks.status='done' + status_reason so planGate's
  // "prev.t_status === 'done'" check unblocks the next row. Don't use
  // taskRepo.markDone — it NULLs status_reason.
  const reason = rationale
    ? `skipped_after_failure: ${rationale}`
    : 'skipped_after_failure'
  taskRepo.updateFields(taskId, {
    status: 'done',
    status_reason: reason,
    completed_at: new Date().toISOString(),
  })

  const resumedCount = resumeDownstream(failedRow.plan_id, failedRow.plan_sequence ?? -1)

  logAudit(
    db,
    'TASK_SKIPPED_AFTER_FAILURE',
    'task',
    taskId,
    failedRow.project_id,
    `Task skipped after failure: ${task.title}`,
    {
      task_id: taskId,
      task_title: task.title,
      failed_work_queue_id: failedRow.id,
      rationale: rationale || null,
      prev_error: failedRow.error || null,
      resumed_downstream: resumedCount,
      plan_id: failedRow.plan_id,
    },
    actor,
  )

  return { status: 'skipped', resumed_downstream: resumedCount }
}

export const __test__ = { buildAlternatives, resumeDownstream, composeChainPausedMessage, deriveCurrentDecision, retryFailedTask, skipFailedTask }
