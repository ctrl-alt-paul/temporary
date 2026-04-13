// Tests for R18: Backend SSE utility extraction
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
function readSrc(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}

// ── Unit tests for SSE utility functions ────────────────────────────

// Dynamic import since server code is ESM .js
async function loadSse() {
  return import('../server/utils/sse.js')
}

describe('R18: SSE utility', () => {
  describe('formatSseEvent', () => {
    it('formats event and data as SSE string', async () => {
      const { formatSseEvent } = await loadSse()
      const result = formatSseEvent('task_started', { taskId: '123' })
      expect(result).toBe('event: task_started\ndata: {"taskId":"123"}\n\n')
    })

    it('handles complex data objects', async () => {
      const { formatSseEvent } = await loadSse()
      const result = formatSseEvent('progress', { a: 1, b: [2, 3] })
      expect(result).toContain('event: progress\n')
      expect(result).toContain('"a":1')
      expect(result).toContain('"b":[2,3]')
      expect(result.endsWith('\n\n')).toBe(true)
    })
  })

  describe('setupSseResponse', () => {
    it('writes SSE headers to response', async () => {
      const { setupSseResponse } = await loadSse()
      const writeHead = vi.fn()
      const write = vi.fn()
      const res = { writeHead, write } as any
      setupSseResponse(res)
      expect(writeHead).toHaveBeenCalledWith(200, expect.objectContaining({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      }))
      expect(write).not.toHaveBeenCalled()
    })

    it('sends connected event when sendConnected is true', async () => {
      const { setupSseResponse } = await loadSse()
      const writeHead = vi.fn()
      const write = vi.fn()
      const res = { writeHead, write } as any
      setupSseResponse(res, { sendConnected: true })
      expect(write).toHaveBeenCalledWith('event: connected\ndata: {}\n\n')
    })

    it('includes CORS method and header fields', async () => {
      const { setupSseResponse } = await loadSse()
      const writeHead = vi.fn()
      const res = { writeHead, write: vi.fn() } as any
      setupSseResponse(res)
      const headers = writeHead.mock.calls[0][1]
      expect(headers['Access-Control-Allow-Methods']).toContain('GET')
      expect(headers['Access-Control-Allow-Headers']).toBe('Content-Type')
    })
  })

  describe('startSseHeartbeat', () => {
    it('sends SSE comment pings at the configured interval', async () => {
      const { startSseHeartbeat } = await loadSse()
      const write = vi.fn()
      const on = vi.fn()
      const res = { write, on } as any

      vi.useFakeTimers()
      try {
        const stop = startSseHeartbeat(res, { intervalMs: 1000 })
        expect(write).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1000)
        expect(write).toHaveBeenCalledWith(': ping\n\n')
        expect(write).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(1000)
        expect(write).toHaveBeenCalledTimes(2)

        stop()
        vi.advanceTimersByTime(5000)
        expect(write).toHaveBeenCalledTimes(2) // no more after stop
      } finally {
        vi.useRealTimers()
      }
    })

    it('registers a close handler that stops the timer', async () => {
      const { startSseHeartbeat } = await loadSse()
      const write = vi.fn()
      let closeHandler: Function | undefined
      const on = vi.fn((event: string, cb: Function) => {
        if (event === 'close') closeHandler = cb
      })
      const res = { write, on } as any

      vi.useFakeTimers()
      try {
        startSseHeartbeat(res, { intervalMs: 500 })
        expect(on).toHaveBeenCalledWith('close', expect.any(Function))

        vi.advanceTimersByTime(500)
        expect(write).toHaveBeenCalledTimes(1)

        // Simulate disconnect
        closeHandler!()
        vi.advanceTimersByTime(2000)
        expect(write).toHaveBeenCalledTimes(1) // stopped
      } finally {
        vi.useRealTimers()
      }
    })

    it('clears timer on write error', async () => {
      const { startSseHeartbeat } = await loadSse()
      let callCount = 0
      const write = vi.fn(() => {
        callCount++
        if (callCount >= 2) throw new Error('disconnected')
      })
      const on = vi.fn()
      const res = { write, on } as any

      vi.useFakeTimers()
      try {
        startSseHeartbeat(res, { intervalMs: 100 })
        vi.advanceTimersByTime(100)
        expect(write).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(100)
        expect(write).toHaveBeenCalledTimes(2)
        // After error, timer should be cleared
        vi.advanceTimersByTime(500)
        expect(write).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('createSseClientManager', () => {
    it('tracks client count', async () => {
      const { createSseClientManager } = await loadSse()
      const mgr = createSseClientManager()
      expect(mgr.getClientCount('proj1')).toBe(0)
      const res = { on: vi.fn(), write: vi.fn() } as any
      mgr.addClient('proj1', res)
      expect(mgr.getClientCount('proj1')).toBe(1)
    })

    it('broadcasts to all clients for a key', async () => {
      const { createSseClientManager } = await loadSse()
      const mgr = createSseClientManager()
      const res1 = { on: vi.fn(), write: vi.fn() } as any
      const res2 = { on: vi.fn(), write: vi.fn() } as any
      mgr.addClient('proj1', res1)
      mgr.addClient('proj1', res2)
      const count = mgr.broadcast('proj1', 'test', { msg: 'hi' })
      expect(count).toBe(2)
      expect(res1.write).toHaveBeenCalledWith(expect.stringContaining('event: test'))
      expect(res2.write).toHaveBeenCalledWith(expect.stringContaining('"msg":"hi"'))
    })

    it('returns 0 when broadcasting to unknown key', async () => {
      const { createSseClientManager } = await loadSse()
      const mgr = createSseClientManager()
      expect(mgr.broadcast('unknown', 'test', {})).toBe(0)
    })

    it('auto-removes client on close event', async () => {
      const { createSseClientManager } = await loadSse()
      const mgr = createSseClientManager()
      let closeHandler: Function
      const res = {
        on: vi.fn((event: string, cb: Function) => { if (event === 'close') closeHandler = cb }),
        write: vi.fn(),
      } as any
      mgr.addClient('proj1', res)
      expect(mgr.getClientCount('proj1')).toBe(1)
      closeHandler!()
      expect(mgr.getClientCount('proj1')).toBe(0)
    })

    it('handles write errors gracefully during broadcast', async () => {
      const { createSseClientManager } = await loadSse()
      const mgr = createSseClientManager()
      const badRes = {
        on: vi.fn(),
        write: vi.fn(() => { throw new Error('disconnected') }),
      } as any
      const goodRes = { on: vi.fn(), write: vi.fn() } as any
      mgr.addClient('proj1', badRes)
      mgr.addClient('proj1', goodRes)
      // Should not throw
      const count = mgr.broadcast('proj1', 'test', {})
      expect(count).toBe(2)
      expect(goodRes.write).toHaveBeenCalled()
    })
  })
})

// ── Codebase integration checks ─────────────────────────────────────

describe('R18: SSE code moved to utility', () => {
  it('server/utils/sse.js exports the 4 functions', () => {
    const src = readSrc('server/utils/sse.js')
    expect(src).toContain('export function setupSseResponse')
    expect(src).toContain('export function formatSseEvent')
    expect(src).toContain('export function startSseHeartbeat')
    expect(src).toContain('export function createSseClientManager')
  })

  it('taskRunnerService imports from sse utility', () => {
    const src = readSrc('server/services/taskRunnerService.js')
    expect(src).toContain("from '../utils/sse.js'")
    expect(src).not.toMatch(/const sseClients = new Map/)
  })

  it('route files import setupSseResponse and startSseHeartbeat from sse utility', () => {
    const projectChatSrc = readSrc('server/routes/projectChat.js')
    const taskRunnerSrc = readSrc('server/routes/taskRunner.js')
    const notifSrc = readSrc('server/routes/notifications.js')
    expect(projectChatSrc).toContain("import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'")
    expect(taskRunnerSrc).toContain("import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'")
    expect(notifSrc).toContain("import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'")
  })

  it('projectChat and ideas use startSseHeartbeat instead of manual setInterval', () => {
    const pcSrc = readSrc('server/routes/projectChat.js')
    const ideasSrc = readSrc('server/routes/ideas.js')
    // Should not have manual keepAlive intervals
    expect(pcSrc).not.toContain('setInterval')
    expect(ideasSrc).not.toContain('setInterval')
    // Should use the shared helper
    expect(pcSrc).toContain('startSseHeartbeat')
    expect(ideasSrc).toContain('startSseHeartbeat')
  })

  it('index.js no longer has inline SSE header blocks', () => {
    const src = readSrc('server/index.js')
    // Should not have raw writeHead with text/event-stream
    const matches = src.match(/writeHead\(200,\s*\{[^}]*text\/event-stream/g)
    expect(matches).toBeNull()
  })
})
