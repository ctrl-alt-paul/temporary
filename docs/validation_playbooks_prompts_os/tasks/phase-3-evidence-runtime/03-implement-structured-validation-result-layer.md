# Task: Implement structured validation result layer

## Stage
build

## Priority
high

## Depends on
- Phase 3 Task 01 (attempts/artifacts layer must exist)

## Goal
Create the database schema, repo, and service for structured validation results that can classify drift, missing evidence, confidence, and recommended action per attempt.

## Background
This task creates the `os_validation_results` table from `../../09-data-model-and-storage.md` and the service layer for producing and querying structured validation output.

## Build
- add migration for `os_validation_results` with fields:
  - `id`, `attempt_id`, `validation_definition_id`
  - `status` — passed | failed | partial | not_evaluable
  - `classification` — execution_issue | playbook_gap | validation_gap | prompt_gap | infra_issue
  - `alignment_score`, `confidence_score`
  - `summary` (human-readable)
  - `deviations_json` — list of specific deviations found
  - `missing_evidence_json` — what evidence was expected but absent
  - `recommended_action_json` — structured next-step payload
  - `created_at`
- create `osValidationResultRepo` with CRUD + query by attempt, definition, classification
- create `osValidationResultService` for:
  - creating results linked to attempts
  - querying aggregate outcomes per definition (pass/fail/partial rates)
  - querying drift classification breakdown
- support multiple validation results per attempt (different definitions may review the same attempt)

## Files/areas likely affected
- `server/db/migrations/040_os_validation_results.sql` (verify next available number)
- `server/repos/osValidationResultRepo.*`
- `server/services/osValidationResultService.*`

## Acceptance criteria
- migration applies on fresh and existing dev DB
- validation results link cleanly to attempts via attempt_id
- validation results link to definitions via validation_definition_id
- drift classification is queryable (filter by classification type)
- recommended action payloads are stored as structured JSON
- multiple results per attempt are supported
- aggregate queries work (pass rate, failure rate, classification breakdown)

## Out of scope
- no validation executor logic yet (Task 04)
- no runtime cutover

## Validation required
- migration apply/rollback tests
- repo CRUD + query tests
- serialization round-trip tests (deviations, missing_evidence, recommended_action)
- aggregate query tests
- run `npm test` and report results
