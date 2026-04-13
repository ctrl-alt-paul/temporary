/**
 * @module server/utils/notifications
 * Global notification hub. Services call emitNotification() which buffers
 * notifications in memory and broadcasts to any SSE listeners.
 * GET /api/notifications returns the buffer for polling clients.
 */
import { EventEmitter } from 'node:events'

const emitter = new EventEmitter()
emitter.setMaxListeners(50)

const MAX_BUFFER = 50
/** @type {Array<object>} In-memory ring buffer of recent notifications. */
const buffer = []

/**
 * Emit a notification event. Buffered for polling and broadcast to SSE clients.
 * @param {object} notification
 * @param {string} notification.type — 'job_complete' | 'job_failed' | 'info'
 * @param {string} notification.title
 * @param {string} [notification.message]
 * @param {object} [notification.metadata]
 */
export function emitNotification(notification) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    ...notification,
  }
  buffer.unshift(entry)
  if (buffer.length > MAX_BUFFER) buffer.length = MAX_BUFFER
  emitter.emit('notification', entry)
}

/** Subscribe to notifications — returns unsubscribe function. */
export function onNotification(handler) {
  emitter.on('notification', handler)
  return () => emitter.off('notification', handler)
}

/** Get buffered notifications, optionally filtered to those after a timestamp. */
export function getNotifications(since) {
  if (!since) return [...buffer]
  return buffer.filter((n) => n.timestamp > since)
}
