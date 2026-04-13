# Current System Inventory

## 1. File-based playbooks

Primary file set:
- `docs/project-studio/playbooks/**`
- department modules for engineering, product, design, qa, ops, marketing
- modular assembly described in `docs/project-studio/playbooks/README.md`

Key usage:
- assembled by `server/services/orchestratorService.js` → `assemblePlaybook(department, taskType, runtimeType)`
- injected by `server/prompts/taskPromptBuilder.js` → `buildEngineeringPrompt()` / `buildStandardPrompt()`
- exposed partially via `server/routes/departments.js` and `src/services/DepartmentService.ts`

Assembly rules:
- always includes department `common.md`
- adds task-type-specific module (e.g. `feature.md`, `spec.md`)
- engineering adds runtime-specific testing module (`testing-static.md` or `testing-service.md`)
- module caching avoids re-reads between tasks
- fallback: reads single-file playbooks for backwards compatibility

Important note:
- not all real operating rules live in these markdown files despite the README implying that.

## 2. Prompt systems outside playbooks

Prompt/rule systems also live in code:
- `server/prompts/taskPromptBuilder.js` — engineering + standard task prompts, CLI variant
- `server/prompts/projectChatPromptBuilder.js` — project chat system prompt (Dex role, task table, canvas state, sort order rules, task description format)
- `server/prompts/ideasLabPromptBuilder.js` — ideas lab system prompt with canvas extraction rules
- `server/prompts/scanPrompts.js` — discovery scan prompts
- `server/prompts/validationPrompts.js` — market validation preamble + challenge prompts
- `server/services/dexReviewService.js` — review prompts
- task runner nudge/completion prompts in `server/services/taskRunnerService.js`
- service-level parsing/contract logic in orchestrator and validation services
- `server/services/llmConversation.js` — multi-turn conversation engine with retry/validation loop

These behave like playbooks or operating policy but are not managed as such.

### Project chat prompt contracts

The project chat system prompt (`projectChatPromptBuilder.js`) embeds several implicit contracts:
- `TASK_SORT_PLACEMENT_RULES` — sort_order governance for task execution ordering
- mandatory task description format (What to build / Acceptance criteria / Primary files / Out of scope / Dependencies)
- operation types: `add_task`, `edit_task`, `remove_task`, `reorder`, `brief_change`
- structured response schema defined in `server/services/projectChatSchema.json`
- streaming mode vs structured response mode (JSON operations)

### Ideas lab prompt contracts

The ideas lab prompt (`ideasLabPromptBuilder.js`) embeds:
- canvas extraction tag format and valid sections
- conversation guidance rules (challenge assumptions, signal gaps)
- canvas section semantics (name, description, problem, users, features, design, tech, scale, monetisation, competitive, constraints, risks, metrics, decisions, questions)

## 3. Validation systems

There is no single validation system today. Main paths:

### Engineering task completion
- `server/services/validationService.js` — checks: files changed, tests written, tests pass, app runs, architecture doc, test count stable, acceptance criteria (advisory)
- `server/services/orchestratorService.js` — deliverable lifecycle, validation feedback loop
- `server/services/taskRunnerService.js` — TASK_COMPLETE marker detection, nudge protocol (max 2 nudges), 30-min timeout, 5-min stall threshold
- `server/services/cliTaskRunner.js` — CLI-specific task runner variant

### QA report validation and bug routing
- `server/services/qaBugRoutingService.js` — parses BUG_FIXES block, routes bugs as engineering tasks
- QA `common.md` defines the `Recommendation: Ship ✅ / Fix Required 🟡 / Block 🔴` marker

### Discovery / proposal / idea / project validation
- `server/services/marketValidationService.js` — multi-pass LLM validation with search results
- `server/prompts/validationPrompts.js` — validation preamble and challenge prompts
- `server/services/validationSchemas.js` — structured validation section schemas (competitors_demand, users_monetisation, gtm_effort, risks_recommendation)
- `server/repos/validationReportRepo.js` — validation report CRUD

### Stage/gate enforcement
- `server/services/gateService.js` — 6 gate definitions:
  - `spec_to_design` (gate 2, "Spec Approval")
  - `design_to_build` (gate 3, "Design Approval")
  - `build_to_test` (gate 4, "Implementation Review")
  - `test_to_launch` (gate 5, "Release Approval")
  - `launch_to_maintain` (no gate number, "Launch Complete")
  - `maintain_to_grow` (no gate number, "Growth Decision")
- key functions: `validateAdvancement`, `requestAdvancement`, `approveAdvancement`, `rejectAdvancement`, `sendBack`, `directAdvance`
- routes (`server/routes/gates.js`): GET /api/gates/validate/:id, GET /api/gates/pending, POST /api/gates/request/:id, POST /api/gates/approve/:id, POST /api/gates/reject/:id, POST /api/gates/sendback/:id, POST /api/gates/advance/:id, GET /api/gates/history/:id
- `server/services/pipelineExecutor.js` — pipeline orchestration with manual work detection
- gate requirements: spec/design need ≥1 done task, build needs ALL done, test needs ≥1

### Project review / assessment systems
- `server/services/dexReviewService.js` — Dex review prompts
- assessment flows via PROJECT_META marker
- `server/services/impactService.js` — brief change impact analysis

### Scan/discovery systems
- `server/services/scanExecutionService.js` — orchestrates scan by mode (open, competitive, feature)
- `server/services/scanQueryBuilder.js` — builds search queries per mode/depth
- `server/services/scanScheduler.js` — cron-based scan scheduling with auto-escalation
- `server/services/proposalService.js` — proposal lifecycle (pending → approved/rejected/shelved/merged)
- `server/services/ideasService.js` — idea management with canvas tracking

## 4. Attempt / evidence / transcript systems

Current evidence is fragmented across:
- `task_run_attempts` — per-attempt tokens, cost, status, session_key, result_text
- `task_deliverables` — content, summary, files_json, validation_json, cost tracking
- `validation_reports` — market validation results (status: running/completed/failed)
- `project_reviews` — review records
- CLI transcript files under `server/data/cli-logs/`
- OpenClaw session keys on deliverables / attempts
- project chat sessions (`project_chat_sessions`) with CLI session IDs for `--resume`
- project chat messages (`project_chat_messages`) with full history
- project chat canvas (`project_chat_canvas`) with apply tracking
- idea canvas (`canvas_items`) with extraction items

Engine differences:
- OpenClaw: session key `oc:[agentId]` + gateway chat history
- Claude/CLI: session key `cli:claude-code:[sessionId]` + JSONL transcripts + summaries + result text; supports resume on validation failure
- Cursor: weaker structured evidence consistency, often relies on final output contract

Session management:
- `server/services/cliEngineService.js` — CLI session lifecycle
- `server/repos/sessionRepo.js` — session CRUD
- `server/services/projectChatService.js` — project chat session management

## 5. Hidden parser / marker contracts

Hardcoded contracts currently drive behaviour:

### Task lifecycle markers
- `<!--TASK_COMPLETE-->` — signals task done; detected by `taskRunnerService.js`; nudge protocol if missing
- `<!--TASK_PLAN ... TASK_PLAN-->` — structured JSON in spec deliverables; parsed by `planService.parseTaskPlan()`; triggers downstream task creation via `createTasksFromPlan()`
- `<!--PROJECT_META ... PROJECT_META-->` — project metadata from assessment; parsed by `planService.parseProjectMeta()`; applied by `applyProjectMeta()`
- `<!--BUG_FIXES ... BUG_FIXES-->` — JSON array of bugs from QA; parsed by `qaBugRoutingService.js`
- `Recommendation: Ship ✅ / Fix Required 🟡 / Block 🔴` — QA verdict marker

### Extraction tag systems
- `<!--canvas:extract ... -->` — ideas lab canvas extractions; parsed by `server/services/canvasExtractor.js`
  - fields: section, action (add/update/remove), content, priority, severity, blocking, rationale, source
  - valid sections: name, description, problem, users, features, design, tech, scale, monetisation, competitive, constraints, risks, metrics, decisions, questions
- `<!--ps:extract ... -->` — project chat extractions; parsed by `server/services/projectChatExtractor.js`
  - fields: section, action, content
  - valid sections: proposed_tasks, task_changes, removals, brief_changes, decisions, questions
  - proposed_tasks content must be valid JSON with title, stage, priority, description, sort_order

### Other parsing contracts
- acceptance criteria section parsing from task descriptions (`parseAcceptanceCriteria`)
- file-path extraction regex from agent output
- transcript summary extraction
- `.ps-manual-work.md` parsing contract (manual work detection in `manualWorkService.js` + `pipelineExecutor.js`)

These are OS-level rules today, but are spread across code and markdown.

## 6. Deliverable review side effects

Deliverable review is orchestration, not simple approval.

Approval can trigger:
- task status changes (running → pending_review → approved/rejected)
- spec TASK_PLAN parsing and downstream task creation
- assessment PROJECT_META parsing and project updates
- QA BUG_FIXES parsing and bug task creation
- doc save to disk
- git commits for spec/design
- engineering: git tag on approval
- project index update + extra git commit
- gate advancement side effects (squash-merge PS branch → main)
- service configuration (auto-create systemd units, port allocation via `portService.js`)

Rejection paths can trigger:
- task reset to queued
- deliverable deletion
- engineering revert in git (`rejectEngineeringTaskWithRevert`)
- engineering keep-code variant (`rejectEngineeringTaskWithNotes`)
- loss of review-era evidence if not archived first

Canvas apply side effects (project chat):
- transactional task creation/modification/removal via `canvasApplyService.js`
- canvas items marked with `applied_at` timestamp
- auto-refresh of project context for next message

## 7. Governance settings already in DB/code

Existing rule/governance controls include:
- stage approval mode (manual / auto per stage)
- QA bug routing (pause / auto)
- wireframe mode (off / manual / auto)
- engine override (per task, per stage, per project)
- model override (per task, per stage, per project; resolved by cascade in gateway)
- project execution settings: timeout_enabled, timeout_minutes (default 15), auto_retry_enabled, auto_retry_max (default 2)
- manual work detection and ingestion (`manualWorkService.js`)

Model resolution cascade (priority order):
1. task-level override (`task.model_override`)
2. stage-level model_engine_override (applies when engine override is active)
3. stage-level model_override (`project_stage_settings.model_override`)
4. project-level default (`projects.default_model`)
5. null (system/gateway fallback)

Main files:
- `server/services/stageSettingsService.js`
- `server/services/projectService.js`
- `server/services/manualWorkService.js`
- `server/services/serviceConfigService.js` — systemd unit generation, port allocation, testing instructions
- `server/services/portService.js` — port allocation (range 9100-9999, reserved: 9090, 9091, 18789)

## 8. Work queue and scheduler

A significant subsystem for scheduling and executing background jobs:

### Work queue
- `server/services/workQueueService.js` — job CRUD, status transitions (pending → running → completed/failed), retry logic, recurring expansion, cost tracking
- `server/repos/workQueueRepo.js` — DB access for `work_queue` table
- `server/routes/workQueue.js` — full REST surface: GET/POST /api/work-queue, job CRUD, run-now, cancel, pause, resume

### Scheduler
- `server/services/schedulerService.js` — cron-based job scheduling, monthly budget enforcement, start/stop/status
- `server/routes/scheduler.js` — GET/POST for job management, run-now, stop

### Job execution logging
- `server/services/jobRunLogService.js` — per-run logging, status summary
- `server/services/jobMemoryService.js` — persistent memory for recurring jobs
- DB tables: `work_queue` (migration 036), `job_run_log` (migration 037)

### Relevance to OS
- scheduled scans, recurring validations, and automated maintenance jobs all use this subsystem
- job retry/budget logic is a form of execution governance that should be captured in OS definitions
- scheduled scan profiles (`scan_profiles`) interact with both the scheduler and discovery subsystems

## 9. Engine abstraction layer

Execution engines are abstracted behind a common interface:
- `server/engines/engineInterface.js` — base interface
- `server/engines/claudeCodeEngine.js` — Claude Code / CLI engine
- `server/engines/cursorEngine.js` — Cursor engine
- `server/engines/spawnRunner.js` — process spawning utility

Gateway communication:
- `server/services/gatewayHttpClient.js` — HTTP client for gateway API (`/v1/responses` SSE streaming, `/v1/chat/completions`)
- `server/services/gatewayWsUtil.js` — WebSocket utility

LM Studio integration:
- `server/services/lmStudioService.js` — model listing, exclusive load/unload, OC config sync
- `server/routes/lmStudio.js` — settings, model list, load, save

## 10. Main architectural problem

The real operating system is split across:
- markdown playbooks (6 departments × 2-4 modules each)
- JS prompt builders (5 builders + helpers)
- extraction/parser services (canvasExtractor, projectChatExtractor, planService)
- validation service code (task validation, market validation, gate validation)
- regex/marker parsers (6+ distinct marker formats)
- DB schemas (15+ tables involved)
- route/service side effects (deliverable approval chain, canvas apply chain)
- engine-specific adapters and gateway clients
- UI assumptions about response format and canvas sections

Result:
- hard to inspect — rules span 30+ files across 5 layers
- hard to edit safely — changing a marker format requires coordinated changes in playbook + parser + prompt + UI
- easy to drift — playbook promises can diverge from parser expectations
- hard to validate end to end — no way to test that a playbook + prompt + parser + validation chain is coherent
