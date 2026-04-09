# Task: Cut over playbook definition runtime

## Stage
test

## Priority
high

## Depends on
- Phase 5 Task 01 (seed tool has run — published definitions exist)
- Phase 5 Task 02 (toggle infrastructure exists)
- Phase 2 (definition lifecycle and binding resolver work)

## Cutover slice
Slice 2 from `../../08-cutover-ordering.md` — Playbook definitions (draft mode).

## Toggle
`os_playbook_definitions`

## Goal
Switch playbook assembly to published definition records behind a feature toggle while preserving current behaviour and rollback safety.

## Build
- modify `server/services/orchestratorService.js` → `assemblePlaybook()`:
  - when `os_playbook_definitions` is ON: read published definitions from DB via `osBindingResolver`, assemble from `os_definition_versions.content_body`
  - when OFF: read markdown files from filesystem (current behaviour, unchanged)
- ensure assembled output is identical for seeded definitions (content parity check)

## Rollback
Set `os_playbook_definitions` to OFF. Filesystem-based assembly resumes immediately. OS table data is preserved but not consumed.

## Acceptance criteria
- assembled playbook output matches current filesystem-based behaviour for all seeded definitions
- toggle ON: definitions served from DB
- toggle OFF: definitions served from filesystem (current behaviour restored)
- no runtime regressions when toggle is OFF
- smoke checks pass in both toggle states

## Validation required
- content parity tests: compare DB-assembled vs filesystem-assembled output for each department/task_type combination
- toggle ON/OFF branching tests
- run `npm test` and report results
