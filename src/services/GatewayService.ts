import type { GatewayEvent } from '@/types'
import { signChallenge } from './deviceIdentity'
import { getAppState, putAppState } from './AppStateService'

const DEFAULT_GATEWAY_URL = 'ws://127.0.0.1:18789'
const DEFAULT_TOKEN = '336c8bc3f58170117d76c5dd9b091f2cb2f80245c06bc194'

// UUID generation with fallback for non-secure contexts (plain HTTP on LAN)
function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}


/** Resolve gateway URL and token from server app-state; fallback to defaults if API fails. */
async function getGatewayConfig(): Promise<{ gatewayUrl: string; token: string }> {
  try {
    const state = await getAppState()
    return {
      gatewayUrl: state.gatewayUrl || DEFAULT_GATEWAY_URL,
      token: state.token || DEFAULT_TOKEN,
    }
  } catch {
    return { gatewayUrl: DEFAULT_GATEWAY_URL, token: DEFAULT_TOKEN }
  }
}

/**
 * Use wss:// for remote hosts so connection works (Tailscale/gateways typically serve WSS on 443).
 * Also upgrade when page is HTTPS to avoid mixed-content blocking. Keep ws:// for localhost only.
 */
function ensureWebSocketUrl(url: string): string {
  if (typeof window === 'undefined') return url
  if (!url.startsWith('ws://')) return url
  try {
    const u = new URL(url)
    const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
    if (isLocal) return url
    return url.replace(/^ws:\/\//i, 'wss://')
  } catch {
    return url
  }
}

/** True if gateway is local (direct connect — no proxy needed).
 * Only returns true when ALL of:
 *   1. The browser is on localhost/127.0.0.1 (remote browsers must use proxy)
 *   2. The stored gateway URL uses ws:// or wss:// scheme (http:// URLs must use proxy)
 *   3. The gateway hostname is localhost or 127.0.0.1
 */
function isGatewayLocal(url: string): boolean {
  if (typeof window !== 'undefined') {
    const h = window.location.hostname
    if (h !== 'localhost' && h !== '127.0.0.1') return false // browser is remote → always use proxy
  }
  // Only ws:// or wss:// URLs can be direct — http:// URLs must go via proxy
  if (!url.startsWith('ws://') && !url.startsWith('wss://')) return false
  try {
    const u = new URL(url)
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  } catch {
    return false
  }
}

/** WebSocket URL for the local proxy (backend holds OpenClaw connection; no HTTPS required).
 * Use window.location.host (includes port) so all access points work:
 * localhost:9090, LAN 192.168.1.110:9090, and Tailscale HTTPS on port 9090.
 */
function getProxyWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:9091/gateway-ws'
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  if (import.meta.env.DEV) return `${protocol}//${window.location.host}/gateway-ws`
  return `${protocol}//${window.location.host}/gateway-ws`
}

/** Optional overrides when connecting (e.g. from Settings). When provided, values are persisted to server app-state. */
export interface ConnectOptions {
  gatewayUrl?: string
  token?: string
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (reason: unknown) => void
}

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

class GatewayClient {
  private ws: WebSocket | null = null
  private pending = new Map<string, PendingRequest>()
  private eventHandlers = new Set<(event: GatewayEvent) => void>()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempts = 0
  private _connected = false
  private _status: ConnectionStatus = 'disconnected'
  private _manualDisconnect = false
  private statusListeners = new Set<(status: ConnectionStatus) => void>()
  /** Resolve/reject for the connect() promise; cleared once we get connect res or timeout/error */
  private connectResolve: (() => void) | null = null
  private connectReject: ((err: unknown) => void) | null = null
  /** When true, we connected via proxy; first 'res' ok is the connect handshake. */
  private useProxy = false
  private waitingForConnectRes = false
  /** Token used for this connection (for connect.challenge response). */
  private currentToken = ''

  get connected(): boolean {
    return this._connected
  }

  get status(): ConnectionStatus {
    return this._status
  }

  private setStatus(status: ConnectionStatus): void {
    this._status = status
    this.statusListeners.forEach(listener => listener(status))
  }

  onStatusChange(listener: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  async connect(options?: ConnectOptions): Promise<void> {
    if (this._status === 'connecting' || this._connected) {
      console.log('[Gateway] Already connected or connecting')
      return
    }

    // Resolve URL and token from server app-state; persist overrides when provided
    let url: string
    let token: string
    if (options?.gatewayUrl !== undefined || options?.token !== undefined) {
      const state = await getGatewayConfig()
      const next = {
        gatewayUrl: options.gatewayUrl !== undefined ? options.gatewayUrl || DEFAULT_GATEWAY_URL : state.gatewayUrl,
        token: options.token !== undefined ? options.token || DEFAULT_TOKEN : state.token,
      }
      try {
        await putAppState(next)
      } catch (e) {
        console.warn('[Gateway] Failed to persist app-state:', e)
      }
      url = next.gatewayUrl
      token = next.token
    } else {
      const state = await getGatewayConfig()
      url = state.gatewayUrl
      token = state.token
    }

    this.currentToken = token
    this.setStatus('connecting')
    this.useProxy = !isGatewayLocal(url)
    this.waitingForConnectRes = this.useProxy
    const connectUrl = this.useProxy
      ? getProxyWsUrl()
      : ensureWebSocketUrl(url)
    if (this.useProxy) {
      console.log('[Gateway] Using proxy (backend connects to OpenClaw; no HTTPS required)')
    } else if (connectUrl !== url) {
      console.log('[Gateway] Using', connectUrl, '(remote host: upgraded ws:// to wss://)')
    }

    this.connectResolve = null
    this.connectReject = null
    const gatewayUrlForProxy = ensureWebSocketUrl(url)
    return new Promise((resolve, reject) => {
      this.connectResolve = resolve
      this.connectReject = reject
      let timeoutId: ReturnType<typeof setTimeout> | null = null

      const clearTimeoutAndDone = () => {
        if (timeoutId != null) {
          clearTimeout(timeoutId)
          timeoutId = null
        }
      }

      const finish = (success: boolean, err?: unknown) => {
        clearTimeoutAndDone()
        if (this.connectResolve || this.connectReject) {
          if (success) {
            this.connectResolve?.()
          } else {
            this.connectReject?.(err ?? new Error('Connect failed'))
          }
          this.connectResolve = null
          this.connectReject = null
        }
      }

      try {
        this.ws = new WebSocket(connectUrl)

        const onOpen = () => {
          clearTimeoutAndDone()
          this.reconnectAttempts = 0
          if (this.useProxy) {
            console.log('[Gateway] Proxy connected, sending init...')
            this.ws?.send(
              JSON.stringify({ type: 'init', gatewayUrl: gatewayUrlForProxy, token })
            )
          } else {
            console.log('[Gateway] WebSocket open, sending connect handshake...')
            this.sendConnect(token).then(
              () => finish(true),
              () => {}
            )
          }
        }

        const onClose = (e: CloseEvent) => {
          clearTimeoutAndDone()
          console.log('[Gateway] Disconnected:', e.code, e.reason)
          this._connected = false
          // Use 'error' (not 'disconnected') so scheduleReconnect doesn't bail —
          // 'disconnected' is reserved for intentional manual disconnects only.
          if (!this._manualDisconnect) {
            this.setStatus('error')
          } else {
            this.setStatus('disconnected')
          }
          if (this.connectReject) {
            this.connectReject(new Error(`Connection closed: ${e.code} ${e.reason || 'unknown'}`))
            this.connectResolve = null
            this.connectReject = null
          }
          this.scheduleReconnect()
        }

        const onError = (error: Event) => {
          clearTimeoutAndDone()
          console.error('[Gateway] Error:', error)
          this.setStatus('error')
          if (this.connectReject) {
            this.connectReject(error)
            this.connectResolve = null
            this.connectReject = null
          }
        }

        this.ws.onopen = onOpen
        this.ws.onmessage = (event) => this.handleMessage(event.data)
        this.ws.onclose = onClose
        this.ws.onerror = onError

        timeoutId = setTimeout(() => {
          timeoutId = null
          if (this._status === 'connecting') {
            this.setStatus('error')
            this.ws?.close()
            finish(false, new Error('Connection timeout (10s). For remote URLs over HTTPS use wss:// instead of ws://.'))
          }
        }, 10000)
      } catch (error) {
        clearTimeoutAndDone()
        this.setStatus('error')
        this.connectReject?.(error)
        this.connectResolve = null
        this.connectReject = null
        reject(error)
      }
    })
  }

  /** Send connect RPC; if nonce is provided, include device auth (signed challenge). */
  private async sendConnect(token: string, nonce?: string): Promise<void> {
    const params: Record<string, unknown> = {
      minProtocol: 3,
      maxProtocol: 3,
      client: {
        id: 'openclaw-control-ui',
        version: 'v1.0.0',
        platform: 'web',
        mode: 'webchat',
      },
      role: 'operator',
      scopes: ['operator.admin', 'operator.approvals', 'operator.pairing', 'operator.read'],
      auth: { token },
      caps: ['tool-events'],
    }
    if (nonce) {
      const device = await signChallenge(nonce, token)
      if (device) {
        params.device = device
        console.log('[Gateway] Sending connect with device auth (challenge response)')
      }
    }
    const payload = await this.request<unknown>('connect', params)
    this._connected = true
    this.setStatus('connected')
    if (this.ws?.url) console.log('[Gateway] Connected to', this.ws.url)
  }

  private scheduleReconnect(): void {
    // Only skip reconnect on intentional manual disconnect
    if (this._manualDisconnect) {
      return
    }

    // Cap backoff at 30s (infinite retries — tab visibility will also trigger reconnect)
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000)
    this.reconnectAttempts++

    console.log(`[Gateway] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})...`)
    this.setStatus('connecting')

    this.reconnectTimer = setTimeout(() => {
      this.connect().catch((err) => {
        console.error('[Gateway] Reconnect failed:', err)
      })
    }, delay)
  }

  /** Called by App when tab becomes visible or network comes back online.
   *  Resets the backoff counter and triggers an immediate reconnect attempt.
   */
  public reconnectIfNeeded(): void {
    if (this._manualDisconnect) return
    if (this._connected && this.ws?.readyState === WebSocket.OPEN) return
    console.log('[Gateway] Visibility/online event — triggering reconnect')
    this.reconnectAttempts = 0
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    // Reset status and close stale socket — connect() guards on 'connecting' so
    // we must clear it here, otherwise a Chrome-throttled timer that never fired
    // leaves status stuck at 'connecting' and connect() silently bails.
    if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
      this.ws.onclose = null
      this.ws.onerror = null
      this.ws.close()
      this.ws = null
    }
    this._connected = false
    this.setStatus('disconnected')
    this.connect().catch((err) => {
      console.error('[Gateway] Reconnect on visibility failed:', err)
    })
  }

  disconnect(): void {
    console.log('[Gateway] Manual disconnect')
    this._manualDisconnect = true

    // Clear any pending reconnect
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }

    // Reset reconnect attempts on manual disconnect
    this.reconnectAttempts = 0

    // Close WebSocket if open
    if (this.ws) {
      this.ws.onclose = null // Prevent auto-reconnect on manual disconnect
      this.ws.close()
      this.ws = null
    }

    this._connected = false
    this.setStatus('disconnected')
  }

  /** Re-enable auto-reconnect after a manual disconnect (e.g. user clicks reconnect). */
  public enableReconnect(): void {
    this._manualDisconnect = false
  }

  isConnected(): boolean {
    return this._connected && this.ws?.readyState === WebSocket.OPEN
  }

  async request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('Gateway not connected')
    }

    const id = generateId()
    const message = { type: 'req', id, method, params }

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject })

      this.ws?.send(JSON.stringify(message))

      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`Request ${method} timed out`))
        }
      }, 30000)
    })
  }

  /** Send a raw JSON message over the WebSocket (for terminal multiplexing etc.). */
  sendRaw(msg: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg))
    }
  }

  private handleMessage(data: string): void {
    try {
      const message = JSON.parse(data)

      if (message.type === 'event') {
        if (message.event === 'connect.challenge') {
          const nonce = message.payload?.nonce as string | undefined
          if (nonce) {
            console.log('[Gateway] Received connect.challenge, responding with device auth')
            this.sendConnect(this.currentToken, nonce).then(
              () => {
                if (this.connectResolve) {
                  this.connectResolve()
                  this.connectResolve = null
                  this.connectReject = null
                }
              },
              (err) => {
                console.error('[Gateway] Connect with device auth failed:', err)
                this.setStatus('error')
                if (this.connectReject) {
                  this.connectReject(err)
                  this.connectResolve = null
                  this.connectReject = null
                }
              }
            )
          }
        }
        const event = message as unknown as GatewayEvent
        this.eventHandlers.forEach((handler) => handler(event))
        return
      }

      if (message.type === 'res') {
        if (this.waitingForConnectRes) {
          this.waitingForConnectRes = false
          if (message.ok) {
            this._connected = true
            this.setStatus('connected')
            if (this.ws?.url) console.log('[Gateway] Connected via proxy')
            if (this.connectResolve) {
              this.connectResolve()
              this.connectResolve = null
              this.connectReject = null
            }
          } else {
            this.setStatus('error')
            if (this.connectReject) {
              this.connectReject(new Error(message.error?.message || 'Connect rejected'))
              this.connectResolve = null
              this.connectReject = null
            }
          }
          return
        }
        const pending = this.pending.get(message.id)
        if (!pending) return

        this.pending.delete(message.id)

        if (message.ok) {
          pending.resolve(message.payload)
        } else {
          const error = new Error(message.error?.message || 'Request failed')
          ;(error as any).code = message.error?.code
          pending.reject(error)
        }
      }

      // Pass through terminal.* messages (multiplexed over gateway WS)
      if (typeof message.type === 'string' && message.type.startsWith('terminal.')) {
        this.eventHandlers.forEach((handler) => handler(message as any))
      }
    } catch (error) {
      console.error('[Gateway] Failed to parse message:', error)
    }
  }

  onEvent(handler: (event: GatewayEvent) => void): () => void {
    this.eventHandlers.add(handler)
    return () => this.eventHandlers.delete(handler)
  }
}

export const gateway = new GatewayClient()
export default gateway
