# Task: Cut over parser contract runtime

## Stage
test

## Priority
high

## Depends on
- Phase 5 Task 01 (seed tool has run — contract definitions exist)
- Phase 5 Task 02 (toggle infrastructure exists)
- Phase 2 Task 03 (contract definition support)

## Cutover slice
Slice 3 from `../../08-cutover-ordering.md` — Parser contract definitions.

## Toggle
`os_contract_definitions`

## Goal
Switch parser/marker contract lookups to managed contract definitions behind a feature toggle while preserving current parser behaviour.

## Build
- modify parser services to read contract metadata from `os_parser_contracts` when toggle is ON:
  - `server/services/taskRunnerService.js` — TASK_COMPLETE marker format from definition instead of hardcoded `TASK_COMPLETE_MARKER` constant
  - `server/services/planService.js` — TASK_PLAN / PROJECT_META schema from definition
  - `server/services/qaBugRoutingService.js` — BUG_FIXES marker from definition
  - `server/services/canvasExtractor.js` — canvas:extract format from definition
  - `server/services/projectChatExtractor.js` — ps:extract format from definition
- when OFF: existing hardcoded constants/regexes used (current behaviour, unchanged)
- note: actual parsing logic stays in existing services — only the metadata source changes

## Rollback
Set `os_contract_definitions` to OFF. Hardcoded constants resume. OS data preserved.

## Acceptance criteria
- all 11 current markers still parse correctly with toggle ON
- toggle OFF restores hardcoded contract behaviour
- no parsing regressions in either toggle state

## Validation required
- per-contract parsing tests in both toggle states (at least TASK_COMPLETE, TASK_PLAN, BUG_FIXES, canvas:extract, ps:extract)
- toggle ON/OFF branching tests
- run `npm test` and report results
