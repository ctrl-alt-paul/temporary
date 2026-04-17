/**
 * Task runner routes — run/abort tasks, pipeline start/cancel/status/events/runs, QA routing.
 * @module server/routes/taskRunner
 */

import * as taskRunner from '../services/taskRunnerService.js'
import { getQaBugRouting, setQaBugRouting } from '../services/qaBugRoutingService.js'
import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'
import { resolveVeto } from '../services/dex/vetoResolver.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Run single task
  router.post('/api/tasks/:id/run', (req, res) => {
    const v = taskRunner.validateTaskRun(req.params.id)
    if (!v.ok) return res.json(v.status, { error: v.error })
    res.json(202, { ok: true, message: 'Task execution started' })
    taskRunner.runTask(req.params.id).catch(err => {
      console.error(`[TaskRunner] Task ${req.params.id} execution error:`, err.message)
    })
  })

  // Resolve a quality-floor / credits veto (§01 §3.4). CEO picks one of:
  //   approve_higher_tier | wait_credits | force_run (rationale 10+ chars)
  router.post('/api/tasks/:id/resolve-veto', (req, res) => {
    try {
      const { choice, rationale, upgraded_tier } = req.body || {}
      const result = resolveVeto(req.params.id, choice, { rationale, upgraded_tier })
      // If CEO chose to upgrade or force, auto-relaunch the task so the decision applies immediately.
      if (result.choice === 'approve_higher_tier' || result.choice === 'force_run') {
        taskRunner.runTask(req.params.id, {
          mode: 'orchestrated',
          caller: 'dex',
          pinned_override: null, // upgrade tier will come through the re-resolve; force-run uses cached decision
        }).catch(err => {
          console.error(`[TaskRunner] Resolve-veto re-run error for ${req.params.id}:`, err.message)
        })
      }
      res.json(200, result)
    } catch (err) {
      const status = err.name === 'NotFoundError' ? 404 : 400
      res.json(status, { error: err.message })
    }
  })

  // Abort task
  router.post('/api/tasks/:id/abort', async (req, res) => {
    try {
      await taskRunner.abortTask(req.params.id)
      res.json(200, { ok: true })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Pipeline start
  router.post('/api/projects/:id/pipeline/start', (req, res) => {
    const fromStage = req.body.fromStage
    if (!fromStage) return res.json(400, { error: 'fromStage is required' })
    const validStages = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
    if (!validStages.includes(fromStage)) return res.json(400, { error: `Invalid fromStage: "${fromStage}". Must be one of: ${validStages.join(', ')}` })
    const v = taskRunner.validatePipelineStart(req.params.id)
    if (!v.ok) return res.json(v.status, { error: v.error })
    res.json(202, { ok: true, message: 'Pipeline started' })
    taskRunner.runPipeline(req.params.id, fromStage).catch(err => {
      console.error(`[TaskRunner] Pipeline error for ${req.params.id}:`, err.message)
    })
  })

  // Pipeline cancel
  router.post('/api/projects/:id/pipeline/cancel', async (req, res) => {
    try {
      const result = await taskRunner.cancelPipeline(req.params.id)
      res.json(200, { ok: true, ...result })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Pipeline status
  router.get('/api/projects/:id/pipeline/status', (req, res) => {
    const status = taskRunner.getPipelineStatus(req.params.id)
    res.json(200, status || { status: 'none' })
  })

  // QA bug routing
  router.get('/api/projects/:id/qa-routing', (req, res) => {
    res.json(200, { routing: getQaBugRouting(req.params.id) })
  })

  router.put('/api/projects/:id/qa-routing', (req, res) => {
    const routing = req.body?.routing
    if (!['pause', 'auto'].includes(routing)) return res.json(400, { error: 'routing must be pause or auto' })
    setQaBugRouting(req.params.id, routing)
    res.json(200, { routing })
  })

  // Pipeline run history
  router.get('/api/projects/:id/pipeline/runs', (req, res) => {
    res.json(200, { runs: taskRunner.getPipelineRuns(req.params.id) })
  })

  // Pipeline SSE events — must not auto-end response
  router.get('/api/pipeline/events', (req, res) => {
    const projectId = req.query.projectId
    if (!projectId) { res.writeHead(400); res.end('projectId required'); return }
    setupSseResponse(res, { sendConnected: true })
    startSseHeartbeat(res)
    taskRunner.addSseClient(projectId, res)
  }, { sse: true })
}
