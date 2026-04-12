/** @module server/routes/notifications — SSE stream for dashboard notifications */
import { setupSseResponse } from '../utils/sse.js'
import { onNotification } from '../utils/notifications.js'

export default function register(router) {
  router.get('/api/notifications/stream', (req, res) => {
    setupSseResponse(res, { sendConnected: true })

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
