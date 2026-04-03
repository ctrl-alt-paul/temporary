/**
 * PS Logs route — tail mission-control-dev service logs.
 * @module server/routes/psLogs
 */

import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(execChild)

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/ps-logs', async (req, res) => {
    const lines = Math.min(parseInt(req.query.lines) || 200, 1000)
    const since = req.query.since || '1h ago'
    try {
      const { stdout } = await execAsync(
        `journalctl --user -u mission-control-dev --no-pager -n ${lines} --since "${since}" -o short-monotonic 2>&1`
      )
      const cleaned = stdout.replace(/^\s*\[[\d.]+\]\s+\S+\s+\S+:\s*(?:\[[01]\]\s*)?/gm, '')
      res.json(200, { logs: cleaned })
    } catch (err) {
      res.json(200, { logs: err.stdout || err.message || 'Failed to read logs' })
    }
  })
}
