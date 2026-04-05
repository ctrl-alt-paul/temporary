/**
 * @module server/services/cliWatchService
 * Manages ephemeral CLI session files in /tmp/ps-cli-sessions/.
 * Provides registration, listing, transcript reading, and cleanup.
 */
import { existsSync, mkdirSync, statSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

const WATCH_DIR = '/tmp/ps-cli-sessions'
const MAX_AGE_MS = 24 * 60 * 60 * 1000 // 24h

// Ensure dir exists
if (!existsSync(WATCH_DIR)) mkdirSync(WATCH_DIR, { recursive: true })

const sessions = new Map() // sessionId -> { id, filename, startedAt, isStructured }

export function createWatchSession(filename) {
  const id = `watch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const isStructured = filename.endsWith('.jsonl')
  sessions.set(id, { id, filename, startedAt: new Date().toISOString(), isStructured })
  return id
}

export function listActiveSessions() {
  return [...sessions.values()].filter(s => isSessionActive(s.id))
}

export function getSession(id) {
  return sessions.get(id) ?? null
}

export function isSessionActive(id) {
  const session = sessions.get(id)
  if (!session) return false
  const filepath = join(WATCH_DIR, session.filename)
  try {
    const stat = statSync(filepath)
    return Date.now() - stat.mtimeMs < 30_000
  } catch {
    return false
  }
}

export async function readWatchTranscript(id) {
  const session = sessions.get(id)
  if (!session || !session.isStructured) return { events: [] }
  const filepath = join(WATCH_DIR, session.filename)
  if (!existsSync(filepath)) return { events: [] }

  const events = []
  const rl = createInterface({ input: createReadStream(filepath), crlfDelay: Infinity })
  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try { events.push(JSON.parse(trimmed)) } catch { /* skip malformed lines */ }
  }
  return { events, isActive: isSessionActive(id) }
}

export function readWatchLog(id, offset = 0) {
  const session = sessions.get(id)
  if (!session) return { lines: [], offset: 0, isComplete: true }
  const filepath = join(WATCH_DIR, session.filename)
  if (!existsSync(filepath)) return { lines: [], offset: 0, isComplete: true }

  const content = readFileSync(filepath, 'utf-8')
  const allLines = content.split('\n')
  const lines = allLines.slice(offset)
  return { lines, offset: allLines.length, isComplete: !isSessionActive(id) }
}

/** Scan /tmp/ps-cli-sessions/ for new files not already tracked; auto-register them. */
export function scanForNewSessions() {
  try {
    const files = readdirSync(WATCH_DIR)
    const tracked = new Set([...sessions.values()].map(s => s.filename))
    for (const file of files) {
      if (tracked.has(file)) continue
      if (!file.endsWith('.jsonl') && !file.endsWith('.log')) continue
      // Only register if the file is recent (active within 30s)
      const filepath = join(WATCH_DIR, file)
      try {
        const stat = statSync(filepath)
        if (Date.now() - stat.mtimeMs < 30_000) {
          createWatchSession(file)
        }
      } catch { /* skip unreadable files */ }
    }
  } catch { /* dir may not exist yet */ }
}

/** Remove a session from the in-memory map. */
export function removeSession(id) {
  sessions.delete(id)
}

export function cleanupOldSessions() {
  const now = Date.now()
  // Clean in-memory sessions older than 24h
  for (const [id, session] of sessions) {
    if (now - new Date(session.startedAt).getTime() > MAX_AGE_MS) {
      sessions.delete(id)
    }
  }
  // Clean files in WATCH_DIR older than 24h
  try {
    const files = readdirSync(WATCH_DIR)
    for (const file of files) {
      const filepath = join(WATCH_DIR, file)
      const stat = statSync(filepath)
      if (now - stat.mtimeMs > MAX_AGE_MS) {
        unlinkSync(filepath)
      }
    }
  } catch { /* ignore */ }
}
