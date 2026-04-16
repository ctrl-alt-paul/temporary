# 08g — Budget Gate

**Scope:** Spec 05's core machinery — credits snapshot writer, forecast service, gate service, and wiring into 08c's toolbelt wrapper. Phase B does not ship the Dex Settings Budget UI (that's owned by spec 02's Dex Settings shell); it ships the API and the gate logic so autonomy has teeth.

---

## 1. Moving parts

```
         ┌──────────────────┐
 5min    │ snapshotWriter   │  reads getCreditsOverview() → writes credits_snapshots rows
 cron────►                   │
         └──────┬───────────┘
                │
                ▼
         ┌──────────────────┐
         │ creditsForecast  │  computes velocity + ETA per (provider, window)
         │ Service          │  reads credits_snapshots
         └──────┬───────────┘
                │
                ▼
         ┌──────────────────┐      consumed by    ┌──────────────┐
         │ budgetGate       │◄────────────────────│ toolbelt (08c)│
         │ Service          │                     └──────────────┘
         │ - check(tool, ctx)│
         │ - emits events    │
         └──────────────────┘
                │
                ▼
         EventEmitter: 'budget_gate_state_changed'
         consumed by notificationDispatcher (spec 06) — stubbed in Phase B via 08i
```

## 2. Snapshot writer

`server/services/creditsSnapshotWriter.js`.

### 2.1 Schedule

Registered with existing `schedulerService` (or the simpler `setInterval` pattern used by other recurring jobs like `scanScheduler`). Every 5 minutes:

1. `await getCreditsOverview()` — existing function, returns a multi-provider payload
2. For each `(provider, window)` in the payload, build a `credits_snapshots` row
3. Batch-insert in one transaction
4. On any provider's fetch error, still insert a row with `fetch_ok = 0` carrying the last-good values — keeps time-series unbroken

### 2.2 Provider → columns mapping

Fixed in a single `explode(overview)` function:

| Provider | Rows emitted |
|---|---|
| Claude | one per session window (`week`, `opus`, `sonnet`) + one balance row if extra credits present |
| Codex CLI | one `session` row (window utilisation) + one balance row |
| Cursor | one `session` row |
| OC gateway — Codex 5.4 | one `session` row |
| OC gateway — Minimax | one balance row (per-call, no session window) |
| OC gateway dollar total | one `cost_usd_today` row with `window_label = null` |

Exact field mapping driven by the cost-investigation doc referenced in spec 05 §12. Written as a single function; all provider coupling lives here.

### 2.3 Failure containment

One provider failing doesn't block others — each is wrapped in try/catch, failures write `fetch_ok=0` rows carrying `raw_json = { error: '...' }`.

## 3. `/api/credits` endpoints

`server/routes/credits.js` (extend existing file):

- `GET /api/credits/current` — per (provider, window): latest snapshot
- `GET /api/credits/history?provider=&window=&since=&limit=` — time-series for charts
- `GET /api/credits/forecast?provider=&window=` — computed forecast response per spec 05 §3.3

All reads, no ledger writes.

Cache on `/current` and `/forecast` with a 30s TTL (in-process memo) — the pulse strip polls often, snapshots only move every 5 min, so 30s is generous.

## 4. Forecast service

`server/services/creditsForecastService.js`.

### 4.1 Velocity

```js
/**
 * Velocity in %/hour over a ~1h window, reading fetch_ok=1 snapshots only.
 * Falls back to 2h window then 4h if <3 samples; returns null if still insufficient.
 */
export function computeVelocity(provider, window) { ... }
```

### 4.2 Forecast

```js
/**
 * Returns spec 05 §3.3 response object with eta calculations and confidence grade.
 */
export function computeForecast(provider, window) { ... }
```

Confidence grading:

- **high** — ≥ 6 samples in the velocity window, variance < 20% of mean velocity
- **medium** — 3–5 samples, or variance 20–40%
- **low** — < 3 samples or variance > 40%, or any `fetch_ok=0` rows in the window

## 5. Budget gate service

`server/services/budgetGateService.js`.

### 5.1 `check(toolName, ctx)`

Entry point called by the toolbelt wrapper (08c step 4).

```js
/**
 * @param {string} toolName
 * @param {{ projectId?: string, mode: 'manual'|'supervised'|'autonomous'|'continuous', actor: string }} ctx
 * @returns {Promise<{ action:'allow'|'throttle'|'stop'|'approve-first', reason?: string, severity?: 'warn'|'error'|'critical', gate_id?: string }>}
 */
export async function check(toolName, ctx) { ... }
```

### 5.2 Algorithm

1. Find matching gates: `scope='global'` always, plus `scope='project'` rows for `ctx.projectId` if set.
2. For each gate:
   - Fetch latest snapshot for `(gate.provider, gate.window_label)` (or the dollar total for dollar gates).
   - Compute current utilisation:
     - For `dimension='session_window'` — `utilization_pct` direct
     - For `dimension='dollar'` — `cost_usd_today` (or period-aggregate via the TZ-aware helper) / `gate.limit_value * 100`
   - Get forecast for the gate's `period` + estimated task duration (use 15 min as default if no task duration known).
   - If `current >= stop_pct` or `forecast >= stop_pct` → gate returns `stop`
   - Else if `current >= throttle_pct` or `forecast >= throttle_pct` → gate returns `throttle`
   - Else if `current >= warn_pct` → gate returns `warn`
   - Else → gate returns `allow`
3. Worst gate wins: if any gate returns `stop`, overall verdict is `stop`; else if any is `throttle`, overall is `throttle`; etc.
4. Translate verdict to action:
   - `stop` → in supervised/autonomous: `{ action: 'approve-first' }` (CEO must explicitly approve); in continuous: `{ action: 'stop' }` (halts entirely until CEO resumes)
   - `throttle` → supervised: `{ action: 'approve-first' }`; autonomous/continuous: `{ action: 'throttle' }` (tool proceeds but emit tier_downgrade for any sub-agent spawn)
   - `warn` → `{ action: 'allow' }` but emit warn notification
   - `allow` → `{ action: 'allow' }`

### 5.3 Event emission

On any severity transition (gate's current severity differs from previous check for same gate_id), emit:

```js
eventEmitter.emit('budget_gate_state_changed', {
  gate_id,
  scope, project_id, dimension, period,
  previous_severity,           // 'allow' | 'warn' | 'throttle' | 'stop'
  new_severity,
  captured_at
})
```

Previous severity tracked in-memory per gate_id. Consumed by 08i approval-emitter in Phase B (stub); later by spec 06 notificationDispatcher.

### 5.4 Stale-credits handling (per spec 05 §7)

Before running §5.2, check how old the latest snapshot is:

- `< 30 min` → proceed normally (confidence labeled 'high'/'medium'/'low' as computed)
- `30 min – 2 h` → clamp each threshold down by 10% (warn: 70→60, throttle: 85→75, stop: 95→85). Confidence forced `low`.
- `> 2 h` → treat as if at 100% utilisation: verdict = `stop`. Emit `provider.fetch_failed_persistent` notification.

Timer resets when a fresh `fetch_ok=1` snapshot lands.

## 6. Wrapper integration (08c §6.2 live)

```js
// in toolbelt.invoke() step 4
const verdict = await budgetGateService.check(toolName, ctx)
if (verdict.action === 'stop') {
  ledger.writeDeny(...)
  return { ok: false, reason: 'budget', verdict }
}
if (verdict.action === 'approve-first') {
  const approvalId = await approvals.enqueue({ toolName, input, ctx, reason: 'budget' })
  ledger.writeDeny(...)
  return { ok: false, reason: 'budget', queued_approval_id: approvalId }
}
if (verdict.action === 'throttle') {
  ctx._throttle = true   // passed through to invokeSubAgent for tier downgrade
}
// else 'allow' → proceed
```

## 7. Scheduler integration

Spec 05 §4.3 says the hardcoded `schedulerService.monthlyBudget = $10` must be replaced by a gate lookup. Reality check: `monthlyBudget` in `schedulerService.js:31` is `let` module state with a `setMonthlyBudget()` setter and a `getStatus()` reader. The setter is called by `/api/scheduler/budget` PUT.

Phase B:

1. Keep the existing `work_queue.budget_cap_usd` task-level check unchanged (innermost layer).
2. Delete the `monthlyBudget` module state, `setMonthlyBudget`, and the branch that reads it in the scheduler loop.
3. Replace the scheduler's pre-run budget check with `budgetGateService.check('run_job', { projectId: job.project_id, mode })` — if verdict is `stop` or `approve-first`, skip the job and log reason into audit_log.
4. Deprecate `PUT /api/scheduler/budget` — return 410 Gone with a message pointing at the Dex Budget gate. Or re-implement as a shim that updates the seed gate row via `budgetGateService.updateGate()`.
5. Migration 063's seed row preserves the $10/month behaviour so nothing regresses silently.

Migration 063 + steps 2–4 land in the same PR so behaviour never drifts.

## 8. Forecasting under thin data

First 24h after migration 062 lands, history is sparse. Guardrails:

- Velocity returns `null` → forecast skips ETA calculations, returns current + `confidence: 'low'`.
- Wrapper treats `confidence === 'low'` as "proceed with caution but don't block" for the first 7 days. After 7 days, low confidence forecasts start triggering throttle/stop normally.
- Toggle: `dex_settings.budget_gate_bootstrap_days` (default 7). Count from the first `credits_snapshots` insert.

## 9. Tests

- Writer unit test: mock `getCreditsOverview`, verify N rows written with correct provider/window mapping.
- Writer failure containment: one provider throws, others still written, error row for the failing provider.
- Forecast: given a 3-point sequence [50%, 60%, 70% at 1h-apart], velocity = 10%/h, forecast_next_hour = 80%.
- Gate: global $10/month limit, simulate `cost_usd_today` at $6 with velocity $0.5/h → forecast_next_24h = $18 → verdict `stop`.
- Stale-credits: last snapshot 3h old → verdict forced `stop`.
- Event emission: transition warn → throttle emits event with correct payload.

## 10. Out of scope

- Dex Settings Budget tab UI (spec 02 owns).
- Per-sub-agent spend quotas (spec 05 §15 deferred).
- Non-linear forecast models.
- Multi-currency display normalisation (spec 05 §15 deferred).
