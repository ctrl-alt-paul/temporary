# Task: Cut over discovery evidence runtime

## Stage
test

## Priority
medium

## Depends on
- Phase 5 Task 02 (toggle infrastructure exists)
- Phase 3 Task 01 (attempts/artifacts layer exists)
- Phase 3 Task 02 (discovery normaliser exists)

## Cutover slice
Slice 6 from `../../08-cutover-ordering.md` — Evidence normalisation (discovery/scan).

## Toggle
`os_evidence_discovery`

## Goal
Enable canonical evidence writing for scans, proposals, and validation report flows behind a feature toggle.

## Build
- modify `server/services/scanExecutionService.js` completion path:
  - when ON: write `os_attempts` (source_type=scan) + `os_artifacts` (search_results, cost_record)
- modify `server/services/marketValidationService.js` completion path:
  - when ON: write `os_attempts` (source_type=validation_run) + `os_artifacts` (validation_result from report_json) + `os_validation_results`
- existing `scan_runs`, `proposals`, `validation_reports` storage unchanged

## Rollback
Set `os_evidence_discovery` to OFF. Canonical writes stop. Existing evidence untouched.

## Acceptance criteria
- scan runs produce canonical evidence when ON
- market validation reports produce canonical evidence + validation results when ON
- toggle OFF restores prior behaviour
- discovery is less latency-sensitive, so write overhead is acceptable

## Validation required
- scan evidence write tests (toggle ON/OFF)
- market validation evidence write tests
- legacy storage preservation tests
- run `npm test` and report results
