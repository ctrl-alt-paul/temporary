/** @module server/routes/notifications — REST polling + SSE stream for dashboard notifications */
import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'
import { onNotification, getNotifications } from '../utils/notifications.js'

export default function register(router) {
  /** Polling endpoint — returns buffered notifications. ?since=ISO filters to newer. */
  router.get('/api/notifications', (req, res) => {
    const since = req.query.since || null
    res.json(200, { notifications: getNotifications(since) })
  })

  /** SSE stream — kept for any future real-time consumers. */
  router.get('/api/notifications/stream', (req, res) => {
    setupSseResponse(res, { sendConnected: true })
    startSseHeartbeat(res)

    const unsubscribe = onNotification((notification) => {
      try {
        res.write(`data: ${JSON.stringify(notification)}\n\n`)
      } catch {
        unsubscribe()
      }
    })

    req.on('close', () => unsubscribe())
  })
}
