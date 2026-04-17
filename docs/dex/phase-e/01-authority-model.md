# Phase E §01 — Authority Model

**Status:** Draft (2026-04-17)
**Scope:** Defines WHO decides WHAT across Dex HQ. Introduces `authority_rules` as a data-driven governance table, the quality-floor veto mechanism, the decision record schema per task run, and the CEO-override path. Everything else in Phase E depends on this doc.

---

## 1. Roles

A real company, modelled in the system:

| Role | Identity | Default scope | Default authority |
|---|---|---|---|
| **CEO** | Paul (single-user system) | Strategic: set projects, approve risky decisions, set policy | Overrides everything. Explicit text approves or forces actions. |
| **Dex** | COO / Chief of Staff (main OC agent) | Operational: orchestrate, arbitrate, escalate | Acts within policy. Can delegate. Must escalate for never-allowlistable tools. |
| **Specialists** | Sub-agents with named roles | Execution: own their task | Pick tier for own task; can veto quality-floor breaches; can file proposals |

### Specialist roster (Phase E contract)

| Name | Role | Default tier | min_viable_tier (per task_type) | Notes |
|---|---|---|---|---|
| **Knox** | Architect / scaffolding | tier-3 | `scaffolding=3, integration=2, feature=2` | Runs fast and cheap for structural work |
| **Nova** | Design / visual | tier-2 | `feature=2, wireframe=2` | Taste-sensitive; below tier-2 output degrades |
| **Stitch** | Wireframe / quick UI | tier-2 | `wireframe=2, feature=3` | — |
| **Stride** | Engineering (build + integration) | tier-2 | `feature=2, integration=2, scaffolding=3, readme=3` | Auto-upgrades to tier-1 when brief flags production / payments / auth / security, or when complexity is high |
| **Rift** | QA / test | tier-3 | `feature=3, integration=2` | QA mostly cheap; integration testing at tier-2 |
| **Echo** | Publish / ops / deploy | tier-3 | `launch=3, assessment=3, readme=3` | Operational work fits cheap tier |

Tier scale (aligned with existing `agent_config`): tier-1 = premium (e.g., Sonnet / Claude Code premium), tier-2 = mid (Haiku / composer-1-style), tier-3 = cheap (cheapest viable engine/model pair).

These are **seeds**, editable per-project via `authority_rules`. No tier value is hardcoded in JS.

## 2. The `authority_rules` table

Data-driven governance. One table, queried every time Dex takes an action that could require approval.

```sql
CREATE TABLE authority_rules (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,           -- 'global' | 'project' | 'role'
  project_id TEXT,                -- nullable; set when scope='project'
  role TEXT,                      -- nullable; set when scope='role' (CEO/Dex/specialist-name)
  action TEXT NOT NULL,           -- e.g. 'tier_downgrade', 'approve_gate', 'override_quality_floor', 'schedule_job'
  condition_json TEXT,            -- structured pre-conditions (e.g. {max_budget_pct: 85})
  resolution TEXT NOT NULL,       -- 'auto' | 'escalate' | 'block' | 'log_only'
  rationale TEXT,
  created_by TEXT NOT NULL,
  updated_at TEXT DEFAULT datetime('now')
);
```

Resolution cascade (most-specific wins): `project + role + action > project + action > role + action > global + action`. If no match, default is `escalate`.

### Seed rules (migration 073)

| scope | role | action | condition | resolution |
|---|---|---|---|---|
| global | dex | `tier_downgrade` | same-provider, within floor | auto |
| global | dex | `tier_upgrade` | within budget | auto |
| global | dex | `switch_provider` | credits exhausted on preferred | auto (notify after) |
| global | dex | `pause_task` | any reason | auto |
| global | dex | `approve_gate` | — | escalate (never-allowlistable) |
| global | dex | `send_back_stage` | — | escalate (never-allowlistable) |
| global | dex | `gate_advance_if_target_stage_queued` | — | block |
| global | dex | `approve_deliverable_when_stage_manual` | — | block |
| global | dex | `override_quality_floor` | — | escalate |
| global | dex | `budget_throttle_reached` | pct ≥ 85 | auto (force cheapest, notify) |
| global | dex | `budget_stop_reached` | pct ≥ 95 | escalate (pause + approve) |
| global | dex | `retry_task_same_tier` | count ≤ 2 | auto |
| global | dex | `retry_task_upgrade_tier` | count ≥ 2 failed | auto (logged) |
| global | specialist | `veto_quality_floor` | min_viable_tier breach | auto |
| global | specialist | `file_proposal` | any source | auto |
| global | ceo | any | — | auto (CEO has unrestricted authority) |

Per-project overrides can loosen or tighten. Example: a production-payments project sets `(project=X, action=tier_downgrade, resolution=escalate)` — Dex must ask CEO before any downgrade in that project.

## 3. Quality-floor veto

### 3.1 Core rule

A specialist evaluating its assigned task computes **effective floor** as:

```
effective_floor = max(
  role_default_floor[role][task_type],
  stage_override_floor,           -- from project_stage_settings.min_tier_override
  project_override_floor          -- from projects.min_tier_override
)
```

If resolved tier would be `< effective_floor`, the specialist **vetoes** — sets task status `paused_quality_floor`, writes veto record, emits `task.quality_floor_pause` notification.

### 3.2 Objective signals that trigger a veto

Vetoes must be grounded, not vibes. One of:

1. **Task complexity breach**: `estimated_output_tokens > tier_max_output[proposed_tier]` (tier-specific ceilings; e.g., tier-3 max 8K output).
2. **Task-role-tier pairing forbidden**: e.g., Stride doing `task_type=integration` on tier-3.
3. **Prior-failure telemetry**: in the last 3 runs of `(task_type, proposed_tier)` across projects, ≥2 required retry or were rejected in QA.

If none of these apply but specialist still wants to veto, specialist flags as `soft_veto` and logs reasoning. CEO can override soft-vetoes without escalation.

### 3.3 Pause behavior

On veto:
- Task status → `paused_quality_floor` (new status; migration 073).
- If task is inside a `plan_id`: whole plan pauses by default (`plan.pause_on_veto=true`). Plans with `allow_skip_on_veto=true` skip this task and continue; rare, CEO opt-in only.
- Notification: severity `warn`, channels `app+telegram+chat+approvals`, body includes task title, proposed tier, effective floor, which signal triggered the veto.

### 3.4 CEO choice presented in chat

When a veto fires, Dex posts to chat with three inline approvals:

> ⚠ *"Run full gameplay QA"* vetoed — Stride's floor for integration is tier-1; cheapest available is tier-2. Signal: task-role-tier pairing forbidden.
>
> Choices:
>
> - **Approve tier-1** (one-click; Dex resumes now; est +$0.40)
> - **Wait for credits reset** (Claude resets in 4h 22m; auto-resume then)
> - **Force-run on tier-2** (logged as `ceo_forced_override`; quality risk on you)

Inline buttons call `approve_veto_resolution({task_id, choice})`. Each choice writes a decision record.

### 3.5 Prior-failure auto-upgrade (separate from veto)

Distinct mechanism from veto. If a running task fails twice at assigned tier, the next retry auto-upgrades one tier without asking. Logged as `retry_upgrade` in decision record. Only triggers up to one tier above the initial choice, then escalates.

### 3.6 Stage-level vs task-level floors

Both scopes supported:
- **Task-level**: computed per (role, task_type) from seed defaults.
- **Stage-level**: `project_stage_settings.min_tier_override` (new column) applies to every task in that stage.
- **Project-level**: `projects.min_tier_override` (new column) applies to every task in the project.
Effective floor = max of all three.

### 3.7 Non-build tasks have floors too

Research, validation, readme, and assessment floors are specified in §1 roster. Do not assume "non-build = cheapest is fine" — proposal validation with a weak model produces junk recommendations.

### 3.8 Visibility in the dry-run brief

The plan shown to CEO displays each task's row with chosen tier AND effective floor:

```
Task: Implement core gameplay loop
  Agent: Stride  Tier chosen: tier-2 (Haiku)  Floor: tier-2  Budget-pressure: 42%
  Cost estimate: $0.18
```

CEO sees at a glance which tasks have headroom and which are already at their floor.

## 4. Decision record schema

Every task run writes a structured record. Not a free-text note — enforceable shape.

### 4.1 Storage

Single source of truth: `task_run_attempts.decision_json` (added in migration 073). The UI reads the latest attempt per task via indexed join on `task_id`; no denormalised copy on `tasks` (avoids drift risk; join performance is adequate).

### 4.2 Schema (JSON)

```json
{
  "decided_by": "dex" | "specialist:stride" | "ceo_manual",
  "decided_at": "2026-04-17T12:00:00Z",
  "chosen": {
    "tier": 2,
    "engine": "claude-code",
    "model": "sonnet",
    "expected_cost_usd": 0.18,
    "rationale": [
      "Role default (Stride): tier-2",
      "Task type (integration) floor: tier-1 — upgraded from default",
      "Brief signal: 'production' detected → +1",
      "Budget state: 42% (no pressure)",
      "Credits: all providers OK"
    ]
  },
  "alternatives_considered": [
    { "tier": 3, "rejected_because": "below floor tier-1 for integration" },
    { "tier": 1, "rejected_because": "cost headroom not needed; budget 42%" }
  ],
  "effective_floor": 1,
  "budget_state": { "pct_used": 42, "gate": "ok" },
  "credits_state": { "claude": 78, "openai": 92, "cursor": 100 },
  "signals_considered": ["role_default", "task_type_floor", "brief_production_tag", "budget", "credits"],
  "veto": null,
  "override": null,
  "scope": "orchestrated" | "manual" | "pinned_run_only",
  "pinned_override": { "engine": "cursor", "model": "composer-2" } | null,
  "confidence": "high" | "medium" | "low"
}
```

When a veto fires, `veto` captures `{triggered_signal, proposed_tier, floor, resolution, resolved_by}`. When CEO overrides, `override` captures `{type: 'ceo_forced' | 'ceo_upgraded' | 'ceo_waited', at, rationale}`.

### 4.3 UI surfacing

- **Task card** gets a compact chip: `Stride · tier-2 · $0.18`. Click opens a drawer with the full decision record rendered.
- **Dex judgment feed** (new surface; part of Activity filter) lists records filtered by `decided_by=dex` or `specialist:*`.
- **Project-completion report** (doc 04) pulls all records and summarises.

## 5. CEO override mechanism

CEO authority is unrestricted — but overrides must be **explicit**, **logged**, and **attributable**.

### 5.1 Override types

| Type | Trigger | Effect | Logged as |
|---|---|---|---|
| `ceo_approved_escalation` | CEO taps approve on a queued approval | Action proceeds | `override.type='ceo_approved'` |
| `ceo_forced_veto_override` | CEO chose "Force-run" in veto prompt + provided rationale (≥10 chars, required) | Quality floor bypassed for this attempt | `override.type='ceo_forced'`, `quality_risk=true`, `rationale` stored |
| `ceo_pinned_engine` | CEO text: "use cursor + composer-2" | Scope-limited override on plan | `scope` updated, `pinned_override` set |
| `ceo_upgraded_tier` | CEO approved higher tier in veto prompt | Tier upgraded for attempt | `override.type='ceo_upgraded'` |
| `ceo_paused` | CEO said "pause X" / clicked STOP | Work halts | `override.type='ceo_paused'` |
| `ceo_resumed` | CEO said "resume X" / cleared STOP | Work resumes | `override.type='ceo_resumed'` |

### 5.2 How Dex recognises CEO override in chat

NL phrases parsed by Dex's intent layer (doc 04):
- "use only X" / "only use X" → `ceo_pinned_engine`
- "force it" / "run anyway" / "I'll take the quality hit" → `ceo_forced_veto_override`
- "approve the tier bump" / "go ahead on premium" → `ceo_upgraded_tier`
- "pause" / "stop" → `ceo_paused`

Ambiguous phrases: Dex asks for clarification; does not assume.

## 6. Flows

### 6.1 Normal task dispatch (no veto, no override)

```
CEO prompt
  └─► Dex reads project, tasks, budget, credits
      └─► specialist computes tier + floor
          └─► decision record built
              └─► authority_rules consulted (action=dispatch) → auto
                  └─► task runs
                      └─► attempt row + decision_json persisted
```

### 6.2 Quality-floor veto

```
Specialist proposes tier < effective_floor
  └─► veto triggered (signal ∈ {complexity, pairing, telemetry})
      └─► task → paused_quality_floor
          └─► plan (if any) pauses
              └─► notification fires + chat prompt with 3 options
                  └─► CEO chooses
                      └─► resolution written to decision_json
                          └─► task resumes per choice
```

### 6.3 Budget stop reached (95%)

```
Budget gate check: pct_used ≥ 95
  └─► authority_rules: budget_stop_reached → escalate
      └─► ALL Dex-initiated dispatch halts
          └─► notification: budget.stop
              └─► CEO chooses: raise cap / pause project / kill rest
                  └─► override recorded
```

## 7. Migration 073

Additive-only. No destructive changes.

```sql
-- authority rules table
CREATE TABLE authority_rules ( /* see §2 */ );

-- decision record + engine tracking (source of truth on attempts)
ALTER TABLE task_run_attempts ADD COLUMN decision_json TEXT;
ALTER TABLE task_run_attempts ADD COLUMN engine_used TEXT;

-- quality floor status
-- tasks.status is TEXT with no CHECK constraint; just document new value
-- (existing code already treats unknown statuses gracefully in UI reads)

-- min tier overrides
ALTER TABLE projects ADD COLUMN min_tier_override INTEGER;
ALTER TABLE project_stage_settings ADD COLUMN min_tier_override INTEGER;

-- seed default authority_rules (see §2 table)
-- seed specialist tier floors into agent_config (linked doc 03)
```

Rollback: drop the three ALTERs' data without affecting reads (columns nullable); drop `authority_rules` table (no foreign-key dependencies).

## 8. UI touchpoints (summary)

- **Dex HQ Settings → Authority tab (new)**: authority_rules editor with scope/action matrix.
- **Project detail → Governance section (new)**: project-level min_tier_override; list of project-scoped authority rules.
- **Task card**: decision chip + drawer.
- **Dex HQ Activity**: new "Dex judgment" filter.
- **Approvals tab**: veto prompts render as approval items with 3-choice inline.
- **Task detail → Decision tab (new)**: full decision record viewer.

## 9. Acceptance checks

Phase E §01 is done when:

1. `authority_rules` table created, seeded, queried by Dex on every action.
2. `decision_json` written on every task run (Dex, specialist, manual).
3. `paused_quality_floor` status produces chat prompt + approvals entry + notification.
4. CEO can edit authority_rules from Settings UI.
5. Task card renders decision chip; clicking opens full decision drawer.
6. Budget-stop and quality-floor vetoes are reproducible in a test fixture.

## 10. Resolved decisions

- **Confidence field**: `high | medium | low` (text). Locked.
- **Decision record storage**: single source on `task_run_attempts.decision_json`; no denorm mirror. UI joins on indexed `task_id`. Locked.
- **`ceo_forced_veto_override` rationale**: required, minimum 10 characters. Prevents accidental force-runs. Locked.
- **Stride integration floor**: tier-2 default, auto-upgrade to tier-1 when brief contains production/payments/auth/security keywords or complexity flag is high. Locked.

_Last updated: 2026-04-17_
