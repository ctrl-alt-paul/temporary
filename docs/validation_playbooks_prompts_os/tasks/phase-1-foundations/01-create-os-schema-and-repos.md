# Task: Create OS schema and repo layer

## Stage
build

## Priority
critical

## Goal
Create the additive database schema and repository layer for definitions, versions, bindings, and parser contracts so Phase 1 importer and Phase 2 definition work have a stable foundation. Do not change current runtime behaviour.

## Background
The full data model is defined in `../../09-data-model-and-storage.md`. This task creates only the definition-side tables. The evidence-side tables (`os_attempts`, `os_artifacts`, `os_validation_results`) are created in Phase 3 Task 01.

## Build
- add migration(s) for these tables from `../../09-data-model-and-storage.md`:
  - `os_definitions` — managed definition records (playbook, prompt, validation, parser_contract)
  - `os_definition_versions` — immutable version records with content_body and metadata
  - `os_bindings` — where a published definition applies (department, stage, task_type, runtime_type, engine, project)
  - `os_parser_contracts` — normalised parser/marker contract metadata (marker_format, pattern, schema_json, failure_protocol_json, side_effects_json)
- create small repos for:
  - `osDefinitionRepo` — CRUD for definitions and versions
  - `osBindingRepo` — CRUD for bindings
  - `osContractRepo` — CRUD for parser contracts
- add only the methods needed by Phase 1 importer and Phase 1 API tasks; do not create speculative giant repos
- follow existing repo patterns (see `server/repos/taskRepo.js`, `server/repos/deliverableRepo.js` for style)

## Files/areas likely affected
- `server/db/migrations/038_os_definitions.sql` (next available migration number — verify before creating)
- `server/repos/osDefinitionRepo.*`
- `server/repos/osBindingRepo.*`
- `server/repos/osContractRepo.*`

## Acceptance criteria
- migrations apply successfully on a fresh DB and an existing dev DB
- repo methods support create/get/list operations required by importer (Task 02) and read-only API (Task 03)
- `os_definitions.key` is unique and serves as stable logical identifier
- `os_definition_versions` supports append-only history (no destructive overwrite)
- `os_bindings` nullable scope fields match the data model (not every binding uses all dimensions)
- `os_parser_contracts.contract_key` is unique per active contract
- no existing runtime path reads from these tables yet
- schema and repo files follow coding standards and stay small

## Out of scope
- no `os_attempts`, `os_artifacts`, or `os_validation_results` tables (Phase 3)
- no importer yet (Task 02)
- no runtime cutover
- no UI

## Validation required
- migration applies and rolls back cleanly
- repo CRUD tests cover definitions, versions, bindings, and contracts
- run `npm test` (or relevant test command) and report results
