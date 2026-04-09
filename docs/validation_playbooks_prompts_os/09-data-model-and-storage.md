# Data Model and Storage

## Objective

Define the concrete storage model for the Playbooks + Prompts + Validation OS so implementation agents do not invent schema ad hoc.

## Principles

- metadata in DB, large raw artifacts on filesystem
- stable ids and versioning for all managed definitions
- append-first history; avoid destructive overwrite
- preserve compatibility with current tables during migration
- no single table should try to model every subsystem detail

## Core entities

### 1. os_definitions

Represents a managed definition.

Required fields:
- `id`
- `definition_type` — `playbook|prompt|validation|parser_contract`
- `key` — stable logical identifier, e.g. `engineering/common`, `project-chat/system-prompt`
- `title`
- `owner_domain` — engineering, product, design, qa, ops, marketing, ideas, project_chat, discovery, system
- `status` — `draft|published|archived`
- `current_version_id`
- `created_at`
- `updated_at`

Notes:
- `key` is the stable identity; versions hang off it
- do not store rendered output directly here unless a cached pointer is needed

### 2. os_definition_versions

Immutable version records for definitions.

Required fields:
- `id`
- `definition_id`
- `version_number`
- `content_format` — `markdown|json|text`
- `content_body`
- `metadata_json`
- `change_summary`
- `created_by`
- `created_at`
- `published_at`

Examples:
- playbook markdown content
- prompt template text with metadata for parameters
- validation definition JSON describing checks and thresholds
- parser contract JSON describing regex/schema/failure protocol

### 3. os_bindings

Declares where a published definition applies.

Required fields:
- `id`
- `definition_id`
- `binding_type` — `task_execution|project_chat|ideas_lab|market_validation|gate|manual_work|qa`
- `department_id`
- `stage`
- `task_type`
- `runtime_type`
- `engine_type`
- `project_id`
- `priority`
- `active`
- `created_at`
- `updated_at`

Notes:
- many fields are nullable because not every binding uses all dimensions
- priority resolves conflicts when multiple bindings match

### 4. os_parser_contracts

Normalised reference table for parser/marker contracts.

Required fields:
- `id`
- `definition_id`
- `contract_key` — `TASK_COMPLETE`, `TASK_PLAN`, `PROJECT_META`, etc.
- `marker_format`
- `pattern`
- `schema_json`
- `failure_protocol_json`
- `side_effects_json`
- `active`

Notes:
- this may be a dedicated table or a specialised view over `parser_contract` definitions
- keep it explicit because these contracts are fragile and operationally critical

### 5. os_attempts

Canonical run/attempt record across engines and workflows.

Required fields:
- `id`
- `source_type` — `task|validation_run|project_chat|idea_chat|scan|manual_work|gate_review|scheduled_job`
- `source_id`
- `project_id`
- `department_id`
- `stage`
- `engine_type` — `openclaw|claude-cli|cursor|manual|system`
- `engine_name`
- `model_used`
- `status` — `running|completed|failed|cancelled|partial`
- `started_at`
- `finished_at`
- `session_ref`
- `summary`
- `failure_reason`
- `cost_usd`

Compatibility mapping:
- `task_run_attempts` becomes a primary seed source
- some current project chat turns / market validations may map to attempts without a one-to-one existing row

### 6. os_artifacts

Typed evidence artifacts linked to an attempt.

Required fields:
- `id`
- `attempt_id`
- `artifact_type` — `session_transcript|jsonl_log|stdout_log|stderr_log|final_message|git_diff|test_report|file_manifest|parser_output|search_results|validation_result|cost_record`
- `storage_type` — `db|file|ref`
- `path_or_ref`
- `mime_type`
- `excerpt`
- `metadata_json`
- `created_at`

Storage rules:
- large transcripts/logs live on filesystem
- DB stores metadata, excerpts, and pointers
- OC session refs remain as references, not duplicated blobs

### 7. os_validation_results

Structured validation output for an attempt.

Required fields:
- `id`
- `attempt_id`
- `validation_definition_id`
- `status` — `passed|failed|partial|not_evaluable`
- `classification` — `execution_issue|playbook_gap|validation_gap|prompt_gap|infra_issue`
- `alignment_score`
- `confidence_score`
- `summary`
- `deviations_json`
- `missing_evidence_json`
- `recommended_action_json`
- `created_at`

Notes:
- this must support both machine decisions and human-readable summaries
- one attempt may produce multiple validation result rows if multiple systems review it; use `validation_definition_id`

## Filesystem storage

Recommended root:
- app-managed persistent storage under the PS backend data directory

Recommended layout:
- `artifacts/attempts/{attemptId}/transcript.jsonl`
- `artifacts/attempts/{attemptId}/stdout.log`
- `artifacts/attempts/{attemptId}/stderr.log`
- `artifacts/attempts/{attemptId}/diff.patch`
- `artifacts/attempts/{attemptId}/reports/{name}.json`

Rules:
- do not rely on `/tmp` as durable storage
- ingestion should copy/normalise temp artifacts into persistent storage
- artifact paths should remain stable after task reset/reject

## Migration approach

Seed from current sources:
- `task_run_attempts` → `os_attempts`
- `task_deliverables.files_json` / `validation_json` → `os_artifacts`
- `validation_reports` → `os_attempts` + `os_validation_results`
- `scan_runs` → `os_attempts` (source_type=scan) + `os_artifacts`
- `job_run_log` → `os_attempts` (source_type=scheduled_job) + `os_artifacts`
- project chat sessions/messages/canvas remain in place initially but get linked via `os_attempts`/`os_artifacts`

## Retention and archival

- published definition versions are immutable
- archived definitions remain readable
- attempts and validation results should be retained for auditability
- raw large artifacts may eventually need retention policy, but do not design deletion into v1

## Open decisions to keep explicit

- whether `os_parser_contracts` is separate or materialised from definition versions
- whether some evidence rows should be polymorphic views rather than new writes
- whether validation results are recalculated on demand or snapshotted per run
