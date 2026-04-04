/**
 * Scan routes — discovery scan run management.
 * @module server/routes/scans
 */

import * as scanRunService from '../services/scanRunService.js'

/**
 * Map DB row field names to frontend-expected names.
 */
function mapScanForClient(run) {
  if (!run) return run
  return {
    ...run,
    proposals_found: run.proposals_created ?? 0,
    finished_at: run.completed_at ?? null,
  }
}

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List scan runs
  router.get('/api/scans', (req, res) => {
    const filters = {}
    if (req.query.mode) filters.mode = req.query.mode
    if (req.query.status) filters.status = req.query.status
    const scans = scanRunService.listScanRuns(filters).map(mapScanForClient)
    res.json(200, { scans })
  })

  // Get scan run
  router.get('/api/scans/:id', (req, res) => {
    try {
      const scan = mapScanForClient(scanRunService.getScanRun(req.params.id))
      res.json(200, { scan })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Trigger a new scan run
  router.post('/api/scans/run', (req, res) => {
    try {
      const { mode, depth, config, model } = req.body
      const scan = mapScanForClient(
        scanRunService.createAndExecuteScan(mode, depth, config, 'manual', model || null)
      )
      res.json(202, { scan })
    } catch (err) {
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })

  // Cancel scan run
  router.post('/api/scans/:id/cancel', (req, res) => {
    try {
      const scan = mapScanForClient(scanRunService.cancelScanRun(req.params.id))
      res.json(200, { scan })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })
}
