# Task: Build seed and backfill tooling

## Stage
build

## Priority
critical

## Depends on
- Phase 1 complete (definition schema/repos)
- Phase 3 complete (evidence schema/repos)

## Goal
Implement the seed and backfill tooling needed to populate the OS from current repo/runtime data before any runtime cutover happens.

## Background
Reference: `../../11-phase-5-migration-and-cutover.md` sections 1 (Inventory seed) and 2 (Evidence backfill).

## Build

### Inventory/definition seed tool (`os-seed-inventory`)
Seeds `os_definitions` + `os_definition_versions` + `os_bindings` + `os_parser_contracts` from current state:

**Playbook definitions:**
- scan `docs/project-studio/playbooks/` filesystem
- one definition per module, key format: `{department}/{module}`
- one version row with content_body = file contents, version 1, published
- bindings from `orchestratorService.assemblePlaybook()` rules (common → always_included, task-type modules → task_type scope, testing → runtime_type scope)

**Prompt definitions:**
- enumerate 10 prompt systems from `server/prompts/*.js` and `server/services/dexReviewService.js`
- content_body stores template text, metadata_json stores parameter list

**Validation definitions:**
- 9 validation subsystems, content_body stores JSON of checks/severity/thresholds

**Parser contract definitions:**
- all 11 contracts from `../../07-parser-marker-contracts.md`
- populate marker_format, pattern, schema_json, failure_protocol_json, side_effects_json from current code

### Evidence backfill tool (`os-backfill-evidence`)
Backfills `os_attempts` + `os_artifacts` from existing tables:

- `task_run_attempts` → `os_attempts` (engine from session_key prefix: `oc:` → openclaw, `cli:claude-code:` → claude-cli, `cli:cursor:` → cursor) + `os_artifacts` (cost_record, session_transcript, final_message)
- `task_deliverables` → `os_artifacts` (file_manifest from files_json, validation_result from validation_json)
- `validation_reports` → `os_attempts` (source_type=validation_run) + `os_validation_results`
- `scan_runs` → `os_attempts` (source_type=scan) + `os_artifacts` (search_results, cost_record)
- `project_chat_sessions` → `os_attempts` (source_type=project_chat)

### Operational features
- dry-run mode that reports what would be seeded/backfilled without writing
- summary output: counts by type, errors, skipped items
- idempotency: check for existing rows before inserting, re-runs skip already-processed records

## Files/areas likely affected
- `server/scripts/osSeedInventory.*` (or `server/services/osSeedService.*`)
- `server/scripts/osBackfillEvidence.*`

## Acceptance criteria
- seed tool populates all definitions, versions, bindings, and contracts matching Phase 1 inventory spec
- backfill tool populates attempts and artifacts from existing tables
- both tools are idempotent (re-run produces no duplicates)
- dry-run mode works and produces accurate counts
- backfilled records link correctly (attempt → artifacts, attempt → validation results)
- summary reports are clear and actionable on error

## Validation required
- seed idempotency tests (run twice, check no duplicates)
- backfill idempotency tests
- seed completeness tests (all expected definitions/contracts present)
- backfill linking tests (artifacts linked to correct attempts)
- dry-run tests
- run `npm test` and report results
