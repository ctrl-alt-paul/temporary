/**
 * Validation routes — run task validation, get file manifests.
 * @module server/routes/validation
 */

import * as tasks from '../services/taskService.js'
import * as validation from '../services/validationService.js'
import * as projects from '../services/projectService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Run task validation checks
  router.post('/api/validation/run/:id', async (req, res) => {
    try {
      const task = tasks.getTask(req.params.id)
      if (!task) return res.json(404, { error: 'Task not found' })
      const result = await validation.validateTaskCompletion(task.project_id, req.params.id)
      res.json(200, result)
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // Get file manifest for a project
  router.get('/api/validation/files/:id', async (req, res) => {
    try {
      const proj = projects.getDevOpsProject(req.params.id)
      if (!proj) return res.json(404, { error: 'Project not found' })
      const manifest = await validation.getFileManifest(proj.path)
      res.json(200, { files: manifest })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })
}
