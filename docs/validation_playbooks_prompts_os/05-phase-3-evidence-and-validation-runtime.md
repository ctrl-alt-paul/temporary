# Phase 3 — Evidence and Validation Runtime

## Objective

Unify execution evidence and validation runtime across engines and workflows.

## Scope

### Build
- canonical attempt/run model
- typed artifact model
- engine adapters for:
  - OpenClaw (session key `oc:[agentId]`, gateway chat history)
  - Claude CLI (session key `cli:claude-code:[sessionId]`, JSONL transcripts, --resume support)
  - Cursor (final output contract, weaker transcript parity)
  - manual work (commit-based evidence, retroactive tasks)
- validation execution service that consumes definitions instead of scattered hardcoded rules
- drift analysis service comparing evidence to playbook/prompt/validation definitions

### Must cover these evidence flows

| Flow | Current evidence source | Current storage | Normalisation needed |
|---|---|---|---|
| Engineering task attempt | gateway stream + git diff | task_run_attempts, task_deliverables | extract files_json, validation_json, session refs |
| QA task attempt | gateway stream + test output | task_run_attempts, task_deliverables | extract BUG_FIXES, recommendation |
| Product spec attempt | gateway stream + spec file | task_run_attempts, task_deliverables | extract TASK_PLAN |
| Design task attempt | gateway stream + design files | task_run_attempts, task_deliverables | extract file manifest |
| CLI task attempt | CLI process + JSONL logs | task_run_attempts, cli-logs/ | normalise transcripts from JSONL to canonical shape |
| Project chat turn | CLI SSE stream | project_chat_messages, project_chat_canvas | extract ps:extract tags, operations |
| Ideas lab turn | CLI SSE stream | project_chat_messages, canvas_items | extract canvas:extract tags |
| Discovery scan | brave search + LLM conversation | scan_runs, proposals | extract evidence_json, analysis_json |
| Market validation | LLM multi-pass conversation | validation_reports | extract section analyses, verdict |
| Manual work | git log scan | retroactive tasks | map commits to evidence records |
| Gate advancement | gate check + merge | audit_log | capture decision + branch state |
| Scheduled job run | work queue executor | work_queue, job_run_log | normalise run outcome + cost |

### Artifact types to support
- session_transcript (OpenClaw / CLI)
- jsonl_log (CLI)
- stdout_log / stderr_log
- final_message (agent summary)
- git_diff (engineering tasks)
- test_report (validation checks)
- file_manifest (deliverable files_json)
- parser_output (TASK_PLAN, PROJECT_META, BUG_FIXES, canvas extractions)
- search_results (discovery scans)
- validation_result (structured check outcomes)
- cost_record (tokens, cost per attempt)

### Validation execution refactor

Current validation is scattered across:
- `validationService.js` — task completion checks (hardcoded check list)
- `taskRunnerService.js` — TASK_COMPLETE detection + nudge protocol
- `qaBugRoutingService.js` — BUG_FIXES parsing
- `gateService.js` — stage advancement requirements
- `marketValidationService.js` — market validation passes
- `pipelineExecutor.js` — pipeline orchestration

Target: a single `osValidationExecutor` service that:
1. looks up the applicable validation definition (from Phase 2)
2. resolves which checks to run and their severity
3. executes checks against evidence artifacts
4. produces structured result (status, classification, deviations, recommended action)
5. classifies whether deviation is in playbook, validation, prompt, or execution

## Deliverables

- attempt/evidence schema expansion or new tables
- artifact persistence strategy (what goes in DB vs filesystem)
- engine normalisers for current outputs (OpenClaw, CLI, Cursor)
- structured validation result format
- migration adapters from current deliverable/attempt/report storage
- drift analysis prototype

## Acceptance criteria

- failed task attempts retain enough evidence for review
- validation works without requiring identical raw transcripts from every engine
- OpenClaw and CLI runs map into one internal shape
- Cursor evidence maps with known gaps documented
- manual work evidence maps to same model
- validation can classify whether change is needed in playbook, validation, prompt, or execution
- discovery/proposal/market validation evidence fits the same artifact model

## Risks to watch

- storing too much raw data in DB — use filesystem for transcripts, DB for metadata + refs
- assuming Cursor transcript parity that does not exist — document known gaps
- losing evidence on reject/reset flows — evidence must survive deliverable deletion
- migration complexity — existing data has many shapes

## Validation

Must add/update tests for:
- attempt normalisation per engine (OpenClaw, CLI, Cursor, manual)
- artifact linking (attempt → artifacts → evidence)
- structured validation output (check results, severity, classification)
- drift classification (playbook wrong vs validation wrong vs execution wrong)
- failure evidence preservation across reject/reset
- discovery scan evidence persistence
