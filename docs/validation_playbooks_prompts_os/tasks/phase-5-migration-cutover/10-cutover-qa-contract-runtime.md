# Task: Cut over QA contract runtime

## Stage
test

## Priority
medium

## Depends on
- Phase 5 Task 04 (parser contract definitions cut over)
- Phase 5 Task 02 (toggle infrastructure)

## Cutover slice
Slice 9 from `../../08-cutover-ordering.md` — QA bug routing cutover.

## Toggle
`os_qa_definitions`

## Goal
Switch QA BUG_FIXES and recommendation contract handling to managed contract definitions behind a feature toggle.

## Build
- modify `server/services/qaBugRoutingService.js`:
  - when `os_qa_definitions` is ON: read BUG_FIXES marker format and routing logic from published contract definition
  - when OFF: use current hardcoded BUG_FIXES parsing (current behaviour)
- QA recommendation parsing similarly reads from contract definition when ON
- QA is a well-isolated subsystem — low blast radius

## Rollback
Set `os_qa_definitions` to OFF. Hardcoded QA contract handling resumes.

## Acceptance criteria
- BUG_FIXES parsing still routes bugs correctly when ON
- QA recommendation parsing still works when ON
- toggle OFF restores legacy QA contract handling
- no regressions in bug routing or recommendation detection

## Validation required
- BUG_FIXES parsing tests in both toggle states
- QA recommendation parsing tests in both toggle states
- bug routing end-to-end tests
- run `npm test` and report results
