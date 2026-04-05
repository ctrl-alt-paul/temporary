/**
 * CLI watch session routes — register, list, read transcripts/logs.
 * @module server/routes/cliWatch
 */
import * as cliWatchService from '../services/cliWatchService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // POST /api/cli-watch — register a new watch session
  router.post('/api/cli-watch', (req, res) => {
    const { filename } = req.body ?? {}
    if (!filename || typeof filename !== 'string') {
      return res.json(400, { error: 'filename required' })
    }
    // Block path traversal
    if (filename.includes('/') || filename.includes('..')) {
      return res.json(400, { error: 'Invalid filename' })
    }
    const id = cliWatchService.createWatchSession(filename)
    res.json(200, { id })
  })

  // GET /api/cli-watch — list active sessions
  router.get('/api/cli-watch', (req, res) => {
    res.json(200, cliWatchService.listActiveSessions())
  })

  // GET /api/cli-watch/:id — session metadata
  router.get('/api/cli-watch/:id', (req, res) => {
    const session = cliWatchService.getSession(req.params.id)
    if (!session) return res.json(404, { error: 'Not found' })
    res.json(200, { ...session, isActive: cliWatchService.isSessionActive(req.params.id) })
  })

  // GET /api/cli-watch/:id/transcript — parsed JSONL events (for CliSessionDialog)
  router.get('/api/cli-watch/:id/transcript', async (req, res) => {
    try {
      const result = await cliWatchService.readWatchTranscript(req.params.id)
      res.json(200, result)
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })

  // GET /api/cli-watch/:id/log — raw log lines with offset
  router.get('/api/cli-watch/:id/log', (req, res) => {
    const offset = parseInt(req.query.offset) || 0
    res.json(200, cliWatchService.readWatchLog(req.params.id, offset))
  })

  // DELETE /api/cli-watch/:id — manual cleanup
  router.delete('/api/cli-watch/:id', (req, res) => {
    cliWatchService.removeSession(req.params.id)
    res.json(200, { ok: true })
  })
}
