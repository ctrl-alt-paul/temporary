# Slice 10 — Coding-standards validators (§06)

**Status:** pending
**Depends on:** nothing. Self-contained; non-user-facing. Last slice on the roadmap.
**Estimated size:** small (half day)

## 1. MUST READ FIRST

- `docs/dex/phase-e/06-coding-standards.md` — full scope. Read §2 (engineering constraints block) + §3 (validators list). This slice ships both.
- `docs/agent-references/coding-standards.md` — the actual coding standards the validators enforce.
- `docs/agent-references/ps-db-schema.md` — `task_deliverables.validator_results_json` column is already present (verified 2026-04-18).

## 2. Opening prompt

> Slice 10 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-10-coding-validators.md` in full + §06 spec.
> Research first: `server/services/validators/` directory — does it exist?
> If yes, what validators are registered? `ls server/services/validators/`
> and `grep -rn "validator\|validators" server/services/ | head -20`.

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area.

## 4. What's shipped (context)

- `task_deliverables.validator_results_json` column exists (added in an earlier migration — verify).
- OS definitions table present for storing the engineering-constraints block.
- Current playbook-based prompt assembly in `server/prompts/taskPromptBuilder.js`.

## 5. What this slice ships — acceptance criteria

- [ ] New OS definition row (`definition_type='governance'`, `key='engineering_constraints'`) containing the compact ~60-line constraints block from §06 §2.1. Migration seeds it; CEO can edit via `/settings/os-definitions`.
- [ ] `taskPromptBuilder.js` injects the constraints block into every engineering task prompt (both `buildEngineeringPrompt` and `buildStandardPrompt` — verify both exist). Block goes AFTER project context, BEFORE playbook. Read from OS definition at build time — not hardcoded.
- [ ] New validators directory `server/services/validators/` with one file per rule:
  - `fileSize.js` — 700-line cap, hard
  - `monolithCheck.js` — >500 JS lines + single file = fail, hard
  - `noAny.js` — `: any` / `as any` in TS, hard (with documented escape hatches)
  - `noRelativeDeepImports.js` — no `../../../` or deeper, hard
  - `noHardcodedColors.js` — hex colours outside theme/tokens, soft
  - `noSilentCatch.js` — empty catch block, hard
  - `boyScout.js` — diff churn ratio, soft
- [ ] Validator dispatcher runs all registered validators after build-stage task completion. Results written to `task_deliverables.validator_results_json` as an array `[{validator, severity, passed, findings[]}]`.
- [ ] If ANY hard validator fails, deliverable status is set to `validator_failed`. The existing deliverable-review flow treats that as "needs rework" and sends back to the agent with the failure list embedded in the retry prompt.
- [ ] Soft-validator failures are logged in the results_json but don't block approval — surface as warnings on the deliverable card.
- [ ] Tests added.
- [ ] Typecheck clean; service boots; CEO confirms: a deliberately-broken deliverable (e.g., a file with 701 lines) fails validation and blocks approval.

## 6. Files you'll touch

### Backend
- `server/db/migrations/0NN_engineering_constraints_os_definition.sql` (new) — seed the governance definition.
- `server/prompts/taskPromptBuilder.js` — inject constraints block.
- `server/services/validators/` (new dir, one file per validator + `index.js` that registers + runs them).
- `server/services/orchestratorService.js` — invoke validators on build-stage deliverable capture; write results; set status to `validator_failed` if hard fail.
- `server/services/orchestratorService.js` `reviewDeliverable` — respect `validator_failed` status (don't auto-approve).

### Tests
- `tests/validators-file-size.test.ts`, `tests/validators-monolith-check.test.ts`, etc. — one per validator.
- `tests/validator-dispatcher.test.ts` — aggregates results, flips deliverable status, populates results_json.
- Extend orchestrator test for the failure flow.

## 7. Tests to add

Run individually.

- One test file per validator (7 total).
- `tests/validator-dispatcher.test.ts`
- Extend `tests/phase5-orchestrator.test.ts` (ignore the stale migration-count assertion — flagged in SLICE-INDEX).

## 8. Known gotchas + research-first items

- **Research first:** confirm `task_deliverables.validator_results_json` is unused today (i.e., added in prep for this slice, not silently populated elsewhere). `grep -rn "validator_results_json" server/`.
- **Research first:** confirm both `buildEngineeringPrompt` and `buildStandardPrompt` exist in `taskPromptBuilder.js`. Inject in both; if there's a single entry point that fans out, inject once there.
- **Retry loop safety.** A `validator_failed` deliverable triggers a re-dispatch to the agent. Cap retries at 3 (spec §3.3). Use `task_run_attempts.attempt` to enforce — don't invent a new counter.
- **Path-alias breach.** `noRelativeDeepImports` needs to walk the project directory, not just the delivered files. The agent may have modified several files. Walk all tracked files under the project dir.
- **Regex false positives.** `noAny` will match `anyString` and `const any = 'foo'`. Use a strict matcher like `:\s*any\b` (word boundary) + a skip-list for comments + docstrings. Each validator file must have unit tests for its false-positive cases.
- **Soft validators must not gate approval.** Only hard validators flip status. Mixing this up creates angry CEOs.
- **Constraints block content lives in the OS definition, not the code.** If Paul edits the block via the settings UI, next task pickup immediately sees the new constraints. Don't cache past a single task prompt build.
- **Engineering-constraints editable surface.** CEO edits via `/settings/os-definitions`. Don't build a bespoke editor for this slice — reuse what already exists there.
