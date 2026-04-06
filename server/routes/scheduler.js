/**
 * Scheduler routes — control the unified scheduler.
 * @module server/routes/scheduler
 */

import * as scheduler from '../services/schedulerService.js'

export default function registerScheduler(router) {
  // GET /api/scheduler/status
  router.get('/api/scheduler/status', (req, res) => {
    res.json(200, scheduler.getStatus())
  })

  // POST /api/scheduler/start
  router.post('/api/scheduler/start', (req, res) => {
    scheduler.startScheduler()
    res.json(200, { ok: true, ...scheduler.getStatus() })
  })

  // POST /api/scheduler/stop
  router.post('/api/scheduler/stop', (req, res) => {
    scheduler.stopScheduler()
    res.json(200, { ok: true, ...scheduler.getStatus() })
  })

  // PUT /api/scheduler/budget — backwards-compatible with Discover page
  router.put('/api/scheduler/budget', (req, res) => {
    if (req.body.monthlyBudget === undefined) {
      return res.json(400, { error: 'monthlyBudget is required' })
    }
    scheduler.setMonthlyBudget(req.body.monthlyBudget)
    res.json(200, { ok: true, ...scheduler.getStatus() })
  })
}
