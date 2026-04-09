# Task: Cut over scheduler evidence runtime

## Stage
test

## Priority
medium

## Depends on
- Phase 5 Task 02 (toggle infrastructure exists)
- Phase 3 Task 01 (attempts/artifacts layer)
- Phase 3 Task 02 (scheduler normaliser)

## Cutover slice
Slice 12 from `../../08-cutover-ordering.md` — Evidence normalisation (work queue / scheduled jobs).

## Toggle
`os_evidence_scheduler`

## Goal
Enable canonical evidence writing for scheduled job runs behind a feature toggle.

## Build
- modify `server/services/jobRunLogService.js` or work queue completion path:
  - when `os_evidence_scheduler` is ON: write `os_attempts` (source_type=scheduled_job) + `os_artifacts` (cost_record, stdout_log) alongside existing `job_run_log` rows
  - when OFF: skip canonical writes (current behaviour)
- existing `work_queue` and `job_run_log` storage unchanged

## Rollback
Set `os_evidence_scheduler` to OFF. Canonical writes stop. Existing evidence untouched.

## Acceptance criteria
- scheduled job runs create canonical evidence correctly when ON
- toggle OFF restores prior behaviour
- background jobs: no user-facing latency impact from additional writes

## Validation required
- scheduler evidence write tests (toggle ON/OFF)
- legacy storage preservation tests
- run `npm test` and report results
