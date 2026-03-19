/**
 * Tests for GatewayService routing logic:
 * - isGatewayLocal: direct connect only for ws:// localhost from a localhost browser
 * - getProxyWsUrl: uses window.location.hostname in DEV (not hardcoded localhost)
 *
 * Functions are replicated from GatewayService.ts to test pure logic without browser globals.
 */

import { describe, it, expect } from 'vitest'

// --- Replicate functions under test (must mirror GatewayService.ts exactly) ---

function isGatewayLocal(url: string, windowHostname?: string): boolean {
  if (windowHostname !== undefined) {
    if (windowHostname !== 'localhost' && windowHostname !== '127.0.0.1') return false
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

function getProxyWsUrl(windowHostname: string, windowProtocol: string, isDev: boolean): string {
  const protocol = windowProtocol === 'https:' ? 'wss:' : 'ws:'
  if (isDev) return `${protocol}//${windowHostname}:9091/gateway-ws`
  return `${protocol}//${windowHostname}/gateway-ws`
}

function ensureWebSocketUrl(url: string): string {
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

// --- isGatewayLocal ---

describe('isGatewayLocal', () => {
  describe('VM browser (localhost) + ws:// URL → direct connect', () => {
    it('ws://127.0.0.1:18789 from localhost → true', () => {
      expect(isGatewayLocal('ws://127.0.0.1:18789', 'localhost')).toBe(true)
    })
    it('ws://localhost:18789 from localhost → true', () => {
      expect(isGatewayLocal('ws://localhost:18789', 'localhost')).toBe(true)
    })
    it('ws://127.0.0.1:18789 from 127.0.0.1 → true', () => {
      expect(isGatewayLocal('ws://127.0.0.1:18789', '127.0.0.1')).toBe(true)
    })
  })

  describe('http:// URLs always use proxy (even from localhost)', () => {
    it('http://127.0.0.1:18789 from localhost → false', () => {
      // http:// stored URL must go via proxy — cannot direct-connect
      expect(isGatewayLocal('http://127.0.0.1:18789', 'localhost')).toBe(false)
    })
    it('http://127.0.0.1:18789 from 127.0.0.1 → false', () => {
      expect(isGatewayLocal('http://127.0.0.1:18789', '127.0.0.1')).toBe(false)
    })
  })

  describe('remote browser → always proxy', () => {
    it('ws://127.0.0.1:18789 from 192.168.1.110 → false', () => {
      expect(isGatewayLocal('ws://127.0.0.1:18789', '192.168.1.110')).toBe(false)
    })
    it('http://127.0.0.1:18789 from 192.168.1.110 → false', () => {
      expect(isGatewayLocal('http://127.0.0.1:18789', '192.168.1.110')).toBe(false)
    })
    it('ws://localhost:18789 from 192.168.1.110 → false', () => {
      expect(isGatewayLocal('ws://localhost:18789', '192.168.1.110')).toBe(false)
    })
    it('wss://tailscale-host from 192.168.1.110 → false', () => {
      expect(isGatewayLocal('wss://openclaw-linux-gui.tail14d082.ts.net', '192.168.1.110')).toBe(false)
    })
  })

  describe('wss:// remote gateway from localhost → not local', () => {
    it('wss://openclaw-linux-gui.tail14d082.ts.net from localhost → false', () => {
      expect(isGatewayLocal('wss://openclaw-linux-gui.tail14d082.ts.net', 'localhost')).toBe(false)
    })
  })

  describe('no window (SSR/Node)', () => {
    it('ws://127.0.0.1:18789 → true', () => {
      expect(isGatewayLocal('ws://127.0.0.1:18789', undefined)).toBe(true)
    })
    it('http://127.0.0.1:18789 → false (http not allowed for direct)', () => {
      expect(isGatewayLocal('http://127.0.0.1:18789', undefined)).toBe(false)
    })
    it('wss://remote → false', () => {
      expect(isGatewayLocal('wss://example.com', undefined)).toBe(false)
    })
  })
})

// --- getProxyWsUrl ---

describe('getProxyWsUrl', () => {
  describe('DEV mode — uses hostname:9091', () => {
    it('localhost → ws://localhost:9091/gateway-ws', () => {
      expect(getProxyWsUrl('localhost', 'http:', true)).toBe('ws://localhost:9091/gateway-ws')
    })
    it('192.168.1.110 → ws://192.168.1.110:9091/gateway-ws', () => {
      expect(getProxyWsUrl('192.168.1.110', 'http:', true)).toBe('ws://192.168.1.110:9091/gateway-ws')
    })
    it('https context → wss://192.168.1.110:9091/gateway-ws', () => {
      expect(getProxyWsUrl('192.168.1.110', 'https:', true)).toBe('wss://192.168.1.110:9091/gateway-ws')
    })
    it('Tailscale → wss://tailscale-host:9091/gateway-ws', () => {
      expect(getProxyWsUrl('openclaw-linux-gui.tail14d082.ts.net', 'https:', true))
        .toBe('wss://openclaw-linux-gui.tail14d082.ts.net:9091/gateway-ws')
    })
  })

  describe('production mode — uses host (no port)', () => {
    it('192.168.1.110 → ws://192.168.1.110/gateway-ws', () => {
      expect(getProxyWsUrl('192.168.1.110', 'http:', false)).toBe('ws://192.168.1.110/gateway-ws')
    })
    it('https → wss', () => {
      expect(getProxyWsUrl('openclaw-linux-gui.tail14d082.ts.net', 'https:', false))
        .toBe('wss://openclaw-linux-gui.tail14d082.ts.net/gateway-ws')
    })
  })
})

// --- ensureWebSocketUrl ---

describe('ensureWebSocketUrl', () => {
  it('leaves ws://localhost alone', () => {
    expect(ensureWebSocketUrl('ws://127.0.0.1:18789')).toBe('ws://127.0.0.1:18789')
  })
  it('upgrades ws:// to wss:// for remote hosts', () => {
    expect(ensureWebSocketUrl('ws://192.168.1.110:18789')).toBe('wss://192.168.1.110:18789')
  })
  it('leaves wss:// alone', () => {
    expect(ensureWebSocketUrl('wss://example.com')).toBe('wss://example.com')
  })
  it('leaves non-ws URLs alone', () => {
    expect(ensureWebSocketUrl('http://127.0.0.1:18789')).toBe('http://127.0.0.1:18789')
  })
})

// --- End-to-end routing scenarios ---

describe('routing scenarios', () => {
  it('VM browser + http:// gateway URL → proxy mode', () => {
    const gatewayUrl = 'http://127.0.0.1:18789'
    const browserHost = 'localhost'
    const useProxy = !isGatewayLocal(gatewayUrl, browserHost)
    const proxyUrl = getProxyWsUrl(browserHost, 'http:', true)
    expect(useProxy).toBe(true)
    expect(proxyUrl).toBe('ws://localhost:9091/gateway-ws')
  })

  it('VM browser + ws:// gateway URL → direct connect', () => {
    const gatewayUrl = 'ws://127.0.0.1:18789'
    const browserHost = 'localhost'
    const useProxy = !isGatewayLocal(gatewayUrl, browserHost)
    expect(useProxy).toBe(false)
  })

  it('PC browser (LAN) + http:// gateway URL → proxy on correct host', () => {
    const gatewayUrl = 'http://127.0.0.1:18789'
    const browserHost = '192.168.1.110'
    const useProxy = !isGatewayLocal(gatewayUrl, browserHost)
    const proxyUrl = getProxyWsUrl(browserHost, 'http:', true)
    expect(useProxy).toBe(true)
    expect(proxyUrl).toBe('ws://192.168.1.110:9091/gateway-ws')
  })

  it('PC browser (LAN) + ws:// gateway URL → proxy on correct host', () => {
    const gatewayUrl = 'ws://127.0.0.1:18789'
    const browserHost = '192.168.1.110'
    const useProxy = !isGatewayLocal(gatewayUrl, browserHost)
    const proxyUrl = getProxyWsUrl(browserHost, 'http:', true)
    expect(useProxy).toBe(true)
    expect(proxyUrl).toBe('ws://192.168.1.110:9091/gateway-ws')
  })

  it('Tailscale browser + any gateway URL → proxy with wss', () => {
    const gatewayUrl = 'http://127.0.0.1:18789'
    const browserHost = 'openclaw-linux-gui.tail14d082.ts.net'
    const useProxy = !isGatewayLocal(gatewayUrl, browserHost)
    const proxyUrl = getProxyWsUrl(browserHost, 'https:', true)
    expect(useProxy).toBe(true)
    expect(proxyUrl).toBe('wss://openclaw-linux-gui.tail14d082.ts.net:9091/gateway-ws')
  })
})
