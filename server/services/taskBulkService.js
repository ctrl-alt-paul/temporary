/**
 * @module taskBulkService
 * Transactional bulk task creation. Validates all inputs first; any failure
 * means nothing is inserted. Parent/child ledger linkage is the caller's
 * concern — see the bulk_create_tasks tool in toolRegistry/task.js.
 *
 * Spec: docs/dex/04-tools-and-ledger.md §2.1, docs/dex/08f-must-build-endpoints.md §3
 */
import { getDb } from '../db/sqlite.js'
import * as taskService from './taskService.js'

const MAX_BULK = 100

export class BulkValidationError extends Error {
  constructor(errors) {
    super(`bulk validation failed: ${errors.slice(0, 3).join('; ')}`)
    this.errors = errors
  }
}

/**
 * Validate and create N tasks in one transaction. Rollback on any single
 * failure; all-or-nothing. Returns the created rows.
 *
 * @param {Object} params
 * @param {string} params.project_id
 * @param {Array<Object>} params.tasks - each { title, stage, department_id?, description?, task_type?, priority?, ... }
 * @returns {{ created: Array<Object> }}
 */
export function bulkCreateTasks({ project_id, tasks }) {
  if (!project_id) throw new BulkValidationError(['project_id required'])
  if (!Array.isArray(tasks)) throw new BulkValidationError(['tasks must be an array'])
  if (tasks.length === 0) throw new BulkValidationError(['tasks array empty'])
  if (tasks.length > MAX_BULK) throw new BulkValidationError([`tasks array exceeds cap of ${MAX_BULK}`])

  // Pre-validate every entry before inserting any
  const errors = []
  for (const [i, t] of tasks.entries()) {
    if (!t?.title) errors.push(`tasks[${i}]: title required`)
    if (!t?.stage) errors.push(`tasks[${i}]: stage required`)
  }
  if (errors.length) throw new BulkValidationError(errors)

  // Run inside a transaction — if any create throws, roll back all
  const db = getDb()
  const txn = db.transaction((rows) => {
    const created = []
    for (const row of rows) {
      const task = taskService.createTask({ ...row, project_id })
      created.push(task)
    }
    return created
  })

  return { created: txn(tasks) }
}

export { MAX_BULK }
