/**
 * Engineering routes — completion, approve, reject, scaffold.
 * @module server/routes/engineering
 */

import * as orchestrator from '../services/orchestratorService.js'
import * as tasks from '../services/taskService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Process task completion (validation loop)
  router.post('/api/engineering/complete/:id', async (req, res) => {
    try {
      const task = tasks.getTask(req.params.id)
      if (!task) return res.json(404, { error: 'Task not found' })
      const result = await orchestrator.processEngineeringCompletion(task.project_id, req.params.id)
      res.json(200, result)
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // Approve task (CEO)
  router.post('/api/engineering/approve/:id', async (req, res) => {
    try {
      res.json(200, await orchestrator.approveEngineeringTask(req.params.id))
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Reject task with revert (CEO)
  router.post('/api/engineering/reject-revert/:id', async (req, res) => {
    try {
      res.json(200, await orchestrator.rejectEngineeringTaskWithRevert(req.params.id, req.body.notes))
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Reject task with notes (CEO)
  router.post('/api/engineering/reject-notes/:id', async (req, res) => {
    try {
      res.json(200, await orchestrator.rejectEngineeringTaskWithNotes(req.params.id, req.body.notes))
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Setup scaffolding
  router.post('/api/engineering/scaffold/:id', async (req, res) => {
    try {
      res.json(200, await orchestrator.setupProjectScaffolding(req.params.id))
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })
}
