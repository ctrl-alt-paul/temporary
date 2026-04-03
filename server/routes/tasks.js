/**
 * Task routes — CRUD, transitions, reset, attempts, transcripts.
 * @module server/routes/tasks
 */

import * as tasks from '../services/taskService.js'
import { resetTask } from '../services/taskResetService.js'
import { readTranscript } from '../services/transcriptService.js'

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
}
