/**
 * Dex Ledger routes — read the ledger, revert actions, preview impact, pin rows.
 * Spec: docs/dex/04-tools-and-ledger.md §10, docs/dex/08e-revert-mechanisms.md §1
 *
 * @module server/routes/dexLedger
 */
import * as ledger from '../services/dex/ledger.js'
import * as revertService from '../services/dex/revert.js'
import { getDb } from '../db/sqlite.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // List with filters
  router.get('/api/dex/ledger', (req, res) => {
    const rows = ledger.list({
      actor: req.query.actor,
      tool_name: req.query.tool,
      project_id: req.query.project_id,
      severity: req.query.severity,
      pinned: req.query.pinned === 'true',
      since: req.query.since,
      parent_action_id: req.query.parent_action_id,
      event_type: req.query.event_type,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    })
    res.json(200, { rows })
  })

  // Get one row (hydrated)
  router.get('/api/dex/ledger/:id', (req, res) => {
    const row = ledger.findById(req.params.id)
    if (!row) return res.json(404, { error: 'action_not_found' })
    res.json(200, { row })
  })

  // Impact preview (dry run)
  router.get('/api/dex/ledger/:id/impact', (req, res) => {
    const impact = revertService.previewImpact(req.params.id)
    if (impact.error) return res.json(404, { error: impact.error })
    res.json(200, { impact })
  })

  // Revert
  router.post('/api/dex/ledger/:id/revert', async (req, res) => {
    const result = await revertService.revert(req.params.id, {
      actor: req.body?.actor || 'ceo',
      sessionId: req.body?.session_id || null,
      projectId: req.body?.project_id || null,
    })
    const status = result.ok
      ? 200
      : result.reason === 'not_found' ? 404
      : result.reason === 'queued' ? 202
      : 409
    res.json(status, result)
  })

  // Pin / unpin
  router.post('/api/dex/ledger/:id/pin', (req, res) => {
    const row = ledger.findById(req.params.id)
    if (!row) return res.json(404, { error: 'action_not_found' })
    const pinned = req.body?.pinned === true ? 1 : 0
    getDb().prepare('UPDATE audit_log SET pinned = ? WHERE id = ?').run(pinned, req.params.id)
    res.json(200, { id: req.params.id, pinned: !!pinned })
  })

  // Queue snapshot — visibility into deferred reverts
  router.get('/api/dex/revert-queue', (_req, res) => {
    res.json(200, { queued: revertService.queueSnapshot() })
  })

  // Manually kick the queue (for tests or debug). Normally processQueue runs
  // automatically after each ledger close — wired in Stage 2.4 cleanup pass.
  router.post('/api/dex/revert-queue/process', async (_req, res) => {
    const fired = await revertService.processQueue()
    res.json(200, { fired })
  })
}
