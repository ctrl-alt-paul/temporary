# Task: Create canonical attempts and artifacts layer

## Stage
build

## Priority
critical

## Depends on
- Phase 1 complete (definition schema exists)
- Phase 2 complete (definition lifecycle and bindings work)

## Goal
Create the database schema, repos, and services for the canonical attempts/artifacts layer so evidence can be stored and queried consistently across task runs, scans, chats, manual work, and scheduled jobs.

## Background
Phase 1 created the definition-side tables. This task creates the evidence-side tables (`os_attempts`, `os_artifacts`) from `../../09-data-model-and-storage.md`.

## Build
- add migration for evidence tables:
  - `os_attempts` — canonical run/attempt record with fields: source_type, source_id, project_id, department_id, stage, engine_type, model_used, status, session_ref, summary, cost_usd, started_at, finished_at
  - `os_artifacts` — typed evidence artifacts linked to attempts with fields: attempt_id, artifact_type, storage_type (db|file|ref), path_or_ref, mime_type, excerpt, metadata_json
- create repos:
  - `osAttemptRepo` — CRUD + query by source/project/engine/status
  - `osArtifactRepo` — CRUD + query by attempt + type
- create services:
  - `osEvidenceService` — attempt lifecycle (create, complete, fail) and artifact linking
- implement filesystem-backed artifact persistence:
  - layout: `artifacts/attempts/{attemptId}/` with typed files (transcript.jsonl, stdout.log, diff.patch, etc.)
  - use PS backend data directory, not `/tmp`
  - artifact paths must remain stable after task reset/reject

### Source types to support
From `../../09-data-model-and-storage.md`: task, validation_run, project_chat, idea_chat, scan, manual_work, gate_review, scheduled_job

### Artifact types to support
From `../../05-phase-3-evidence-and-validation-runtime.md`: session_transcript, jsonl_log, stdout_log, stderr_log, final_message, git_diff, test_report, file_manifest, parser_output, search_results, validation_result, cost_record

## Files/areas likely affected
- `server/db/migrations/039_os_evidence.sql` (verify next available number)
- `server/repos/osAttemptRepo.*`
- `server/repos/osArtifactRepo.*`
- `server/services/osEvidenceService.*`
- filesystem utility for artifact storage

## Acceptance criteria
- migrations apply on fresh and existing dev DB
- attempts can be created for all 8 source types listed above
- artifacts can be linked to attempts and retrieved by type
- filesystem artifacts are stored durably (not in /tmp)
- rejection/reset flows do not destroy canonical evidence (evidence survives deliverable deletion)
- DB stores metadata + excerpts + pointers; large artifacts go to filesystem

## Out of scope
- no engine-specific normalisers yet (Task 02)
- no validation results table yet (Task 03)
- no runtime cutover

## Validation required
- migration apply/rollback tests
- repo CRUD tests for attempts and artifacts
- filesystem persistence tests (create, retrieve, survive reset)
- evidence survival tests (reject/reset does not destroy evidence)
- run `npm test` and report results
