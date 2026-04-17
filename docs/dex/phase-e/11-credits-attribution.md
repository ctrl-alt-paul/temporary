# Phase E §11 — Credits Attribution & Forecast

**Status:** Draft (2026-04-17)
**Scope:** Today's `credits_snapshots` is a global per-provider history (3235 rows across 5 providers). It answers "how much Claude is left globally?" but not "how much did project X cost last week?" or "will project Y fit in this month's credits?". Phase E §11 adds per-project cost attribution, retention policy, and tight integration with the tier resolver (§03) and calendar planner (§09) for forecast-aware decisions.

---

## 1. What exists today

- `credits_snapshots` — captured every 5 min (`credits_snapshot_cadence_min=5`), stores per-provider utilisation %, `balance_usd`, `cost_usd_today`, `resets_at`.
- `creditsSnapshotWriter.js` — poller that calls providers.
- `creditsForecastService.js` — projects credits at future timestamps.
- `task_run_attempts.cost_usd` — per-attempt cost.
- `dex_budget_gates` — scope/period/dimension gates (e.g., "global dollar month $10").

Missing pieces: per-project rollup, retention pruning, forecast integration into tier/slot decisions.

## 2. Per-project cost attribution

### 2.1 Source of truth

Cost per task attempt: `task_run_attempts.cost_usd` (already populated for successful runs).

### 2.2 Denormalisation (lightweight)

Rather than summing millions of attempts every UI read, add rolling project totals as a cache.

New column on `projects`:

```sql
ALTER TABLE projects ADD COLUMN total_cost_usd REAL DEFAULT 0;
ALTER TABLE projects ADD COLUMN cost_updated_at TEXT;
```

Updated via a small trigger or batch job on `task_run_attempts.status = 'completed'`:

```sql
UPDATE projects
  SET total_cost_usd = total_cost_usd + NEW.cost_usd,
      cost_updated_at = datetime('now')
  WHERE id = (SELECT project_id FROM tasks WHERE id = NEW.task_id)
```

(If triggers feel fragile, put it in the Node-side complete-task flow — same effect, easier debugging.)

### 2.3 Finer-grained queries (no denorm)

For per-stage, per-specialist, per-day rollups, do the join on demand:

```sql
SELECT t.stage, SUM(a.cost_usd) as cost, COUNT(a.id) as attempts
FROM task_run_attempts a
JOIN tasks t ON a.task_id = t.id
WHERE t.project_id = ? AND a.status = 'completed'
GROUP BY t.stage
```

Fast because `task_run_attempts.task_id` is indexed, `tasks.project_id` is indexed.

### 2.4 UI surfaces

- **Project detail header**: `Total cost: $1.42 (updated 5m ago)`
- **Project stats card** (new or existing): stage breakdown, specialist breakdown, daily cost over time (sparkline).
- **Dex HQ credits tab** (new): per-project totals table, sorted by spend.

## 3. Attribution at dispatch time (not just post-hoc)

When the tier resolver decides on an engine/model, it also records an **expected cost** in the decision record (`decision_json.chosen.expected_cost_usd`). After the run, actual cost is written. Drift:

- Small drift (< 2×): log only
- Large drift (≥ 2× expected): notification `cost.drift`, severity `warn`

Helps detect misestimation early before a project runs out of budget.

## 4. Retention policy

3235 rows in ~24h = ~130k rows/year. Manageable but unbounded. Policy:

- **Keep raw snapshots 90 days** (configurable: `dex_settings.credits_snapshot_retention_days=90`).
- **Summarise older data** into a `credits_daily` rollup:

```sql
CREATE TABLE credits_daily (
  date TEXT,  -- YYYY-MM-DD
  provider TEXT,
  avg_utilization_pct REAL,
  min_utilization_pct REAL,
  max_utilization_pct REAL,
  total_cost_usd REAL,
  snapshots_counted INTEGER,
  PRIMARY KEY (date, provider)
);
```

Nightly job (new, lightweight): summarise previous day's snapshots into `credits_daily`; optionally delete snapshots older than retention.

Forecast service can read both surfaces (recent = high-resolution, old = daily).

## 5. Tier resolver integration

(Cross-reference §03.) The resolver calls existing + new functions on `creditsForecastService` (`server/services/creditsForecastService.js`):

Existing exports:
- `computeForecast(provider, windowLabel = null)` at line 31 — forecasts against the provider's reset window (not time-parameterised).
- `latestSnapshot(provider, windowLabel = null)` at line 80 — most recent snapshot row.
- `listCurrent()` at line 89 — current state for all providers.
- `listHistory({provider, window_label, since, limit})` at line 104 — historic rows.

For "current credits across all providers":

```js
const credits = creditsForecastService.listCurrent()
// returns [{provider, utilization_pct, resets_at, ...}, ...]
```

Phase E adds one new function for time-based forecasting used by the calendar planner (§09):

```js
// new export on creditsForecastService
export function projectAt(provider, at_time) {
  // Combines listHistory with linear-trend projection to the given time,
  // respecting resets_at. Returns { provider, projected_utilization_pct, confidence }
}
```

Implementation uses existing `listHistory` + trend math; `computeForecast` can be refactored to use `projectAt` internally for its default "at window end" calculation.

Policy thresholds (in `dex_settings`):

- `credits_healthy_pct=10` — above this, no downgrade pressure
- `credits_warn_pct=5` — try fallback providers within same tier
- `credits_pause_pct=1` — pause task; cannot dispatch

All configurable.

## 6. Calendar planner integration

(Cross-reference §09.) When slotting, planner asks:

- For each proposed block start, will the chosen provider have ≥ `credits_warn_pct`?
- If no: can we shift the block to a time when credits reset? (Read `credits_snapshots.resets_at`.)
- If the plan would run a Claude-heavy job at a time when Anthropic credits are forecast <5%, planner notes `risk: credits_pressure` in DraftPlan; specialist may prefer a different slot.

"Cheapest" / "fastest" modes bias differently:

- Cheapest: slot tier-3 blocks first, fill premium tier-1 blocks only when required by floor
- Fastest: maximise parallel dispatch where `MAX_CONCURRENT` allows, prefer tier-1 for speed

## 7. Budget gate interaction

`dex_budget_gates` defines dollar/token/monthly caps. Phase E §11 makes them **project-aware**:

- Global caps (existing) continue to apply as hard ceilings.
- Per-project caps (new) can be added: `scope='project'`, `project_id=X`, `dimension='dollar'`, `period='month'`, `limit_value=N`.
- Tier resolver (§03) checks both global and project gates; whichever hits threshold first drives pressure.

CEO UI: project-settings dialog gets a "Budget cap" section — set/clear per-project dollar or token budgets. Written as a `dex_budget_gates` row.

## 8. Notifications (cross-ref §05)

Events added in §05 include:

- `cost.drift` — actual >= 2× expected at task run completion
- `budget.throttle_reached` — 85% of gate (existing)
- `budget.stop_reached` — 95% of gate (existing)
- `credits.low` — provider < 5% (new)
- `credits.exhausted` — provider < 1%; cascade to pause tasks using that provider (new)
- `credits.reset_approaching` — reset in <15 min (useful for "wait for reset" flows)

## 9. Dex chat surfaces

CEO prompts Dex can now answer authoritatively (per §04 feasibility flow):

- "How much has project X cost?"
- "Which project is burning the most credits?"
- "If I start project Y now, do we have credits?"
- "When will Claude credits reset?"
- "Forecast my month-end spend at current burn rate"

Implementation: thin wrappers around `creditsService` + per-project queries; surfaced through existing `readTools.js` additions.

## 10. Migration additions

- **076** (cross-ref §03/§09): `dex_settings` seeds for all new credits thresholds.
- **New on 077 or late-076**: `credits_daily` table; `projects.total_cost_usd` + `cost_updated_at`.
- **Optional**: retention pruner cron job — configurable, off by default until retention kicks in at 90 days.

## 11. Acceptance checks

Phase E §11 is done when:

1. `projects.total_cost_usd` is populated and updated on task completion.
2. Per-project cost surfaces in project detail header and stats card.
3. Dex can answer "how much has X cost?" from chat.
4. Tier resolver consults credits and applies warn/pause thresholds.
5. Calendar planner shifts slots to credits-healthier times when asked.
6. Budget gate supports per-project scope; CEO can set caps from project settings.
7. Retention rollup runs nightly; `credits_daily` populated; raw snapshots beyond retention pruned.
8. Forecast mode in tier resolver flags drift at dispatch.

## 12. Resolved decisions

- **Denorm project total to a column**, with fine-grained joins for breakdowns. Best of both worlds.
- **Retention = 90 days** default, rollup to daily. Plenty for forecasts; bounded growth.
- **Cost drift fires only on large deltas (≥ 2×)** — avoid noise.
- **Budget gate is per-project extensible** without new tables — reuse existing shape.
- **Credits thresholds are in `dex_settings`**, not hardcoded — tuneable per CEO preference.

_Last updated: 2026-04-17_
