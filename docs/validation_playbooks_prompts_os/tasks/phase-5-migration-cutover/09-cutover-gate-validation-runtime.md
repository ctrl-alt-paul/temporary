# Task: Cut over gate validation runtime

## Stage
test

## Priority
high

## Depends on
- Phase 5 Task 08 (task validation cut over — gate validation builds on task validation)
- Phase 5 Task 02 (toggle infrastructure)

## Cutover slice
Slice 8 from `../../08-cutover-ordering.md` — Gate validation cutover.

## Toggle
`os_gate_definitions`

## Goal
Switch gate validation to managed definitions behind a feature toggle while preserving current gating outcomes.

## Build
- modify `server/services/gateService.js` → `validateAdvancement()`:
  - when `os_gate_definitions` is ON: read gate requirements from published validation definition (per-stage rules: spec_to_design, design_to_build, build_to_test, test_to_launch, etc.)
  - when OFF: use current hardcoded `GATE_DEFINITIONS` (current behaviour)
- ensure seeded gate definitions match current hardcoded rules:
  - spec/design gates: ≥1 done task
  - build gate: ALL tasks done
  - test gate: ≥1 done task

## Rollback
Set `os_gate_definitions` to OFF. Hardcoded gate rules resume.

## Acceptance criteria
- gate decisions match expected current behaviour for all seeded gate definitions
- toggle ON: gate requirements from definition
- toggle OFF: gate requirements from hardcoded rules
- critical path (gate advancement) does not regress

## Validation required
- parity tests: compare definition-driven vs hardcoded gate outcomes for each gate type
- toggle ON/OFF branching tests
- edge case tests (no tasks, some tasks, all tasks done)
- run `npm test` and report results
