/**
 * @module errorHandler
 * Global error handler that maps AppError subclasses to HTTP responses.
 * Unknown errors are logged and returned as 500 Internal Server Error.
 */
import { AppError } from '../utils/errors.js'

/**
 * Send a JSON response with CORS headers.
 * @param {import('http').ServerResponse} res
 * @param {number} statusCode
 * @param {object} body
 */
function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  })
  res.end(JSON.stringify(body))
}

/**
 * Handle an error and send the appropriate HTTP response.
 * @param {Error} err
 * @param {import('http').IncomingMessage | null} req
 * @param {import('http').ServerResponse} res
 */
export function errorHandler(err, req, res) {
  if (res.headersSent) {
    console.error('[ErrorHandler] Headers already sent:', err.message)
    return
  }

  if (err instanceof AppError) {
    const body = { error: err.message, code: err.code }
    if (err.details) body.details = err.details
    sendJson(res, err.statusCode, body)
    return
  }

  console.error('[ErrorHandler] Unhandled error:', err)
  sendJson(res, 500, { error: 'Internal server error', code: 'INTERNAL_ERROR' })
}
