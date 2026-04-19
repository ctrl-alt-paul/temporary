/**
 * Dex HQ Plans routes — §04 DraftPlan lifecycle.
 * Endpoints:
 *   POST   /api/dex/plans            create a DraftPlan + post to session
 *   GET    /api/dex/plans/:id        fetch a DraftPlan by plan_id
 *   POST   /api/dex/plans/:id/decide approve / hold / repropose / cancel
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §10
 * @module server/routes/dexPlans
 */
import * as planService from '../services/dex/planService.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  router.post('/api/dex/plans', (req, res) => {
    const { kind, project_id, intent, session_id, ctx } = req.body || {}
    if (!kind) return res.json(400, { error: 'kind required' })
    if (!intent || !intent.intent) return res.json(400, { error: 'intent.intent required' })
    if (!session_id) return res.json(400, { error: 'session_id required' })
    try {
      const plan = planService.createPlan({
        kind,
        projectId: project_id ?? null,
        intent,
        sessionId: session_id,
        ctx: ctx ?? {},
      })
      res.json(201, { plan })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  router.get('/api/dex/plans/:id', (req, res) => {
    const plan = planService.getPlan(req.params.id)
    if (!plan) return res.json(404, { error: 'plan_not_found' })
    res.json(200, { plan })
  })

  router.post('/api/dex/plans/:id/decide', async (req, res) => {
    const { action, notes, ctx } = req.body || {}
    if (!action) return res.json(400, { error: 'action required' })
    try {
      const result = await planService.decidePlan(req.params.id, { action, notes, ctx })
      res.json(200, { result })
    } catch (err) {
      const code = err.message === 'plan_not_found' ? 404 : 400
      res.json(code, { error: err.message })
    }
  })
}
