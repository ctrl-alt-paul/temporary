/**
 * @module dex/monitorService
 * Phase B.3 — condition-poll-and-action subsystem. Every 30s the runner
 * iterates active monitors, evaluates each one's condition, and fires its
 * action when matched. Actions flow through the toolbelt so they're gated +
 * ledgered; the monitor becomes the parent_action_id for the fired tool call.
 *
 * Four condition kinds cover the CEO's autonomous use cases:
 *   time_budget          — elapsed time >= N minutes since started_at
 *   credits_threshold    — provider window utilisation crossed a threshold
 *   project_completion   — pipeline terminal (done | cancelled) for project
 *   task_failure         — any task in project (optional stage) moved to blocked
 *
 * Action types:
 *   invoke_tool          — toolbelt.invoke(tool, input, ctx)
 *   sequence             — run a list of invoke_tool steps in order
 */
import { getDb } from '../../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import * as forecast from '../creditsForecastService.js'
import * as taskRunner from '../taskRunnerService.js'
import * as ledger from './ledger.js'

const TICK_INTERVAL_MS = 30 * 1000
let tickHandle = null

// ─── CRUD ──────────────────────────────────────────────────────────────────

/**
 * @param {Object} args
 * @param {'time_budget'|'credits_threshold'|'project_completion'|'task_failure'} args.kind
 * @param {object} args.condition
 * @param {object} args.action             { type: 'invoke_tool'|'sequence', ... }
 * @param {string} [args.project_id]
 * @param {'once'|'every_match'} [args.fires_on='once']
 * @param {string} [args.expires_at]
 * @param {string} [args.label]
 * @param {string} [args.created_by='dex']
 * @param {string} [args.parent_action_id]
 */
export function create(args) {
  const id = randomUUID()
  getDb().prepare(
    `INSERT INTO dex_monitors (
       id, kind, project_id, condition_json, action_json, fires_on,
       expires_at, label, created_by, parent_action_id
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id, args.kind, args.project_id || null,
    JSON.stringify(args.condition || {}),
    JSON.stringify(args.action || {}),
    args.fires_on || 'once',
    args.expires_at || null,
    args.label || null,
    args.created_by || 'dex',
    args.parent_action_id || null,
  )
  return findById(id)
}

export function findById(id) {
  const row = getDb().prepare('SELECT * FROM dex_monitors WHERE id = ?').get(id)
  return row ? hydrate(row) : null
}

export function list(filters = {}) {
  const where = []
  const values = []
  if (filters.status) { where.push('status = ?'); values.push(filters.status) }
  if (filters.kind) { where.push('kind = ?'); values.push(filters.kind) }
  if (filters.project_id) { where.push('project_id = ?'); values.push(filters.project_id) }
  const sql = `SELECT * FROM dex_monitors ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY started_at DESC LIMIT ?`
  return getDb().prepare(sql).all(...values, Math.min(Number(filters.limit) || 200, 500)).map(hydrate)
}

/** Cancel an active monitor. */
export function cancel(id) {
  const m = findById(id)
  if (!m) return null
  if (m.status !== 'active') return m
  getDb().prepare(`UPDATE dex_monitors SET status='cancelled' WHERE id = ?`).run(id)
  return findById(id)
}

// ─── Runner ────────────────────────────────────────────────────────────────

export function start() {
  if (tickHandle) return
  tickHandle = setInterval(() => { tick().catch(err => console.error('[Monitor] tick error:', err.message)) }, TICK_INTERVAL_MS)
  if (tickHandle.unref) tickHandle.unref()
}

export function stop() {
  if (tickHandle) clearInterval(tickHandle)
  tickHandle = null
}

/** One iteration. Exposed for tests. */
export async function tick() {
  // Auto-expire stale approvals every tick (runs every 30s; expireStale is idempotent)
  try {
    const { expireStale } = await import('./approvalsService.js')
    expireStale()
  } catch { /* non-fatal — approvalsService may not be loaded yet at first tick */ }

  // Also kick the revert queue in case descendants completed
  try {
    const { processQueue } = await import('./revert.js')
    await processQueue()
  } catch { /* non-fatal */ }

  const active = list({ status: 'active' })
  const now = new Date().toISOString()
  const fired = []

  for (const m of active) {
    // Expiry check first
    if (m.expires_at && m.expires_at < now) {
      getDb().prepare(`UPDATE dex_monitors SET status='expired', last_checked_at=datetime('now') WHERE id = ?`).run(m.id)
      continue
    }

    try {
      const matched = await evaluateCondition(m)
      getDb().prepare(`UPDATE dex_monitors SET last_checked_at=datetime('now') WHERE id = ?`).run(m.id)

      if (matched) {
        await fire(m)
        fired.push(m.id)
      }
    } catch (err) {
      getDb().prepare(
        `UPDATE dex_monitors SET status='error', last_error=?, last_checked_at=datetime('now') WHERE id = ?`
      ).run(err.message || String(err), m.id)
    }
  }

  return { checked: active.length, fired: fired.length, ids: fired }
}

// ─── Condition evaluators ──────────────────────────────────────────────────

async function evaluateCondition(m) {
  switch (m.kind) {
    case 'time_budget': return evalTimeBudget(m)
    case 'credits_threshold': return evalCreditsThreshold(m)
    case 'project_completion': return evalProjectCompletion(m)
    case 'task_failure': return evalTaskFailure(m)
    case 'stalled_task': return evalStalledTask(m)
    case 'gate_ready': return evalGateReady(m)
    default: throw new Error(`unknown_monitor_kind: ${m.kind}`)
  }
}

function evalTimeBudget(m) {
  const duration = Number(m.condition?.duration_minutes)
  if (!duration || duration <= 0) throw new Error('time_budget requires duration_minutes > 0')
  const elapsed = (Date.now() - new Date(m.started_at).getTime()) / 60000
  return elapsed >= duration
}

function evalCreditsThreshold(m) {
  const { provider, window_label = null, op = '>=', threshold_pct } = m.condition || {}
  if (!provider || typeof threshold_pct !== 'number') throw new Error('credits_threshold requires provider and threshold_pct')
  const snap = forecast.latestSnapshot(provider, window_label)
  if (!snap || typeof snap.utilization_pct !== 'number') return false
  const pct = snap.utilization_pct
  return op === '<=' ? pct <= threshold_pct : pct >= threshold_pct
}

function evalProjectCompletion(m) {
  if (!m.project_id) throw new Error('project_completion requires project_id on monitor')
  try {
    const status = taskRunner.getPipelineStatus(m.project_id)
    if (!status) return false
    // Terminal states — adjust if pipelineExecutor exposes more
    const terminal = ['done', 'completed', 'cancelled', 'failed']
    return terminal.includes(status.status || status.state)
  } catch { return false }
}

function evalTaskFailure(m) {
  if (!m.project_id) throw new Error('task_failure requires project_id')
  const stageClause = m.condition?.stage ? 'AND stage = ?' : ''
  const since = m.last_checked_at || m.started_at
  // Wrap both sides in datetime() so the JS ISO ('…T…') cutoff compares
  // correctly against SQLite's default 'YYYY-MM-DD HH:MM:SS' storage.
  // Without this, ' ' (ASCII 32) < 'T' (ASCII 84) makes every active task
  // look older than the cutoff — the Gloworm 2.1 stalled-task monitor
  // fire-spam bug.
  const sql = `SELECT COUNT(*) as n FROM tasks
                WHERE project_id = ? AND status = 'blocked'
                  AND datetime(updated_at) >= datetime(?)
                  ${stageClause}`
  const args = m.condition?.stage ? [m.project_id, since, m.condition.stage] : [m.project_id, since]
  const row = getDb().prepare(sql).get(...args)
  return (row?.n || 0) > 0
}

function evalStalledTask(m) {
  if (!m.project_id) throw new Error('stalled_task requires project_id')
  const thresholdMinutes = m.condition?.stall_minutes || 60
  const cutoff = new Date(Date.now() - thresholdMinutes * 60 * 1000).toISOString()
  // datetime() wrap is critical — SQLite lexicographic compare between
  // '2026-04-18 01:20:03' and '2026-04-18T00:15:39' returns TRUE for every
  // live task because ' ' < 'T'. The Gloworm 2.1 stalled_task monitor
  // fired every 30s for a brand-new task because of this.
  const row = getDb().prepare(
    `SELECT COUNT(*) as n FROM tasks
      WHERE project_id = ? AND status = 'in_progress' AND datetime(updated_at) < datetime(?)`
  ).get(m.project_id, cutoff)
  return (row?.n || 0) > 0
}

async function evalGateReady(m) {
  if (!m.project_id) throw new Error('gate_ready requires project_id')
  try {
    const result = taskRunner.getPipelineStatus(m.project_id)
    // gate is ready when pipeline status indicates pending_gate or similar
    if (result?.stage === 'pending_gate' || result?.status === 'pending_gate') return true
    // Also check via the gateService validation
    const { validateAdvancement } = await import('../gateService.js')
    const validation = validateAdvancement(m.project_id)
    return validation?.can_advance === true || validation?.ready === true
  } catch { return false }
}

// ─── Action executor ───────────────────────────────────────────────────────

async function fire(m) {
  const action = m.action
  if (!action || !action.type) throw new Error('invalid_action_json')

  // Lazy import to break circular dep (toolbelt → registry → monitor hints)
  const { invoke } = await import('./toolbelt.js')

  const actorId = `monitor:${m.id.slice(0, 8)}`
  const ctx = {
    actor: actorId,
    projectId: m.project_id,
    parentActionId: m.parent_action_id,
    // Monitor actions aren't CEO-initiated; they run through gates normally.
    // The original monitor creation was already gated; running its action
    // should be subject to current budget/danger-zone rules.
    mode: m.project_id ? 'autonomous' : 'manual',
  }

  const results = []
  if (action.type === 'invoke_tool') {
    const res = await invoke(action.tool, action.input || {}, ctx)
    results.push({ tool: action.tool, ok: res.ok, error: res.error, actionId: res.actionId })
  } else if (action.type === 'sequence') {
    for (const step of (action.steps || [])) {
      const res = await invoke(step.tool, step.input || {}, ctx)
      results.push({ tool: step.tool, ok: res.ok, error: res.error, actionId: res.actionId })
      if (!res.ok && step.continue_on_error !== true) break
    }
  } else {
    throw new Error(`unknown_action_type: ${action.type}`)
  }

  // Update monitor state
  const nextStatus = m.fires_on === 'every_match' ? 'active' : 'fired'
  getDb().prepare(
    `UPDATE dex_monitors SET status = ?, last_fired_at = datetime('now'),
         fire_count = fire_count + 1 WHERE id = ?`
  ).run(nextStatus, m.id)

  // Ledger the fire event so the CEO can audit monitor activity
  const ledgerId = ledger.writeStart({
    actor: actorId,
    tool_name: 'monitor_fired',
    entity_type: 'monitor', entity_id: m.id,
    project_id: m.project_id,
    input: { kind: m.kind, action_type: action.type, label: m.label },
    severity: results.some(r => !r.ok) ? 'warn' : 'info',
    metadata: { monitor_kind: m.kind, fire_count: m.fire_count + 1 },
  })
  ledger.updateAfter(ledgerId, {
    output: { results },
    compensating_action: { type: 'none', reason: 'monitor_firings_audit_only' },
  })
}

// ─── Internal ──────────────────────────────────────────────────────────────

function hydrate(row) {
  return {
    ...row,
    condition: safeParse(row.condition_json),
    action: safeParse(row.action_json),
  }
}
function safeParse(s) { if (s == null) return null; try { return JSON.parse(s) } catch { return null } }
