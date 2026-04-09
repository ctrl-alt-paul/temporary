# Phase 5 — Migration and Cutover

## Objective

Migrate runtime usage toward the new OS subsystem by subsystem with rollback safety.

## Scope

### Build
- migration tooling for seeding current playbooks/prompts/validation into managed definitions
- cutover toggles and environment/config support
- backfill jobs for attempts/artifacts/validation results
- rollback procedures per subsystem
- operational checks before and after each slice

## Main reference

Use `08-cutover-ordering.md` as the source of truth for slice order and dependencies.

## Migration scripts

### 1. Inventory seed (`os-seed-inventory`)

Seeds `os_definitions` + `os_bindings` from current state:

**Playbook definitions:**
- scan `docs/project-studio/playbooks/` filesystem
- create one `os_definitions` row per module file (type=playbook)
- key format: `{department}/{module}` (e.g. `engineering/common`, `qa/test-report`)
- create one `os_definition_versions` row with content_body = file contents, version_number = 1, published_at = now
- create `os_bindings` rows based on `orchestratorService.assemblePlaybook()` assembly rules:
  - `common.md` → binding with always_included=true for department
  - task-type modules → binding with task_type scope
  - testing modules → binding with runtime_type scope

**Prompt definitions:**
- enumerate prompt builder functions from `server/prompts/*.js` and `server/services/dexReviewService.js`
- create definition per prompt system (10 total, per Phase 1 table)
- content_body stores template text extracted from builder functions
- metadata_json stores parameter list for each template

**Validation definitions:**
- create definitions for each validation subsystem (9 total, per Phase 1 table)
- content_body stores JSON describing checks, severity, required/advisory

**Parser contract definitions:**
- create `os_definitions` + `os_parser_contracts` rows for all 11 contracts from `07-parser-marker-contracts.md`
- populate marker_format, pattern, schema_json, failure_protocol_json, side_effects_json from current code

### 2. Evidence backfill (`os-backfill-evidence`)

Backfills `os_attempts` + `os_artifacts` from existing tables:

**From `task_run_attempts`:**
- one `os_attempts` row per attempt row
- source_type = 'task', source_id = task_id
- map engine from session_key prefix: `oc:` → openclaw, `cli:claude-code:` → claude-cli, `cli:cursor:` → cursor
- create `os_artifacts` for: cost_record (always), session_transcript (if CLI logs exist), final_message (from result_text)

**From `task_deliverables`:**
- create `os_artifacts` rows for: file_manifest (from files_json), validation_result (from validation_json)
- link to corresponding `os_attempts` via task_id + attempt matching

**From `validation_reports`:**
- one `os_attempts` row per report (source_type = 'validation_run')
- create `os_artifacts` for validation_result with report_json
- create `os_validation_results` with recommendation, confidence, status

**From `scan_runs`:**
- one `os_attempts` row per scan (source_type = 'scan')
- create `os_artifacts` for search_results, cost_record

**From project chat sessions:**
- one `os_attempts` per session (source_type = 'project_chat')
- link to CLI session via cli_session_id if present

**Idempotency:** each backfill script checks for existing `os_attempts` rows before inserting. Re-runs skip already-backfilled records.

### 3. Feature toggle wiring

Add toggle checks to these code paths:

| Toggle | Code path | Behaviour when ON | Behaviour when OFF |
|---|---|---|---|
| `os_playbook_definitions` | `orchestratorService.assemblePlaybook()` | Read published definitions from DB | Read markdown files from filesystem (current) |
| `os_contract_definitions` | `taskRunnerService.js` TASK_COMPLETE detection | Read marker format from `os_parser_contracts` | Use hardcoded constant (current) |
| `os_validation_definitions` | `validationService.validateTaskCompletion()` | Read check list from published validation definition | Use hardcoded check list (current) |
| `os_gate_definitions` | `gateService.validateAdvancement()` | Read gate requirements from definition | Use hardcoded GATE_DEFINITIONS (current) |
| `os_prompt_definitions` | `taskPromptBuilder.js` all builders | Read template from published prompt definition | Use hardcoded template functions (current) |
| `os_evidence_cli` | `cliTaskRunner.js` post-run | Write normalised `os_artifacts` alongside existing storage | Skip artifact writes (current) |
| `os_evidence_openclaw` | `taskRunnerService.js` post-run | Write normalised `os_artifacts` alongside existing storage | Skip (current) |

Toggle storage: add `os_toggles` JSON column to `app_state` table or a dedicated `os_feature_toggles` table. Read at service init and cache with 60s TTL.

### 4. Cutover checklists

Per-slice checklist template:

**Pre-cutover:**
- [ ] migration script run successfully
- [ ] published definitions match current file/code content (diff check)
- [ ] feature toggle set to ON in staging
- [ ] staging smoke test passes
- [ ] rollback toggle verified (set to OFF, confirm old behaviour)

**Cutover:**
- [ ] set toggle to ON in production
- [ ] monitor for 1 hour: no task failures, no gate failures, no validation regressions
- [ ] check OS dashboard for drift alerts

**Post-cutover:**
- [ ] verify new evidence artifacts being written
- [ ] verify management UI shows correct data
- [ ] update doc set to mark slice as complete

**Rollback:**
- [ ] set toggle to OFF
- [ ] verify old behaviour restored
- [ ] new data in OS tables preserved for debugging but not consumed

## Deliverables

- inventory/definition seeding tools (`os-seed-inventory` script)
- evidence backfill tools (`os-backfill-evidence` script)
- feature toggle infrastructure
- toggle wiring in each affected service
- cutover checklist per slice
- rollback checklist per slice
- monitoring queries for drift detection post-cutover

## Acceptance criteria

- existing flows can be migrated incrementally with rollback
- each cutover slice has a clear owner, dependency chain, and success criteria
- rollback does not require deleting new data
- legacy and new systems can coexist during transition
- backfill scripts are idempotent
- toggle switching takes effect within 60s without restart

## Validation

Must add/update tests for:
- migration script integrity (seed produces correct definitions)
- toggle-controlled runtime branching (ON/OFF paths both work)
- cutover safety for validation and prompt paths
- backfill idempotency (re-run produces no duplicates)
- rollback restores previous behaviour without data loss
