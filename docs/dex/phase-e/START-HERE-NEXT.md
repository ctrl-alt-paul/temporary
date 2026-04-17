# START HERE — Phase E (resume after Group 1 + partial Group 2)

**For:** The agent starting a fresh session to continue Phase E.
**Working directory:** `/home/paul/.openclaw/workspace/projects/mission-control`
**Branch:** `phase-e-dex-intelligence` (NOT yet merged to `main`)
**Last commit on the branch:** see `git log -1` — there should be ~12 commits since `main`.

---

## Opening prompt (copy/paste into the fresh session)

> We're continuing Phase E (Dex HQ Intelligence) on branch `phase-e-dex-intelligence`.
> Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`
>
> Before writing any code, read these in order:
>
> 1. `docs/dex/phase-e/START-HERE-NEXT.md` — this file (what's done, what's next)
> 2. `docs/dex/phase-e/00-index.md` — the 32 acceptance prompts + dependency graph
> 3. `docs/dex/phase-e/04-completion-workflow.md` — the big remaining §04 deliverable
> 4. `docs/dex/phase-e/12-migration-rollout.md` — feature flags + smoke-test list
>
> Also refresh on the coding standards:
> - `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md`
>
> Confirm you're on the right branch (`git branch --show-current` → `phase-e-dex-intelligence`). If not, switch before making changes.
>
> Start with **§04 completion workflow** — that is the remaining Group 2 deliverable. See section "What to build next" below for the scope breakdown.
>
> Work incrementally: commit at each logical sub-step, run the existing Phase E tests (`tests/authority-service.test.ts` et al.) in isolation after each commit to confirm no regression, and ask before structural choices that aren't pinned in the specs.

---

## What's done (on the branch)

### Group 1 — governance spine ✅

**Migration 073** — authority_rules table + seed, `task_run_attempts.decision_json` + `engine_used`, `projects.min_tier_override`, `project_stage_settings.min_tier_override`.

**Services:**
- `server/services/dex/authorityService.js` — `resolve({action, projectId, role})` cascade (project+role > project > role > global; fail-closed escalate). Plus CRUD for the Settings UI.
- `server/services/attemptLifecycle.js` — shared `recordAttemptStart`/`recordAttemptEnd` + `writeDecisionRecord` seam. Both `taskRunnerService.js` and `cliTaskRunner.js` use it.
- `server/services/dex/decisionRecordWriter.js` — §01 §4.2 `buildManualRecord` / `buildOrchestratedRecord`.
- `server/services/dex/tierResolverPhaseE.js` — §03 multi-signal resolver returning `DecisionDraft`. Old `tierResolver.js` keeps `resolveTier` for subAgentInvocation and re-exports `resolve` from phase-E to satisfy §03 §12.
- `server/services/dex/phaseEFlags.js` — `isEnabled(flag)` + defaults per §12 §3.
- `server/services/dex/runDecision.js` — glue; `stashForRun` returns `{record, veto}` so `runTask` can short-circuit.
- `server/services/dex/qualityFloorVeto.js` — checkVeto (signals 2 + 3; signal 1 complexity_breach stubbed).
- `server/services/dex/vetoResolver.js` — CEO resolve API logic (approve_higher_tier / wait_credits / force_run with ≥10 char rationale).

**Wiring:**
- `runTask(taskId, {mode, caller, pinned_override})` — default manual/ceo (backcompat). Orchestrated path writes full DecisionRecord; manual writes minimal `ceo_manual` record with `signals=['stage_setting']`. Veto short-circuits via `pauseTaskForVeto`.
- Pipeline + scheduler + dex toolbelt (`run_task`, `start_pipeline`, `retry_task_with_prompt`) all pass the right mode per §02 §4.6.
- `POST /api/tasks/:id/resolve-veto` added for the three-option CEO choice.

**Status transitions:** `paused_quality_floor` and `paused_credits` added to VALID_STATUSES + VALID_TRANSITIONS. Documented in `ps-operations.md` and `ps-db-schema.md`.

### Group 2 (partial) ✅

**Migrations 074 / 075 / 076** — applied. Columns added: `work_queue.plan_id + plan_sequence + depends_on_job_id`, `tasks.complexity_bucket + estimated_duration_min`, `notification_preferences.task_id`, `proposals.similar_to_json`, `project_chat_messages.source_proposal_id`, `projects.autonomy_json + coding_standards_mode + total_cost_usd + cost_updated_at + brief_signals_json`, `task_deliverables.reviewer_model + reviewer_report + validator_results_json`. `dex_settings.daily_digest_timezone` removed (audit trail written). 14 new `dex_settings` keys seeded.

**§08 monitor hygiene ✅** — scaffold-loop exp backoff + stage exclusion, README rule moved to test→launch only (idempotent), gate validation checks target-stage queued tasks + current-stage deliverable approval, `autonomyService.resolveAutonomy` (flag-gated per `phase_e.autonomy_json.enabled`), heartbeat respects stage `approval_mode='manual'` even in autonomous mode.

**§05 notification fixes ✅** — `TASK_STATUS_CHANGED` splitter by target status, body templates via `notifications/templates.js`, task-scoped bundling, preference cascade extended (compound_task > task > compound > project > event_type > global), `set_task_notification_rule` + `clear_task_notification_rules` Dex tools, all §05 §6 event types registered (`plan.*`, `stage.standup`, `project.completed`, `task.vetoed_soft`, `proposal.validation_*`, `authority.escalation_queued`).

### Tests

~104 Phase E tests, all green in isolation. Parallel runs hit setup timeouts (pre-existing env flake, not our regression). Files:

- `tests/authority-service.test.ts` (13)
- `tests/decision-record-writer.test.ts` (12)
- `tests/tier-resolver-phase-e.test.ts` (13)
- `tests/phase-e-flags.test.ts` (11)
- `tests/run-decision-wiring.test.ts` (5)
- `tests/quality-floor-veto.test.ts` (10)
- `tests/veto-resolver.test.ts` (8)
- `tests/group-1-smoke.test.ts` (5 — §12 §5 #1 and #5)
- `tests/monitor-hygiene.test.ts` (13)
- `tests/notification-phase-e.test.ts` (14)

Run them one file at a time when validating, not all at once:
```bash
npx vitest run tests/authority-service.test.ts
npx vitest run tests/monitor-hygiene.test.ts
# etc
```

---

## What to build next

### §04 completion workflow — the big remaining Group 2 piece

Scope (spec at `docs/dex/phase-e/04-completion-workflow.md`):

1. **Intent parsing** (§2). Rule-based matcher first, LLM fallback for variations. Produces `{intent, params}` JSON on `dex_messages.meta_json`. 16 intents listed in §2.1.
2. **DraftPlan builder** (§3) — per-task DecisionDraft (reuse `tierResolverPhaseE.resolve`), aggregates (total cost, duration, budget pct after, credits required per provider, tier distribution), risks, options. Stored on `dex_messages.plan_json`.
3. **Chat rendering** (§3.2) — markdown template with inline action buttons. Posts as a Dex-authored message.
4. **API endpoints** (§10):
   - `POST /api/dex/plans` — create DraftPlan
   - `POST /api/dex/plans/:id/decide` — CEO action (`approve_execute` / `approve_hold` / `propose_cheapest` / `propose_fastest` / `cancel`)
   - `GET /api/dex/plans/:id` — read
5. **Materialisation** (§5) — on approve, create `work_queue` rows with `plan_id` + `plan_sequence` + per-task `scheduled_at`. First row `status='queued'` for immediate; others `scheduled`.
6. **Stage-boundary standups** (§6) — after every gate approval, post a templated chat message (no LLM synthesis — fixed template filled from audit + decision records). Severity `info`, channels `app+chat`.
7. **Completion report** (§7) — fires at gate `launch→maintain`. Chat message + disk artefact at `docs/reports/completion-<timestamp>.md` in the project dir + Telegram one-liner. Pull from decision records for the per-task roll-up.
8. **Pause / resume / cancel** (§8) — flip `queued` → `paused`, re-resolve tier on resume, fresh brief if budget/credits drifted.
9. **Feasibility mode** (§9) — same DraftPlan flow but no approve buttons; `plan_json.kind = 'feasibility'`.

**Feature flag to gate the whole thing:** `phase_e.planner.enabled` (already in the flags enum; default true).

**Tests to write:** intent parse, DraftPlan shape, plan_json round-trip, approve/cancel state transitions, materialisation (plan_id on work_queue rows), standup templating, completion-report content + disk write, pause/resume drift re-plan, feasibility no-side-effects.

### After §04 — Group 3 (intelligence)

- **§09 calendar intelligence** — `plan_project_schedule` tool, slot math (`scheduling_slot_min=15`, `scheduling_pack_mode`), cascade shift, run-only overrides. Builds on `work_queue.plan_id` + `plan_sequence` already added in migration 074.
- **§10 Dex-driven proposals** — `create_proposal` + validation-from-chat (`validate_proposal` tool with provider/model choice), source/type expansion, `similar_to_json` for merge/split/attach. `proposals.similar_to_json` column added in 075.
- **§11 credits attribution** — per-project cost rollups, retention policy, forecast-aware tier + slot selection. `projects.total_cost_usd + cost_updated_at` added in 076.

### After Group 3 — Group 4 (hygiene)

- **§06 coding-standards OS definition** + post-run validators (LOC cap, monolith heuristic, no-any). `task_deliverables.validator_results_json` added in 076.
- **§07 UI parity** — mobile engine/model selector, per-message stats, last-session persistence, shared `dateTimeFormat.ts`, single `default_timezone`. The time-formatter consolidation is foundational because §05 already declared bodies / toasts should honour it.
- **§13 Dex Guide maintenance** — move guide content to OS definitions.

### Group 5 — release

- **§12 release** — full feature-flag rollout checklist, 15 smoke tests from §12 §5 all passing against a real fixture project, MEMORY.md updated with shipped state, squash-merge the branch back to `main`.

---

## Key invariants (don't break these)

Carried forward from the original START-HERE; still load-bearing:

- **Authority is data**, not code. Use `authorityService.resolve()` — no hardcoded if-branches.
- **Decision record on every attempt**, whether manual or orchestrated. Check via `task_run_attempts.decision_json IS NOT NULL` on a started attempt.
- **Manual vs orchestrated never silently crosses.** `mode='manual'` skips specialist judgment; `mode='orchestrated'` always runs it.
- **Quality-floor veto resolution has three options only** — approve higher / wait / force-run (with ≥10 char rationale). Don't add a fourth without updating §01.
- **Tier structure: primary + optional fallback per tier, never more.**
- **CEO authority is unrestricted** but every override writes an `override.type` + rationale into the decision record.
- **Coding standards apply to Phase E code itself.** 700-line cap, no `any`, design tokens, services layer, path aliases, no silent catches.

---

## Smoke tests from §12 §5 — status

Of 15 total smoke scenarios, these are covered so far:

- #1 Manual run — `tests/group-1-smoke.test.ts` ✅
- #5 Quality-floor veto — `tests/group-1-smoke.test.ts` + `tests/veto-resolver.test.ts` ✅
- #7 README rule — `tests/monitor-hygiene.test.ts` (assertions via gateService behaviour) ✅
- #8 Gate target-stage — `tests/monitor-hygiene.test.ts` ✅
- #9 Scaffold loop — implementation done; fixture test deferred to Group 5 (needs a real grow-stage project in Paul's workspace)
- #10 Notification labels — `tests/notification-phase-e.test.ts` ✅
- #13 Monitor hygiene (autonomous + stage manual) — implementation done; round-trip test deferred to Group 5 fixture

Remaining smoke scenarios (#2 complete project / #3 start at time / #4 pin engine / #6 credits pause / #11 Dex project review / #12 validate proposal / #14 mobile chat / #15 timezone) unlock as later groups land.

---

## Where to look for surprises

- **`phase1-sqlite.test.ts` > all migrations are valid SQL** — four pre-existing seed-only migrations (049, 064, 069, 072) fail the DDL heuristic. Not ours. Our 073/074/075/076 all have balanced parens and at least one DDL statement.
- **`repos.test.ts` > services migrated away from raw SQL** — `briefService.js` imports `getDb` directly. Pre-existing.
- **Parallel test run timeouts** — env issue with concurrent `initDb` on file-backed SQLite. Run tests one file at a time when validating.
- **Task-runner file size** — `server/services/taskRunnerService.js` is ~990 lines (was 991 pre-refactor). Over the 700 cap but smaller than we found it; a fuller split is its own task.

---

_Last updated: 2026-04-17_
_Author: Phase E Group 1 + partial Group 2 session_
