/**
 * @module dex/gates/budgetGate
 * Real budget gate. Consults dex_budget_gates rows + latest credits snapshot
 * + forecast; returns a verdict the toolbelt wrapper acts on.
 *
 * Three-severity ladder (spec 05 §5): warn (default 70%) → throttle (85%) →
 * stop (95%). Worst gate wins. Bootstrap period (first N days after first
 * snapshot) treats low-confidence forecasts as 'allow' regardless — gives the
 * time-series time to stabilise before blocking real work.
 *
 * Spec: docs/dex/05-safety-and-budget.md §5, docs/dex/08g-budget-gate.md §5
 */
import { getDb } from '../../../db/sqlite.js'
import * as forecast from '../../creditsForecastService.js'
import * as settings from '../settingsService.js'
import { EventEmitter } from 'node:events'

export const events = new EventEmitter()
events.setMaxListeners(50)

/** Per-gate previous severity, in-memory. */
const severityMemo = new Map()

const STALE_HARD_HOURS = 2
const STALE_SOFT_HOURS = 0.5

/**
 * @param {string} _toolName
 * @param {Object} ctx
 * @returns {Promise<{ action: 'allow'|'throttle'|'stop'|'approve-first', reason?: string, severity?: string, gate_id?: string, confidence?: string }>}
 */
export async function check(_toolName, ctx = {}) {
  // Bootstrap period — don't enforce gates during the first N days after first snapshot
  if (inBootstrapPeriod()) return { action: 'allow', reason: 'bootstrap_period' }

  const gates = listApplicableGates(ctx.projectId || null)
  if (gates.length === 0) return { action: 'allow', reason: 'no_gates_configured' }

  const verdicts = []
  for (const gate of gates) {
    const v = evaluateGate(gate)
    verdicts.push({ gate, ...v })
    transitionEmit(gate, v.severity)
  }

  // Worst wins: stop > throttle > warn > ok
  const worst = pickWorst(verdicts)
  const action = translateToAction(worst.severity, ctx.mode || 'manual')
  return {
    action,
    reason: worst.reason || `severity_${worst.severity}`,
    severity: worst.severity,
    gate_id: worst.gate?.id || null,
    confidence: worst.confidence || null,
  }
}

/** Subscribe to gate-severity transitions. */
export function onStateChange(cb) { events.on('budget_gate_state_changed', cb) }

// ─── Gate queries ──────────────────────────────────────────────────────────

function listApplicableGates(projectId) {
  // Project-scoped gates override global for that project's dimensions
  const projectRows = projectId
    ? getDb().prepare(`SELECT * FROM dex_budget_gates WHERE enabled = 1 AND scope = 'project' AND project_id = ?`).all(projectId)
    : []
  const globalRows = getDb().prepare(`SELECT * FROM dex_budget_gates WHERE enabled = 1 AND scope = 'global'`).all()

  // Project gates supersede global for the SAME (dimension, period, provider,
  // window_label) tuple. Provider + window_label must match — a project
  // claude-week gate should NOT suppress a global cursor-week gate because
  // they watch different things. Task #45.
  const keyOf = (g) => `${g.dimension}:${g.period}:${g.provider || ''}:${g.window_label || ''}`
  const covered = new Set(projectRows.map(keyOf))
  const effectiveGlobal = globalRows.filter(g => !covered.has(keyOf(g)))
  return [...projectRows, ...effectiveGlobal]
}

function evaluateGate(gate) {
  if (gate.dimension === 'session_window') {
    const latest = forecast.latestSnapshot(gate.provider, gate.window_label)
    if (!latest) return { severity: 'ok', reason: 'no_snapshot_yet', confidence: 'low' }
    const staleHours = hoursAgo(latest.captured_at)
    if (staleHours > STALE_HARD_HOURS) return { severity: 'stop', reason: 'credits_stale_over_2h', confidence: 'low' }

    const forecastRes = forecast.computeForecast(gate.provider, gate.window_label)
    const cur = forecastRes.current_pct ?? latest.utilization_pct ?? 0
    const f24 = forecastRes.forecast_next_24h_pct ?? cur
    // Under soft-stale, clamp thresholds down by 10 pct
    const clamp = staleHours > STALE_SOFT_HOURS ? 10 : 0
    return severityFromPct(Math.max(cur, f24), gate, clamp, forecastRes.confidence)
  }

  if (gate.dimension === 'dollar') {
    const spend = dollarSpend(gate.period, gate.provider)
    const pct = gate.limit_value > 0 ? (spend / gate.limit_value) * 100 : 0
    return severityFromPct(pct, gate, 0, 'high')
  }

  return { severity: 'ok', reason: 'unknown_dimension', confidence: 'low' }
}

function severityFromPct(pct, gate, clamp, confidence) {
  const warn = (gate.warn_pct || 70) - clamp
  const thr = (gate.throttle_pct || 85) - clamp
  const stop = (gate.stop_pct || 95) - clamp
  if (pct >= stop) return { severity: 'stop', reason: `pct_${Math.round(pct)}_over_stop_${stop}`, confidence }
  if (pct >= thr) return { severity: 'throttle', reason: `pct_${Math.round(pct)}_over_throttle_${thr}`, confidence }
  if (pct >= warn) return { severity: 'warn', reason: `pct_${Math.round(pct)}_over_warn_${warn}`, confidence }
  return { severity: 'ok', reason: null, confidence }
}

// ─── Dollar aggregation for 'dollar' gates ─────────────────────────────────

function dollarSpend(period, providerFilter) {
  // Sum cost_usd_today from the latest-per-provider gateway rows. For the
  // 'month' period we need period-aggregation; simplistic for now: use the
  // most recent gateway cost_usd_today row as daily, and multiply-approximate
  // month spend. Real impl would sum per day. Flagged for Phase B.2 polish.
  const sql = providerFilter
    ? `SELECT cost_usd_today FROM credits_snapshots WHERE fetch_ok = 1 AND provider = ? AND cost_usd_today IS NOT NULL ORDER BY captured_at DESC LIMIT 1`
    : `SELECT cost_usd_today FROM credits_snapshots WHERE fetch_ok = 1 AND cost_usd_today IS NOT NULL ORDER BY captured_at DESC LIMIT 1`
  const row = providerFilter
    ? getDb().prepare(sql).get(providerFilter)
    : getDb().prepare(sql).get()
  const daily = Number(row?.cost_usd_today ?? 0)
  if (period === 'today') return daily
  if (period === 'week') return daily * 7
  if (period === 'month') return daily * 30
  return daily
}

// ─── Bootstrap + stale helpers ─────────────────────────────────────────────

function inBootstrapPeriod() {
  const days = Number(settings.get('budget_gate_bootstrap_days', 7))
  if (days <= 0) return false
  const first = getDb().prepare(
    `SELECT captured_at FROM credits_snapshots WHERE fetch_ok = 1 ORDER BY captured_at ASC LIMIT 1`
  ).get()
  if (!first) return true   // no snapshots ever → bootstrap
  const elapsedDays = (Date.now() - new Date(first.captured_at).getTime()) / (24 * 60 * 60 * 1000)
  return elapsedDays < days
}

function hoursAgo(iso) { return (Date.now() - new Date(iso).getTime()) / (60 * 60 * 1000) }

// ─── Verdict combining + transitions ───────────────────────────────────────

function pickWorst(verdicts) {
  const order = { stop: 3, throttle: 2, warn: 1, ok: 0 }
  return verdicts.reduce((best, v) => (order[v.severity] > order[best.severity] ? v : best), { severity: 'ok' })
}

function translateToAction(severity, mode) {
  if (severity === 'stop') {
    return mode === 'manual' ? 'allow' : 'approve-first'
  }
  if (severity === 'throttle') {
    return mode === 'supervised' ? 'approve-first'
         : mode === 'autonomous' || mode === 'continuous' ? 'throttle'
         : 'allow'
  }
  // 'warn' and 'ok' → allow. Wrapper emits warn notifications elsewhere (06 spec).
  return 'allow'
}

function transitionEmit(gate, newSeverity) {
  const key = gate.id
  const prev = severityMemo.get(key) || 'ok'
  if (prev !== newSeverity) {
    severityMemo.set(key, newSeverity)
    events.emit('budget_gate_state_changed', {
      gate_id: gate.id, scope: gate.scope, project_id: gate.project_id,
      dimension: gate.dimension, period: gate.period,
      previous_severity: prev, new_severity: newSeverity,
      captured_at: new Date().toISOString(),
    })
  }
}

/** Reset memo for tests. */
export function _reset() { severityMemo.clear() }
