# START HERE — Phase E (resume after end-to-end Dex HQ test)

**For:** The agent starting a fresh session with Paul on 2026-04-18.
**Working directory:** `/home/paul/.openclaw/workspace/projects/mission-control`
**Branch:** `phase-e-dex-intelligence` (NOT yet merged to `main`)
**Commits ahead of main:** 36 at end of 2026-04-17 session.

---

## Opening prompt (copy/paste into the fresh session)

> We're continuing Phase E (Dex HQ Intelligence) on branch `phase-e-dex-intelligence`.
> Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`
>
> Read these in order before any code:
>
> 1. `docs/dex/phase-e/START-HERE-TOMORROW.md` — this file (what's shipped, what's open, last test result)
> 2. `docs/dex/phase-e/00-index.md` — spec index + dependency order
> 3. Whichever sub-doc matches the piece we're working on (§10, §11, §06, §07, §13, §12)
>
> Refresh on coding standards + operations:
> - `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md`
>
> Confirm you're on the right branch (`git branch --show-current` → `phase-e-dex-intelligence`). Confirm the service is running: `systemctl --user is-active mission-control-dev.service`. If red, restart with `systemctl --user restart mission-control-dev.service`.
>
> Ask Paul what happened with the overnight Dex HQ test on "Gloworm 2.0 - dexHQ" before deciding what to build. **Do not assume anything worked.**

---

## What Paul is testing overnight (2026-04-17 → 2026-04-18)

Project: **"Gloworm 2.0 - dexHQ"** — at spec stage, spec task unrun.

Setup:
- `dex_autonomy_mode` = (Paul to confirm — was considering `autonomous` vs `continuous`)
- Danger-zone allowlist: `approve_gate`, `approve_proposal`, `delete_task`, `reset_task` (missing: `cancel_plan`, `send_back_stage` — locked in UI, `reject_proposal` — not danger-zone by default)
- Persona seeded via migration 079 (Phase E planning workflow guidance — see below)
- Plan: Paul says "Complete project Gloworm 2.0 - dexHQ" in Dex HQ chat; Dex should `propose_plan` → post DraftPlan → Paul replies "approve" → Dex calls `decide_plan(approve_execute)` → materialisation → scheduler dispatches through stages.

**Known gaps that may block the test — ask Paul which fired:**

1. **Intent → tool routing.** Persona was seeded for the first time tonight. If Dex called old tools (e.g. `run_task` directly) instead of `propose_plan`, the persona didn't land in the CLI session context or needs tightening.
2. **Chat buttons.** Frontend doesn't render `[Approve and begin]` as buttons. Natural-language approval ("approve", "go ahead") is the fallback — persona teaches Dex to recognise these idioms.
3. **Cost fields show $0.** §11-A hooks the OC gateway path only; CLI-engine runs (Claude Code / Cursor / Codex) don't yet update `projects.total_cost_usd`. Expected.
4. **Stage approval_mode.** Any stage in `project_stage_settings.approval_mode='manual'` will stop Dex even in continuous mode (§08 fix — per-stage CEO intent overrides global autonomy).

---

## What's SHIPPED on the branch (do not redo)

### Groups 1 + 2 — governance spine + workflow (done before this session)

See earlier commits before `83521cd`. Authority model, tier resolver, decision records, quality-floor veto, §05 notification fixes, §08 monitor hygiene, migrations 073–076. Detailed state in `MEMORY.md` entry "Phase E progress".

### §04 completion workflow — COMPLETE (11 commits, sub-steps A–J)

- **`draftPlanBuilder`** — 7 plan kinds (completion/stage/scheduled/review/research/validation/feasibility), aggregates math, risks, scheduling support via `ctx.schedule`.
- **Migration 077** — `dex_messages.plan_id TEXT` + index.
- **`planService`** — `createPlan` / `getPlan` / `decidePlan` (approve_execute, approve_hold, propose_cheapest, propose_fastest, cancel).
- **Three API endpoints** — `POST /api/dex/plans`, `GET /api/dex/plans/:id`, `POST /api/dex/plans/:id/decide`.
- **`intentParser`** — rule matcher for 16 canonical intents + LLM fallback via `llmConversation.send` with strict JSON enum validation.
- **`planRenderer`** — markdown render for DraftPlan with inline option labels.
- **`planMaterialiser`** — creates `work_queue` rows (plan_id, plan_sequence, depends_on_job_id, scheduled_at, model_override, budget_cap_usd). Double-click guard (idempotent on plan_id). `approve_execute` → first row queued, rest scheduled; `approve_hold` → all scheduled.
- **`standupService`** — hooked into `gateService.approveAdvancement`. Templated stage standup to per-project Dex session. Risks derived from `task_run_attempts.decision_json`. Idempotent per (project_id, toStage).
- **`completionReportService`** — hooked into `approveAdvancement` for `launch→maintain`. Markdown artefact at `<project>/docs/reports/completion-<ts>.md` + chat message + PROJECT_COMPLETED audit → Telegram via dispatcher.
- **`planControlService`** — `pauseProject` / `resumeProject` (with drift detection → PLAN_DRIFT audit) / `cancelPlan` (post-materialisation) / `reschedulePlan` (cascade shift absolute or delta).
- **Feasibility mode** — `kind='feasibility'` has no approve options; read-only.
- **Audit metadata aligned** to `notifications/templates.js` so chat/Telegram bodies render real values (project_name, task_count, total_cost_usd, total_duration_min, first_start, job_count, start_at, report_url, days).
- **6 Dex tools** in `toolRegistry/plan.js`: `propose_plan`, `feasibility_check`, `decide_plan`, `pause_project`, `resume_project`, `cancel_plan` (latter is danger_zone=true + requires_approval_in=[autonomous, continuous]).

### §09 calendar intelligence — COMPLETE (5 commits, sub-steps §09-A to §09-E)

- **`scheduleMathService.computeBlocks`** — SLOT_MIN rounding (default 15m from `dex_settings.scheduling_slot_min`), pack modes (strict | pack-forward), window_hours / deadline / working_hours / skip_weekends / exclude ranges. Warnings on window/deadline overrun.
- **`draftPlanBuilder` extension** — accepts `ctx.schedule`; populates `scheduled_at` + `block_end` per task.
- **Dex tools (added to `toolRegistry/plan.js`):** `plan_project_schedule`, `reschedule_plan`, `create_time_block`.
- **`create_time_block`** — `workQueueService.VALID_TYPES += 'block'`; `getDueJobs` filters out `type='block'` so the scheduler never dispatches an exclusion zone.
- **`planCascadeService.handleJobCompletion`** — hooked into `workQueueService.markCompleted`. On overrun (positive delta) → PLAN_DELAYED + cascade shift. Pack-forward early finish → PLAN_PACKED + cascade. Non-fatal failure.

### §10 Dex-driven proposals — PARTIAL (4 sub-steps + persona seed)

- **Migration 078** — recreates `proposals` table with wider CHECK constraints (types: +ps_improvement/project_issue/project_enhancement/research/refactor; statuses: +split/closed_after_chat).
- **`proposalService`** — `VALID_TYPES` + `VALID_SOURCES` exported + enforced. `updateProposal` now accepts `status` (with enum enforcement). `mergeProposalsMany`, `splitProposal`, `attachEvidence` added.
- **7 new Dex tools** in `toolRegistry/proposal.js`: `validate_proposal`, `merge_proposals`, `split_proposal`, `attach_evidence`, `request_ceo_input`, `followup_research`, (existing `create_proposal` / `update_proposal` / `approve_proposal` / `reject_proposal` / `shelve_proposal`).
- **`proposalSimilarityService.detectAndCache`** — token-Jaccard on title+summary, top-3 cached to `proposals.similar_to_json`, score floor 0.2. Fires async from `createProposal`.
- **Round-trip welcome message** — `approveToProjectChat` now posts an assistant-role welcome to the target project chat with `source_proposal_id` set. Accepts `project_enhancement` / `project_issue` / `refactor` / `ps_improvement` types (in addition to feature / improvement). Requires `target_project_id`.
- **`projectChatService.addMessage`** — extended with optional `sourceProposalId` param (backward compatible).
- **Migration 079 — Dex persona seed** — `dex_settings.persona_prompt` seeded with Phase E workflow guidance (propose_plan → natural-language approval → decide_plan pattern; tool discovery via /api/dex/tools; live plan control verbs). Guarded by `WHERE value_json = 'null'` so CEO overrides aren't touched.

### §11 credits attribution — PARTIAL (1 sub-step)

- **`costAttributionService`** — `applyCostToProject`, `checkCostDrift` (actual ≥ 2× expected → COST_DRIFT audit + notification), `getProjectCost`, `getStageBreakdown`. Hooked into `attemptLifecycle.recordAttemptEnd`.
- **New notification rules** — `COST_DRIFT → cost.drift` (warn, app+chat). Also (from §09 / §04 work): `PLAN_DELAYED`, `PLAN_PACKED`, `PLAN_RESCHEDULED`, `PLAN_MATERIALISED` extended to chat channel.

---

## Test totals

**~356 Phase E tests** all green in isolation across 15 Phase-E-specific test files + 104 pre-existing Phase E tests. No regressions detected.

New test files this session:
```
tests/draft-plan-builder.test.ts          26 tests
tests/dex-plan-service.test.ts            16
tests/dex-plan-materialiser.test.ts        9
tests/dex-intent-parser.test.ts           29
tests/dex-plan-renderer.test.ts           11
tests/dex-standup-service.test.ts          9
tests/dex-completion-report.test.ts        7
tests/dex-plan-control.test.ts            17
tests/dex-feasibility.test.ts              4
tests/dex-plan-tools.test.ts              22
tests/dex-schedule-math.test.ts            9
tests/dex-plan-cascade.test.ts             7
tests/dex-proposal-extensions.test.ts     25
tests/dex-proposal-similarity.test.ts     12
tests/dex-proposal-roundtrip.test.ts       7
tests/dex-cost-attribution.test.ts         8
```

Run them one at a time to validate — parallel runs hit pre-existing environment flakes with concurrent DB init (not a regression).

---

## What's on HOLD (deferred — understand why before restarting any)

### §10 remainder — composite orchestration tooling

These all need composite tools that run multiple specialist sub-agents and post-process their findings into proposals + tasks. Each is a substantial slice of work; they were deferred rather than rushed at the end of a long session.

- **§5.1 `review_project` composite tool** — runs Stitch/Rift/Nova/Echo in parallel on a project, filters findings into create_task + create_proposal calls, posts a summary.
- **§5.2 `audit_ps` composite tool** — pattern-matches recent audit_log + validation_reports for PS harness issues, files proposals with `source='dex_ps_audit'` / `type='ps_improvement'`.
- **§5.3 Research-topic scan→proposals** — wraps existing scan + processes top-N results into `source='dex_research'` / `type='research'` proposals. Auto-validate top proposal if `dex_settings.auto_validate_top_research=true`.
- **§5.5 Autonomous cadence monitor** — reads `dex_settings.auto_review_cadence_days` / `auto_ps_audit_cadence_days`; fires review/audit on cadence. **Blocked on §5.1/§5.2 existing.**
- **§5.6 Completion-report "Want me to review?"** — hook in completionReportService to offer follow-up review. **Blocked on §5.1.**
- **§5.7 Budget-throttle-triggered proposal** — monitor tied into budgetGate to auto-file after 3× throttle events in a 7-day window.

### §11 remainder

- **§11-B `credits_daily` retention** — new table + nightly summariser job + `credits_snapshot_retention_days` honoured by a deletion sweep.
- **§11-B `creditsForecastService.projectAt(provider, at_time)`** — time-parameterised forecast for the §09 planner. Currently §09 runs blind on forecast.

### Group 4 — hygiene (not started)

- **§06 coding-standards OS definition + post-run validators** — LOC cap, monolith heuristic, TS no-any. `task_deliverables.validator_results_json` column added in migration 076 but no validator runs yet.
- **§07 UI parity** — mobile engine/model selector, per-message stats, last-session persistence, shared `dateTimeFormat.ts`, single `default_timezone`. **Frontend work.**
- **§13 Dex Guide maintenance** — move Dex Guide content to `os_definitions`. Migration 079 seeded `persona_prompt` as a stop-gap; §13 does this properly with editable OS rows.

### Group 5 — release

- **§12 release** — 15 smoke tests from §12 §5 (4 done, 11 remaining), MEMORY.md final update, squash-merge.

### Frontend gaps that will surface in Paul's overnight test

- **Inline action buttons on DraftPlan messages** in Dex HQ chat — not implemented. Natural-language approval is the fallback (taught in persona).
- **Proposals UI**: source filter chips, validation chip, similarity badge, Ask-Dex button — not implemented.
- **Calendar UI**: plan ribbon, progress chip, drag-to-cascade dialog — not implemented.
- **Settings UI for phase_e.\* flags** — no UI; SQL or `/api/dex/settings` only.
- **Danger Zone UI per-project overrides** — `send_back_stage` is locked global; `cancel_plan` should now show up after the restart (Paul to confirm).

---

## Key invariants (don't break these)

Carried forward from earlier Phase E work — still load-bearing:

- **Authority is data, not code.** Use `authorityService.resolve()`.
- **Decision record on every attempt.** `task_run_attempts.decision_json IS NOT NULL` on a started attempt.
- **Manual vs orchestrated never silently crosses.** `mode='manual'` skips specialist judgment; `mode='orchestrated'` always runs it.
- **Quality-floor veto has three options only** — approve higher / wait / force-run (≥10 char rationale).
- **Tier structure: primary + optional fallback per tier, never more.**
- **CEO authority is unrestricted** but every override writes `override.type` + rationale into the decision record.
- **Coding standards apply to Phase E code itself.** 700-line cap, no `any`, design tokens, services layer, path aliases, no silent catches.
- **Per-stage approval_mode='manual' beats global dex_autonomy_mode='continuous'** (§08 fix). The more-specific setting wins.

---

## Next-decision tree based on Paul's test result

**If the "Complete project" round-trip worked:**
→ Ship §11-B (credits forecast + retention) and §6 coding-standards validators (both clean, self-contained). After those, decide between frontend (§07 UI parity) and composite tooling (§5.1/§5.2 review/audit orchestrators).

**If Dex didn't call `propose_plan`:**
→ Persona didn't land. Either tighten it (more prescriptive), move to explicit tool-use system prompt injection in `buildContextPrefix`, or build a lightweight intent-side-car that intercepts CEO messages before the CLI engine.

**If DraftPlan posted but approval didn't flow:**
→ Buttons missing is the frontend gap. Either build the chat button renderer (small React work) or tighten persona's "CEO reply 'approve' → decide_plan" mapping.

**If materialisation worked but scheduler didn't dispatch:**
→ Inspect `work_queue` rows' `next_run_at` — likely the `scheduled_at` math didn't align with current time, or scheduler picked up something else via max_concurrent. Check `schedulerService.tick()` logs in `journalctl --user -u mission-control-dev.service`.

**If standups / completion report didn't fire:**
→ Gate approvals may have bypassed `approveAdvancement` (direct stage update elsewhere). Grep for `updateProjectStage` callers outside gateService.

---

## Where to look for surprises

- **Pre-existing migration validator test** (`phase1-sqlite.test.ts`) fails on "has N migration files" and the DDL heuristic due to four seed-only migrations (049, 064, 069, 072, 079). Not ours; not a regression.
- **`repos.test.ts > services migrated away from raw SQL`** — `briefService.js` still imports `getDb` directly. Pre-existing.
- **Parallel vitest run timeouts** — env issue with concurrent `initDb` on file-backed SQLite. Run test files one at a time.
- **`taskRunnerService.js`** — ~990 lines, over the 700 cap. Was ~991 pre-refactor; not our regression. A full split is its own task.

---

## Quick status commands

```bash
# Service state
systemctl --user status mission-control-dev.service --no-pager

# Recent service logs (errors, migrations)
journalctl --user -u mission-control-dev.service --since "10 minutes ago" --no-pager

# Verify tool registry picked up new tools
curl -s http://localhost:9091/api/dex/tools | jq '.by_group.planning | length'

# Verify persona is seeded
sqlite3 ~/.openclaw/workspace/projects/mission-control/server/data/project-studio.db \
  "SELECT LENGTH(value_json) FROM dex_settings WHERE key = 'persona_prompt';"

# See recent plan activity
sqlite3 ~/.openclaw/workspace/projects/mission-control/server/data/project-studio.db \
  "SELECT event_type, entity_id, created_at FROM audit_log
   WHERE event_type LIKE 'PLAN_%' OR event_type LIKE 'STAGE_%' OR event_type = 'PROJECT_COMPLETED'
   ORDER BY created_at DESC LIMIT 20;"
```

---

_Last updated: 2026-04-17 (end of session — 36 commits ahead of main, ~356 Phase E tests green in isolation, overnight test in progress)_
