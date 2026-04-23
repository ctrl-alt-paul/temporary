# Step 2 · Orphan task foundation — auto-materialise tasks the scheduler can't see

**Internal tag.** L10.

**What this file is.** Copy-paste session starter for **step 2 of 6** before the UI rebuild. Paste the block below into a new Claude Code session.

**Where this sits in the plan.** THE foundational step. Everything reactive in the UI rebuild (reactive task cards, change-request proposals, review-generated fixes, manually-added tasks) depends on this shipping first. Do NOT start the UI rebuild before this is done.

**Why this one matters.** Today, tasks created outside the plan lifecycle (gate-advance auto-creates like "Update README", manual CEO adds, review findings, approved proposals) land in the `tasks` table but never get a `work_queue` row — so the scheduler can't see them. They sit as queued tasks forever. Your live example: the Weather Widget smoke run on 2026-04-23T01-19 stuck at launch because "Update README" was auto-created but never scheduled. Without this step, the Phase 3 reactive-lane UI would create ghost tasks that never run.

**Ceremony.** Full plan-mode cycle — foundational behaviour change; touches heartbeat reconcile tick + new service; affects every project.

**Branch.** `system-audit` (local only).

---

## The prompt — copy-paste below this line

```
Starting L10 — full plan-mode cycle. Orphan task materialisation. Foundation for reactive work.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself — do NOT ask me to verify facts you can check. Reports in plain English, numbered questions, recommendations per question, concrete examples for abstract claims. Audit your own diff for hardcoded business values before every commit — if a threshold, cadence, retention window, or user-facing copy-number isn't in `dex_settings` with a UI surface, it's a defect.

THE SLICE TO PICK UP:

**L10** — Orphan task detector + auto-materialisation. Lift `hasUnplannedTasks` + `replanRemaining` out of `e2eSmokeService.js` into shared orchestrator helpers. Wire into `heartbeat/reconcile.js` alongside the existing `repairBrokenProjects` tick. Behaviour: on every reconcile tick (5 min), for every non-manual project, detect queued tasks without work_queue rows. Autonomy mode drives what happens:
- `manual` → notify CEO, wait for approval
- `supervised` → Dex proposes a replan, CEO approves
- `autonomous` / `continuous` → Dex auto-replans (Tier 2 announce + undo for reactive tasks; Tier 1 silent for pipeline tasks in an approved plan)

Also includes: one-shot cleanup of stuck project `a9b2a847-7ac4-4eea-8767-6515d75a1301` (smoke 2026-04-23T01-19). Current state (verified 2026-04-23 evening): 8 work_queue rows for earlier tasks are `completed`, but the auto-created "Update README" task (`fe2ea992-be15-4a54-bf87-24e20e20765c`) has NO work_queue row. That's the exact orphan case L10 detects. Running L10's reconcile once should materialise the README task + dispatch it, proving the fix end-to-end on real bad state.

Do not write any code, run any test, or make any commit until plan-mode is approved. Per-concern commits only. Never bundle multiple acceptance criteria into one commit.

---

## STEP 1 — READ BEFORE PLANNING

Required pre-reads:
1. `docs/audit/outstanding-work.md` — L10 is item 4; read Phase A section.
2. `docs/dex/phase-3-ceo-chief/05-lifecycle-and-lanes.md` — "Orphan materialisation (L10) is the glue" + reactive-lane rules.
3. `docs/dex/phase-3-ceo-chief/04-tiered-actions.md` — how autonomy shifts Tier 2/3 action firing.
4. `docs/audit/open-issues.md` — entries #018 (the stuck smoke project).
5. `docs/audit/backlog-refresh-2026-04-23.md` §1 — #018 context + the task-creation path inventory.

Code entry points (grep before citing):
- `server/services/dex/e2eSmokeService.js:478-495` — `hasUnplannedTasks` (the detector to lift).
- `server/services/dex/e2eSmokeService.js:407-470` — `replanRemaining` (the materialiser to lift).
- `server/services/dex/heartbeat/reconcile.js:~65` — `repairBrokenProjects` tick (the sibling pattern).
- `server/services/dex/heartbeat/reconcile.js:~127` — `reconcileSystemMonitors` (another reconcile hook).
- `server/services/dex/planMaterialiser.js` — called by `replanRemaining`; post-dedup (commit `7e85d23`) handles re-homing correctly.
- `server/services/gateService.js:105-160` — `afterStageAdvance` (the READMEauto-create).
- `server/services/taskService.js:39-75` — `createTask` (the central insert; all task-creation paths go through here).
- `server/services/qaBugRoutingService.js` — `materialiseQaFixes` (existing materialisation helper; pattern reference).

Stuck project state (verified 2026-04-23 evening — re-verify when session starts):
- `sqlite3 server/data/project-studio.db "SELECT id, title, stage, status FROM tasks WHERE project_id='a9b2a847-7ac4-4eea-8767-6515d75a1301';"` — shows 8 done tasks + 1 `queued` task ("Update README" · `fe2ea992-be15-4a54-bf87-24e20e20765c`).
- `sqlite3 server/data/project-studio.db "SELECT COUNT(*) FROM work_queue WHERE task_id='fe2ea992-be15-4a54-bf87-24e20e20765c';"` — expect 0 (no work_queue row → orphan).
- `sqlite3 server/data/project-studio.db "SELECT status, COUNT(*) FROM work_queue WHERE project_id='a9b2a847-7ac4-4eea-8767-6515d75a1301' GROUP BY status;"` — expect 8 completed, nothing else.

---

## STEP 2 — VERIFY ENVIRONMENT

- `git branch --show-current` returns `system-audit`.
- `git log --oneline -5` — tip commit should include L9 bundle commits if L9 shipped first; otherwise tip is `0ace2aa` (Phase 3 design).
- `systemctl --user is-active mission-control-dev.service` — active.

---

## STEP 3 — INVESTIGATION (before writing plan)

Key questions to resolve via repo + DB, not by asking CEO:

1. **Where exactly does `replanRemaining` belong?** Candidates: new `server/services/orchestrator/replan.js` (matches the M1/M2 orchestrator split pattern) or `server/services/dex/replanService.js` (mirrors `chainFailureService.js`). Recommend: `orchestrator/replan.js` — it's orchestration, not dex-specific.
2. **How does Tier 2 announce + undo compose with `replanRemaining`?** The doc says Tier 2 requires a revert tool. Recommend: revert = `cancel_work_queue_rows_for_plan(plan_id)` — bounded, reversible.
3. **Should the orphan detector fire on EVERY project on every tick, or only ones with recent audit activity?** Recommend: filter to projects with `status='active' AND dex_autonomy_mode != 'manual'` (matches `repairBrokenProjects`). Inert projects don't burn cycles.
4. **How does this interact with the existing smoke-harness `replanRemaining` call?** Recommend: smoke harness keeps calling the shared helper directly (not through the reconcile tick) to preserve deterministic timing for smoke runs.
5. **What about tasks from approved proposals (Phase 3 flow)?** Recommend: proposal approval calls the shared materialiser directly; it doesn't wait for the reconcile tick. The reconcile tick is the SAFETY NET that catches anything missed.

End-to-end flow trace (must include in plan):
- **Scenario A — live orphan.** Project `a9b2a847`'s "Update README" task (fe2ea992, stage=launch, status=queued) has no work_queue row. Next reconcile tick after L10 ships → detector finds orphan → materialiser plans → work_queue row with valid `scheduled_at` + `next_run_at` → scheduler picks up → task runs → project reaches maintain. Verify by triggering a reconcile tick manually + watching the task dispatch.
- **Scenario B — proposal approval path.** CEO approves a change-request proposal (Phase 3 flow; not yet implemented but structure it for). Proposal-approval handler calls materialiser directly → no wait for tick. Reconcile tick sees no orphans → no-op. Proves the direct-call path doesn't double-materialise.
- **Scenario C — manual autonomy mode.** Project with `dex_autonomy_mode='manual'` has an orphan. Reconcile detector finds it but autonomy=manual → notifies CEO (Tier 3), no auto-replan. Verify no action fires without CEO click.
- **Scenario D — autonomous with undo.** Autonomous project has an orphan created from a review finding. Reconcile materialises (Tier 2) + writes undo-queue row with 15-min window. Verify row exists + revert works if CEO undoes.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/L10-orphan-materialisation.md`.

Required sections per handoff-2026-04-21.md:
- Context + why now (cite Weather Widget stuck smoke)
- Slice outputs (numbered — module extraction + reconcile wiring + autonomy-gated dispatch + cleanup of a9b2a847)
- Code shape — per sub-module, with diff-level detail
- Pre-change verification (file:line per claim)
- End-to-end flow trace for each of 3 scenarios above + a failure-mode scenario
- Post-change verification (new tests + critical suites)
- Critical files modified
- Risk + blast radius — HIGH — every non-manual project gets a new reconcile tick behaviour
- Known limitations
- Commit + branch hygiene (min 3 commits: extract helpers; wire reconcile; cleanup stuck project)
- Post-commit self-check

Call `ExitPlanMode` for CEO approval. Ultraplan refinement likely needed given foundation status.

---

## STEP 5 — EXECUTE

Commit prefix `feat(slice-l10):` for substantive changes, `refactor(slice-l10):` for the helper extraction, `ops(slice-l10):` for the stuck-project cleanup.

Critical suites (one at a time; stop PS first):
- `e2e-smoke-service` — verifies lifting didn't regress smoke
- `e2e-smoke-replan-helper` — extend with new cases
- NEW `orchestrator-replan-service.test.ts` — cover the three autonomy paths
- NEW `heartbeat-reconcile-orphan-materialisation.test.ts` — cover the tick path
- `heartbeat-service` — existing reconcile behaviour unchanged
- `scheduler-plan-gate` — still dispatches correctly
- `dex-plan-materialiser` — still handles dedup / re-home
- `work-queue` — full suite

Service restart required; real smoke run on a fresh project deliberately skipping a replan is the final proof (deliberately let README orphan via `afterStageAdvance` → wait 5 min → verify work_queue row appears via reconcile).

---

## Acceptance criteria

- `server/services/orchestrator/replan.js` (or chosen location) exists with `detectOrphans`, `materialiseOrphans`, `resumeChain` etc.
- `heartbeat/reconcile.js` includes `reconcileOrphanTasks` tick.
- Scenario A verified: stuck project `a9b2a847`'s "Update README" task materialises into work_queue with valid `scheduled_at` + `next_run_at` via the reconcile tick; task dispatches + completes; project reaches maintain.
- Scenario B verified: proposal-approval path materialises without waiting.
- Scenario C verified: manual-mode project does NOT auto-replan.
- Tier 2 announce + undo fires with `undo_queue` row (if undo mechanism exists; if not, defer to B6 and use silent Tier 1 in autonomous mode with a best-effort audit log entry).
- Smoke run end-to-end clean; Weather-Widget-style orphan cannot recur.

---

## Non-negotiable rules

- Full workflow in `docs/audit/handoff-2026-04-21.md` "Per-slice workflow" — every claim file:line cited; pre-change verification mandatory; self-check after every commit.
- No `--force`, no `--no-verify`, no hooks skipped.
- Commits stay local on `system-audit` until CEO ships.
- No TODO/FIXME/XXX/HACK in code.
- After ship, update `docs/audit/outstanding-work.md` to mark L10 complete.
```

---

_Kickoff created 2026-04-23. Delete after L10 ships._
