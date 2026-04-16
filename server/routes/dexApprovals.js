/**
 * Dex Approvals routes — list pending/resolved, approve/reject/defer.
 * Spec: docs/dex/08i-approvals-stub.md §2
 *
 * @module server/routes/dexApprovals
 */
import * as approvals from '../services/dex/approvalsService.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  router.get('/api/dex/approvals', (req, res) => {
    const rows = approvals.list({
      status: req.query.status || 'pending',
      project_id: req.query.project_id || null,
      limit: req.query.limit ? Number(req.query.limit) : 100,
    })
    res.json(200, { approvals: rows })
  })

  router.get('/api/dex/approvals/:id', (req, res) => {
    const row = approvals.findAny(req.params.id)
    if (!row) return res.json(404, { error: 'approval_not_found' })
    res.json(200, { approval: row })
  })

  router.post('/api/dex/approvals/:id/approve', async (req, res) => {
    const result = await approvals.approve(req.params.id, { actor: req.body?.actor || 'ceo' })
    res.json(result.ok ? 200 : 409, result)
  })

  router.post('/api/dex/approvals/:id/reject', (req, res) => {
    const result = approvals.reject(req.params.id, { actor: req.body?.actor || 'ceo' })
    res.json(result.ok ? 200 : 409, result)
  })

  router.post('/api/dex/approvals/:id/defer', (req, res) => {
    const hours = Number(req.body?.hours) || 1
    const row = approvals.defer(req.params.id, { hours })
    if (!row) return res.json(404, { error: 'approval_not_found_or_resolved' })
    res.json(200, { approval: row })
  })

  router.post('/api/dex/approvals/expire-stale', (_req, res) => {
    const count = approvals.expireStale()
    res.json(200, { expired: count })
  })
}
