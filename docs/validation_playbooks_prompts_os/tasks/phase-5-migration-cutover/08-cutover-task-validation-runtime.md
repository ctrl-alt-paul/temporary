# Task: Cut over task validation runtime

## Stage
test

## Priority
high

## Depends on
- Phase 5 Task 03 (playbook definitions cut over — validation definitions must be seeded and consumable)
- Phase 5 Tasks 05+06 (CLI and OpenClaw evidence cut over — canonical evidence must exist to validate against)
- Phase 5 Task 02 (toggle infrastructure)
- Phase 3 Task 04 (validation executor foundation)

## Cutover slice
Slice 7 from `../../08-cutover-ordering.md` — Task completion validation cutover.

## Toggle
`os_validation_definitions`

## Goal
Switch task validation to definition-driven validation behind a feature toggle while preserving current expected outcomes.

## Build
- modify `server/services/validationService.js` → `validateTaskCompletion()`:
  - when `os_validation_definitions` is ON: resolve the published validation definition via binding resolver, pass to `osValidationExecutor` to run checks against canonical evidence
  - when OFF: use current hardcoded check list (files_changed, tests_written, tests_pass, app_runs, architecture_doc, test_count_stable, acceptance_criteria)
- ensure seeded validation definition reproduces the same checks as current hardcoded logic
- emit `os_validation_results` alongside existing `validation_json` on deliverables

## Rollback
Set `os_validation_definitions` to OFF. Hardcoded check list resumes. OS validation results preserved.

## Acceptance criteria
- seeded validation definitions reproduce current task-validation behaviour (same checks, same pass/fail outcomes for equivalent inputs)
- toggle ON: validation runs through executor with definition-driven checks
- toggle OFF: validation runs through current hardcoded path
- no validation regressions in either toggle state

## Validation required
- parity tests: compare definition-driven vs hardcoded validation outcomes for representative task attempts
- toggle ON/OFF branching tests
- run `npm test` and report results
