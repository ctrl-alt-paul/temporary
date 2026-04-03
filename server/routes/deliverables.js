/**
 * Deliverable routes — create, get for task/project, review.
 * @module server/routes/deliverables
 */

import * as orchestrator from '../services/orchestratorService.js'
import * as projects from '../services/projectService.js'
import * as tasks from '../services/taskService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Create deliverable
  router.post('/api/deliverables', (req, res) => {
    try {
      const deliverable = orchestrator.createDeliverable(req.body)
      res.json(201, { deliverable })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Get for task
  router.get('/api/deliverables/task/:id', (req, res) => {
    const deliverable = orchestrator.getTaskDeliverable(req.params.id)
    res.json(200, { deliverable: deliverable || null })
  })

  // List for project
  router.get('/api/deliverables/project/:id', (req, res) => {
    res.json(200, { deliverables: orchestrator.getProjectDeliverables(req.params.id) })
  })

  // Review (approve/reject)
  router.post('/api/deliverables/:id/review', async (req, res) => {
    try {
      const result = orchestrator.reviewDeliverable(req.params.id, req.body.decision, req.body.notes)
      // Git commit after doc save
      if (req.body.decision === 'approved') {
        const del = orchestrator.getDeliverable(req.params.id)
        if (del?.project_id) {
          const task = tasks.getTask(del.task_id)
          if (task && (task.stage === 'spec' || task.stage === 'design')) {
            projects.gitCommitTask(del.project_id, del.task_id, task.title)
              .catch(err => console.error('[Deliverable Review] Git commit failed:', err.message))
          }
          try {
            projects.updateProjectIndex(del.project_id)
            projects.gitCommitTask(del.project_id, null, 'Update project index')
              .catch(() => {})
          } catch (e) {
            console.error('[Deliverable Review] INDEX.md update failed:', e.message)
          }
        }
      }
      res.json(200, { deliverable: result })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })
}
