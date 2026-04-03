/**
 * Task service — CRUD, status transitions, and queries.
 * Adapted from OPS taskService patterns for our SQLite backend.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { logAudit } from '../utils/audit.js'

// Valid status transitions
const VALID_TRANSITIONS = {
  queued:       ['in_progress', 'manual_in_progress'],
  in_progress:  ['validating', 'review', 'blocked', 'queued', 'done'],
  validating:   ['in_progress', 'pending_review', 'blocked', 'queued'],
  pending_review: ['done', 'in_progress', 'queued'],
  review:       ['done', 'in_progress', 'queued'],
  blocked:      ['queued', 'in_progress'],
  manual_in_progress: ['done', 'queued'],
  done:         ['queued'],
}

const VALID_STATUSES = ['queued', 'in_progress', 'manual_in_progress', 'validating', 'pending_review', 'review', 'blocked', 'done']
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
  } = params

  if (!project_id || !title || !stage) {
    throw new Error('project_id, title, and stage are required')
  }

  const type = VALID_TASK_TYPES.includes(task_type) ? task_type : 'feature'
  const depsJson = Array.isArray(depends_on) ? JSON.stringify(depends_on) : depends_on || null
  const status = statusOverride && VALID_STATUSES.includes(statusOverride) ? statusOverride : 'queued'

  db.prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, token_estimate, task_type, depends_on, sort_order, engine_override, completed_at, qa_round, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `).run(
    id, project_id, department_id || null, title,
    description || null, stage, status, priority || 'medium',
    token_estimate || null, type, depsJson, sort_order ?? null,
    engine_override || null, completed_at || null, qa_round ?? null,
  )

  logAudit(db, 'TASK_CREATED', 'task', id, project_id, `Task created: ${title}`, { department_id, stage, task_type: type })

  return getTask(id)
}

// ─── Read ───────────────────────────────────────────────────────────────

export function getTask(id) {
  const db = getDb()
  return db.prepare(`
    SELECT t.*, d.name as department_name
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    WHERE t.id = ?
  `).get(id)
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
  const db = getDb()
  return db.prepare(`
    SELECT t.*, d.name as department_name
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    WHERE t.project_id = ? AND t.status IN ('in_progress', 'validating', 'manual_in_progress')
    LIMIT 1
  `).get(projectId) || null
}

/**
 * Get the next runnable task for a project+stage (by sort_order).
 * Returns the first queued task in sort_order, or null if none.
 * For build stage, only the next task in sequence can be run.
 */
export function getNextRunnableTask(projectId, stage) {
  const db = getDb()
  return db.prepare(`
    SELECT t.*, d.name as department_name
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    WHERE t.project_id = ? AND t.stage = ? AND t.status = 'queued'
    ORDER BY COALESCE(t.sort_order, 999) ASC
    LIMIT 1
  `).get(projectId, stage) || null
}

/**
 * Start a task — transitions to in_progress with concurrent task guard.
 * Throws if another task is already active on this project.
 */
export function startTask(taskId) {
  const db = getDb()
  const task = getTask(taskId)
  if (!task) throw new Error('Task not found')
  if (task.status !== 'queued') throw new Error(`Cannot start task in '${task.status}' status`)

  const active = getActiveTask(task.project_id)
  if (active) {
    throw new Error(`Cannot start task: "${active.title}" is already ${active.status} on this project`)
  }

  return transitionTask(taskId, 'in_progress')
}

// ─── Update ─────────────────────────────────────────────────────────────

export function updateTask(id, updates) {
  const db = getDb()
  const task = getTask(id)
  if (!task) return null

  // Only allow editing queued tasks (in_progress+ are locked)
  const editableFields = ['title', 'description', 'department_id', 'stage', 'priority', 'token_estimate', 'task_type', 'depends_on', 'sort_order', 'engine_override', 'model_override']
  // These can be updated at any status (set by system during execution)
  const systemFields = ['token_actual', 'model_used', 'validation_attempts']
  const allowed = task.status === 'queued' ? [...editableFields, ...systemFields] : systemFields
  const sets = []
  const params = []

  for (const [key, value] of Object.entries(updates)) {
    if (allowed.includes(key)) {
      sets.push(`${key} = ?`)
      params.push(key === 'depends_on' && Array.isArray(value) ? JSON.stringify(value) : value)
    }
  }

  if (sets.length === 0) return getTask(id)

  sets.push("updated_at = datetime('now')")
  params.push(id)

  db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  return getTask(id)
}

/**
 * Increment validation attempts counter for a task.
 */
export function incrementValidationAttempts(taskId) {
  const db = getDb()
  db.prepare(`UPDATE tasks SET validation_attempts = COALESCE(validation_attempts, 0) + 1, updated_at = datetime('now') WHERE id = ?`).run(taskId)
  return getTask(taskId)
}

// ─── Status Transitions ─────────────────────────────────────────────────

export function transitionTask(id, newStatus) {
  const db = getDb()
  const task = getTask(id)
  if (!task) throw new Error('Task not found')

  if (!VALID_STATUSES.includes(newStatus)) {
    throw new Error(`Invalid status: ${newStatus}`)
  }

  const allowed = VALID_TRANSITIONS[task.status] || []
  if (!allowed.includes(newStatus)) {
    throw new Error(`Cannot transition from '${task.status}' to '${newStatus}'`)
  }

  if (newStatus === 'done') {
    db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now'), status_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(id)
  } else if (newStatus === 'queued') {
    db.prepare("UPDATE tasks SET status = 'queued', status_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(id)
  } else {
    db.prepare(`UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(newStatus, id)
  }

  const statusLabels = {
    queued: 'Queued', in_progress: 'In Progress', validating: 'Validating',
    pending_review: 'Pending Review', review: 'In Review',
    blocked: 'Blocked', done: 'Done',
  }
  logAudit(db, 'TASK_STATUS_CHANGED', 'task', id, task.project_id,
    `${task.title}: ${statusLabels[task.status]} → ${statusLabels[newStatus]}`,
    { from: task.status, to: newStatus }
  )

  return getTask(id)
}

// ─── Delete ─────────────────────────────────────────────────────────────

export function deleteTask(id) {
  const db = getDb()
  const task = getTask(id)
  if (!task) throw new Error('Task not found')
  if (task.status !== 'queued') {
    throw new Error('Can only delete queued tasks')
  }

  db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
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
 */
export function claimTask(taskId) {
  const db = getDb()
  const task = transitionTask(taskId, 'manual_in_progress')
  db.prepare("UPDATE tasks SET engine_override = 'manual', status_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(taskId)
  return getTask(taskId)
}

/**
 * Unclaim a manual task. Reverts to queued and clears engine_override.
 */
export function unclaimTask(taskId) {
  const db = getDb()
  transitionTask(taskId, 'queued')
  db.prepare("UPDATE tasks SET engine_override = NULL, status_reason = NULL, updated_at = datetime('now') WHERE id = ?").run(taskId)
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
  if (!task) throw new Error('Task not found')

  // Use direct UPDATE to handle done→queued and clear all runtime fields
  db.prepare(`
    UPDATE tasks SET status = 'queued', completed_at = NULL, status_reason = NULL,
      validation_attempts = 0, updated_at = datetime('now')
    WHERE id = ?
  `).run(taskId)

  logAudit(db, 'TASK_STATUS_CHANGED', 'task', taskId, task.project_id,
    `${task.title}: Reset to Queued`,
    { from: task.status, to: 'queued' }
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
    db.prepare(`
      UPDATE tasks SET status = 'queued',
        engine_override = CASE WHEN engine_override = 'manual' THEN NULL ELSE engine_override END,
        completed_at = NULL, validation_attempts = 0, updated_at = datetime('now')
      WHERE id = ?
    `).run(taskId)

    logAudit(db, 'TASK_STATUS_CHANGED', 'task', taskId, task.project_id,
      `${task.title}: ${task.status} → Queued (send-back)`,
      { from: task.status, to: 'queued' }
    )
  }
}

// ─── Task Attempts ──────────────────────────────────────────────────────

/** List run attempts for a task */
export function getTaskAttempts(taskId) {
  const db = getDb()
  return db.prepare(`
    SELECT id, attempt, session_key, tokens_input, tokens_output, cost_usd, model_used, status, started_at, completed_at, transcript_summary, result_text
    FROM task_run_attempts WHERE task_id = ? ORDER BY attempt
  `).all(taskId)
}

// ─── Helpers ────────────────────────────────────────────────────────────

