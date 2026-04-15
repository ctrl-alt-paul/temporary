/**
 * @module creditsSnapshotWriter
 * Periodic (every 5 min) credit-overview capture. Explodes the multi-provider
 * payload into per-(provider, window) rows and writes to credits_snapshots.
 * On fetch failure, writes fetch_ok=0 rows carrying last-good values so the
 * time-series stays unbroken.
 *
 * Spec: docs/dex/05-safety-and-budget.md §2.2, docs/dex/08g-budget-gate.md §2
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { getCreditsOverview } from './costService.js'

const INTERVAL_MS = 5 * 60 * 1000

let intervalHandle = null

/**
 * Run once — fetch overview, explode into rows, write to DB. Never throws.
 */
export async function snapshotNow() {
  let overview
  try {
    overview = await getCreditsOverview()
  } catch (err) {
    writeFailure('all', err.message)
    return { ok: false, error: err.message }
  }

  const rows = explodeOverview(overview)
  const now = new Date().toISOString()
  const insert = getDb().prepare(
    `INSERT INTO credits_snapshots
       (id, captured_at, provider, window_label, utilization_pct, resets_at,
        balance_usd, cost_usd_today, currency, raw_json, fetch_ok)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )

  const txn = getDb().transaction((batch) => {
    for (const r of batch) {
      insert.run(
        randomUUID(), now,
        r.provider, r.window_label ?? null,
        r.utilization_pct ?? null, r.resets_at ?? null,
        r.balance_usd ?? null, r.cost_usd_today ?? null,
        r.currency || 'USD', r.raw_json ?? null, r.fetch_ok ?? 1,
      )
    }
  })
  txn(rows)
  return { ok: true, written: rows.length }
}

export function start() {
  if (intervalHandle) return
  snapshotNow().catch(err => console.error('[CreditsSnap] initial tick failed:', err.message))
  intervalHandle = setInterval(() => {
    snapshotNow().catch(err => console.error('[CreditsSnap] tick failed:', err.message))
  }, INTERVAL_MS)
  if (intervalHandle.unref) intervalHandle.unref()
}

export function stop() {
  if (intervalHandle) clearInterval(intervalHandle)
  intervalHandle = null
}

// ─── Exploder: overview → rows ────────────────────────────────────────────

function explodeOverview(overview) {
  const rows = []

  if (overview?.claude) {
    const windows = overview.claude.windows || []
    for (const w of windows) {
      rows.push({
        provider: 'claude',
        window_label: w.label || w.name || 'default',
        utilization_pct: numberOrNull(w.percent ?? w.pct ?? w.utilization),
        resets_at: w.resetsAt || w.resets_at || null,
        raw_json: safeJson(w),
      })
    }
    if (overview.claude.extraUsage) {
      rows.push({
        provider: 'claude',
        window_label: 'balance',
        balance_usd: numberOrNull(overview.claude.extraUsage.balance ?? overview.claude.extraUsage.credits),
        raw_json: safeJson(overview.claude.extraUsage),
      })
    }
  }

  if (overview?.cursor?.plan) {
    rows.push({
      provider: 'cursor',
      window_label: 'session',
      utilization_pct: numberOrNull(overview.cursor.plan.totalPercentUsed),
      raw_json: safeJson(overview.cursor.plan),
    })
  }

  if (overview?.codex) {
    for (const w of (overview.codex.windows || [])) {
      rows.push({
        provider: 'codex',
        window_label: w.label || w.name || 'default',
        utilization_pct: numberOrNull(w.percent ?? w.pct ?? w.utilization),
        resets_at: w.resetsAt || null,
        raw_json: safeJson(w),
      })
    }
    if (overview.codex.credits) {
      rows.push({
        provider: 'codex',
        window_label: 'balance',
        balance_usd: numberOrNull(overview.codex.credits.balance ?? overview.codex.credits.remaining),
        raw_json: safeJson(overview.codex.credits),
      })
    }
  }

  if (overview?.minimax) {
    rows.push({
      provider: 'minimax',
      window_label: 'balance',
      balance_usd: numberOrNull(overview.minimax.balance),
      raw_json: safeJson(overview.minimax),
    })
  }

  if (overview?.gateway) {
    rows.push({
      provider: 'gateway',
      window_label: null,
      cost_usd_today: numberOrNull(overview.gateway.todayTotal ?? overview.gateway.daily ?? overview.gateway.total),
      raw_json: safeJson(overview.gateway),
    })
  }

  return rows
}

function writeFailure(provider, errMsg) {
  try {
    getDb().prepare(
      `INSERT INTO credits_snapshots (id, captured_at, provider, window_label, fetch_ok, raw_json)
       VALUES (?, ?, ?, 'error', 0, ?)`
    ).run(randomUUID(), new Date().toISOString(), provider, JSON.stringify({ error: errMsg }))
  } catch (e) { console.error('[CreditsSnap] writeFailure error:', e.message) }
}

function numberOrNull(v) { return typeof v === 'number' && !isNaN(v) ? v : null }
function safeJson(obj) { try { return JSON.stringify(obj) } catch { return null } }
