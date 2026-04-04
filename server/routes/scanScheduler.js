/**
 * Scheduler routes — control the scan scheduler.
 */

import * as scheduler from '../services/scanScheduler.js'

export default function registerScanScheduler(router) {
  // GET /api/scan-scheduler/status
  router.get('/api/scan-scheduler/status', (req, res) => {
    const status = scheduler.getStatus()
    res.json(200, { ...status })
  })

  // POST /api/scan-scheduler/start
  router.post('/api/scan-scheduler/start', (req, res) => {
    scheduler.startScheduler()
    res.json(200, { ok: true, ...scheduler.getStatus() })
  })

  // POST /api/scan-scheduler/stop
  router.post('/api/scan-scheduler/stop', (req, res) => {
    scheduler.stopScheduler()
    res.json(200, { ok: true, ...scheduler.getStatus() })
  })

  // PUT /api/scan-scheduler/budget
  router.put('/api/scan-scheduler/budget', (req, res) => {
    if (req.body.monthlyBudget === undefined) {
      res.json(400, { error: 'monthlyBudget is required' })
      return
    }
    scheduler.setMonthlyBudget(req.body.monthlyBudget)
    res.json(200, { ok: true, ...scheduler.getStatus() })
  })
}
