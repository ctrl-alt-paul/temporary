/**
 * WebSocket gateway — browser connects here; we proxy to OpenClaw gateway with device auth.
 * Also handles terminal PTY multiplexing over the same WS connection.
 * Extracted from server/index.js (R29).
 * @module server/ws/gateway
 */

import { WebSocketServer } from 'ws'
import WebSocket from 'ws'
import pty from 'node-pty'
import { signChallenge } from '../deviceIdentity.js'
import { SCOPE_LIST } from '../config.js'

/**
 * Send connect to gateway with device identity.
 * @param {WebSocket} ws
 * @param {string} token
 * @param {string} nonce - The gateway's challenge nonce
 */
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

/**
 * Attach WebSocket upgrade handling and connection logic to an HTTP server.
 * @param {import('http').Server} server
 */
export function handleUpgrade(server) {
  const wss = new WebSocketServer({ noServer: true })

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
    console.error('[Project Studio] WebSocket server error:', err.message)
  })

  wss.on('connection', (clientWs, req) => {
    console.log('[Project Studio] Client WebSocket connected')
    let gatewayUrl = null
    let token = null
    let ocWs = null
    let handshakeDone = false
    let clientReady = false

    // ── Terminal PTY (multiplexed over gateway WS) ──
    let termPty = null

    function spawnTerminal(cols, rows) {
      if (termPty) return
      const shell = process.env.SHELL || '/bin/bash'
      termPty = pty.spawn(shell, [], {
        name: 'xterm-256color',
        cols: cols || 80,
        rows: rows || 24,
        cwd: process.env.HOME || '/home/paul',
        env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
      })
      console.log(`[Terminal] PTY spawned (pid=${termPty.pid})`)

      termPty.onData((d) => {
        if (clientWs.readyState === 1) {
          clientWs.send(JSON.stringify({ type: 'terminal.data', data: d }))
        }
      })
      termPty.onExit(({ exitCode }) => {
        console.log(`[Terminal] PTY exited (code=${exitCode})`)
        termPty = null
        if (clientWs.readyState === 1) {
          clientWs.send(JSON.stringify({ type: 'terminal.exited', code: exitCode }))
        }
      })
    }

    function killTerminal() {
      if (termPty) {
        console.log(`[Terminal] Killing PTY (pid=${termPty.pid})`)
        termPty.kill()
        termPty = null
      }
    }

    function handleTerminalMessage(msg) {
      switch (msg.type) {
        case 'terminal.open':
          spawnTerminal(msg.cols, msg.rows)
          return true
        case 'terminal.input':
          if (termPty && typeof msg.data === 'string') termPty.write(msg.data)
          return true
        case 'terminal.resize':
          if (termPty && typeof msg.cols === 'number' && typeof msg.rows === 'number') {
            termPty.resize(Math.max(1, msg.cols), Math.max(1, msg.rows))
          }
          return true
        case 'terminal.close':
          killTerminal()
          return true
        default:
          return false
      }
    }

    clientWs.on('message', (data) => {
      // Check for terminal messages first (before gateway init check)
      try {
        const parsed = JSON.parse(data.toString())
        if (parsed.type?.startsWith('terminal.')) {
          handleTerminalMessage(parsed)
          return
        }
      } catch { /* not JSON or not terminal — fall through */ }

      if (!clientReady) {
        try {
          const msg = JSON.parse(data.toString())
          if (msg.type === 'init' && msg.gatewayUrl && msg.token) {
            gatewayUrl = msg.gatewayUrl
            token = msg.token
            clientReady = true
            ocWs = new WebSocket(gatewayUrl, { headers: { Origin: 'http://localhost:9091' } })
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
                const safeCode = (typeof code === 'number' && ![1004, 1005, 1006].includes(code)) ? code : 1011
                const safeReason = reason ? Buffer.from(reason.toString()).slice(0, 123) : ""
                clientWs.close(safeCode, safeReason)
              }
            })
            ocWs.on('error', (err) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                const safeMsg = err.message ? err.message.slice(0, 123) : "error"
                clientWs.close(1011, safeMsg)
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
      killTerminal()
      if (ocWs && ocWs.readyState === WebSocket.OPEN) ocWs.close()
    })
  })
}
