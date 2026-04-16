# Dex Autonomy — Design Index

Living design docs for the Dex autonomous project-management capability in PS.

## Vision (one line)

CEO sets direction; Dex decomposes, schedules, executes, monitors, recovers, and reports. Calendar is the observability window. Proposals are the escalation surface. The CEO works on *what* and *why*; Dex owns *how* and *when*.

## Operating modes (per project)

| Mode | Behaviour |
|---|---|
| `manual` | Today's behaviour. Dex recommends, CEO acts. |
| `supervised` | Dex acts autonomously within Danger Zone allowlist; escalates otherwise. |
| `autonomous` | Dex acts freely within budget gate + retry limits. Escalates only on hard failure. |
| `continuous` | At project completion, self-initiates next cycle instead of filing improvement proposals. |

## Sub-agent roster (locked)

- **Dex** — orchestrator (the persona you talk to)
- **Rift** — planning (spec, task-sizing, assessment)
- **Nova** — design (visual-system, wireframe)
- **Knox** — engineering (scaffolding, feature, integration)
- **Stitch** — QA (test-report, testing)
- **Stride** — ops (deploy, launch, readme, launch-copy)
- **Echo** — discovery (market/competitive/feature scans)
- ~~Harbourmaster~~ — deprecated, remove

## Docs in this folder

- [01-agents-and-tiers.md](./01-agents-and-tiers.md) — engine/model tier ladders per agent, concurrency, overrides. **Locked.**
- [02-dex-hq-ui-spec.md](./02-dex-hq-ui-spec.md) — page composition, session/memory architecture, approvals, heartbeat, settings, integrations. **Locked.**
- [03-calendar-redesign-spec.md](./03-calendar-redesign-spec.md) — calendar as Dex's observability surface. **Locked.**
- [04-tools-and-ledger.md](./04-tools-and-ledger.md) — full Dex toolbelt (~50 tools), action ledger schema, compensating actions, revert mechanism, concurrency. **Locked.**
- [05-safety-and-budget.md](./05-safety-and-budget.md) — credits snapshots, spend forecasting, budget gate hierarchy, three-severity ladder, emergency STOP, stale handling, Danger Zone defaults. **Locked.**
- [06-notifications-rebuild.md](./06-notifications-rebuild.md) — full rebuild of notification system; persistent store, dispatcher, prefs, Telegram two-way, daily digest, 4-severity toasts. **Locked.**

### Phase A build plan (active)

- [07-phase-a-index.md](./07-phase-a-index.md) — Phase A task list, dependencies, status tracking
- [07a-elapsed-time.md](./07a-elapsed-time.md) — live elapsed time everywhere
- [07b-calendar-bugfixes.md](./07b-calendar-bugfixes.md) — 5 audit bug fixes
- [07c-calendar-visual.md](./07c-calendar-visual.md) — visual refresh (pulse strip, running band, job block redesign, overlay)
- [07d-new-views.md](./07d-new-views.md) — History tab, failure heatmap, cost tint, rerun-failed
- [07e-activity-feed.md](./07e-activity-feed.md) — cross-project activity feed (Dex HQ embed-ready)

## Key architectural decisions (already locked)

- **Dex HQ is a new dedicated page**, not the existing `/chat` page. Inspired by Project Chat Canvas pattern.
- **Layout**: left rail (projects + modes), chat-dominant centre, contextual canvas right (tabs: Activity · Approvals · Plan · History), top pulse strip with emergency stop.
- **Proposals page gets 3 tabs**: Discovery · Project Improvements · PS Platform.
- **Notifications rebuild** runs as a parallel workstream, not a blocking dependency.
- **SSE only for chat streaming.** Notifications, activity feed, credits updates, elapsed time — all polling.
- **Telegram approval scope**: per-project configurable with sensible defaults (escalations always notify; per-action approvals for Danger Zone items).
- **Revert** = git for file-based changes, compensating actions for DB-state changes, OS version rollback writes back to disk (since files are source of truth).
- **Credits snapshots** table required — forecasting needs time-series, not just current balance.
- **Six sub-agents is the right count** — 1:1 mapping to departments + scan work.

## Implementation phases

- **Phase A** — Elapsed time + calendar visual polish + Dex activity feed (observability, no autonomy yet)
- **Phase B** — Dex toolbelt + event loop in supervised mode (Dex proposes, you approve)
- **Phase C** — Autonomous mode + auto-recovery + playbook refinement proposals
- **Phase D** — Continuous mode + cross-project initiative

## Migration inventory

Current highest migration in repo: **055**. New migrations allocated across specs:

Reordered 2026-04-15 to enforce dependency order: `agent_config` (concurrency cap read by toolbelt) and `dex_sessions` (audit_log FK target) precede the `audit_log` ledger extension.

| # | Spec | Table / change | Status |
|---|---|---|---|
| 056 | 01 | `agent_config` + seed defaults | ✅ shipped |
| 057 | 02 | `dex_sessions` (minimum shape — full shape lands with Dex HQ) | ✅ shipped |
| 058 | 04 | `audit_log` 13-column extension (ledger) — FKs target 056 + 057 | ✅ shipped |
| 059 | 02 | `dex_messages` | ⏳ reserved (Dex HQ) |
| 060 | 02 | `dex_project_notes` | ✅ shipped |
| 061 | 02 | `dex_global_notes` + `projects.dex_autonomy_mode` + `dex_settings` KV | ✅ shipped |
| 062 | 05 | `credits_snapshots` | ✅ shipped |
| 063 | 05 | `dex_budget_gates` + seed $10/mo global gate | ✅ shipped |
| 064 | B-fix | `agent_config_engine_names` — normalise `claude-code-cli`→`claude-code` etc. | ✅ shipped |
| 065 | — | (reserved for Dex HQ follow-ups) | ⏳ reserved |
| 066 | B.3 | `dex_monitors` — poll/trigger subsystem for time budgets, credits thresholds, project completion, task failure | ✅ shipped |
| 067 | 06 | `notifications` (reallocated from 064 — 064 taken by engine-name fix) | ⏳ not started |
| 068 | 06 | `notification_preferences` + seed default prefs | ⏳ not started |

**ID convention.** All new tables use `TEXT PRIMARY KEY` holding a UUID, matching the existing PS convention (`projects.id`, `tasks.id`, `audit_log.id`, `os_definitions.id` are all TEXT UUID). Every FK referencing an existing table must therefore be `TEXT`. Locked migration drafts that declared `INTEGER` FKs were wrong — corrected in specs 04/05/06 on 2026-04-15.

**Explicit cuts (not migrated — removed from spec):** `dex_approvals` (approvals = notifications with actions), `dex_action_ledger` (ledger = extended audit_log).

## Dex runtime boundary

- **Dex-the-persona**: OpenClaw agent at `~/.openclaw/agents/dex/` (reasoning, conversation state, Telegram identity, session owner). Harbourmaster deprecated.
- **Dex-the-supervisor**: PS-side service (`server/services/dex/*`) — heartbeat loop, toolbelt wrapper, concurrency/budget/Danger-Zone gates, action ledger writer.
- **Sub-agents** (Rift/Nova/Knox/Stitch/Stride/Echo): **not** OC agents — on-demand CLI or OC gateway engines dispatched by Dex per spec 01 tier ladders.

## Status

All six specs locked (2026-04-15). Phase B planning started 2026-04-15 — see `08-phase-b-index.md` for the implementation decomposition of specs 01/02/04/05 with drift corrections.

_Last updated: 2026-04-15_
