/**
 * Lightweight HTTP router with named parameter extraction, body parsing, and CORS.
 *
 * Supports patterns like `/api/tasks/:id`, `/api/tasks/:id/run`, `/preview/:id/*`.
 * Named segments (`:name`) are extracted into `req.params`.  A trailing `*` captures
 * the rest of the path into `req.params['*']`.
 *
 * Built-in middleware:
 * - CORS preflight (OPTIONS) returns 204 for all /api/ paths
 * - JSON body parsing on POST/PUT/PATCH populates `req.body`
 * - Query string parsed into `req.query`
 * - Global error wrapper returns 500 on unhandled exceptions
 *
 * SSE routes can set `{ sse: true }` to prevent the router from interfering with
 * the response after the handler returns.
 *
 * @module server/router
 */

/**
 * @typedef {Object} Route
 * @property {string} method
 * @property {RegExp} pattern
 * @property {string[]} paramNames
 * @property {Function} handler
 * @property {boolean} sse
 */

/**
 * Compile a URL pattern like `/api/tasks/:id/run` into a RegExp and a list
 * of named parameter keys.
 * @param {string} pattern
 * @returns {{ regex: RegExp, paramNames: string[] }}
 */
function compilePattern(pattern) {
  const paramNames = []
  // Handle trailing wildcard
  const hasWildcard = pattern.endsWith('/*')
  const base = hasWildcard ? pattern.slice(0, -2) : pattern

  const regexStr = base.replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, (_match, name) => {
    paramNames.push(name)
    return '([^/]+)'
  })

  if (hasWildcard) {
    paramNames.push('*')
    return { regex: new RegExp(`^${regexStr}(?:/(.*))?$`), paramNames }
  }

  return { regex: new RegExp(`^${regexStr}$`), paramNames }
}

/**
 * Parse JSON body from an incoming request.
 * @param {import('http').IncomingMessage} req
 * @returns {Promise<Object>}
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const buf = Buffer.concat(chunks).toString('utf-8')
      if (!buf.trim()) return resolve({})
      try {
        resolve(JSON.parse(buf))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

/** Standard CORS headers applied to every JSON response. */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

/**
 * Send a JSON response with CORS headers.
 * @param {import('http').ServerResponse} res
 * @param {number} status
 * @param {any} data
 */
function sendCors(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...CORS_HEADERS })
  res.end(JSON.stringify(data))
}

/**
 * Create a new router instance.
 * @returns {Router}
 */
export function createRouter() {
  /** @type {Route[]} */
  const routes = []

  /**
   * Register a route handler.
   * @param {string} method
   * @param {string} pattern
   * @param {Function} handler
   * @param {{ sse?: boolean }} [options]
   */
  function addRoute(method, pattern, handler, options = {}) {
    const { regex, paramNames } = compilePattern(pattern)
    routes.push({ method: method.toUpperCase(), pattern: regex, paramNames, handler, sse: !!options.sse })
  }

  return {
    /** Register a GET route */
    get(pattern, handler, options) { addRoute('GET', pattern, handler, options) },
    /** Register a POST route */
    post(pattern, handler, options) { addRoute('POST', pattern, handler, options) },
    /** Register a PUT route */
    put(pattern, handler, options) { addRoute('PUT', pattern, handler, options) },
    /** Register a PATCH route */
    patch(pattern, handler, options) { addRoute('PATCH', pattern, handler, options) },
    /** Register a DELETE route */
    delete(pattern, handler, options) { addRoute('DELETE', pattern, handler, options) },

    /**
     * Match an incoming request against registered routes and invoke the handler.
     * @param {import('http').IncomingMessage} req
     * @param {import('http').ServerResponse} res
     * @returns {Promise<boolean>} true if a route matched
     */
    async handle(req, res) {
      const rawUrl = req.url || ''
      // Normalise: strip absolute-URL prefix, isolate pathname
      const fullPath = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
        ? new URL(rawUrl).pathname
        : rawUrl.split('?')[0]
      const method = (req.method || 'GET').toUpperCase()

      // Parse query string into req.query
      const qIdx = rawUrl.indexOf('?')
      req.query = qIdx >= 0
        ? Object.fromEntries(new URLSearchParams(rawUrl.slice(qIdx + 1)))
        : {}

      // CORS preflight
      if (method === 'OPTIONS' && fullPath.startsWith('/api/')) {
        res.writeHead(204, CORS_HEADERS)
        res.end()
        return true
      }

      // Find matching route
      for (const route of routes) {
        if (route.method !== method) continue
        const match = route.pattern.exec(fullPath)
        if (!match) continue

        // Extract named params
        req.params = {}
        for (let i = 0; i < route.paramNames.length; i++) {
          req.params[route.paramNames[i]] = decodeURIComponent(match[i + 1] || '')
        }

        // Parse body for write methods
        if (['POST', 'PUT', 'PATCH'].includes(method)) {
          try {
            req.body = await readBody(req)
          } catch {
            sendCors(res, 400, { error: 'Invalid JSON body' })
            return true
          }
        } else {
          req.body = {}
        }

        // Attach sendCors helper to response
        res.json = (status, data) => sendCors(res, status, data)

        // Execute handler with error wrapper
        try {
          await route.handler(req, res)
        } catch (err) {
          console.error('[Router]', method, fullPath, err)
          if (!res.headersSent) {
            sendCors(res, 500, { error: err.message || 'Internal error' })
          }
        }
        return true
      }

      return false // no route matched
    },

    /** Exposed for testing */
    _routes: routes,
    _compilePattern: compilePattern,
  }
}
