# Step 3 · Work-queue service split — fix the over-cap file

**Internal tag.** M6.

**What this file is.** Copy-paste session starter for **step 3 of 6** before the UI rebuild. Paste the block below into a new Claude Code session.

**Where this sits in the plan.** Pure cleanup refactor. No behaviour change. Should happen after steps 1 + 2 because those may touch the same file and we want to refactor against a stable version.

**Why this one.** `server/services/workQueueService.js` is 737 lines. The hard cap in workspace rules is 700. It went over after Phase 3b's `markFailed` cascade added ~62 lines. Must split into focused sub-modules to stay under cap.

**Ceremony.** Short plan-mode cycle — refactor with file-split shape to confirm. No drive-by; step 2 handles any stuck-project cleanup.

**Branch.** `system-audit` (local only).

---

## The prompt — copy-paste below this line

```
Starting M6 — short plan-mode cycle. workQueueService.js over-cap refactor + drive-by.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself — do NOT ask me to verify facts you can check.

THE SLICE TO PICK UP:

**M6** — split `server/services/workQueueService.js` (737 lines) into a barrel + focused sub-modules under `server/services/workQueue/`. Mirror the L1 `scheduler/` + L2 `dex/heartbeat/` + L5a `stageSettings/` patterns: barrel re-exports public API; sub-modules group by concern. No functional regressions.

**No drive-by needed if L10 ships first** — L10 handles the project `a9b2a847` orphan-README case. If L10 has NOT shipped by the time M6 starts, the stuck-project cleanup should go through L10's plan, not M6.

Verify live state at session start:
`sqlite3 server/data/project-studio.db "SELECT COUNT(*) FROM tasks WHERE project_id='a9b2a847-7ac4-4eea-8767-6515d75a1301' AND status='queued';"` — expect 1 (README task) if L10 hasn't shipped, 0 after.

Do not write any code until plan-mode is approved. Per-concern commits only.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/audit/system-concerns/modularity-map.md` — M6 row (priority bumped 2026-04-23) + sibling-split patterns.
2. `docs/audit/outstanding-work.md` — M6 is item 5.

Code to read + map:
- `server/services/workQueueService.js` — full file. Identify section boundaries (CRUD / dispatch / markFailed cascade / sync / read helpers).
- `server/services/schedulerService.js` barrel (post-L1) — sibling refactor pattern.
- `server/services/dex/heartbeatService.js` barrel (post-L2) — another sibling.
- `server/services/stageSettingsService.js` — newest barrel pattern post-L5a (barrel file alongside the `stageSettings/` folder containing 12 sub-modules).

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

3. **Stuck project `a9b2a847`** — as of 2026-04-23 evening, 8 of 9 tasks done + 1 orphan README task without work_queue row. Keep this under L10's scope; do NOT hand-fix in M6.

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
- Stuck project `a9b2a847` state unchanged by M6 (handled under L10).

---

## Non-negotiable rules

Same as L9/L10. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-23. Delete after M6 ships._
