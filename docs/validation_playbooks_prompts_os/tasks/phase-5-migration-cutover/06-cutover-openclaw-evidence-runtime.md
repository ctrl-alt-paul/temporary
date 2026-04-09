# Task: Cut over OpenClaw evidence runtime

## Stage
test

## Priority
high

## Depends on
- Phase 5 Task 02 (toggle infrastructure exists)
- Phase 3 Task 01 (attempts/artifacts layer exists)
- Phase 3 Task 02 (OpenClaw normaliser exists)

## Cutover slice
Slice 5 from `../../08-cutover-ordering.md` — Evidence normalisation (OpenClaw engine).

## Toggle
`os_evidence_openclaw`

## Goal
Enable canonical evidence writing for OpenClaw task flows behind a feature toggle.

## Build
- modify `server/services/taskRunnerService.js` post-run path:
  - when `os_evidence_openclaw` is ON: call OpenClaw normaliser to write `os_attempts` + `os_artifacts` alongside existing storage
  - when OFF: skip canonical writes (current behaviour)
- extract from gateway session: cost_record, session_transcript, final_message
- extract from deliverables: file_manifest (files_json), validation_result (validation_json)
- existing `task_run_attempts` and `task_deliverables` storage unchanged

## Rollback
Set `os_evidence_openclaw` to OFF. Canonical writes stop. Existing evidence untouched.

## Acceptance criteria
- OpenClaw task runs produce canonical evidence correctly when ON
- cost, transcript, deliverable artifacts are all captured
- toggle OFF restores prior behaviour
- legacy storage remains intact

## Validation required
- OpenClaw evidence write tests (toggle ON/OFF)
- artifact completeness tests (cost, transcript, file_manifest, final_message)
- legacy storage preservation tests
- run `npm test` and report results
