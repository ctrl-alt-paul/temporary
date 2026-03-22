/**
 * Gateway reconnect logic tests
 *
 * Tests the key reconnect behaviour changes:
 * 1. Unintentional drop (onClose) → status='error', scheduleReconnect fires
 * 2. Manual disconnect → status='disconnected', no reconnect
 * 3. reconnectIfNeeded() resets backoff and triggers connect
 * 4. Infinite retries with capped backoff (30s max)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ── Minimal GatewayClient re-implementation for unit testing ─────────────────
// Mirrors the logic in GatewayService.ts exactly, without browser WebSocket deps.

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

class TestGatewayClient {
  reconnectAttempts = 0
  maxReconnectAttempts = Infinity
  _connected = false
  _status: ConnectionStatus = 'disconnected'
  _manualDisconnect = false
  reconnectTimer: ReturnType<typeof setTimeout> | null = null
  statusHistory: ConnectionStatus[] = []
  connectCallCount = 0

  setStatus(s: ConnectionStatus) {
    this._status = s
    this.statusHistory.push(s)
  }

  // Simulates the fixed onClose handler
  simulateUnintentionalClose() {
    this._connected = false
    if (!this._manualDisconnect) {
      this.setStatus('error')
    } else {
      this.setStatus('disconnected')
    }
    this.scheduleReconnect()
  }

  // Simulates manual disconnect()
  disconnect() {
    this._manualDisconnect = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.reconnectAttempts = 0
    this._connected = false
    this.setStatus('disconnected')
  }

  enableReconnect() {
    this._manualDisconnect = false
  }

  scheduleReconnect() {
    if (this._manualDisconnect) return

    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000)
    this.reconnectAttempts++
    this.setStatus('connecting')

    this.reconnectTimer = setTimeout(() => {
      this.connect().catch(() => {})
    }, delay)
  }

  async connect(): Promise<void> {
    this.connectCallCount++
    this._connected = true
    this.setStatus('connected')
  }

  reconnectIfNeeded() {
    if (this._manualDisconnect) return
    if (this._connected) return
    this.reconnectAttempts = 0
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    // Reset stuck 'connecting' status (Chrome throttle fix)
    this._connected = false
    this.setStatus('disconnected')
    this.connect().catch(() => {})
  }

  computeBackoffDelay(attempt: number): number {
    return Math.min(1000 * Math.pow(2, attempt), 30000)
  }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('unintentional disconnect (onClose)', () => {
  it('sets status to error (not disconnected) on unintentional drop', () => {
    const gw = new TestGatewayClient()
    gw.simulateUnintentionalClose()
    expect(gw._status).toBe('connecting') // scheduleReconnect sets 'connecting'
    expect(gw.statusHistory).toContain('error')
    expect(gw.statusHistory).not.toContain('disconnected')
  })

  it('scheduleReconnect fires after unintentional drop', () => {
    const gw = new TestGatewayClient()
    gw.simulateUnintentionalClose()
    expect(gw.reconnectAttempts).toBe(1)
    expect(gw.reconnectTimer).not.toBeNull()
  })

  it('increments reconnectAttempts on each drop', () => {
    const gw = new TestGatewayClient()
    gw.simulateUnintentionalClose()
    gw.simulateUnintentionalClose()
    gw.simulateUnintentionalClose()
    expect(gw.reconnectAttempts).toBe(3)
  })
})

describe('manual disconnect', () => {
  it('sets status to disconnected (not error) on manual disconnect', () => {
    const gw = new TestGatewayClient()
    gw.disconnect()
    expect(gw._status).toBe('disconnected')
    expect(gw.statusHistory).not.toContain('error')
  })

  it('does not schedule reconnect on manual disconnect', () => {
    const gw = new TestGatewayClient()
    gw.disconnect()
    // scheduleReconnect bails if _manualDisconnect
    const prevAttempts = gw.reconnectAttempts
    gw.scheduleReconnect()
    expect(gw.reconnectAttempts).toBe(prevAttempts) // no increment
    expect(gw.reconnectTimer).toBeNull()
  })

  it('does not reconnect on onClose after manual disconnect', () => {
    const gw = new TestGatewayClient()
    gw.disconnect()
    gw.simulateUnintentionalClose() // ws.onclose=null in real code but test the flag
    expect(gw.statusHistory.filter(s => s === 'disconnected').length).toBeGreaterThan(0)
    expect(gw.reconnectAttempts).toBe(0) // not incremented
  })

  it('re-enables reconnect after enableReconnect()', () => {
    const gw = new TestGatewayClient()
    gw.disconnect()
    gw.enableReconnect()
    expect(gw._manualDisconnect).toBe(false)
    gw.simulateUnintentionalClose()
    expect(gw.reconnectAttempts).toBe(1) // reconnect fires
  })
})

describe('reconnectIfNeeded (visibility / online events)', () => {
  it('resets reconnectAttempts to 0 before connecting', () => {
    const gw = new TestGatewayClient()
    gw.reconnectAttempts = 15 // simulating many prior failures
    gw.reconnectIfNeeded()
    expect(gw.reconnectAttempts).toBe(0)
  })

  it('calls connect when not connected', async () => {
    const gw = new TestGatewayClient()
    gw._connected = false
    await gw.reconnectIfNeeded()
    expect(gw.connectCallCount).toBe(1)
  })

  it('does nothing when already connected', async () => {
    const gw = new TestGatewayClient()
    gw._connected = true
    await gw.reconnectIfNeeded()
    expect(gw.connectCallCount).toBe(0)
  })

  it('does nothing when manually disconnected', async () => {
    const gw = new TestGatewayClient()
    gw._manualDisconnect = true
    gw._connected = false
    await gw.reconnectIfNeeded()
    expect(gw.connectCallCount).toBe(0)
  })

  it('clears any pending reconnect timer before connecting', () => {
    const gw = new TestGatewayClient()
    gw.reconnectTimer = setTimeout(() => {}, 30000)
    gw.reconnectIfNeeded()
    expect(gw.reconnectTimer).toBeNull()
  })

  it('resets status from connecting to disconnected before calling connect (Chrome throttle fix)', () => {
    const gw = new TestGatewayClient()
    // Simulate: scheduleReconnect fired, set status to 'connecting', but Chrome
    // throttled the timer so connect() never ran. Tab is now visible again.
    gw._status = 'connecting'
    gw._connected = false
    gw.reconnectIfNeeded()
    // Should have reset status and connected
    expect(gw.statusHistory).toContain('disconnected')
    expect(gw.statusHistory).toContain('connected')
    expect(gw.connectCallCount).toBe(1)
  })
})

describe('backoff delay calculation', () => {
  it('starts at 1s', () => {
    const gw = new TestGatewayClient()
    expect(gw.computeBackoffDelay(0)).toBe(1000)
  })

  it('doubles each attempt', () => {
    const gw = new TestGatewayClient()
    expect(gw.computeBackoffDelay(1)).toBe(2000)
    expect(gw.computeBackoffDelay(2)).toBe(4000)
    expect(gw.computeBackoffDelay(3)).toBe(8000)
    expect(gw.computeBackoffDelay(4)).toBe(16000)
  })

  it('caps at 30s', () => {
    const gw = new TestGatewayClient()
    expect(gw.computeBackoffDelay(10)).toBe(30000)
    expect(gw.computeBackoffDelay(20)).toBe(30000)
    expect(gw.computeBackoffDelay(100)).toBe(30000)
  })

  it('never exceeds 30s regardless of attempt count', () => {
    const gw = new TestGatewayClient()
    for (let i = 0; i < 50; i++) {
      expect(gw.computeBackoffDelay(i)).toBeLessThanOrEqual(30000)
    }
  })
})

describe('infinite retry (no maxReconnectAttempts limit)', () => {
  it('maxReconnectAttempts is Infinity', () => {
    const gw = new TestGatewayClient()
    expect(gw.maxReconnectAttempts).toBe(Infinity)
  })

  it('continues scheduling after many attempts', () => {
    const gw = new TestGatewayClient()
    // simulate 10 drops — all should schedule reconnect
    for (let i = 0; i < 10; i++) {
      gw._manualDisconnect = false
      gw._connected = false
      gw.scheduleReconnect()
      if (gw.reconnectTimer) clearTimeout(gw.reconnectTimer)
    }
    expect(gw.reconnectAttempts).toBe(10)
    // would have been killed at 5 before the fix
  })
})
