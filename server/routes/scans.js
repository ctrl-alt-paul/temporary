/**
 * Scan routes — discovery scan run management (stub).
 * @module server/routes/scans
 */

import * as scanRunService from '../services/scanRunService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List scan runs
  router.get('/api/scans', (req, res) => {
    const filters = {}
    if (req.query.mode) filters.mode = req.query.mode
    if (req.query.status) filters.status = req.query.status
    res.json(200, { scans: scanRunService.listScanRuns(filters) })
  })

  // Get scan run
  router.get('/api/scans/:id', (req, res) => {
    try {
      const scan = scanRunService.getScanRun(req.params.id)
      res.json(200, { scan })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Trigger scan run (stub — not implemented yet)
  router.post('/api/scans/run', (req, res) => {
    res.json(501, { error: 'Not implemented — scan execution is Phase 2' })
  })

  // Cancel scan run
  router.post('/api/scans/:id/cancel', (req, res) => {
    try {
      const scan = scanRunService.cancelScanRun(req.params.id)
      res.json(200, { scan })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })
}
