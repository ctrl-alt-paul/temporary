/**
 * Deliverable creation + validation-json updates.
 *
 * createDeliverable stores the agent's final output, transitions the task
 * to pending_review/review, and runs the auto-approve decision (which
 * delegates to reviewDeliverable for the actual state machine + gate
 * side-effects). Known issue: the auto-advance gate logic inside the
 * auto-approve branch entangles concerns #01/#02/#03 — tracked in
 * docs/audit/open-issues.md for consolidation.
 *
 * Extracted from orchestratorService.js as part of M2 refactor (2026-04-20).
 * @module server/services/orchestrator/deliverables
 */
import { getDb } from '../../db/sqlite.js'
import { randomUUID } from 'crypto'
import { logAudit } from '../../utils/audit.js'
import { resolveApproval, resolveWireframeMode } from '../stageSettingsService.js'
import { directAdvance } from '../gateService.js'
import * as authorityService from '../dex/authorityService.js'
import { updateProjectIndex } from '../projectService.js'
import { NotFoundError, ValidationError, ConflictError } from '../../utils/errors.js'
import { getDeliverable } from './getters.js'
import { reviewDeliverable } from './deliverableReview.js'

export function createDeliverable(params) {
  const db = getDb()
  const { task_id, project_id, department_id, content, summary, model_used, session_key, tokens_input, tokens_output, cost_usd, files_json, validation_json } = params

  // Check for existing active deliverable
  const existing = db.prepare('SELECT id FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').get(task_id)
  if (existing) throw new ConflictError('Task already has a deliverable')

  // Remove any archived (soft-deleted) deliverables for this task — task_id has UNIQUE constraint
  db.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NOT NULL').run(task_id)

  // Check task exists and is in a valid state for deliverable creation
  const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get(task_id)
  if (!task) throw new NotFoundError('Task', task_id)
  if (task.status === 'done') throw new ValidationError('Task is already done')
  if (task.status === 'queued') throw new ValidationError('Task has not been started yet')

  const id = randomUUID()
  db.prepare(`
    INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, summary, model_used, session_key, tokens_input, tokens_output, cost_usd, files_json, validation_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', datetime('now'))
  `).run(id, task_id, project_id, department_id || null, content, summary || null, model_used || null, session_key || null, tokens_input || 0, tokens_output || 0, cost_usd || 0, files_json || null, validation_json || null)

  // Move task to pending_review (for engineering with validation) or review (for others)
  const taskFull = db.prepare('SELECT department_id, stage, task_type FROM tasks WHERE id = ?').get(task_id)
  const isEngineeringBuild = taskFull?.department_id === 'engineering' && taskFull?.stage === 'build'
  const newStatus = isEngineeringBuild ? 'pending_review' : 'review'
  db.prepare(`UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(newStatus, task_id)

  logAudit(db, 'DELIVERABLE_CREATED', 'task_deliverable', id, project_id,
    `Deliverable created for task: ${params.title || task_id}`,
    { task_id, task_title: params.title || null, stage: taskFull?.stage || null, department_id, model_used, tokens_input, tokens_output, cost_usd }
  )

  // Extract published URL from launch-stage deliverables
  if (taskFull?.stage === 'launch' && content) {
    const urlMatch = content.match(/https?:\/\/[\w-]+\.here\.now\/[^\s)"]*/)
    if (urlMatch) {
      // Strip trailing non-URL chars (backticks, periods from markdown formatting)
      const cleanUrl = urlMatch[0].replace(/[`.,;:!?]+$/, '').replace(/\/+$/, '')
      db.prepare("UPDATE projects SET published_url = ?, updated_at = datetime('now') WHERE id = ?").run(cleanUrl, project_id)
      logAudit(db, 'PUBLISHED_URL_SET', 'project', project_id, project_id,
        `Published URL set: ${cleanUrl}`,
        { url: cleanUrl, task_id, source: 'deliverable' }
      )
    }
  }

  // Auto-approve decision (phase-e/01 §2 + spec 08 §6.2):
  //   wireframe tasks: wireframe_mode ('auto' = auto-approve)
  //   all others: resolveApproval consults authority_rules first —
  //     if CEO has granted Dex `approve_deliverable_when_stage_manual`
  //     for this project, stage=manual is overridden. force_manual is a
  //     strict hard-lock that cannot be overridden. Otherwise stage
  //     setting wins (auto → auto-approve, manual → queue CEO).
  const stageApproval = taskFull
    ? resolveApproval({ projectId: project_id, stage: taskFull.stage })
    : null
  const shouldAutoApprove = taskFull && (
    taskFull.task_type === 'wireframe'
      ? resolveWireframeMode({ projectId: project_id }) === 'auto'
      : stageApproval?.decision === 'auto'
  )
  if (shouldAutoApprove) {
    logAudit(db, 'AUTO_APPROVED', 'task_deliverable', id, project_id,
      `Deliverable auto-approved for task: ${params.title || task_id}`,
      { task_id, task_title: params.title || null, stage: taskFull.stage, approved_by: 'dex', auto_approved: true }
    )
    reviewDeliverable(id, 'approved', `Auto-approved (stage: ${taskFull.stage})`, { approvedBy: 'dex', autoApproved: true, stage: taskFull.stage, taskTitle: params.title || null })

    // Check if all tasks in this stage are now done — if so, auto-advance the gate.
    // EXCEPTION: QA (test stage) tasks must NOT auto-advance here.
    // The pipeline runner calls processQaCompletion() AFTER this returns,
    // which handles routing (fix tasks, pause, or continue to next stage).
    // If we advance here, the gate fires before bugs are routed — critical race condition.
    const isQaTask = taskFull.department_id === 'qa'
    if (!isQaTask) {
      // Only advance when the task's stage matches the project's current
      // stage — guards against late/duplicate approvals triggering a
      // second stage jump (Gloworm 2.3 safety fix).
      const project = db.prepare('SELECT stage FROM projects WHERE id = ?').get(project_id)
      if (project?.stage === taskFull.stage) {
        const stageTasks = db.prepare(
          'SELECT status FROM tasks WHERE project_id = ? AND stage = ?'
        ).all(project_id, taskFull.stage)
        const allDone = stageTasks.length > 0 && stageTasks.every(t => t.status === 'done')
        if (allDone) {
          // Gate advance is a separate authority from deliverable approve.
          // Stage-auto implicitly allows advance (coupled by convention).
          // Stage-manual requires `approve_gate` authority for the project.
          const gateAuth = authorityService.resolve({
            action: 'approve_gate', projectId: project_id, role: 'dex',
          })
          const gateAllowed = resolveApproval({ projectId: project_id, stage: taskFull.stage }).decision === 'auto' || gateAuth.resolution === 'auto'
          if (!gateAllowed) {
            console.log(`[Orchestrator] All stage tasks done, but approve_gate authority=${gateAuth.resolution} — queueing CEO instead of auto-advance`)
          } else {
            directAdvance(project_id, 'Auto-advanced: all stage tasks complete')
              .then(advResult => {
                if (advResult.ok) {
                  updateProjectIndex(project_id)
                  logAudit(db, 'AUTO_ADVANCED', 'project', project_id, project_id,
                    `Stage auto-advanced: ${advResult.fromStage} -> ${advResult.toStage}`,
                    { fromStage: advResult.fromStage, toStage: advResult.toStage, authority: gateAuth.matched_via }
                  )
                }
              })
              .catch(e => console.error('[Orchestrator] Auto-advance failed:', e.message))
          }
        }
      } else {
        console.log(`[Orchestrator] captureDeliverable auto-advance skipped: task stage "${taskFull.stage}" ≠ project stage "${project?.stage}"`)
      }
    }
    return getDeliverable(id)
  }
  return getDeliverable(id)
}

/** Update deliverable with validation results and file manifest. */
export function updateDeliverableValidation(taskId, filesJson, validationJson) {
  const db = getDb()
  db.prepare(`
    UPDATE task_deliverables SET files_json = ?, validation_json = ? WHERE task_id = ?
  `).run(
    typeof filesJson === 'string' ? filesJson : JSON.stringify(filesJson),
    typeof validationJson === 'string' ? validationJson : JSON.stringify(validationJson),
    taskId
  )
}
