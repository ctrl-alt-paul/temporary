/**
 * Tests for CLI watch service — session scanning, registration, transcript reading,
 * log reading, cleanup, route handlers, and command-to-session matching.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { existsSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'fs'
import { join } from 'path'

// We test the service functions directly (pure Node, no DB needed)
// The service module uses /tmp/ps-cli-sessions/ as WATCH_DIR
const WATCH_DIR = '/tmp/ps-cli-sessions'

// Dynamically import to avoid module-level side effects interfering between tests
let service: typeof import('../server/services/cliWatchService.js')

beforeAll(async () => {
  // Ensure the watch dir exists
  if (!existsSync(WATCH_DIR)) mkdirSync(WATCH_DIR, { recursive: true })
  service = await import('../server/services/cliWatchService.js')
})

afterAll(() => {
  // Clean up test files
  try {
    const files = readdirSync(WATCH_DIR)
    for (const f of files) {
      if (f.startsWith('test-')) {
        rmSync(join(WATCH_DIR, f), { force: true })
      }
    }
  } catch { /* ok */ }
})

// ─── createWatchSession ─────────────────────────────────────────────

describe('createWatchSession', () => {
  it('creates a session with watch- prefix ID', () => {
    const id = service.createWatchSession('test-create.jsonl')
    expect(id).toMatch(/^watch-/)
    const session = service.getSession(id)
    expect(session).not.toBeNull()
    expect(session!.filename).toBe('test-create.jsonl')
    expect(session!.isStructured).toBe(true)
  })

  it('marks .log files as not structured', () => {
    const id = service.createWatchSession('test-create.log')
    const session = service.getSession(id)
    expect(session!.isStructured).toBe(false)
  })
})

// ─── isSessionActive ────────────────────────────────────────────────

describe('isSessionActive', () => {
  it('returns true for a recently-modified file', () => {
    const filename = 'test-active.jsonl'
    writeFileSync(join(WATCH_DIR, filename), '{"type":"system"}\n')
    const id = service.createWatchSession(filename)
    expect(service.isSessionActive(id)).toBe(true)
  })

  it('returns false for a non-existent session', () => {
    expect(service.isSessionActive('watch-nonexistent')).toBe(false)
  })

  it('returns false when the file does not exist', () => {
    const id = service.createWatchSession('test-missing-file.jsonl')
    // File was never created, so stat should fail
    expect(service.isSessionActive(id)).toBe(false)
  })
})

// ─── listActiveSessions ─────────────────────────────────────────────

describe('listActiveSessions', () => {
  it('returns only sessions with active files', () => {
    writeFileSync(join(WATCH_DIR, 'test-list-active.jsonl'), '{"type":"system"}\n')
    service.createWatchSession('test-list-active.jsonl')
    const active = service.listActiveSessions()
    const found = active.find(s => s.filename === 'test-list-active.jsonl')
    expect(found).toBeDefined()
  })
})

// ─── readWatchTranscript ────────────────────────────────────────────

describe('readWatchTranscript', () => {
  it('parses JSONL events from a .jsonl file', async () => {
    const filename = 'test-transcript.jsonl'
    const events = [
      { type: 'system', subtype: 'init', model: 'claude-sonnet-4-20250514' },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] } },
      { type: 'result', result: 'done', total_cost_usd: 0.01, duration_ms: 5000 },
    ]
    writeFileSync(join(WATCH_DIR, filename), events.map(e => JSON.stringify(e)).join('\n') + '\n')
    const id = service.createWatchSession(filename)

    const result = await service.readWatchTranscript(id)
    expect(result.events).toHaveLength(3)
    expect(result.events[0].type).toBe('system')
    expect(result.events[1].type).toBe('assistant')
    expect(result.events[2].type).toBe('result')
  })

  it('returns empty events for non-structured sessions', async () => {
    const id = service.createWatchSession('test-raw.log')
    writeFileSync(join(WATCH_DIR, 'test-raw.log'), 'some raw output\n')
    const result = await service.readWatchTranscript(id)
    expect(result.events).toEqual([])
  })

  it('skips malformed JSON lines gracefully', async () => {
    const filename = 'test-malformed.jsonl'
    writeFileSync(join(WATCH_DIR, filename), '{"type":"system"}\nBAD LINE\n{"type":"result"}\n')
    const id = service.createWatchSession(filename)
    const result = await service.readWatchTranscript(id)
    expect(result.events).toHaveLength(2)
  })
})

// ─── readWatchLog ───────────────────────────────────────────────────

describe('readWatchLog', () => {
  it('reads all lines with offset tracking', () => {
    const filename = 'test-log-offset.log'
    writeFileSync(join(WATCH_DIR, filename), 'line1\nline2\nline3\n')
    const id = service.createWatchSession(filename)

    const first = service.readWatchLog(id, 0)
    expect(first.lines.length).toBeGreaterThanOrEqual(3)
    expect(first.offset).toBeGreaterThan(0)

    // Second read with previous offset should return no new lines (file unchanged)
    const second = service.readWatchLog(id, first.offset)
    expect(second.lines).toHaveLength(0)
  })

  it('returns empty for non-existent session', () => {
    const result = service.readWatchLog('watch-nonexistent', 0)
    expect(result.lines).toEqual([])
    expect(result.isComplete).toBe(true)
  })
})

// ─── scanForNewSessions ─────────────────────────────────────────────

describe('scanForNewSessions', () => {
  it('auto-registers new files in the watch directory', () => {
    const filename = 'test-scan-new.jsonl'
    writeFileSync(join(WATCH_DIR, filename), '{"type":"system"}\n')

    // Before scan, there should be no session for this exact file
    // (unless a previous test registered it)
    service.scanForNewSessions()

    // After scan, the file should be tracked
    const active = service.listActiveSessions()
    const found = active.find(s => s.filename === filename)
    expect(found).toBeDefined()
  })

  it('does not register non .jsonl/.log files', () => {
    const filename = 'test-scan-skip.txt'
    writeFileSync(join(WATCH_DIR, filename), 'ignored\n')
    service.scanForNewSessions()
    const active = service.listActiveSessions()
    const found = active.find(s => s.filename === filename)
    expect(found).toBeUndefined()
    // Cleanup
    rmSync(join(WATCH_DIR, filename), { force: true })
  })
})

// ─── removeSession ──────────────────────────────────────────────────

describe('removeSession', () => {
  it('removes a session from the in-memory map', () => {
    const id = service.createWatchSession('test-remove.jsonl')
    expect(service.getSession(id)).not.toBeNull()
    service.removeSession(id)
    expect(service.getSession(id)).toBeNull()
  })
})

// ─── cleanupOldSessions ────────────────────────────────────────────

describe('cleanupOldSessions', () => {
  it('runs without error (no old sessions to clean)', () => {
    expect(() => service.cleanupOldSessions()).not.toThrow()
  })
})

// ─── extractSessionFilename (frontend utility) ─────────────────────

// Import the frontend matching utility directly
// (it's pure TS with no React dependencies)
import { extractSessionFilename, matchCommandToSession } from '../src/hooks/useCliWatcher'

describe('extractSessionFilename', () => {
  it('extracts filename from redirect command', () => {
    const cmd = 'setsid claude --print "task" > /tmp/ps-cli-sessions/abc123.jsonl 2>&1 &'
    expect(extractSessionFilename(cmd)).toBe('abc123.jsonl')
  })

  it('extracts filename from append redirect', () => {
    const cmd = 'claude code >> /tmp/ps-cli-sessions/session.log 2>&1'
    expect(extractSessionFilename(cmd)).toBe('session.log')
  })

  it('extracts filename when path appears as argument', () => {
    const cmd = 'claude --output /tmp/ps-cli-sessions/out.jsonl --print "do stuff"'
    expect(extractSessionFilename(cmd)).toBe('out.jsonl')
  })

  it('returns null for commands without session paths', () => {
    expect(extractSessionFilename('ls -la /tmp')).toBeNull()
    expect(extractSessionFilename('echo hello')).toBeNull()
  })
})

describe('matchCommandToSession', () => {
  const sessions = [
    { id: 'watch-1', filename: 'abc.jsonl', startedAt: '', isStructured: true },
    { id: 'watch-2', filename: 'raw.log', startedAt: '', isStructured: false },
  ]

  it('matches a command to the correct session', () => {
    const cmd = 'setsid claude > /tmp/ps-cli-sessions/abc.jsonl 2>&1 &'
    const match = matchCommandToSession(cmd, sessions)
    expect(match).not.toBeNull()
    expect(match!.id).toBe('watch-1')
  })

  it('matches .log sessions too', () => {
    const cmd = 'script > /tmp/ps-cli-sessions/raw.log'
    const match = matchCommandToSession(cmd, sessions)
    expect(match!.id).toBe('watch-2')
  })

  it('returns null when no session matches', () => {
    const cmd = 'setsid claude > /tmp/other/output.jsonl'
    expect(matchCommandToSession(cmd, sessions)).toBeNull()
  })

  it('returns null for empty sessions list', () => {
    const cmd = 'setsid claude > /tmp/ps-cli-sessions/abc.jsonl'
    expect(matchCommandToSession(cmd, [])).toBeNull()
  })
})
