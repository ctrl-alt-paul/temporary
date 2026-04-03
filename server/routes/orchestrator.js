/**
 * Orchestrator routes — task prompts, generation, costs, pricing.
 * @module server/routes/orchestrator
 */

import * as orchestrator from '../services/orchestratorService.js'
import * as projects from '../services/projectService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Build task execution prompt
  router.get('/api/orchestrator/task-prompt/:id', async (req, res) => {
    try {
      const result = orchestrator.buildTaskPrompt(req.params.id)
      if (result.isEngineering && result.taskType === 'scaffolding' && result.projectPath) {
        await projects.gitInit(result.task.project_id).catch(() => {})
      }
      res.json(200, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Build task generation prompt
  router.get('/api/orchestrator/generate-prompt/:id', (req, res) => {
    try {
      res.json(200, orchestrator.buildTaskGenerationPrompt(req.params.id))
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Create tasks from LLM response
  router.post('/api/orchestrator/create-tasks', (req, res) => {
    try {
      const result = orchestrator.createTasksFromGeneration(req.body.projectId, req.body.llmResponse)
      res.json(201, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Project cost summary
  router.get('/api/orchestrator/costs/:id', (req, res) => {
    res.json(200, orchestrator.getProjectCostSummary(req.params.id))
  })

  // Model pricing
  router.get('/api/orchestrator/pricing/:model', (req, res) => {
    res.json(200, { pricing: orchestrator.getModelPricing(req.params.model) })
  })
}
