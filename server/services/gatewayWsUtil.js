/**
 * Gateway WS Utility — brief connect-call-disconnect for RPCs not available over HTTP.
 * Used for: sessions.patch, chat.history, chat.abort
 * NOT a persistent connection — connects, sends one RPC, disconnects.
 */
import WebSocket from 'ws'
import { getAppState } from '../configStore.js'
import { signChallenge } from '../deviceIdentity.js'

const SCOPE_LIST = ['operator.admin', 'operator.approvals', 'operator.pairing', 'operator.read']
const RPC_TIMEOUT_MS = 15_000

/**
 * Connect to gateway, authenticate, send one RPC, return result, disconnect.
 * @param {string} method - RPC method (e.g. 'sessions.patch', 'chat.history', 'chat.abort')
 * @param {object} params - RPC params
 * @returns {Promise<any>} - RPC result
 */
export async function gatewayRpc(method, params) {
  const state = getAppState()
  if (!state.gatewayUrl || !state.token) {
    throw new Error('Gateway URL or token not configured')
  }

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      ws.close()
      reject(new Error(`Gateway RPC '${method}' timed out after ${RPC_TIMEOUT_MS}ms`))
    }, RPC_TIMEOUT_MS)

    const cleanup = () => {
      clearTimeout(timeout)
      try { ws.close() } catch {}
    }

    const ws = new WebSocket(state.gatewayUrl, { headers: { Origin: 'http://localhost:9091' } })
    let handshakeDone = false
    const rpcId = `rpc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

    ws.on('error', (err) => {
      cleanup()
      reject(new Error(`Gateway WS error: ${err.message}`))
    })

    ws.on('close', () => {
      clearTimeout(timeout)
    })

    ws.on('message', (data) => {
      let frame
      try { frame = JSON.parse(data.toString()) } catch { return }

      // Handle connect.challenge — authenticate
      if (frame.type === 'event' && frame.event === 'connect.challenge') {
        const nonce = frame.payload?.nonce
        if (!nonce) { cleanup(); reject(new Error('No nonce in connect.challenge')); return }

        const device = signChallenge(nonce, state.token, 'openclaw-control-ui', 'webchat', 'operator', SCOPE_LIST)
        const connectId = `ws-connect-${Date.now()}`
        ws.send(JSON.stringify({
          type: 'req', id: connectId, method: 'connect',
          params: {
            minProtocol: 3, maxProtocol: 3,
            client: { id: 'openclaw-control-ui', version: 'v1.0.0', platform: 'node', mode: 'webchat' },
            role: 'operator', scopes: SCOPE_LIST,
            auth: { token: state.token },
            caps: ['tool-events'],
            device,
          },
        }))
        return
      }

      // Handle connect response
      if (frame.type === 'res' && !handshakeDone) {
        if (!frame.ok) { cleanup(); reject(new Error(frame.error?.message || 'Connect rejected')); return }
        handshakeDone = true

        // Now send the actual RPC
        ws.send(JSON.stringify({ type: 'req', id: rpcId, method, params }))
        return
      }

      // Handle RPC response
      if (frame.type === 'res' && frame.id === rpcId) {
        cleanup()
        if (frame.ok) {
          resolve(frame.result !== undefined ? frame.result : frame.payload)
        } else {
          reject(new Error(frame.error?.message || `RPC '${method}' failed`))
        }
      }
    })
  })
}

// ─── Convenience wrappers ─────────────────────────────────────────────────

// Set session label only — model override is handled per-request via x-openclaw-model header
export async function setSessionLabel(sessionKey, label) {
  const params = { key: sessionKey }
  if (label) params.label = label
  return gatewayRpc('sessions.patch', params)
}

export async function getChatHistory(sessionKey, limit = 200) {
  return gatewayRpc('chat.history', { sessionKey, limit })
}

export async function abortChat(sessionKey, runId) {
  return gatewayRpc('chat.abort', { sessionKey, runId: runId || '' })
}

export async function sendSessionMessage(sessionKey, message) {
  return gatewayRpc('sessions.send', { key: sessionKey, message })
}
