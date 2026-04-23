# Step 6 · Test-suite cleanup — fix 45 stale test failures

**Internal tag.** T01.

**What this file is.** Copy-paste session starter for **step 6 of 6** before the UI rebuild. Paste the block below into a new Claude Code session.

**Where this sits in the plan.** Independent track — can run in parallel with any other step. Tests-only; no production code changes.

**Why.** Today the test suite has 45 failures. They're all drift from previous refactors — tests that grep source text for patterns that moved, tests that hardcode counts that have grown, strings that changed. None of them indicate real production bugs. But they pollute every test run and would hide a genuine regression behind the noise. Cleaning them up lets us wire a CI gate that actually fails the build on new regressions.

**Ceremony.** Short plan-mode cycle — touches 22 files; deserves a plan but is low-risk (test-only changes).

**Branch.** `system-audit` (local only).

---

## The prompt — copy-paste below this line

```
Starting T01 test-health cleanup — short plan-mode cycle.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations. Audit your own diff before commit.

THE SLICE TO PICK UP:

**T01** — clear the 45 test failures across 22 files documented in `docs/audit/test-suite-health.md`. Four categories:
- SOURCE_INSPECTION (50% of failures) → rewrite as behavioural OR re-point grep to a stable barrel path
- COUNT (40%) → swap `toHaveLength(N)` for `toBeGreaterThanOrEqual(N)` with a comment explaining the floor
- TEXT_DRIFT (5%) → update the asserted strings to current reality
- SCHEMA_DRIFT (5%) → expand migration-038 evidence-table expected sets

No production code changes. Tests only. Zero behavioural drift.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/audit/test-suite-health.md` — full per-file categorisation (the spec).
2. `docs/audit/outstanding-work.md` — item 8.

## STEP 2 — VERIFY ENVIRONMENT

- Branch `system-audit`.
- `systemctl --user stop mission-control-dev.service` BEFORE any test run (per `feedback_test_run_isolation.md` memory).
- `npx vitest run tests/<file>.test.ts` for one file to baseline (pick an easy one like `settings-analytics`).

## STEP 3 — INVESTIGATION

Per-category approach:

**SOURCE_INSPECTION** — the biggest category.
- For each failing test, identify the current location of the grep target.
- Prefer: rewrite as behavioural ("call fn(x) → assert y"). Example: `task-reset.test.ts` greps `orchestratorService.js` for a pattern moved to `orchestrator/deliverables.js` after M2; either re-point or call the function + inspect output.
- If genuinely hard to rewrite behaviourally, re-point grep to barrel file with a `// if you move this, update tests/<file>.test.ts:<line>` comment.

**COUNT** — easy wins.
- Replace `toHaveLength(N)` → `toBeGreaterThanOrEqual(N)` with a floor comment.
- Migration-file count tests: replace with `files.length >= 90` (or read floor from env / const).

**TEXT_DRIFT** — 2 literals to update.
- `service-config.test.ts` — update Modal class rule assertion.
- `task-description-quality.test.ts` — update error-message literal.

**SCHEMA_DRIFT** — 2 migration-038 evidence-table tests.
- `os-repos.test.ts` + `repos.test.ts` — expand expected set OR switch to "contains these tables" vs "exact set".

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/T01-test-health.md`.

Sections:
- Per-file fix (22 entries, one line each: file, category, fix)
- Order — category-by-category or file-by-file; recommend category-by-category (commit per category = 4 commits max)
- Regression check: after all fixes, baseline number of failures should drop from 45 → 0 across those 22 files.
- Other test files may still fail due to unrelated flake — capture + file issues, don't fix.

Call `ExitPlanMode`.

## STEP 5 — EXECUTE

Commit prefix `refactor(slice-t01):` or `test(slice-t01):`.

Max 4 commits (one per category). Don't batch all 22 files into one commit.

Test run approach (PS stopped throughout):
- Run each failing file individually: `npx vitest run tests/<file>.test.ts`
- Confirm green post-fix
- At the end, sweep: run the full set of 22 files to confirm none regressed

---

## Acceptance criteria

- All 22 files listed in `test-suite-health.md` pass.
- No production code changed.
- `test-suite-health.md` entry `#T01` flipped to ✅ resolved with a footer note.
- No new test flakes introduced in OTHER files (spot-check 5 unrelated files).
- CI gate viable — run a targeted critical suite batch (gate-completion-hook, e2e-smoke-service, scheduler-plan-gate, notification-phase-e) end-to-end and confirm green.

---

## Non-negotiable rules

- PS must be stopped before any `vitest run` (per memory `feedback_test_run_isolation.md`).
- Per-suite runs, not batched (avoids VM hang).
- No production code edits — this is a tests-only slice.
- No `--force`, no `--no-verify`.
```

---

_Kickoff created 2026-04-23. Delete after T01 ships._
