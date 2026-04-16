/**
 * Dex Monitor routes — list, read, cancel (manual kick for debug).
 *
 * @module server/routes/dexMonitors
 */
import * as monitorService from '../services/dex/monitorService.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  router.get('/api/dex/monitors', (req, res) => {
    res.json(200, { monitors: monitorService.list(req.query) })
  })

  router.get('/api/dex/monitors/:id', (req, res) => {
    const m = monitorService.findById(req.params.id)
    if (!m) return res.json(404, { error: 'not_found' })
    res.json(200, { monitor: m })
  })

  router.post('/api/dex/monitors/:id/cancel', (req, res) => {
    const m = monitorService.cancel(req.params.id)
    if (!m) return res.json(404, { error: 'not_found' })
    res.json(200, { monitor: m })
  })

  // Manual tick — for debug/tests. Runner fires automatically every 30s.
  router.post('/api/dex/monitors/tick', async (_req, res) => {
    const r = await monitorService.tick()
    res.json(200, r)
  })
}
