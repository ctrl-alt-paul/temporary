/**
 * Gateway WebSocket proxy — browser connects here; we connect to OpenClaw (with device auth).
 * Avoids browser Origin requirement so Mission Control can run on plain http://localhost.
 */

import http from 'node:http'
import { WebSocketServer } from 'ws'
import WebSocket from 'ws'
import { signChallenge } from './deviceIdentity.js'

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

const server = http.createServer((req, res) => {
  res.writeHead(404)
  res.end()
})

const wss = new WebSocketServer({ server, path: '/gateway-ws' })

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
              clientWs.close(code, reason)
            }
          })
          ocWs.on('error', (err) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.close(1011, err.message)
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

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[Mission Control proxy] WebSocket proxy on ws://127.0.0.1:${PORT}/gateway-ws`)
})
