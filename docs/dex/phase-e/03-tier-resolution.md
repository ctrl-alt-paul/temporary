# Phase E §03 — Tier Resolution

**Status:** Draft (2026-04-17)
**Scope:** Defines the multi-signal tier resolver used in orchestrated mode. Covers inputs, decision order, credits + budget integration, prior-failure auto-upgrade, and the output shape (decision record). Manual mode uses a simpler strict cascade (see §02); this doc is exclusively for orchestrated runs.

---

## 1. Problem

Today, `cliEngineService.getEffectiveEngine` and `tierResolver.resolve` each make narrow, independent choices. Neither reads credits history, neither consults the specialist, neither checks quality floors. The spec agent's `recommended_engine` writes straight to `projects.build_engine`, locking every downstream task into that engine. Phase E replaces this with a signal-weighted function that runs at dispatch time, per task, per attempt.

## 2. Inputs (signals)

Every signal produces either a **tier candidate**, a **floor adjustment**, or a **veto**. The resolver collects all signals before deciding.

| # | Signal | Source | Type | Notes |
|---|---|---|---|---|
| 1 | Role default | `agent_config[agent_key].default_tier` (new col) | candidate | Starting point |
| 2 | Role floor by task_type | `agent_config[agent_key].task_type_caps_json[task_type]` (existing) + new `min_viable_tier_json[task_type]` | floor | From §01 specialist roster; extends existing JSON |
| 3 | Project min_tier_override | `projects.min_tier_override` | floor | CEO-set or spec-suggested |
| 4 | Stage min_tier_override | `project_stage_settings[stage].min_tier_override` | floor | Per-stage floor |
| 5 | Spec complexity hint | `tasks.complexity_bucket` (S/M/L) — new column from spec | candidate modifier | `L` bumps up, `S` bumps down |
| 6 | Task-type modifier | rule table in §3 | candidate modifier | e.g. `scaffolding` cheap, `integration` premium |
| 7 | Brief signal keywords | `projects.tech_stack` + `briefs.content_json` — scan for "production/payments/auth/security/prototype/poc" | candidate modifier | Forces +1 tier for production signals; allows -1 for prototype |
| 8 | Task pin (explicit override) | `tasks.engine_override` + `tasks.model_override` | candidate (hard) | Short-circuits candidate selection |
| 9 | CEO pinned override | plan-level `pinned_override` from chat | candidate (hard) | Must still pass floor check |
| 10 | Budget state | `budgetGate.check(project_id)` → `{pct_used, gate}` | pressure | warn/throttle/stop |
| 11 | Credits state | `credits_snapshots` latest per provider | pressure / veto | If chosen provider <5% → switch; if all <1% → pause |
| 12 | Prior-failure telemetry | last 3 `task_run_attempts` for this `(task_type, tier)` | upgrade | 2/3 failed → +1 tier on retry |
| 13 | Task attempt number | `task_run_attempts` count for this task | upgrade | attempt ≥ 3 → +1 tier (if not already vetoed) |

## 3. Task-type modifier table (seeded)

Applied as `candidate_tier += modifier`. Non-destructive; floor still wins.

| task_type | modifier | rationale |
|---|---|---|
| `scaffolding` | +1 (cheaper) | Structural boilerplate |
| `feature` | 0 | Default |
| `integration` | -1 (pricier) | Cross-subsystem reasoning |
| `wireframe` | 0 | Taste-sensitive but bounded scope |
| `readme` | +1 (cheaper) | Content synthesis |
| `assessment` | +1 (cheaper) | Read-only analysis |
| `launch` | +1 (cheaper) | Ops-style work |

(tier numbers: 1=premium, 2=mid, 3=cheap; "cheaper" = bigger number)

## 4. Brief signal keywords

Regex-scanned on project creation, cached on `projects.brief_signals_json` (new column, migration 076).

| Keyword pattern | Effect |
|---|---|
| `production`, `payments`, `auth`, `security`, `compliance`, `hipaa`, `pci` | Force floor to tier-2 minimum; bump candidate -1 |
| `prototype`, `poc`, `proof of concept`, `spike`, `throwaway`, `demo only` | Allow floor to tier-3 where role permits; bump candidate +1 |
| `performance critical`, `real-time`, `low-latency` | Force floor to tier-2 |
| `personal`, `local only`, `my use only` | Allow floor to tier-3 |

Specialist reads `brief_signals_json` at dispatch; if keywords conflict (e.g., "personal production tool"), production wins.

## 5. Decision order

```
Step 1. Start with role_default[specialist]
Step 2. Apply task_type_modifier
Step 3. Apply complexity_bucket modifier (L: -1, S: +1)
Step 4. Apply brief_signals modifier
  ==> this yields candidate_tier
Step 5. Compute effective_floor = max(role_floor, stage_floor, project_floor, brief_production_floor)
Step 6. If candidate_tier > effective_floor (i.e., cheaper than floor allows):
          propose downgrade check
          → if within budget and credits → set candidate=effective_floor, log "floor lifted"
          → if budget pressure > throttle → attempt candidate=effective_floor+0 (no change)
Step 7. Apply budget pressure:
          warn (70-85%)      → prefer cheaper, unless role demands otherwise
          throttle (85-95%)  → force cheapest within floor
          stop (95%+)        → escalate; no auto-dispatch
Step 8. Apply credits check for resolved tier's primary engine+model:
          primary provider has credits     → run primary
          primary dry + fallback exists
            + fallback provider has credits → run fallback (logged as "fallback used")
          primary dry + fallback dry/absent → DROP one tier, re-check from step 5
          all tiers exhausted               → paused_credits, notify CEO
Step 9. Apply prior-failure upgrade:
          if 2/3 last attempts at (task_type, candidate_tier) failed → candidate -= 1
          if current task attempt ≥ 3 → candidate -= 1 (capped at floor)
Step 10. Apply task pin / CEO pinned_override:
          pin > candidate: use pin if pin passes floor; else veto
          pin within floor: use pin
Step 11. Resolve to concrete engine/model:
          tier + provider → look up in agent_config ladder → (engine, model)
Step 12. If at any point resolved_tier < effective_floor AND pin doesn't explain it:
          trigger quality-floor veto (§01 §3)
```

The resolver returns a `DecisionDraft` — not yet persisted; rendered into the dry-run brief and then either confirmed, overridden, or vetoed.

## 6. Output shape

```ts
type DecisionDraft = {
  chosen: { tier: 1|2|3, engine: string, model: string }
  effective_floor: 1|2|3
  signals_considered: string[]    // ordered labels for rationale rendering
  alternatives: Array<{ tier: number, engine: string, model: string, rejected_because: string }>
  budget_state: { pct_used: number, gate: 'ok'|'warn'|'throttle'|'stop' }
  credits_state: Record<string, number> // provider → percent remaining
  veto: null | { signal: string, details: object }
  pinned_override: null | { engine: string, model: string, scope: 'pinned_run_only'|'remaining_tasks'|'project_default' }
  confidence: 'high'|'medium'|'low'  // per §01 §10
  rationale: string[]  // human-readable bullets, ready for brief & decision record
}
```

Used both in the dry-run brief UI (readable) and persisted (via §01 `decision_json`) on task dispatch.

## 7. Credits + budget integration

### 7.1 Budget

`server/services/dex/gates/budgetGate.js` already exposes a gate check. Resolver calls it per task pre-dispatch.

Thresholds (from `dex_settings`):
- `budget_warn_pct=70` — prefer cheaper within floor
- `budget_throttle_pct=85` — force cheapest within floor
- `budget_stop_pct=95` — escalate; no dispatch

When the resolver applies pressure, it logs the signal in `signals_considered` with the exact pct at decision time.

### 7.2 Credits

`credits_snapshots` provides the latest snapshot per provider. For future-scheduled tasks (from §09 calendar), resolver also accepts an optional `at_time` param — consults `creditsForecastService` to estimate percent at scheduled time.

**Tier structure** (per specialist, per tier): each tier has exactly one **primary** `{engine, model}` and optionally **one fallback** `{engine, model}`. Never more than two choices per tier.

**Evaluation order at a tier**:
1. Primary provider has credits ≥ `credits_warn_pct` → run primary.
2. Primary provider below `credits_warn_pct` AND fallback exists AND fallback's provider has credits ≥ `credits_warn_pct` → run fallback. Log `fallback_used=true` on decision record; notification `task.fallback_used` fires (info severity, app-only).
3. Both primary and fallback unavailable (or no fallback defined) → drop to next tier; re-evaluate from Step 5 of §5. Respects floor per §3.
4. All tiers exhausted → `task.status='paused_credits'`, notify CEO with 3 options (wait for reset / top up / force-run despite low credits). Same chat-prompt pattern as quality-floor veto.

**Provider inference**: `engine + model` pair implies a provider. `claude-code/*` → Anthropic; `cursor/*` → Cursor; `codex/*` and `openclaw/openai-*` → OpenAI; `openclaw/<other>` → varies (looked up via a seed mapping in `dex_settings.engine_model_providers`).

## 8. Prior-failure auto-upgrade

Separate from veto; no CEO prompt needed.

### 8.1 When it fires

1. Task has failed this attempt OR a prior attempt at same tier.
2. Telemetry: last 3 attempts of `(task_type, tier)` across all projects → ≥2 failed/retried.
3. Current task attempt count ≥ 3.

### 8.2 What it does

Bumps candidate tier -1 (up one tier). Logged in `decision_json.signals_considered = [..., 'prior_failure_upgrade']`. Capped at tier-1 (premium) — further failures escalate rather than upgrade further.

### 8.3 Interaction with floors

Upgrade is in "up" direction (cheaper → pricier), which never conflicts with floor. If upgrade would exceed budget: defer to CEO via chat ("I want to upgrade task X to tier-1 after two failures; est cost +$0.30. Approve?").

## 9. Ladder definition

The existing `agent_config` table has two JSON columns: `tiers_json` and `task_type_caps_json`. Phase E extends `tiers_json` shape (each tier entry gains optional `fallback_engine` + `fallback_model`) and adds two new columns. All additive; existing seeds remain valid readers.

Existing shape (seeded in Phase B — still valid):
```json
// agent_key='rift' tiers_json:
[{"tier":1,"engine":"claude-code","model":"opus"},
 {"tier":2,"engine":"openclaw","model":"codex-5.4"},
 {"tier":3,"engine":"openclaw","model":"minimax-2.7"}]
```

Phase E extended shape (adds optional `fallback_engine` + `fallback_model` per entry; backward compatible — readers unaware of fallback fields still resolve primary):
```json
[{"tier":1, "engine":"claude-code", "model":"sonnet",
           "fallback_engine":"codex", "fallback_model":"gpt-5"},
 {"tier":2, "engine":"claude-code", "model":"haiku",
           "fallback_engine":"codex", "fallback_model":"gpt-5-mini"},
 {"tier":3, "engine":"openclaw",   "model":"main",
           "fallback_engine":null,   "fallback_model":null}]
```

Rule: **exactly one primary + at most one fallback per tier**. Never more. If primary and fallback are both unavailable, resolver drops to next tier.

Phase E adds two new columns via migration 077 (ALTER TABLE, additive):
```sql
ALTER TABLE agent_config ADD COLUMN min_viable_tier_json TEXT DEFAULT '{}';  -- per task_type floor
ALTER TABLE agent_config ADD COLUMN default_tier INTEGER DEFAULT 1;           -- starting candidate
```

Seed example (applied via migration 077 UPDATE on existing rows):
```sql
UPDATE agent_config SET
  default_tier = 2,
  tiers_json = '[
    {"tier":1,"engine":"claude-code","model":"sonnet","fallback_engine":"codex","fallback_model":"gpt-5"},
    {"tier":2,"engine":"claude-code","model":"haiku","fallback_engine":"codex","fallback_model":"gpt-5-mini"},
    {"tier":3,"engine":"openclaw","model":"main","fallback_engine":null,"fallback_model":null}
  ]',
  min_viable_tier_json = '{"scaffolding":3,"feature":2,"integration":2,"readme":3,"launch":3}'
WHERE agent_key = 'stride';
```

Editable via Settings → Agents page (existing; §07 adds a 3×2 grid editor). Resolver reads primary first, then fallback on credits outage, then drops tier.

## 10. Edge cases

- **Task has no role assigned**: default to Stride (engineering). Warn in decision record.
- **Specialist's min_viable_tier missing for this task_type**: default to tier-2 (conservative).
- **Ladder has gaps** (e.g., no tier-2 engine in user's ladder): resolver skips missing tier; if only tier-1 and tier-3 exist, tier-2 pressures resolve to tier-1.
- **Pinned engine not in any ladder entry**: resolver accepts pin, records `tier=unknown`, skips budget/credits gates for the pin if specialist approves (CEO's explicit choice).
- **Provider outage (fetch_ok=0 on latest snapshot)**: treat as 0% credits for that provider until next successful fetch.
- **Scheduler firing a job Dex planned 6 hours ago**: resolver re-runs at dispatch time, not at plan time. Original plan may differ; decision record notes `plan_stale=true` if tier changed.

## 11. Scheduler-aware resolution (forecast mode)

For calendar planning (§09), resolver runs in `forecast` mode with `at_time` = scheduled dispatch time. Credits state comes from `creditsForecastService` instead of latest snapshot. Output is stamped `{forecast: true, forecast_at: <time>}` so the plan UI can display "subject to credits at dispatch".

At actual dispatch, resolver re-runs in `live` mode; if delta from forecast > threshold (e.g., tier changed), a `plan.drift` notification fires.

## 12. API additions

- `GET /api/dex/resolve-tier?task_id=<id>` → returns `DecisionDraft` (read-only preview; does not persist)
- `GET /api/dex/resolve-tier?task_id=<id>&at_time=<iso>` → forecast mode
- Internal: `server/services/dex/tierResolver.js` exports `resolve(task, ctx, opts)` returning `DecisionDraft`.

## 13. Migration impact

Migrations touched:
- 073 (see §01): `task_run_attempts.decision_json`, `engine_used`, tier override columns.
- 076: `dex_settings` seeds for new thresholds and settings.
- 077: `os_definitions` / `agent_config` seeds for role floors and ladders.
- New column: `tasks.complexity_bucket TEXT` (nullable; set by spec agent in future). Document in §06-migration doc.
- New column: `projects.brief_signals_json TEXT` (nullable; regex-scanned on brief approval).

## 14. Acceptance checks

Phase E §03 is done when:

1. `resolve(task, ctx)` returns a `DecisionDraft` with all signals enumerated, for any task in the fixture.
2. Budget pressure thresholds correctly down-tier and escalate at stop.
3. Credits exhaustion correctly cascades through fallback providers and pauses when none available.
4. Prior-failure auto-upgrade fires with correct telemetry.
5. Forecast mode reads `creditsForecastService` and flags drift at live dispatch.
6. Dry-run brief renders rationale bullets directly from `DecisionDraft.rationale`.
7. Pinned engine/model interacts with floors per §10.

## 15. Resolved decisions

- **Tier scale**: 3 tiers (1=premium, 2=mid, 3=cheap). Clear, matches existing agent_config expectations.
- **Modifiers are additive, not multiplicative**: easier to reason about and log.
- **Forecast mode is optional input**, not a separate resolver — reduces code duplication.
- **Pause statuses are distinct**: `paused_quality_floor` (§01) and `paused_credits` (this doc). Different prompt copy, same CEO-choice pattern.

_Last updated: 2026-04-17_
