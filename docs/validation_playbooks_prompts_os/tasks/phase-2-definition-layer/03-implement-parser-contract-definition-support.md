# Task: Implement parser contract definition support

## Stage
build

## Priority
high

## Depends on
- Phase 1 (schema, repos, contract seeding)
- Phase 2 Task 01 (definition/version lifecycle)

## Goal
Make parser and marker contracts first-class managed definitions with inspectable metadata, versioning, and side-effect references.

## Background
Phase 1 seeds all 11 contracts from `../../07-parser-marker-contracts.md` into `os_parser_contracts`. This task adds the service layer that makes contracts versionable and inspectable as managed definitions.

## Build
- implement `osContractService` that manages contract definitions through the version lifecycle (draft → published → archived)
- support contract metadata fields per `../../09-data-model-and-storage.md`:
  - `marker_format` — the delimiter/tag format (e.g. `<!--TASK_COMPLETE-->`)
  - `pattern` — regex for detection
  - `schema_json` — expected payload shape (for structured markers like TASK_PLAN, BUG_FIXES)
  - `failure_protocol_json` — what happens when parsing fails (nudge, retry, error, skip)
  - `side_effects_json` — downstream actions on successful parse
- ensure all 11 contracts from `../../07-parser-marker-contracts.md` can be represented:
  1. TASK_COMPLETE  2. TASK_PLAN  3. PROJECT_META  4. BUG_FIXES  5. QA Recommendation
  6. canvas:extract  7. ps:extract  8. AC parsing  9. File path extraction
  10. Manual work parsing  11. Structured response schema
- link contract records to their parent `os_definitions` rows via `definition_id`

## Files/areas likely affected
- `server/services/osContractService.*`
- `server/repos/osContractRepo.*` (extend with metadata query methods)

## Acceptance criteria
- all 11 current parser contracts can be represented with complete metadata
- contract definitions are versioned through the standard lifecycle
- side effects and failure protocol are stored explicitly and queryable
- contract lookup by `contract_key` returns the active published version
- schema_json for structured markers (TASK_PLAN, PROJECT_META, BUG_FIXES, canvas:extract, ps:extract, structured response) matches current expected shapes

## Validation required
- contract serialization tests (all 11 contracts round-trip correctly)
- completeness tests (no contract missing required metadata)
- version lifecycle tests (draft → publish → archive)
- run `npm test` and report results
