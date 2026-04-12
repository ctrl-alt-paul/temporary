/**
 * @module server/utils/notifications
 * Global notification emitter for dashboard events. Services call
 * emitNotification() and the SSE endpoint at /api/notifications/stream
 * delivers them to connected dashboard clients.
 */
import { EventEmitter } from 'node:events'

const emitter = new EventEmitter()
emitter.setMaxListeners(50)

/**
 * Emit a notification event. Connected SSE clients receive it immediately.
 * @param {object} notification
 * @param {string} notification.type — 'job_complete' | 'job_failed' | 'info'
 * @param {string} notification.title
 * @param {string} [notification.message]
 * @param {object} [notification.metadata]
 */
export function emitNotification(notification) {
  emitter.emit('notification', {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    ...notification,
  })
}

/** Subscribe to notifications — returns unsubscribe function. */
export function onNotification(handler) {
  emitter.on('notification', handler)
  return () => emitter.off('notification', handler)
}
