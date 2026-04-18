/**
 * Task routes — CRUD, transitions, reset, attempts, transcripts.
 * @module server/routes/tasks
 */

import * as tasks from '../services/taskService.js'
import { resetTask } from '../services/taskResetService.js'
import { readTranscript } from '../services/transcriptService.js'
import { getDb } from '../db/sqlite.js'
import { specialistLabel, roleForDepartment } from '../constants/specialistMap.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List (cross-project, kanban)
  router.get('/api/tasks', (req, res) => {
    res.json(200, tasks.getKanbanData(req.query))
  })

  // Create
  router.post('/api/tasks', (req, res) => {
    try {
      const task = tasks.createTask(req.body)
      res.json(201, { task })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get one
  router.get('/api/tasks/:id', (req, res) => {
    const task = tasks.getTask(req.params.id)
    if (!task) return res.json(404, { error: 'Task not found' })
    res.json(200, { task })
  })

  // Update
  router.patch('/api/tasks/:id', (req, res) => {
    const task = tasks.updateTask(req.params.id, req.body)
    if (!task) return res.json(404, { error: 'Task not found' })
    res.json(200, { task })
  })

  // Delete
  router.delete('/api/tasks/:id', (req, res) => {
    try {
      tasks.deleteTask(req.params.id)
      res.json(200, { deleted: true })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Reset
  router.post('/api/tasks/:id/reset', async (req, res) => {
    const result = await resetTask(req.params.id)
    if (!result.ok) return res.json(400, { error: result.reason })
    res.json(200, result)
  })

  // Transition status
  router.post('/api/tasks/:id/transition', (req, res) => {
    try {
      const task = tasks.transitionTask(req.params.id, req.body.status)
      res.json(200, { task })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Task attempts
  router.get('/api/tasks/:id/attempts', (req, res) => {
    res.json(200, { attempts: tasks.getTaskAttempts(req.params.id) })
  })

  // CLI transcript
  router.get('/api/tasks/:id/transcript', (req, res) => {
    const attempt = parseInt(req.query.attempt || '1', 10)
    const events = readTranscript(req.params.id, attempt)
    res.json(200, { events, count: events.length })
  })

  // Compact meta for the task card: specialist, engine/model, duration,
  // cost, session id. Reads the latest task_run_attempts row + its
  // decision_json. Returns { has_attempt: false } when the task has
  // never run so the FE can render an "unrun" variant.
  // Spec: docs/dex/phase-e/slice-02-ui-visibility.md §5;
  //       docs/dex/phase-e/07-ui-parity.md §5.
  router.get('/api/tasks/:id/latest-decision', (req, res) => {
    const task = tasks.getTask(req.params.id)
    if (!task) return res.json(404, { error: 'Task not found' })

    const attempt = getDb().prepare(
      `SELECT attempt, session_key, tokens_input, tokens_output, cost_usd,
              model_used, engine_used, status, started_at, completed_at,
              decision_json
         FROM task_run_attempts
        WHERE task_id = ?
        ORDER BY attempt DESC
        LIMIT 1`
    ).get(req.params.id)

    if (!attempt) {
      // Empty state — surface the planned specialist so CEO sees who's on deck.
      const plannedRole = roleForDepartment(task.department_id)
      return res.json(200, {
        has_attempt: false,
        planned: { specialist: plannedRole, specialist_label: specialistLabel(plannedRole) },
      })
    }

    let decision = null
    if (attempt.decision_json) {
      try { decision = JSON.parse(attempt.decision_json) } catch { decision = null }
    }

    const chosen = decision?.chosen || {}
    const specialistKey = decision?.decided_by?.startsWith?.('specialist:')
      ? decision.decided_by.split(':')[1]
      : decision?.role || roleForDepartment(task.department_id)

    const engine = attempt.engine_used || chosen.engine || null
    const model = attempt.model_used || chosen.model || null
    const tier = chosen.tier ?? null
    const cost_usd = attempt.cost_usd ?? chosen.expected_cost_usd ?? 0
    const fallback_used = decision?.fallback_used === true || chosen?.fallback_used === true

    // Duration in whole minutes; only compute when we have both timestamps.
    let duration_min = null
    if (attempt.started_at && attempt.completed_at) {
      const start = Date.parse(attempt.started_at + 'Z')
      const end = Date.parse(attempt.completed_at + 'Z')
      if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
        duration_min = Math.max(0, Math.round((end - start) / 60_000))
      }
    }

    res.json(200, {
      has_attempt: true,
      attempt_number: attempt.attempt,
      status: attempt.status,
      specialist: specialistKey,
      specialist_label: specialistLabel(specialistKey),
      tier,
      engine,
      model,
      duration_min,
      cost_usd,
      tokens_input: attempt.tokens_input ?? 0,
      tokens_output: attempt.tokens_output ?? 0,
      session_id: attempt.session_key || null,
      fallback_used,
    })
  })
}
