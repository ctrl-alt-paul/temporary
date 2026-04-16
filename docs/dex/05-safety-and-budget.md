# Dex Safety & Budget

**Status:** Locked (2026-04-14)
**Scope:** Credits snapshots, spend forecasting, budget gate hierarchy, severity ladder, emergency stop semantics, stale-credits handling, tier downgrade under pressure, Danger Zone defaults, notification matrix, timezone policy. This is the safety rail spec — what stops Dex from burning money or breaking things.

---

## 1. Framing — two dimensions, not one

"Budget" means two parallel things:

| Dimension | Measured in | Applies to | Priority signal? |
|---|---|---|---|
| **Session-window pressure** | % utilisation of hourly/weekly caps | Claude / Codex CLI / Cursor / Codex 5.4 via OC | **Primary** — hits first for us |
| **Dollar spend** | USD/AUD | Minimax · OC dollar totals (Codex 5.4 burns session, not dollars) | Secondary — usually tiny |

Both are watched independently. Either can trigger throttle or stop.

Key insight: session-based engines are flat-rate subscriptions — the "cost" is **window pressure, not dollars**. Ignoring this and only watching dollar spend would let Dex silently saturate your Claude weekly limit while the dollar meter shows zero movement.

## 2. Credits snapshots — time-series infrastructure

### 2.1 New table (migration 062)

```sql
CREATE TABLE credits_snapshots (
  id TEXT PRIMARY KEY,                         -- UUID, matches PS convention
  captured_at TEXT NOT NULL,                   -- ISO timestamp UTC
  provider TEXT NOT NULL,                      -- 'claude' | 'cursor' | 'codex' | 'minimax' | 'gateway'
  window_label TEXT,                           -- 'session' | 'week' | 'opus' | 'sonnet' | etc. (null for balance-only rows)
  utilization_pct REAL,                        -- 0-100
  resets_at TEXT,                              -- ISO when window resets, or null
  balance_usd REAL,                            -- credit balance in USD-equivalent (Claude extra, Codex credits, Minimax balance)
  cost_usd_today REAL,                         -- today's spend (gateway only)
  currency TEXT DEFAULT 'USD',
  raw_json TEXT,                               -- original provider payload for debugging
  fetch_ok INTEGER DEFAULT 1                   -- 0 = fetch failed, row is stale-proxy
);
CREATE INDEX idx_snap_provider_time ON credits_snapshots(provider, captured_at);
CREATE INDEX idx_snap_window ON credits_snapshots(provider, window_label, captured_at);
```

### 2.2 Snapshot writer

Background job every **5 minutes** (aligned with `costService` cache TTLs):
1. Calls `getCreditsOverview()` — existing function
2. Explodes the multi-provider payload into rows per (provider, window)
3. Writes to `credits_snapshots`
4. On fetch failure, writes `fetch_ok = 0` row carrying last-good values so time-series stays unbroken

Exact column mapping per provider drawn from the investigation's documented payload shape (§12 of investigation). Mapping fixed in `credits_snapshot_writer.js`.

### 2.3 APIs

| Endpoint | Returns |
|---|---|
| `GET /api/credits/current` | Latest snapshot per (provider, window) — for pulse strip + Credits page |
| `GET /api/credits/history?provider=&window=&since=` | Time series for charting |
| `GET /api/credits/forecast?provider=&window=` | Computed velocity + ETA — see §3 |

## 3. Spend velocity & forecasting

### 3.1 Velocity (%/hour)

For any (provider, window) pair:
```
velocity = (latest.utilization_pct - reference.utilization_pct) / hours_elapsed
```
Where `reference` = snapshot closest to (now − 1 hour), from `fetch_ok=1` rows only.

### 3.2 Forecast

Linear extrapolation (simple, honest):
```
forecast_pct(at_time) = latest.utilization_pct + velocity × hours_from_now(at_time)
```

ETA to threshold:
```
hours_to_threshold(T) = (T - latest.utilization_pct) / velocity    // if velocity > 0
```

### 3.3 Forecast API response

```jsonc
{
  "provider": "claude",
  "window": "week",
  "current_pct": 78,
  "velocity_pct_per_hour": 2.4,
  "forecast_next_hour_pct": 80.4,
  "forecast_next_24h_pct": 135.6,      // would exceed
  "eta_to_throttle_85": "14:42 local",
  "eta_to_stop_95": "18:38 local",
  "resets_at": "2026-04-21T00:00:00Z",
  "confidence": "high" | "medium" | "low"  // based on variance + window elapsed
}
```

Dex reads `/forecast` before any significant tool call. If `eta_to_stop_95` is before task's estimated completion → downgrade tier (autonomous) or file approval (supervised).

## 4. Budget gate hierarchy

Three layers, most specific wins:

```
Task-level (existing: work_queue.budget_cap_usd + 120% overrun pause)
  ↓ rolls up to
Project-level (optional override, dex_budget_gates row scoped to project_id)
  ↓ rolls up to
Global (always enforced, dex_budget_gates row scoped null)
```

### 4.1 New table (migration 063)

```sql
CREATE TABLE dex_budget_gates (
  id TEXT PRIMARY KEY,                    -- UUID
  scope TEXT NOT NULL,                    -- 'global' | 'project'
  project_id TEXT REFERENCES projects(id),  -- null when scope='global'
  dimension TEXT NOT NULL,                -- 'dollar' | 'session_window'
  period TEXT NOT NULL,                   -- 'today' | 'week' | 'month'
  provider TEXT,                          -- null for dollar-any; specific provider for session windows
  window_label TEXT,                      -- for session_window dimension
  limit_value REAL NOT NULL,              -- dollars or pct-ceiling depending on dimension
  warn_pct INTEGER DEFAULT 70,
  throttle_pct INTEGER DEFAULT 85,
  stop_pct INTEGER DEFAULT 95,
  enabled INTEGER DEFAULT 1,
  updated_at TEXT DEFAULT (datetime('now'))
);
```

Per-project override semantics:
- If a project-scoped gate exists for a dimension+period, it **supersedes** global for that project's work
- Global gate still applies to work that has no project attribution (system jobs, cross-project scans)

### 4.2 Existing task-level gate retained

`work_queue.budget_cap_usd` stays. When a scheduled task's recent 3 runs average exceeds 120% of cap, it auto-pauses (existing `schedulerService` logic). This becomes the innermost layer — spec 05 doesn't touch it.

### 4.3 Migration from hardcoded `monthlyBudget`

`schedulerService.js` has `monthlyBudget = $10` hardcoded. Migration:
1. Drop the constant
2. Seed one row in `dex_budget_gates`: `scope='global', dimension='dollar', period='month', limit_value=10.00`
3. Replace the scheduler's in-line check with a `budgetGateService.check()` call that reads the table
4. Settings UI (Dex Settings → Budget) edits the table row

## 5. Severity ladder

Each budget gate has three thresholds. Each threshold triggers defined action + notifications:

| Severity | Threshold (default) | Dex action | Work in flight | Notifications (per §10) |
|---|---|---|---|---|
| **Warn** | 70% | None operationally — informational | Continues | Activity feed + app notification |
| **Throttle** | 85% | Autonomous: downgrade tier on *new* spawns. Supervised: file approval before next spawn. | Continues | Activity feed + app + Telegram |
| **Stop** | 95% | Autonomous: file approval for *any* new action. Supervised: same. | Completes current work only; no new spawns | Activity feed + app + Telegram with approve/defer buttons + chat message |

Thresholds per-gate configurable in Dex Settings.

### 5.1 Downgrade semantics (Throttle in autonomous mode)

Dex routes new sub-agent spawns down their tier ladder — e.g. Knox drops from Claude CLI/Opus to Codex CLI. Logged as ledger action `tier_downgraded` with reason. No CEO notification beyond activity-feed item (you'll see it; it's not an interrupt).

If sub-agent already at T3 and still over threshold → Dex files approval.

### 5.2 Stop semantics (95%)

Hard pause of *new* autonomous actions. Running work completes. Dex still watches; still reports. No automatic downgrades try to continue. CEO must approve explicitly to resume.

## 6. Emergency STOP

Pulse strip `[STOP]` button opens a dropdown with two options:

### 6.1 Graceful stop (default primary)
- Stop accepting new scheduled jobs
- Stop dispatching new tool calls
- Let currently-running tasks finish naturally
- Dex enters "stopped" state (like Stop-severity but CEO-initiated)
- Confirm dialog: "Graceful stop — running work will complete. Duration estimate: Xm."

### 6.2 Hard stop (click-to-expand, red confirm)
- Kill running CLI subprocesses (SIGTERM → 5s → SIGKILL, existing pattern in `schedulerService.killSystemProcess`)
- Abort OC gateway streams (may leave in-flight charges on gateway's books)
- Cancel all active pipelines
- Mark orphaned tasks as `blocked` with reason `hard_stop`
- Confirm dialog warns about orphan risk + in-flight cost leak

Both stops pause Dex autonomy across all projects. Resume requires explicit CEO action (pulse strip → "Resume Dex").

### 6.3 Per-project pause

Already supported via project autonomy mode dropdown (manual). STOP is the cross-project nuke; per-project pause is a knob.

## 7. Stale credits — time-scaled response

When `getCreditsOverview()` or a provider call fails:

| Elapsed since last successful fetch | Dex behaviour |
|---|---|
| < 30 min | **Optimistic** — use last-known values; proceed normally |
| 30 min – 2 hours | **Cautious** — use last-known but clamp all thresholds down 10% (treat 85% as 75%, etc.) |
| > 2 hours | **Pessimistic** — treat window as 100%; pause autonomous actions; notify CEO |

Timer resets on next successful fetch. Forecast confidence degrades from `high` → `medium` → `low` in lockstep.

## 8. Tier downgrade under pressure — autonomy-mode conditional

At Throttle (85%):

| Project autonomy mode | Action |
|---|---|
| `manual` | No automatic action. Dex reports pressure in chat; CEO decides. |
| `supervised` | Dex files approval: "Claude weekly at 85% with 3h remaining. Throttle Knox to Codex CLI for next spawn?" |
| `autonomous` | Dex silently downgrades tier on new spawns. Logs ledger action. Reports in activity feed. |
| `continuous` | Same as autonomous. |

This is the clean implementation of spec 01's tier-ladder downgrade rules.

## 9. Danger Zone — allowlist defaults

Tools from spec 04 marked Danger Zone. Per-project Dex Settings controls which bypass approval in autonomous mode.

Default allowlist (everything **off** — requires approval even in autonomous):

| Tool | Default | Never allowlistable (always approval) |
|---|---|---|
| `delete_task` | off | — |
| `reset_task` | off | — |
| `approve_gate` | off | — |
| `send_back_stage` | — | ✓ always approval |
| `publish_definition_version` | off | — |
| `revert_definition` | off | — |
| `approve_proposal` | off | — |
| `create_project_from_brief` | off | — |
| Budget gate override | — | ✓ always approval |
| Hard STOP | — | ✓ always CEO |

CEO can flip items ON in Dex Settings → Danger Zone per project or globally. "Never allowlistable" items cannot be flipped.

## 10. Notification matrix

| Event | Telegram | App notification | Activity feed | Chat message |
|---|---|---|---|---|
| Warn 70% | ✗ | ✓ | ✓ | ✗ |
| Throttle 85% | ✓ | ✓ | ✓ | brief |
| Stop 95% | ✓ with approve/defer buttons | ✓ | ✓ | full explanation |
| Provider fetch fail (< 1h) | ✗ | ✓ | ✓ | ✗ |
| Provider fetch fail (> 1h) | ✓ | ✓ | ✓ | ✗ |
| Credentials expired / auth broken | ✓ | ✓ | ✓ | ✓ Dex asks CEO to refresh |
| Tier downgrade (autonomous) | ✗ | ✗ | ✓ | ✗ |
| Tier downgrade (supervised, approval needed) | ✓ | ✓ | ✓ | brief |
| STOP executed (either mode) | ✓ | ✓ | ✓ | ✓ |
| Budget gate edited | ✗ | ✓ | ✓ | ✗ |

Channel configuration lives in Dex Settings → Notifications (per-project Telegram routing, per-severity app/chat rules).

## 11. Timezone policy

**Brisbane is the default.** Single source of truth in Dex Settings → General as `default_tz = "Australia/Brisbane"`.

Rules:
- All "today/this week/this month" aggregations use this TZ explicitly — no implicit server-local.
- All UI timestamps render in this TZ.
- Credits windows' `resetsAt` comes from providers as UTC ISO; converted at display.
- Configurable in Dex Settings (in case you ever travel / run for others).

Investigation flagged a few places with hardcoded Brisbane (`costService.js:30,553`). Spec keeps those working; refactors to read the setting in a follow-up.

## 12. Must-build list

Backend:
1. `credits_snapshots` table + snapshot writer (5-min cron job)
2. `/api/credits/current` + `/history` + `/forecast` endpoints (§2.3)
3. Velocity + forecast computation (`creditsForecastService.js`)
4. `dex_budget_gates` table + CRUD
5. `budgetGateService.check(toolName, scope, dimension)` — reads gates, consults latest snapshot + forecast, returns verdict: `{ action: 'allow' | 'throttle' | 'stop' | 'approve-first', reason, severity }`
6. `budgetGateService` **emits events** via the server's EventEmitter on severity transitions (`budget_gate_state_changed` with payload `{ gate_id, scope, dimension, period, previous_severity, new_severity }`). Consumed by `notificationDispatcher` (spec 06 §16) to fire user-facing notifications.
7. Dex toolbelt wrapper calls `budgetGateService.check()` before any spend-bearing mutation (§2 of spec 04)
7. Global STOP endpoint: `POST /api/dex/stop` with `{ mode: 'graceful' | 'hard' }`; cascades across projects
8. Resume endpoint: `POST /api/dex/resume`
9. Stale-credits time-scaled handler (in `creditsForecastService`)
10. Migration: delete `schedulerService.monthlyBudget` constant, replace with gate lookup
11. Tz-aware period-rollup queries (utility `getPeriodBounds(period, tz)`)
12. Notification router — maps (event, severity) → channels using settings (§10)

Frontend:
13. Dex Settings → Budget tab (edit gates, thresholds, per-project overrides)
14. Dex Settings → Danger Zone tab (toggle allowlist items)
15. Pulse strip Credits % uses `/current` + forecast for color (green < 70%, amber 70-85%, red > 85%)
16. STOP dropdown (graceful/hard)
17. Budget gate status in project detail (inherited global or override)

## 13. Migration plan

1. Add `credits_snapshots` table (migration 062)
2. Add `dex_budget_gates` table (migration 063)
3. Seed one row: `scope='global', dimension='dollar', period='month', limit_value=10.00, warn_pct=70, throttle_pct=85, stop_pct=95` (preserves existing behaviour)
4. Ship snapshot writer; let it run for 7 days to build baseline history
5. Ship forecast API (reads history; forecast low-confidence until history fills)
6. Remove `monthlyBudget` constant, switch scheduler to gate service
7. Ship STOP endpoints
8. Ship Settings UI for budget + Danger Zone
9. Wire Dex toolbelt wrapper to call gate service

Phase-safe — each step degrades gracefully if the next hasn't shipped.

## 14. v1 checklist

- [x] `credits_snapshots` table + writer every 5 min + fetch-fail handling
- [x] `/api/credits/current`, `/history`, `/forecast` endpoints
- [x] Linear velocity forecast with confidence grading
- [x] `dex_budget_gates` table + CRUD + hierarchy resolver
- [x] Three-severity ladder (Warn 70% / Throttle 85% / Stop 95%) per gate
- [x] Dual-dimension gates: dollar spend + session-window pressure
- [x] Task-level `budget_cap_usd` retained as innermost layer
- [x] Project-level optional override
- [x] Global gate always enforced
- [x] Tier downgrade autonomous silent / supervised approval
- [x] STOP endpoint with graceful + hard modes
- [x] Stale-credits time-scaled response (30m / 2h boundaries)
- [x] Notification matrix per severity
- [x] Brisbane TZ default, configurable, explicit in all aggregations
- [x] Hardcoded `monthlyBudget` removed; migration seeds equivalent gate
- [x] Danger Zone allowlist with "never allowlistable" items
- [x] Dex Settings → Budget + Danger Zone tabs

## 15. Deferred / non-goals

- Non-linear forecast models (autoregression, trend-seasonality). Linear is honest; if it turns out too noisy we upgrade.
- Multi-currency display (Claude extraUsage is in AUD; we normalise to USD for gates — display carries original).
- Per-sub-agent spend quotas (e.g. "Knox can use max 50% of Claude weekly"). Concurrency caps cover this indirectly.
- Predictive spend allocation (reserving budget for scheduled future work). Today's spend + forecast is enough.
- Automatic credential refresh on expiry — Dex notifies; CEO re-auths manually. Automation deferred.

## 16. Open items (not blocking lock-in)

- Exact velocity window (§3.1 uses last 1h of history — may tune to 2h or rolling 3-point average after seeing real data)
- Snapshot cadence — 5 min default, may tighten to 2 min if Dex autonomy needs faster reaction
- Forecast confidence thresholds — defined heuristically (`high`/`medium`/`low`); tune after first month of data
- Whether to expose "burn history" chart on Credits page (forecast yes, retrospective chart — phase 2)

_Locked 2026-04-14. Changes require a new version of this doc + migration plan._
