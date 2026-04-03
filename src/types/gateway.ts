/**
 * Gateway types — connection options and internal request tracking for GatewayClient.
 * @module types/gateway
 */

/** Optional overrides when connecting (e.g. from Settings). When provided, values are persisted to server app-state. */
export interface ConnectOptions {
  gatewayUrl?: string
  token?: string
}

export interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (reason: unknown) => void
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

/** Typed error for gateway request failures (replaces `as any` cast). */
export class GatewayError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
    this.name = 'GatewayError'
  }
}
