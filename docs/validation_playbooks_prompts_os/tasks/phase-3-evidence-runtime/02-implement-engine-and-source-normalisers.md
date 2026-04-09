# Task: Implement engine and source normalisers

## Stage
build

## Priority
critical

## Depends on
- Phase 3 Task 01 (attempts/artifacts schema and services must exist)

## Goal
Normalise legacy and live evidence sources into the canonical attempt/artifact model for each engine and workflow type.

## Build
Implement normalisers that convert engine/source-specific output into canonical `os_attempts` + `os_artifacts` records:

### OpenClaw normaliser
- source: `task_run_attempts` with session_key prefix `oc:`
- extract: cost_record (always), session_transcript (from gateway history), final_message (from result_text)
- map: files_json → file_manifest artifact, validation_json → validation_result artifact

### Claude CLI normaliser
- source: `task_run_attempts` with session_key prefix `cli:claude-code:`
- extract: cost_record, jsonl_log (from `server/data/cli-logs/`), final_message, session_transcript
- handle: project chat sessions (`project_chat_sessions` with cli_session_id), chat messages

### Cursor normaliser
- source: `task_run_attempts` with session_key prefix `cli:cursor:`
- extract: final_message, cost_record
- document known gaps explicitly in code and tests (weaker transcript parity)

### Discovery/scan normaliser
- source: `scan_runs`, `proposals`, `validation_reports`
- extract: search_results, cost_record, validation_result (from report_json)

### Project chat normaliser
- source: `project_chat_sessions`, `project_chat_messages`
- extract: session_transcript, parser_output (ps:extract tags)

### Scheduled job normaliser
- source: `work_queue`, `job_run_log`
- extract: cost_record, stdout_log

### Manual work normaliser
- source: git log scan via `manualWorkService.js`
- extract: git_diff

## Files/areas likely affected
- `server/services/osNormalisers/` (one module per engine/source, or a single file with clear sections)
- extend `osEvidenceService` with normaliser orchestration if needed

## Acceptance criteria
- OpenClaw and Claude CLI runs normalise into one canonical shape
- Cursor normalisation works with documented gaps (not silent failures)
- discovery/scan evidence normalises into attempts + artifacts
- project chat sessions normalise with session_transcript artifacts
- scheduled job runs produce canonical evidence rows
- manual work maps to canonical attempts
- normaliser is idempotent (re-run does not duplicate)

## Validation required
- per-engine normalisation tests (OpenClaw, CLI, Cursor)
- per-source normalisation tests (scan, project_chat, scheduled_job, manual_work)
- idempotency tests
- run `npm test` and report results
