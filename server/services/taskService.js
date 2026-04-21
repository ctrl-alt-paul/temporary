/**
 * Task service — CRUD, status transitions, and queries.
 * Adapted from OPS taskService patterns for our SQLite backend.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { logAudit } from '../utils/audit.js'
import * as taskRepo from '../repos/taskRepo.js'
import * as attemptRepo from '../repos/attemptRepo.js'
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js'
import { findPendingGateAdvance } from '../repos/auditRepo.js'

// Valid status transitions.
// Phase E adds paused_quality_floor (§01 §3) and paused_credits (§03 §7.2) — a
// specialist veto (quality-floor) or exhausted credits halts dispatch and
// hands off to a 3-option CEO resolution in chat.
const VALID_TRANSITIONS = {
  queued:       ['in_progress', 'manual_in_progress', 'paused_quality_floor', 'paused_credits'],
  in_progress:  ['validating', 'review', 'blocked', 'queued', 'done', 'paused_quality_floor', 'paused_credits'],
  validating:   ['in_progress', 'pending_review', 'blocked', 'queued'],
  pending_review: ['done', 'in_progress', 'queued'],
  review:       ['done', 'in_progress', 'queued'],
  blocked:      ['queued', 'in_progress'],
  manual_in_progress: ['done', 'queued'],
  done:         ['queued'],
  paused_quality_floor: ['queued', 'in_progress', 'blocked', 'paused_credits'],
  paused_credits: ['queued', 'in_progress', 'blocked', 'paused_quality_floor'],
}

const VALID_STATUSES = [
  'queued', 'in_progress', 'manual_in_progress', 'validating', 'pending_review',
  'review', 'blocked', 'done', 'paused_quality_floor', 'paused_credits',
]
const VALID_PRIORITIES = ['low', 'medium', 'high', 'critical']
const VALID_TASK_TYPES = ['scaffolding', 'feature', 'integration', 'assessment', 'readme']

// ─── Create ─────────────────────────────────────────────────────────────

export function createTask(params) {
  const db = getDb()
  const id = randomUUID()
  const {
    project_id, department_id, title, description,
    stage, priority, token_estimate, task_type, depends_on, sort_order,
    // Optional overrides for special cases (retroactive tasks, QA rounds)
    status: statusOverride, engine_override, completed_at, qa_round,
    // L5: QA-generated fix task marker — points to the QA task whose report
    // produced this fix. Used by scheduler/checkPlanGate to permit an
    // earlier-stage dispatch when project.stage has moved past task.stage.
    qa_fix_of,
  } = params

  if (!project_id || !title || !stage) {
    throw new ValidationError('project_id, title, and stage are required')
  }

  const type = VALID_TASK_TYPES.includes(task_type) ? task_type : 'feature'
  const depsJson = Array.isArray(depends_on) ? JSON.stringify(depends_on) : depends_on || null
  const status = statusOverride && VALID_STATUSES.includes(statusOverride) ? statusOverride : 'queued'

  db.prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, token_estimate, task_type, depends_on, sort_order, engine_override, completed_at, qa_round, qa_fix_of, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `).run(
    id, project_id, department_id || null, title,
    description || null, stage, status, priority || 'medium',
    token_estimate || null, type, depsJson, sort_order ?? null,
    engine_override || null, completed_at || null, qa_round ?? 1,
    qa_fix_of || null,
  )

  logAudit(db, 'TASK_CREATED', 'task', id, project_id, `Task created: ${title}`, { department_id, stage, task_type: type })

  return getTask(id)
}

// ─── Read ───────────────────────────────────────────────────────────────

export function getTask(id) {
  return taskRepo.findById(id)
}

export function listTasks(filters = {}) {
  const db = getDb()
  const clauses = []
  const params = []

  if (filters.project_id) {
    clauses.push('t.project_id = ?')
    params.push(filters.project_id)
  }
  if (filters.department_id) {
    clauses.push('t.department_id = ?')
    params.push(filters.department_id)
  }
  if (filters.status) {
    clauses.push('t.status = ?')
    params.push(filters.status)
  }
  if (filters.stage) {
    clauses.push('t.stage = ?')
    params.push(filters.stage)
  }
  if (filters.priority) {
    clauses.push('t.priority = ?')
    params.push(filters.priority)
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''

  return db.prepare(`
    SELECT t.*, d.name as department_name, p.name as project_name
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    LEFT JOIN projects p ON p.id = t.project_id
    ${where}
    ORDER BY
      COALESCE(t.sort_order, 999) ASC,
      CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
      t.created_at ASC
  `).all(...params)
}

// ─── Concurrent Task Guard ──────────────────────────────────────────────

/**
 * Check if a project has any active task (in_progress or validating).
 * Returns the active task if one exists, null otherwise.
 */
export function getActiveTask(projectId) {
  return taskRepo.findActiveByProject(projectId) || null
}

/**
 * Get the next runnable task for a project+stage (by sort_order).
 * Returns the first queued task in sort_order, or null if none.
 * For build stage, only the next task in sequence can be run.
 */
export function getNextRunnableTask(projectId, stage) {
  return taskRepo.findNextRunnable(projectId, stage) || null
}

/**
 * Start a task — transitions to in_progress with concurrent task guard.
 * Throws if another task is already active on this project.
 */
export function startTask(taskId) {
  const task = getTask(taskId)
  if (!task) throw new NotFoundError('Task', taskId)
  if (task.status !== 'queued') throw new ValidationError(`Cannot start task in '${task.status}' status`)

  const active = getActiveTask(task.project_id)
  if (active) {
    throw new ConflictError(`Cannot start task: "${active.title}" is already ${active.status} on this project`)
  }

  return transitionTask(taskId, 'in_progress')
}

// ─── Update ─────────────────────────────────────────────────────────────

export function updateTask(id, updates) {
  const task = getTask(id)
  if (!task) return null

  // Only allow editing queued tasks (in_progress+ are locked)
  const editableFields = ['title', 'description', 'department_id', 'stage', 'priority', 'token_estimate', 'task_type', 'depends_on', 'sort_order', 'engine_override', 'model_override']
  // These can be updated at any status (set by system during execution)
  const systemFields = ['token_actual', 'model_used', 'validation_attempts']
  const allowed = task.status === 'queued' ? [...editableFields, ...systemFields] : systemFields
  const filtered = {}

  for (const [key, value] of Object.entries(updates)) {
    if (allowed.includes(key)) {
      filtered[key] = key === 'depends_on' && Array.isArray(value) ? JSON.stringify(value) : value
    }
  }

  if (Object.keys(filtered).length === 0) return getTask(id)

  taskRepo.updateFields(id, filtered)
  return getTask(id)
}

/**
 * Increment validation attempts counter for a task.
 */
export function incrementValidationAttempts(taskId) {
  taskRepo.incrementValidationAttempts(taskId)
  return getTask(taskId)
}

// ─── Status Transitions ─────────────────────────────────────────────────

export function transitionTask(id, newStatus) {
  const db = getDb()
  const task = getTask(id)
  if (!task) throw new NotFoundError('Task', id)

  if (!VALID_STATUSES.includes(newStatus)) {
    throw new ValidationError(`Invalid status: ${newStatus}`)
  }

  const allowed = VALID_TRANSITIONS[task.status] || []
  if (!allowed.includes(newStatus)) {
    throw new ValidationError(`Cannot transition from '${task.status}' to '${newStatus}'`)
  }

  if (newStatus === 'done') {
    taskRepo.markDone(id)
  } else if (newStatus === 'queued') {
    taskRepo.updateFields(id, { status: 'queued', status_reason: null })
  } else {
    taskRepo.updateStatus(id, newStatus)
  }

  const statusLabels = {
    queued: 'Queued', in_progress: 'In Progress', validating: 'Validating',
    pending_review: 'Pending Review', review: 'In Review',
    blocked: 'Blocked', done: 'Done',
    paused_quality_floor: 'Paused (quality floor)',
    paused_credits: 'Paused (credits)',
    manual_in_progress: 'In Progress (manual)',
  }
  logAudit(db, 'TASK_STATUS_CHANGED', 'task', id, task.project_id,
    `${task.title}: ${statusLabels[task.status]} → ${statusLabels[newStatus]}`,
    { from: task.status, to: newStatus, task_title: task.title, stage: task.stage }
  )

  return getTask(id)
}

// ─── Delete ─────────────────────────────────────────────────────────────

export function deleteTask(id) {
  const db = getDb()
  const task = getTask(id)
  if (!task) throw new NotFoundError('Task', id)
  if (task.status !== 'queued') {
    throw new ValidationError('Can only delete queued tasks')
  }

  taskRepo.deleteById(id)
  logAudit(db, 'TASK_DELETED', 'task', id, task.project_id, `Task deleted: ${task.title}`)
}

// ─── Kanban Aggregates ──────────────────────────────────────────────────

export function getKanbanData(filters = {}) {
  const tasks = listTasks(filters)
  const columns = {
    queued: [],
    in_progress: [],
    validating: [],
    pending_review: [],
    review: [],
    done: [],
    blocked: [],
  }

  for (const task of tasks) {
    if (columns[task.status]) {
      columns[task.status].push(task)
    }
  }

  return {
    columns,
    counts: {
      queued: columns.queued.length,
      in_progress: columns.in_progress.length,
      validating: columns.validating.length,
      pending_review: columns.pending_review.length,
      review: columns.review.length,
      done: columns.done.length,
      blocked: columns.blocked.length,
      total: tasks.length,
    },
  }
}

// ─── Manual Work Transitions ───────────────────────────────────────────

/**
 * Claim a task for manual work. Sets status to manual_in_progress
 * and records engine_override='manual'.
 * Checks for pending quality gates before allowing claim.
 */
export function claimTask(taskId) {
  const task = getTask(taskId)
  if (!task) throw new NotFoundError(`Task ${taskId} not found`)

  // Check for pending quality gate advancement
  const pendingGate = findPendingGateAdvance(task.project_id)
  if (pendingGate) {
    throw new ValidationError('Cannot claim task while a quality gate advancement is pending review')
  }

  transitionTask(taskId, 'manual_in_progress')
  taskRepo.updateFields(taskId, { engine_override: 'manual', status_reason: null })
  return getTask(taskId)
}

/**
 * Unclaim a manual task. Reverts to queued and clears engine_override.
 */
export function unclaimTask(taskId) {
  transitionTask(taskId, 'queued')
  taskRepo.updateFields(taskId, { engine_override: null, status_reason: null })
  return getTask(taskId)
}

/**
 * Complete a manual task. Sets status to done.
 */
export function completeManualTask(taskId) {
  return transitionTask(taskId, 'done')
}

/**
 * Reset a task to queued status. Clears runtime fields.
 * Note: callers handle cleanup (deliverables, git revert, etc.) separately.
 */
export function resetTaskStatus(taskId) {
  const db = getDb()
  const task = getTask(taskId)
  if (!task) throw new NotFoundError('Task', taskId)

  // Use direct UPDATE to handle done→queued and clear all runtime fields
  taskRepo.resetToQueued(taskId)

  logAudit(db, 'TASK_STATUS_CHANGED', 'task', taskId, task.project_id,
    `${task.title}: Reset to Queued`,
    { from: task.status, to: 'queued', task_title: task.title, stage: task.stage }
  )

  return getTask(taskId)
}

/**
 * Send back tasks to queued (used by gate rejection).
 * Resets status and clears engine_override for manual tasks.
 * Note: callers handle cleanup (deliverables, transcripts, etc.) separately.
 * @param {string[]} taskIds
 */
export function sendBackTasks(taskIds) {
  const db = getDb()
  for (const taskId of taskIds) {
    const task = getTask(taskId)
    if (!task) continue
    taskRepo.sendBack(taskId)

    logAudit(db, 'TASK_STATUS_CHANGED', 'task', taskId, task.project_id,
      `${task.title}: ${task.status} → Queued (send-back)`,
      { from: task.status, to: 'queued', task_title: task.title, stage: task.stage }
    )
  }
}

// ─── Task Attempts ──────────────────────────────────────────────────────

/** List run attempts for a task */
export function getTaskAttempts(taskId) {
  return attemptRepo.findByTaskId(taskId)
}

// ─── Helpers ────────────────────────────────────────────────────────────

