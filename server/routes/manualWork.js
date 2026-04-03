/**
 * Manual work routes — detect commits, sync, check uncommitted, claim/unclaim/complete.
 * @module server/routes/manualWork
 */

import * as manualWork from '../services/manualWorkService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Detect commits
  router.get('/api/manual-work/detect/:id', async (req, res) => {
    const commits = await manualWork.detectManualCommits(req.params.id)
    res.json(200, { commits })
  })

  // Sync (detect + create tasks)
  router.post('/api/manual-work/sync/:id', async (req, res) => {
    const commits = await manualWork.detectManualCommits(req.params.id)
    const tasks = manualWork.createRetroactiveTasks(req.params.id, commits)
    res.json(200, { commits: commits.length, tasks })
  })

  // Check uncommitted changes
  router.get('/api/manual-work/check/:id', async (req, res) => {
    const result = await manualWork.checkUncommittedChanges(req.params.id)
    res.json(200, result)
  })

  // Claim task
  router.post('/api/tasks/:id/claim', (req, res) => {
    try {
      const task = manualWork.claimTask(req.params.id)
      res.json(200, { task })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Unclaim task
  router.post('/api/tasks/:id/unclaim', (req, res) => {
    try {
      const task = manualWork.unclaimTask(req.params.id)
      res.json(200, { task })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // Complete manual task
  router.post('/api/tasks/:id/complete-manual', async (req, res) => {
    try {
      const result = await manualWork.completeManualTask(req.params.id)
      res.json(result.ok ? 200 : 400, result)
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })
}
