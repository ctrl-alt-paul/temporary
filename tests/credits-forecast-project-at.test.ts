/**
 * Phase E §11 §5 — projectAt(provider, atIso, windowLabel?) tests.
 * Covers: recent-snapshot velocity path, reset-in-window behaviour,
 * ancient-past credits_daily fallback, zero-sample provider (empty
 * shape), invalid input.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let forecast: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-projectat-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  forecast = await import('../server/services/creditsForecastService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM credits_snapshots').run()
  db.prepare('DELETE FROM credits_daily').run()
})

function insertSnapshot(
  provider: string,
  capturedAt: string,
  utilizationPct: number | null,
  resetsAt: string | null = null,
) {
  sqlite.getDb().prepare(
    `INSERT INTO credits_snapshots (id, captured_at, provider, window_label, utilization_pct, resets_at, fetch_ok)
     VALUES (?, ?, ?, NULL, ?, ?, 1)`,
  ).run(randomUUID(), capturedAt, provider, utilizationPct, resetsAt)
}

function insertRollup(date: string, provider: string, avg: number) {
  sqlite.getDb().prepare(
    `INSERT INTO credits_daily (date, provider, avg_utilization_pct, snapshots_counted)
     VALUES (?, ?, ?, 0)`,
  ).run(date, provider, avg)
}

describe('projectAt', () => {
  it('returns empty shape for unknown provider (zero samples)', () => {
    const res = forecast.projectAt('claude', new Date(Date.now() + 60 * 60 * 1000).toISOString())
    expect(res.projected_utilization_pct).toBe(null)
    expect(res.source).toBe('none')
    expect(res.confidence).toBe('low')
  })

  it('projects forward using linear velocity on recent snapshots', () => {
    // Build 4 hourly-ish snapshots rising 10% → 20% → 30% → 40% (10%/hr).
    const nowMs = Date.now()
    for (let i = 3; i >= 0; i--) {
      const capturedAt = new Date(nowMs - i * 60 * 60 * 1000).toISOString()
      insertSnapshot('claude', capturedAt, 40 - i * 10)
    }

    // Ask about 2h from "now" — should project ~60 (40 + 10*2).
    const at = new Date(nowMs + 2 * 60 * 60 * 1000).toISOString()
    const res = forecast.projectAt('claude', at)
    expect(res.source).toBe('recent')
    expect(res.resets_in_window).toBe(false)
    expect(res.projected_utilization_pct).not.toBeNull()
    expect(res.projected_utilization_pct).toBeGreaterThan(50)
    expect(res.projected_utilization_pct).toBeLessThan(70)
  })

  it('returns 0% with resets_in_window=true when atIso is past resets_at', () => {
    const nowMs = Date.now()
    const resetsAt = new Date(nowMs + 30 * 60 * 1000).toISOString() // 30 min from now
    for (let i = 3; i >= 0; i--) {
      const capturedAt = new Date(nowMs - i * 60 * 60 * 1000).toISOString()
      insertSnapshot('claude', capturedAt, 40 - i * 10, resetsAt)
    }

    // Ask about 2h from now — past the 30-min reset.
    const at = new Date(nowMs + 2 * 60 * 60 * 1000).toISOString()
    const res = forecast.projectAt('claude', at)
    expect(res.resets_in_window).toBe(true)
    expect(res.projected_utilization_pct).toBe(0)
  })

  it('falls back to credits_daily for ancient past lookups', () => {
    // 120 days ago — past default 90-day retention.
    const oldMs = Date.now() - 120 * 24 * 60 * 60 * 1000
    const oldIso = new Date(oldMs).toISOString()
    insertRollup(oldIso.slice(0, 10), 'claude', 42)

    const res = forecast.projectAt('claude', oldIso)
    expect(res.source).toBe('rollup')
    expect(res.projected_utilization_pct).toBe(42)
    expect(res.confidence).toBe('low')
  })

  it('returns source=none when ancient past has no rollup row', () => {
    const oldIso = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString()
    const res = forecast.projectAt('claude', oldIso)
    expect(res.source).toBe('none')
    expect(res.projected_utilization_pct).toBe(null)
  })

  it('returns none for invalid atIso', () => {
    const res = forecast.projectAt('claude', 'not-a-date')
    expect(res.source).toBe('none')
    expect(res.projected_utilization_pct).toBe(null)
  })

  it('finds windowed snapshots when caller omits windowLabel', () => {
    // Mimics live Claude: every snapshot row has a window_label
    // (Session/Sonnet/Week) — no window_label IS NULL row exists.
    const nowMs = Date.now()
    for (let i = 3; i >= 0; i--) {
      const ts = new Date(nowMs - i * 60 * 60 * 1000).toISOString()
      sqlite.getDb().prepare(
        `INSERT INTO credits_snapshots (id, captured_at, provider, window_label, utilization_pct, fetch_ok)
         VALUES (?, ?, 'claude', 'Session', ?, 1)`,
      ).run(`cs-win-${i}`, ts, 40 - i * 10)
    }
    const at = new Date(nowMs + 60 * 60 * 1000).toISOString()
    const res = forecast.projectAt('claude', at)
    expect(res.source).toBe('recent')
    expect(res.projected_utilization_pct).not.toBeNull()
  })
})
