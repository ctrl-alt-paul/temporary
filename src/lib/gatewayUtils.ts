/**
 * Gateway URL/config utility functions — resolves gateway URL, token, and WebSocket URLs.
 * Extracted from GatewayService.ts to reduce class file size.
 * @module lib/gatewayUtils
 */

import { getAppState } from '@/services/AppStateService'

const DEFAULT_GATEWAY_URL = 'ws://127.0.0.1:18789'
const DEFAULT_TOKEN = '336c8bc3f58170117d76c5dd9b091f2cb2f80245c06bc194'

/** Resolve gateway URL and token from server app-state; fallback to defaults if API fails. */
export async function getGatewayConfig(): Promise<{ gatewayUrl: string; token: string }> {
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
export function ensureWebSocketUrl(url: string): string {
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
export function isGatewayLocal(url: string): boolean {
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
export function getProxyWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:9091/gateway-ws'
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  if (import.meta.env.DEV) return `${protocol}//${window.location.host}/gateway-ws`
  return `${protocol}//${window.location.host}/gateway-ws`
}

export { DEFAULT_GATEWAY_URL, DEFAULT_TOKEN }
