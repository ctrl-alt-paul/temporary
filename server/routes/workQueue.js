/**
 * Work queue routes — job scheduling and management.
 * @module server/routes/workQueue
 */

import * as workQueueService from '../services/workQueueService.js'
import * as jobRunLogService from '../services/jobRunLogService.js'
import { readMemory } from '../services/jobMemoryService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // List jobs
  router.get('/api/work-queue', (req, res) => {
    const { status, type, projectId, limit, offset } = req.query
    const jobs = workQueueService.list({ status, type, projectId, limit, offset })
    res.json(200, { jobs })
  })

  // Upcoming jobs
  router.get('/api/work-queue/upcoming', (req, res) => {
    const now = new Date()
    const start = req.query.start || now.toISOString()
    const end = req.query.end || new Date(now.getTime() + 7 * 24 * 60 * 60_000).toISOString()
    const jobs = workQueueService.getUpcoming(start, end)
    res.json(200, { jobs })
  })

  // Running jobs
  router.get('/api/work-queue/running', (req, res) => {
    res.json(200, { jobs: workQueueService.getRunning() })
  })

  // Check conflicts
  router.get('/api/work-queue/conflicts', (req, res) => {
    const { at, duration } = req.query
    if (!at || !duration) return res.json(400, { error: 'at and duration query params required' })
    const conflicts = workQueueService.getConflicts(at, Number(duration))
    res.json(200, { conflicts })
  })

  // Cost summary
  router.get('/api/work-queue/cost-summary', (req, res) => {
    const now = new Date()
    const start = req.query.start || new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
    const end = req.query.end || now.toISOString()
    const summary = workQueueService.getCostForPeriod(start, end)
    res.json(200, summary)
  })

  // Month-view overlays — per-day failure counts + cost totals (07d)
  router.get('/api/work-queue/month-overlays', (req, res) => {
    const now = new Date()
    const year = Number(req.query.year) || now.getFullYear()
    const month = Number(req.query.month) || (now.getMonth() + 1)
    const tz = req.query.tz || 'Australia/Brisbane'
    const data = workQueueService.getMonthOverlays(year, month, tz)
    res.json(200, data)
  })

  // History — paginated reverse-chrono past runs (07d)
  router.get('/api/work-queue/history', (req, res) => {
    const data = workQueueService.getHistory(req.query)
    res.json(200, data)
  })

  // Rerun all failed jobs from today (07d). Iterates over the failed-today set
  // and fires run-now on each. Returns a summary; partial failures don't abort.
  router.post('/api/work-queue/rerun-failed-today', async (req, res) => {
    try {
      const tz = req.body?.tz || 'Australia/Brisbane'
      const jobIds = workQueueService.getFailedJobIdsForToday(tz)
      const { runJobNow } = await import('../services/schedulerService.js')
      const errors = []
      let rerun_count = 0
      for (const jobId of jobIds) {
        try {
          await runJobNow(jobId)
          rerun_count += 1
        } catch (err) {
          errors.push({ job_id: jobId, error: err?.message ?? String(err) })
        }
      }
      res.json(200, { rerun_count, errors })
    } catch (err) {
      res.json(400, { error: err?.message ?? String(err) })
    }
  })

  // Create job
  router.post('/api/work-queue', (req, res) => {
    try {
      const job = workQueueService.create(req.body)
      res.json(201, { job })
    } catch (err) {
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })

  // Bulk create
  router.post('/api/work-queue/bulk', (req, res) => {
    try {
      if (!Array.isArray(req.body.jobs)) return res.json(400, { error: 'jobs array required' })
      const jobs = workQueueService.bulkCreate(req.body.jobs)
      res.json(201, { jobs })
    } catch (err) {
      if (err.statusCode === 400) return res.json(400, { error: err.message })
      throw err
    }
  })

  // Get single job
  router.get('/api/work-queue/:id', (req, res) => {
    const job = workQueueService.getById(req.params.id)
    if (!job) return res.json(404, { error: 'Job not found' })
    res.json(200, { job })
  })

  // Update job
  router.patch('/api/work-queue/:id', (req, res) => {
    try {
      const job = workQueueService.update(req.params.id, req.body)
      res.json(200, { job })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Pause
  router.post('/api/work-queue/:id/pause', (req, res) => {
    try {
      const job = workQueueService.pause(req.params.id)
      res.json(200, { job })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Resume
  router.post('/api/work-queue/:id/resume', (req, res) => {
    try {
      const job = workQueueService.resume(req.params.id)
      res.json(200, { job })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Run now
  router.post('/api/work-queue/:id/run-now', async (req, res) => {
    try {
      const { runJobNow } = await import('../services/schedulerService.js')
      const result = await runJobNow(req.params.id)
      res.json(200, result)
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      res.json(400, { error: err.message })
    }
  })

  // Stop running job
  router.post('/api/work-queue/:id/stop', async (req, res) => {
    try {
      const { stopJob } = await import('../services/schedulerService.js')
      const result = await stopJob(req.params.id)
      res.json(200, result)
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      res.json(400, { error: err.message })
    }
  })

  // Delete/cancel job
  router.delete('/api/work-queue/:id', (req, res) => {
    try {
      workQueueService.deleteJob(req.params.id)
      res.json(200, { ok: true })
    } catch (err) {
      if (err.statusCode === 404) return res.json(404, { error: err.message })
      throw err
    }
  })

  // Job memory file
  router.get('/api/work-queue/:id/memory', (req, res) => {
    const job = workQueueService.getById(req.params.id)
    if (!job) return res.json(404, { error: 'Job not found' })
    if (job.type !== 'general') return res.json(400, { error: 'Memory is only available for general jobs' })
    const memory = readMemory(req.params.id)
    res.json(200, memory)
  })

  // Job run logs
  router.get('/api/work-queue/:id/logs', (req, res) => {
    const logs = jobRunLogService.getByJobId(req.params.id)
    res.json(200, { logs })
  })
}
