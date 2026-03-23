/**
 * Task service — CRUD, status transitions, and queries.
 * Adapted from OPS taskService patterns for our SQLite backend.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'

// Valid status transitions
const VALID_TRANSITIONS = {
  queued:       ['in_progress'],
  in_progress:  ['review', 'blocked', 'queued'],
  review:       ['done', 'in_progress'],
  blocked:      ['queued'],
  done:         [],
}

const VALID_STATUSES = ['queued', 'in_progress', 'review', 'blocked', 'done']
const VALID_PRIORITIES = ['low', 'medium', 'high', 'critical']

// ─── Create ─────────────────────────────────────────────────────────────

export function createTask(params) {
  const db = getDb()
  const id = randomUUID()
  const {
    project_id, department_id, title, description,
    stage, priority, token_estimate,
  } = params

  if (!project_id || !title || !stage) {
    throw new Error('project_id, title, and stage are required')
  }

  db.prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, token_estimate, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, datetime('now'), datetime('now'))
  `).run(
    id, project_id, department_id || null, title,
    description || null, stage, priority || 'medium',
    token_estimate || null,
  )

  logAudit(db, 'TASK_CREATED', 'task', id, project_id, `Task created: ${title}`, { department_id, stage })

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
      CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
      t.created_at DESC
  `).all(...params)
}

// ─── Update ─────────────────────────────────────────────────────────────

export function updateTask(id, updates) {
  const db = getDb()
  const task = getTask(id)
  if (!task) return null

  // Only allow editing queued tasks (in_progress+ are locked)
  const editableFields = ['title', 'description', 'department_id', 'stage', 'priority', 'token_estimate']
  // These can be updated at any status (set by system during execution)
  const systemFields = ['token_actual', 'model_used']
  const allowed = task.status === 'queued' ? [...editableFields, ...systemFields] : systemFields
  const sets = []
  const params = []

  for (const [key, value] of Object.entries(updates)) {
    if (allowed.includes(key)) {
      sets.push(`${key} = ?`)
      params.push(value)
    }
  }

  if (sets.length === 0) return getTask(id)

  sets.push("updated_at = datetime('now')")
  params.push(id)

  db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  return getTask(id)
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

  const updates = { status: newStatus, updated_at: "datetime('now')" }
  if (newStatus === 'done') {
    db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(id)
  } else {
    db.prepare(`UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(newStatus, id)
  }

  const statusLabels = {
    queued: 'Queued', in_progress: 'In Progress', review: 'In Review',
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
      review: columns.review.length,
      done: columns.done.length,
      blocked: columns.blocked.length,
      total: tasks.length,
    },
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────

function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null)
}
