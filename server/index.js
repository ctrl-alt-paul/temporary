/**
 * Gateway WebSocket proxy — browser connects here; we connect to OpenClaw (with device auth).
 * Also serves HTTP API for prompts and app-state (settings + chat last). All under app folder.
 */

import http from 'node:http'
import { WebSocketServer } from 'ws'
import WebSocket from 'ws'
import { signChallenge } from './deviceIdentity.js'
import * as data from './dataLayer.js'

const PORT = 9091
const SCOPE_LIST = ['operator.admin', 'operator.approvals', 'operator.pairing', 'operator.read']

// Send connect to gateway with device identity. Nonce must be the gateway's challenge nonce (no placeholder).
function sendConnect(ws, token, nonce) {
  const params = {
    minProtocol: 3,
    maxProtocol: 3,
    client: { id: 'openclaw-control-ui', version: 'v1.0.0', platform: 'node', mode: 'webchat' },
    role: 'operator',
    scopes: SCOPE_LIST,
    auth: { token },
    caps: ['tool-events'],
  }
  const device = signChallenge(nonce, token, 'openclaw-control-ui', 'webchat', 'operator', SCOPE_LIST)
  if (device) params.device = device
  const id = `mc-connect-${Date.now()}`
  ws.connectId = id
  ws.send(JSON.stringify({ type: 'req', id, method: 'connect', params }))
}

// Collect JSON body for API requests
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

function sendCors(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  res.end(JSON.stringify(data))
}

// Use noServer so we own all HTTP; only hand upgrade to ws for /gateway-ws (avoids ws swallowing /api requests)
const wss = new WebSocketServer({ noServer: true })

const server = http.createServer(async (req, res) => {
  const rawUrl = req.url || ''
  // req.url can be path-only (/api/prompts) or absolute (http://127.0.0.1:9091/api/prompts); normalize to path
  const url = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
    ? new URL(rawUrl).pathname
    : rawUrl.split('?')[0]
  const method = req.method || 'GET'

  // CORS preflight
  if (method === 'OPTIONS' && url.startsWith('/api/')) {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    })
    res.end()
    return
  }

  // API routes — handle first so they never fall through
  if (url.startsWith('/api/')) {
    // slice(5) = after "/api/"; slice(4) would leave a leading slash so "app-state" never matches
    const apiPath = (url.slice(5).replace(/\?.*$/, '').replace(/\/$/, '') || '').trim()
    const pathParts = apiPath.split('/').filter(Boolean)

    try {
      if (apiPath === 'health' && method === 'GET') {
        return sendCors(res, 200, { ok: true })
      }
      if (apiPath === 'prompts' && method === 'GET') {
        const list = data.getPrompts()
        return sendCors(res, 200, { prompts: list })
      }
      if (pathParts[0] === 'prompts' && pathParts.length === 2 && method === 'PATCH') {
        const id = decodeURIComponent(pathParts[1])
        const body = await readBody(req)
        const result = data.updatePrompt(id, body)
        if (!result.ok) return sendCors(res, 400, { error: result.error })
        return sendCors(res, 200, result.prompt)
      }
      if (apiPath === 'prompts' && method === 'POST') {
        const body = await readBody(req)
        const result = data.addPrompt(body)
        return sendCors(res, 201, result.prompt)
      }
      if (pathParts[0] === 'prompts' && pathParts.length === 2 && method === 'DELETE') {
        const id = decodeURIComponent(pathParts[1])
        const result = data.deletePrompt(id)
        if (!result.ok) return sendCors(res, 400, { error: result.error })
        return sendCors(res, 200, {})
      }
      if (apiPath === 'app-state' && method === 'GET') {
        const state = data.getAppState()
        return sendCors(res, 200, state)
      }
      if (apiPath === 'app-state' && method === 'PUT') {
        const body = await readBody(req)
        const state = data.putAppState(body)
        return sendCors(res, 200, state)
      }
      sendCors(res, 404, { error: 'Not found' })
    } catch (err) {
      console.error('[Mission Control API]', err)
      sendCors(res, 500, { error: err.message || 'Internal error' })
    }
    return
  }

  // Non-API HTTP
  res.writeHead(404)
  res.end()
})

// Handle only WebSocket upgrade for /gateway-ws
server.on('upgrade', (request, socket, head) => {
  const pathname = request.url?.split('?')[0] || ''
  if (pathname === '/gateway-ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request)
    })
  } else {
    socket.destroy()
  }
})

wss.on('error', (err) => {
  console.error('[Mission Control proxy] WebSocket server error:', err.message)
})

wss.on('connection', (clientWs, req) => {
  console.log('[Mission Control proxy] Client WebSocket connected')
  let gatewayUrl = null
  let token = null
  let ocWs = null
  let handshakeDone = false
  let clientReady = false

  clientWs.on('message', (data) => {
    if (!clientReady) {
      try {
        const msg = JSON.parse(data.toString())
        if (msg.type === 'init' && msg.gatewayUrl && msg.token) {
          gatewayUrl = msg.gatewayUrl
          token = msg.token
          clientReady = true
          // Send allowed origin so gateway.controlUi.allowedOrigins accepts the connection
          ocWs = new WebSocket(gatewayUrl, { headers: { Origin: 'http://localhost:9091' } })
          // Wait for gateway's pre-connect challenge; then send single connect with device + real nonce
          // (gateway requires device in first connect and validates nonce, so we cannot send connect on open)
          ocWs.on('message', (ocData) => {
            const frame = JSON.parse(ocData.toString())
            if (frame.type === 'event' && frame.event === 'connect.challenge') {
              const nonce = frame.payload?.nonce
              if (nonce) sendConnect(ocWs, token, nonce)
              return
            }
            if (frame.type === 'res' && frame.id === ocWs.connectId) {
              ocWs.connectId = null
              handshakeDone = frame.ok
              if (!frame.ok) {
                clientWs.close(1008, frame.error?.message || 'Connect rejected')
                ocWs.close()
                return
              }
            }
            if (handshakeDone && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(ocData.toString())
            }
          })
          ocWs.on('close', (code, reason) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              // 1004, 1005, 1006 are reserved and cannot be sent in a close frame; use 1011 for abnormal closure
              const safeCode = (typeof code === 'number' && ![1004, 1005, 1006].includes(code)) ? code : 1011
              const safeReason = reason ? Buffer.from(reason.toString()).slice(0, 123) : ""; clientWs.close(safeCode, safeReason)
            }
          })
          ocWs.on('error', (err) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              const safeMsg = err.message ? err.message.slice(0, 123) : "error"; clientWs.close(1011, safeMsg)
            }
          })
          return
        }
      } catch (e) {
        clientWs.close(1008, 'First message must be { type: "init", gatewayUrl, token }')
        return
      }
    }
    if (handshakeDone && ocWs && ocWs.readyState === WebSocket.OPEN) {
      ocWs.send(data)
    }
  })

  clientWs.on('close', () => {
    if (ocWs && ocWs.readyState === WebSocket.OPEN) ocWs.close()
  })
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Mission Control proxy] WebSocket proxy on ws://0.0.0.0:${PORT}/gateway-ws`)
  console.log(`[Mission Control proxy] HTTP API on http://0.0.0.0:${PORT}/api/ (prompts, app-state, health)`)
})
