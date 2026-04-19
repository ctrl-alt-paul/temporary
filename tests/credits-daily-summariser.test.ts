/**
 * Phase E §11 §4 — credits_daily rollup summariser.
 * Covers idempotency (re-running the same date overwrites stats rather
 * than duplicating rows), avg/min/max correctness across multiple
 * providers, and retention-gated deletion of raw snapshots.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let forecast: any
let settings: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-daily-rollup-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  forecast = await import('../server/services/creditsForecastService.js')
  settings = await import('../server/services/dex/settingsService.js')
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

function insertSnapshot(provider: string, capturedAt: string, utilizationPct: number, costUsd: number | null = null) {
  sqlite.getDb().prepare(
    `INSERT INTO credits_snapshots (id, captured_at, provider, window_label, utilization_pct, cost_usd_today, fetch_ok)
     VALUES (?, ?, ?, NULL, ?, ?, 1)`,
  ).run(randomUUID(), capturedAt, provider, utilizationPct, costUsd)
}

describe('summariseDailyIntoRollup', () => {
  it('computes avg/min/max per provider for a given UTC date', () => {
    insertSnapshot('claude', '2026-04-15T01:00:00.000Z', 20, 0.10)
    insertSnapshot('claude', '2026-04-15T12:00:00.000Z', 40, 0.25)
    insertSnapshot('claude', '2026-04-15T23:00:00.000Z', 60, 0.05)
    insertSnapshot('cursor', '2026-04-15T06:00:00.000Z', 10, null)
    insertSnapshot('cursor', '2026-04-15T18:00:00.000Z', 30, null)
    // Out-of-range row — must be ignored.
    insertSnapshot('claude', '2026-04-14T23:59:00.000Z', 99, 5)

    const res = forecast.summariseDailyIntoRollup({ date: '2026-04-15', deleteOldSnapshots: false })
    expect(res.date).toBe('2026-04-15')
    expect(res.providers_rolled_up).toBe(2)

    const rows = sqlite.getDb().prepare(
      `SELECT provider, avg_utilization_pct, min_utilization_pct, max_utilization_pct,
              total_cost_usd, snapshots_counted
         FROM credits_daily WHERE date = ? ORDER BY provider`,
    ).all('2026-04-15')

    expect(rows).toHaveLength(2)
    const claude = rows.find((r: any) => r.provider === 'claude')
    expect(claude.avg_utilization_pct).toBeCloseTo(40, 5)
    expect(claude.min_utilization_pct).toBe(20)
    expect(claude.max_utilization_pct).toBe(60)
    expect(claude.total_cost_usd).toBeCloseTo(0.40, 5)
    expect(claude.snapshots_counted).toBe(3)

    const cursor = rows.find((r: any) => r.provider === 'cursor')
    expect(cursor.avg_utilization_pct).toBe(20)
    expect(cursor.snapshots_counted).toBe(2)
  })

  it('is idempotent — re-running the same date upserts, does not duplicate', () => {
    insertSnapshot('claude', '2026-04-16T10:00:00.000Z', 50)
    insertSnapshot('claude', '2026-04-16T14:00:00.000Z', 70)

    forecast.summariseDailyIntoRollup({ date: '2026-04-16', deleteOldSnapshots: false })
    forecast.summariseDailyIntoRollup({ date: '2026-04-16', deleteOldSnapshots: false })

    const rows = sqlite.getDb().prepare(
      `SELECT COUNT(*) AS n FROM credits_daily WHERE date = ?`,
    ).get('2026-04-16')
    expect(rows.n).toBe(1)

    // A third run after adding a new snapshot should update stats in place.
    insertSnapshot('claude', '2026-04-16T20:00:00.000Z', 90)
    forecast.summariseDailyIntoRollup({ date: '2026-04-16', deleteOldSnapshots: false })
    const row = sqlite.getDb().prepare(
      `SELECT avg_utilization_pct, max_utilization_pct, snapshots_counted
         FROM credits_daily WHERE date = ? AND provider = ?`,
    ).get('2026-04-16', 'claude')
    expect(row.max_utilization_pct).toBe(90)
    expect(row.snapshots_counted).toBe(3)
    expect(row.avg_utilization_pct).toBeCloseTo(70, 5)
  })

  it('deletes raw snapshots older than retention when enabled', () => {
    settings.set('credits_snapshot_retention_days', 90)
    // 120 days old — past retention.
    const old = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString()
    // 30 days old — within retention.
    const fresh = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
    insertSnapshot('claude', old, 10)
    insertSnapshot('claude', fresh, 20)

    const res = forecast.summariseDailyIntoRollup({ date: old.slice(0, 10), deleteOldSnapshots: true })
    expect(res.snapshots_deleted).toBe(1)
    expect(res.retention_days).toBe(90)

    const remaining = sqlite.getDb().prepare(`SELECT COUNT(*) AS n FROM credits_snapshots`).get()
    expect(remaining.n).toBe(1)
  })

  it('skips deletion when retention is 0 (disabled)', () => {
    settings.set('credits_snapshot_retention_days', 0)
    const old = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString()
    insertSnapshot('claude', old, 10)

    const res = forecast.summariseDailyIntoRollup({ date: old.slice(0, 10), deleteOldSnapshots: true })
    expect(res.snapshots_deleted).toBe(0)
    expect(res.retention_days).toBe(0)

    // Restore default so subsequent tests aren't impacted.
    settings.set('credits_snapshot_retention_days', 90)
  })

  it('defaults to yesterday UTC when date omitted', () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    insertSnapshot('claude', `${yesterday}T12:00:00.000Z`, 42)

    const res = forecast.summariseDailyIntoRollup({ deleteOldSnapshots: false })
    expect(res.date).toBe(yesterday)
    expect(res.providers_rolled_up).toBe(1)
  })
})
