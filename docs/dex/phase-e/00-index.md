# Phase E — Dex HQ Intelligence

**Status:** Planning (started 2026-04-17)
**Branch (target):** `phase-e-dex-intelligence`
**Scope:** Turn Dex from "chat surface that calls tools reactively" into a governed orchestrator that plans, decides, executes, and reports. Adds authority model (data, not code), decision records per task, manual-vs-orchestrated split, multi-signal tier resolution with quality-floor veto, credits + budget integration, dry-run briefs, stage-boundary standups, completion reports, calendar intelligence (multi-task planning), Dex-driven proposals, coding-standards enforcement, and the UI gaps (mobile parity, time formatting, task receipts). Fixes the governance and orchestration drift identified in the Gloworm 2.0 audit.

---

## 1. Exit criteria

Phase E is done when:

1. **Authority is data.** `authority_rules` table governs what Dex decides alone vs. escalates; editable per-project without redeploy.
2. **Every task run has a decision record.** `task_run_attempts.decision_json` captures who decided, chosen tier, signals considered, alternatives rejected, budget/credits state. Surfaced in task card via a "Why this engine?" link.
3. **Manual-vs-orchestrated split enforced.** Runs triggered from the project-details page strictly follow stage settings (no Dex judgment layer). Runs triggered from Dex HQ chat go through multi-signal resolution.
4. **Quality-floor veto live.** Specialist sub-agents refuse tier downgrades that would breach `min_viable_tier`; task status becomes `paused_quality_floor`; CEO receives three-option chat prompt (approve higher tier / wait for credits / force-run).
5. **Credits + budget wired into tier resolver AND scheduler.** Tier resolution consults `credits_snapshots` + `dex_budget_gates` at dispatch time. Scheduler can pick "cheapest available slot" using credits forecast.
6. **Dry-run brief + stage-boundary standups + completion report.** Every Dex-orchestrated project run produces a plan for CEO approval, a short standup at each gate, and a report at `maintain` with agents/costs/decisions.
7. **Calendar intelligence.** Natural-language prompts like "start project X at 12pm over 6 hours" produce a plan of per-task blocks, stacked back-to-back with 15-min minimum, visible on the calendar, cascade-shiftable.
8. **Dex-driven proposals.** Dex can create proposals for project reviews, PS audits, and research from chat prompts; validation can be triggered from chat with provider/model choice.
9. **Engine/model recorded back** on every task run. `task_run_attempts.engine_used` populated; task card shows agent/engine/model/cost.
10. **Notification event types corrected.** No more `TASK_STATUS_CHANGED → task.blocked` mislabel. Bodies populated. Per-task scope available.
11. **Coding-standards enforced.** Compact "Engineering Constraints" OS definition injected into every engineering task prompt; post-run validators (LOC cap, monolith heuristic, TS no-any) fail deliverables objectively.
12. **UI parity.** Mobile engine/model selector renders; per-message stats match chat surface; last-session persisted; shared time formatter used everywhere; single `default_timezone` setting.
13. **Dex Guide editable from OS definitions.** New prompts added alongside each sub-doc's features; no component-inline static data.

## 2. Key design decisions

| # | Decision | Rationale |
|---|---|---|
| E1 | **Authority is data**, not hardcoded | `authority_rules` table — per-project overrides possible without redeploy |
| E2 | **Specialists pick tier**, not the spec agent | Spec writes a complexity hint; dispatch-time specialist reads the actual task and decides |
| E3 | **Spec's `recommended_engine` writes to stage overrides**, not `projects.build_engine` | Preserves overrideability; spec recommendation becomes non-binding hint |
| E4 | **`dex_autonomy_mode` split into per-role knobs** | Single global boolean is too blunt; per-role matches delegation reality |
| E5 | **Manual project-detail runs bypass Dex judgment** | CEO's expressed intent via stage settings is the source of truth when CEO is the caller |
| E6 | **Quality-floor veto preserved over budget/credits pressure** | Cost savings that corrupt output are not savings; specialist has veto |
| E7 | **CEO can force-override veto** with explicit text, logged | Authority cascade respected; veto is strong default, not absolute |
| E8 | **Credits gate is global hard stop; budget gate is per-project soft** | Distinct failure modes, distinct treatment |
| E9 | **Plans are first-class**: `plan_id` on `work_queue` groups task blocks | Enables calendar intelligence, cascade shift, report scope |
| E10 | **Decision record per task**, including vetoes and overrides | Audit trail + learning signal |
| E11 | **Dex Guide lives in OS definitions**, not inline component data | Editable without redeploy, matches PS Definitions rule |

## 3. Acceptance prompts (CEO language surface)

Phase E is complete when Dex handles these prompts reliably. Each maps to a sub-doc; each gets a Dex Guide entry.

**Completion & stage execution**
1. *"Complete project X from its current stage"*
2. *"Finish the current stage of project X"*
3. *"Finish everything safe in project X, stop before anything risky"*
4. *"Prepare to complete project X, but don't start until I approve the plan"*

**Feasibility & planning**
5. *"Can we finish the remaining tasks in project X with available credits?"*
6. *"Show me the cheapest path to finishing project X"*
7. *"Show me the fastest path to finishing project X"*
8. *"Compare fastest, safest, and cheapest ways to finish project X"*
9. *"Take project X as far as you can without breaching throttle level"*
10. *"Can we finish project X by Friday within safe budget?"*

**Scheduling**
11. *"Start project X at 12pm today"*
12. *"Plan project X over 6 hours starting 12pm today"*
13. *"Schedule project X Mon–Fri mornings this week"*
14. *"Queue safe overnight work for all active projects"*
15. *"Reschedule remaining tasks for when Claude credits reset"*
16. *"Block 2pm–4pm Friday — don't schedule anything then"*

**Engine / tier pinning**
17. *"Start project X using only cursor + composer-2"*
18. *"Run project X on cheap tiers where quality allows"*

**Review, research, proposals**
19. *"Review project X and propose improvements"*
20. *"Audit PS for problems needing my attention"*
21. *"Research competitors in the X space"*
22. *"Validate proposal Y with Claude Sonnet"*
23. *"Merge duplicate pending proposals"*
24. *"Approve all pending PS-audit proposals"*

**Health, governance, approvals**
25. *"What's stopping project X from finishing?"*
26. *"Are we actually ready to ship project X?"*
27. *"Tell me when any task hits the quality-floor veto"*
28. *"Keep project X moving; only interrupt me when judgment is needed"*
29. *"Prepare all approvals I'll need for finishing project X"*
30. *"Give me a CEO summary of what it takes to finish project X"*

**Recovery & follow-on**
31. *"Recover project X and get it moving again"* (diagnoses stalled/failed work, proposes recovery plan)
32. *"Once project X is done, propose the next improvement cycle"* (triggers the completion-hook review flow)

## 4. Dependency order

```
01-authority-model          ─►  authority_rules table, decision_json, quality-floor veto spec
02-manual-vs-orchestrated   ─►  two-flow split, stage-settings enforcement on project detail
03-tier-resolution          ─►  multi-signal resolver, min_viable_tier, credits+budget integration
04-completion-workflow      ─►  dry-run brief → approve → execute → standups → report
05-notifications-receipts   ─►  event-type fixes, body templates, task scope, UI surfacing
06-coding-standards         ─►  OS-definition injection + post-run validators
07-ui-parity                ─►  mobile, per-message stats, last-session, shared formatter
08-monitor-hygiene          ─►  scaffold loop fix, README rule fix, per-role autonomy
09-calendar-intelligence    ─►  plan_id model, slot math, composite planning tools
10-dex-proposals            ─►  Dex-driven proposals, validation from chat, source filter UI
11-credits-attribution      ─►  per-project cost rollups, retention, forecast-aware scheduling
12-migration-rollout        ─►  migration ordering, breaking-change inventory, feature flags
13-dex-guide-maintenance    ─►  OS-definition move, new prompts, "coming soon" badges
```

Build groups:
- **Group 1 (governance spine):** 01, 02, 03. Everything else depends on these. ~1 week.
- **Group 2 (workflow):** 04, 05, 08. Dry-run brief, notification fixes, monitor hygiene. ~1 week.
- **Group 3 (intelligence):** 09, 10, 11. Calendar planning, proposals, credits attribution. ~1.5 weeks.
- **Group 4 (hygiene):** 06, 07, 13. Standards injection, UI parity, Guide. Parallelisable across Groups 2–3.
- **Group 5 (release):** 12. Migration plan, feature flags, rollback notes. Last.

## 5. What Phase E does NOT cover

- **Multi-user / team mode** — single-user (CEO) assumption held.
- **Cross-project capacity scheduling** ("finish X this week without starving Y") — Phase F candidate.
- **External calendar integration (iCal/Google)** — remains deferred per spec 03 §10.
- **Learning-based tier floor adjustment** — passed as Phase 2 under §03 (record signal; don't auto-adjust yet).
- **Project-chat ↔ proposal two-way thread** beyond source linkage.
- **Reviewer sub-agent** (separate-from-builder reviewer). Spec'd at §08 but **deferred** to Phase F unless trivially fits into §08.

## 6. Sub-doc map

| Doc | Covers |
|---|---|
| `01-authority-model.md` | Roles, authority rules table, quality-floor veto (8 edges), decision record schema, CEO-override mechanism |
| `02-manual-vs-orchestrated.md` | Two-flow split, stage-settings as CEO intent, codepath with `mode` parameter |
| `03-tier-resolution.md` | Multi-signal resolver, role defaults, `min_viable_tier`, credits + budget integration, prior-failure auto-upgrade |
| `04-completion-workflow.md` | Dry-run brief format, approve/reject flow, stage-boundary standups, completion report, `plan_json` orchestration |
| `05-notifications-receipts.md` | Event-type remap, body templates, task-scope preferences, UI receipts (task card, decision record link) |
| `06-coding-standards.md` | Compact Engineering Constraints OS definition, prompt injection hook, post-run validators (LOC, monolith, no-any) |
| `07-ui-parity.md` | Mobile engine/model selector, per-message stats, last-session persistence, shared `dateTimeFormat`, timezone consolidation |
| `08-monitor-hygiene.md` | Scaffold-loop cooldown, README rule → launch-only, per-role autonomy knobs, gate-target-stage check |
| `09-calendar-intelligence.md` | `plan_id` model, slot math, 13 scheduling scenarios, composite Dex tools, cascade shift, run-only overrides |
| `10-dex-proposals.md` | Source/type expansion, `validate_proposal` tool, merge/split/attach, proposals UI filters, project-chat round-trip |
| `11-credits-attribution.md` | Per-project cost rollups, retention policy, forecast-aware tier + slot selection |
| `12-migration-rollout.md` | Migration ordering (073–077), breaking-change inventory, feature flags, rollback procedure |
| `13-dex-guide-maintenance.md` | OS-definition move, per-sub-doc Guide responsibility, "coming soon" badge |

## 7. Migration numbers

Phase E claims `073` through `077` (next free after Phase D's `070–072`):

| # | Table / change | Spec ref |
|---|---|---|
| 073 | `authority_rules` table + seed; `task_run_attempts.decision_json`, `task_run_attempts.engine_used`; `paused_quality_floor` task status | 01, 03 |
| 074 | `work_queue.plan_id`, `plan_sequence`, `depends_on_job_id`; `tasks.estimated_duration_min` | 09 |
| 075 | `proposals.type` enum extension (ps_improvement, project_issue, project_enhancement, research, refactor); `project_chat_messages.source_proposal_id` | 10 |
| 076 | `dex_settings` seeds: `scheduling_slot_min`, `scheduling_pack_mode`, `scheduling_working_hours`, `min_viable_tier_defaults`, `quality_floor_paused_retry_min` | 03, 09 |
| 077 | `os_definitions` seeds: `engineering_constraints` (coding-standards block), `dex_guide` (prompt examples) | 06, 13 |

_Last updated: 2026-04-17_
