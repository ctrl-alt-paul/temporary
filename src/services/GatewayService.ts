/**
 * GatewayClient — WebSocket client for OpenClaw gateway communication.
 * Utility functions live in @/lib/gatewayUtils; types in @/types/gateway.
 * @module services/GatewayService
 */
import type { GatewayEvent } from '@/types'
import { signChallenge } from './deviceIdentity'
import { putAppState } from './AppStateService'
import { generateId } from '@/utils/id'
import { getGatewayConfig, ensureWebSocketUrl, isGatewayLocal, getProxyWsUrl, DEFAULT_GATEWAY_URL, DEFAULT_TOKEN } from '@/lib/gatewayUtils'
import { GatewayError } from '@/types/gateway'
import type { ConnectOptions, PendingRequest, ConnectionStatus } from '@/types/gateway'

export type { ConnectOptions } from '@/types/gateway'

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
  private connectResolve: (() => void) | null = null
  private connectReject: ((err: unknown) => void) | null = null
  private useProxy = false
  private waitingForConnectRes = false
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
    await this.request<unknown>('connect', params)
    this._connected = true
    this.setStatus('connected')
    if (this.ws?.url) console.log('[Gateway] Connected to', this.ws.url)
  }

  private scheduleReconnect(): void {
    if (this._manualDisconnect) return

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

  public reconnectIfNeeded(): void {
    if (this._manualDisconnect) return
    if (this._connected && this.ws?.readyState === WebSocket.OPEN) return
    console.log('[Gateway] Visibility/online event — triggering reconnect')
    this.reconnectAttempts = 0
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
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

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.reconnectAttempts = 0

    if (this.ws) {
      this.ws.onclose = null
      this.ws.close()
      this.ws = null
    }

    this._connected = false
    this.setStatus('disconnected')
  }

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
          const error = new GatewayError(message.error?.message || 'Request failed', message.error?.code)
          pending.reject(error)
        }
      }

      // Pass through terminal.* messages (multiplexed over gateway WS)
      if (typeof message.type === 'string' && message.type.startsWith('terminal.')) {
        this.eventHandlers.forEach((handler) => handler(message as GatewayEvent))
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
