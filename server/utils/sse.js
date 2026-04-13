// SSE (Server-Sent Events) utility — response setup, event formatting, and client management.

/**
 * Write standard SSE headers to a response and optionally send a connected event.
 * @param {import('http').ServerResponse} res
 * @param {{ sendConnected?: boolean }} [options]
 */
export function setupSseResponse(res, { sendConnected = false } = {}) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  if (sendConnected) {
    res.write('event: connected\ndata: {}\n\n')
  }
}

/**
 * Format data as an SSE event string.
 * @param {string} event - Event name
 * @param {any} data - Payload (will be JSON-stringified)
 * @returns {string}
 */
export function formatSseEvent(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

/**
 * Start an SSE heartbeat that sends a comment ping at a regular interval.
 * Prevents idle proxy/load-balancer disconnects on long-lived SSE streams.
 * Returns a cleanup function — call it (or rely on res 'close') to stop the timer.
 * @param {import('http').ServerResponse} res
 * @param {{ intervalMs?: number }} [options]
 * @returns {() => void} stop function
 */
export function startSseHeartbeat(res, { intervalMs = 15_000 } = {}) {
  const timer = setInterval(() => {
    try { res.write(': ping\n\n') } catch { clearInterval(timer) }
  }, intervalMs)
  const stop = () => clearInterval(timer)
  res.on('close', stop)
  return stop
}

/**
 * Create a client manager that tracks SSE response objects keyed by an identifier.
 * Handles auto-cleanup on client disconnect.
 * @returns {{ addClient: Function, broadcast: Function, getClientCount: Function }}
 */
export function createSseClientManager() {
  const clients = new Map()
  return {
    addClient(key, res) {
      if (!clients.has(key)) clients.set(key, new Set())
      clients.get(key).add(res)
      res.on('close', () => {
        const set = clients.get(key)
        if (set) {
          set.delete(res)
          if (set.size === 0) clients.delete(key)
        }
      })
    },
    broadcast(key, event, data) {
      const set = clients.get(key)
      if (!set) return 0
      const payload = formatSseEvent(event, data)
      for (const res of set) {
        try { res.write(payload) } catch { /* client disconnected */ }
      }
      return set.size
    },
    getClientCount(key) {
      return clients.get(key)?.size || 0
    },
  }
}
