# Task: Cut over Cursor evidence runtime

## Stage
test

## Priority
medium

## Depends on
- Phase 5 Task 02 (toggle infrastructure exists)
- Phase 3 Task 01 (attempts/artifacts layer)
- Phase 3 Task 02 (Cursor normaliser with documented gaps)

## Cutover slice
Slice 13 from `../../08-cutover-ordering.md` — Cursor evidence normalisation.

## Toggle
`os_evidence_cursor`

## Goal
Enable best-effort canonical evidence writing for Cursor behind a feature toggle, with explicit documentation of known gaps.

## Build
- modify Cursor engine post-run path (in `server/engines/cursorEngine.js` or `server/services/cliTaskRunner.js` Cursor branch):
  - when `os_evidence_cursor` is ON: write `os_attempts` + `os_artifacts` (final_message, cost_record) with best-effort evidence capture
  - when OFF: skip canonical writes (current behaviour)
- document known gaps inline in code and tests:
  - Cursor has weaker transcript parity than OpenClaw/CLI
  - session_transcript artifact may not be available
  - validation evidence is limited to final output

## Rollback
Set `os_evidence_cursor` to OFF. Canonical writes stop.

## Acceptance criteria
- Cursor evidence writes successfully where data is available
- known gaps are explicitly documented in code comments and test names
- toggle OFF restores prior behaviour
- no failures when expected evidence is absent (graceful handling)

## Validation required
- Cursor evidence write tests (toggle ON/OFF)
- gap documentation tests (verify graceful handling when transcript unavailable)
- run `npm test` and report results
