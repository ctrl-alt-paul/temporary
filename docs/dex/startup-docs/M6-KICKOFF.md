# M6-KICKOFF — workQueueService.js split (over cap)

**What this file is.** Session-start prompt for **M6**. Paste the block below into a new Claude Code session.

**Ceremony.** Short plan-mode cycle — refactor with file-split shape to confirm, plus a drive-by on stuck smoke project.

**Branch.** `system-audit` (local only).

**Why this one.** `workQueueService.js` is 737 lines. Hard cap is 700. Violated after Phase 3b's `markFailed` cascade added ~62 lines. Must split.

---

## The prompt — copy-paste below this line

```
Starting M6 — short plan-mode cycle. workQueueService.js over-cap refactor + drive-by.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself — do NOT ask me to verify facts you can check.

THE SLICE TO PICK UP:

**M6** — split `server/services/workQueueService.js` (737 lines) into a barrel + focused sub-modules under `server/services/workQueue/`. Mirror the L1 `scheduler/` + L2 `dex/heartbeat/` + L5a `stageSettings/` patterns: barrel re-exports public API; sub-modules group by concern. No functional regressions.

Drive-by: **use the new retry/skip tools (Phase 3b) on stuck smoke project `a9b2a847-7ac4-4eea-8767-6515d75a1301` while in this area** to unstick its 4 NULL-timing work_queue rows. Proves Phase 3b works on real bad state. If L10 shipped before M6, this may no longer be needed — confirm via `SELECT * FROM work_queue WHERE project_id='a9b2a847...' AND status='scheduled' AND scheduled_at IS NULL;`.

Do not write any code until plan-mode is approved. Per-concern commits only.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/audit/system-concerns/modularity-map.md` — M6 row (priority bumped 2026-04-23) + sibling-split patterns.
2. `docs/audit/outstanding-work.md` — M6 is item 5.

Code to read + map:
- `server/services/workQueueService.js` — full file. Identify section boundaries (CRUD / dispatch / markFailed cascade / sync / read helpers).
- `server/services/schedulerService.js` barrel (post-L1) — sibling refactor pattern.
- `server/services/dex/heartbeatService.js` barrel (post-L2) — another sibling.
- `server/services/stageSettings/index.js` — newest barrel pattern post-L5a.

---

## STEP 2 — VERIFY ENVIRONMENT

- `git branch --show-current` = `system-audit`.
- `wc -l server/services/workQueueService.js` confirms 737.
- `systemctl --user is-active mission-control-dev.service` = active.

---

## STEP 3 — INVESTIGATION

Questions to resolve:

1. **Proposed split shape.** Recommend:
   - `workQueueService.js` — barrel + init (~80)
   - `workQueue/insert.js` — createRow, upsert (~150)
   - `workQueue/dispatch.js` — getDueJobs, markDispatched (~160)
   - `workQueue/markFailed.js` — markFailed + cascade helper from Phase 3b (~180)
   - `workQueue/sync.js` — syncFailedRowsForTask + post-retry helpers (~140)
   - `workQueue/read.js` — all read-only helpers (~100)
   Verify line counts from actual source before committing to this shape.

2. **Public API preservation.** Grep callers across `server/` and `tests/`. Every imported symbol must stay exported via the barrel with identical signature.

3. **Stuck project `a9b2a847` drive-by method.**
   - If L10 shipped: project probably already unstuck; verify.
   - Else: use `chainFailureService.resumeDownstream` or manually set `scheduled_at` on the 4 rows. Recommend: let L10 handle; don't hand-fix state here.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/M6-workqueue-split.md`.

Sections: context · split shape · file-by-file shape · caller migration · tests to run · commit order (2-3 commits: split itself, barrel migration, any test updates) · self-check.

Call `ExitPlanMode`.

---

## STEP 5 — EXECUTE

Commit prefix `refactor(slice-m6):`.

Critical suites:
- `work-queue` (all)
- `scheduler-plan-gate`
- `dex-plan-materialiser`
- `work-queue-mark-failed-cascade`
- `chain-failure-service`
- `e2e-smoke-service`

`npx tsc --noEmit` clean. Grep for `import.*workQueueService` across repo; every site should still compile with unchanged public API.

---

## Acceptance criteria

- `workQueueService.js < 400 lines` (the barrel).
- No sub-module over 250 lines.
- Public API unchanged — zero caller edits.
- All critical suites green.
- Smoke boot clean.
- (If not already done via L10) stuck project `a9b2a847` has no NULL-timing scheduled rows.

---

## Non-negotiable rules

Same as L9/L10. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-23. Delete after M6 ships._
