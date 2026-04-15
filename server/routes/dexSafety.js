/**
 * Dex safety rail routes — STOP/resume, danger zone allowlist, credits read.
 * Spec: docs/dex/05-safety-and-budget.md §6, docs/dex/08h-stop-and-safety.md
 *
 * @module server/routes/dexSafety
 */
import * as settingsService from '../services/dex/settingsService.js'
import * as dangerZoneGate from '../services/dex/gates/dangerZoneGate.js'
import * as forecastService from '../services/creditsForecastService.js'
import * as snapshotWriter from '../services/creditsSnapshotWriter.js'
import * as ledger from '../services/dex/ledger.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // ── STOP / resume / status ────────────────────────────────────────────

  router.post('/api/dex/stop', async (req, res) => {
    const mode = req.body?.mode
    if (mode !== 'graceful' && mode !== 'hard') {
      return res.json(400, { error: 'mode must be "graceful" or "hard"' })
    }
    if (req.body?.confirm !== true) {
      return res.json(400, { error: 'confirm:true required' })
    }
    const state = mode === 'hard' ? 'stopped_hard' : 'stopped_graceful'
    settingsService.set('dex_state', state)

    // Ledger a row recording who stopped and why
    const reason = req.body?.reason || null
    const actionId = ledger.writeStart({
      actor: 'ceo', tool_name: mode === 'hard' ? 'hard_stop' : 'graceful_stop',
      entity_type: 'dex_runtime', entity_id: null, project_id: null,
      input: { mode, reason }, severity: 'danger',
      metadata: { initiated_at: new Date().toISOString() },
    })
    ledger.updateAfter(actionId, {
      output: { state, reason },
      compensating_action: { type: 'invoke_tool', tool: 'dex_resume', input: {} },
    })

    // TODO(Phase B.2): hard stop should also kill running CLI subprocesses
    // and abort OC streams. Requires exposing the cli/gateway process
    // registries from their service modules. Graceful stop is sufficient
    // today since we block new work at the toolbelt entry.

    res.json(200, { ok: true, state, actionId })
  })

  router.post('/api/dex/resume', (_req, res) => {
    const prev = settingsService.get('dex_state', null)
    settingsService.set('dex_state', null)
    const actionId = ledger.writeStart({
      actor: 'ceo', tool_name: 'dex_resume',
      entity_type: 'dex_runtime', entity_id: null, project_id: null,
      input: { from: prev }, severity: 'info',
    })
    ledger.updateAfter(actionId, { output: { resumed: true, prev_state: prev }, compensating_action: { type: 'none', reason: 'resume_is_one_way' } })
    res.json(200, { ok: true, resumed: true, prev_state: prev })
  })

  router.get('/api/dex/status', (_req, res) => {
    res.json(200, {
      state: settingsService.get('dex_state', null),
      toolbelt_shadow: settingsService.get('toolbelt_shadow', false),
      ledger_retention_days: settingsService.get('ledger_retention_days', 90),
      budget_gate_bootstrap_days: settingsService.get('budget_gate_bootstrap_days', 7),
    })
  })

  // ── Danger zone allowlist ─────────────────────────────────────────────

  router.get('/api/dex/danger-zone', (_req, res) => {
    res.json(200, { allowlist: settingsService.get('danger_zone_allowlist', {}) })
  })

  router.post('/api/dex/danger-zone', (req, res) => {
    const { scope, project_id, tool_name, enabled } = req.body || {}
    if (!tool_name) return res.json(400, { error: 'tool_name required' })
    if (scope !== 'global' && scope !== 'project') return res.json(400, { error: "scope must be 'global' or 'project'" })
    if (scope === 'project' && !project_id) return res.json(400, { error: 'project_id required when scope=project' })
    try {
      const updated = dangerZoneGate.setFlag({ scope, projectId: project_id || null, toolName: tool_name, enabled: !!enabled })
      res.json(200, { allowlist: updated })
    } catch (err) { res.json(400, { error: err.message }) }
  })

  // ── Credits read ──────────────────────────────────────────────────────

  router.get('/api/credits/current', (_req, res) => {
    res.json(200, { rows: forecastService.listCurrent() })
  })

  router.get('/api/credits/history', (req, res) => {
    const rows = forecastService.listHistory({
      provider: req.query.provider,
      window_label: req.query.window_label || null,
      since: req.query.since || null,
      limit: req.query.limit,
    })
    res.json(200, { rows })
  })

  router.get('/api/credits/forecast', (req, res) => {
    if (!req.query.provider) return res.json(400, { error: 'provider query param required' })
    const f = forecastService.computeForecast(req.query.provider, req.query.window_label || null)
    res.json(200, { forecast: f })
  })

  router.post('/api/credits/snapshot-now', async (_req, res) => {
    const r = await snapshotWriter.snapshotNow()
    res.json(200, r)
  })
}
