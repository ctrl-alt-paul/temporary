# Phase 1 — Inventory and Foundations

## Objective

Create the stable inventory and foundational data model without changing core runtime behaviour.

## Scope

### Build
- add inventory model/tables for:
  - definitions (playbook modules, prompt templates, validation definitions, parser contracts)
  - bindings (which definition applies where: department × stage × task_type × runtime_type × engine)
  - evidence artifact metadata (typed references to transcripts, logs, diffs, reports)
- add read-only services that index current systems (see enumeration below)
- add a repo-backed importer that seeds inventory from current files/code mappings

### Do not do yet
- do not switch task execution to new definition runtime
- do not remove existing orchestration logic
- do not replace current validation flows yet

## Systems to enumerate in inventory

### Playbook modules (seed from filesystem)
| Department | Modules |
|---|---|
| engineering | common, scaffolding, feature, integration, launch, assessment, readme, testing-static, testing-service |
| product | common, spec, task-sizing |
| design | common, visual-system, wireframe |
| qa | common, test-report |
| ops | common, deploy |
| marketing | common, launch-copy |

### Prompt systems (seed from code scan)
| Prompt | File | Notes |
|---|---|---|
| Engineering task prompt | `server/prompts/taskPromptBuilder.js` → `buildEngineeringPrompt` | Injects playbook + project context + testing instructions |
| Standard task prompt | `server/prompts/taskPromptBuilder.js` → `buildStandardPrompt` | For design/QA/ops/marketing/product |
| CLI task prompt | `server/prompts/taskPromptBuilder.js` → `buildCliTaskPrompt` | Strips TASK_COMPLETE marker for CLI |
| Project chat system prompt | `server/prompts/projectChatPromptBuilder.js` → `buildCliSystemPrompt` | Dex role, task table, canvas, sort rules, description format |
| Ideas lab system prompt | `server/prompts/ideasLabPromptBuilder.js` → `buildIdeasLabSystemPrompt` | Canvas extraction rules |
| Market validation prompt | `server/prompts/validationPrompts.js` → `buildValidationPreamble` | Multi-pass analysis with search |
| Validation challenge prompt | `server/prompts/validationPrompts.js` → `VALIDATION_CHALLENGE_SYSTEM_PROMPT` | Devil's advocate review |
| Scan prompts | `server/prompts/scanPrompts.js` | Discovery scan instructions |
| Dex review prompt | `server/services/dexReviewService.js` | Project review |
| Task runner nudge | `server/services/taskRunnerService.js` | Nudge protocol prompts |

### Parser/marker contracts (seed from code scan)
See `07-parser-marker-contracts.md` for full details. Contracts to register:
1. TASK_COMPLETE — task lifecycle
2. TASK_PLAN — spec → task creation
3. PROJECT_META — assessment → project config
4. BUG_FIXES — QA → bug routing
5. QA Recommendation — gate readiness
6. canvas:extract — ideas lab canvas
7. ps:extract — project chat canvas
8. AC parsing — acceptance criteria validation
9. File path extraction — deliverable file manifest
10. Manual work parsing — .ps-manual-work.md + commit prefix detection
11. Structured response schema — project chat JSON mode

### Validation systems (seed from code scan)
| System | Service | Scope |
|---|---|---|
| Task completion checks | validationService.js | files, tests, architecture, AC |
| Nudge + timeout | taskRunnerService.js | TASK_COMPLETE enforcement |
| QA bug routing | qaBugRoutingService.js | BUG_FIXES parsing + task creation |
| Market validation | marketValidationService.js | proposal/idea/project validation |
| Validation schemas | validationSchemas.js | structured section schemas |
| Gate validation | gateService.js | stage advancement requirements |
| Pipeline execution | pipelineExecutor.js | task ordering + manual work |
| Impact assessment | impactService.js | brief change impact |
| Dex review | dexReviewService.js | project review |

### Work queue / scheduler systems (seed from code scan)
| System | Service | Scope |
|---|---|---|
| Work queue | workQueueService.js | job CRUD, status transitions, retry, cost tracking |
| Scheduler | schedulerService.js | cron scheduling, budget enforcement |
| Job run logging | jobRunLogService.js | per-run execution log |
| Job memory | jobMemoryService.js | persistent memory for recurring jobs |
| Scan scheduler | scanScheduler.js | cron-based scan profile execution |

### Evidence sources (seed from schema scan)
| Source | Table/Location | Engine |
|---|---|---|
| Task attempts | task_run_attempts | all |
| Deliverables | task_deliverables | all |
| Validation reports | validation_reports | all |
| Project reviews | project_reviews | all |
| CLI transcripts | server/data/cli-logs/ | CLI |
| Chat sessions | project_chat_sessions | CLI |
| Chat messages | project_chat_messages | CLI |
| Chat canvas | project_chat_canvas | CLI |
| Idea canvas | canvas_items | Ideas Lab |
| Scan runs | scan_runs | discovery |
| Proposals | proposals (evidence_json) | discovery |
| Work queue jobs | work_queue | scheduler |
| Job run logs | job_run_log | scheduler |

## Deliverables

- inventory schema/migrations (os_definitions, os_bindings, os_contracts, os_evidence_artifacts)
- repository/services for inventory reads
- one read-only API set for inspection
- importer that seeds from current file/code mappings
- tests for inventory import and binding resolution

## Acceptance criteria

- every playbook module from the table above is inventoried
- every prompt system from the table above is inventoried
- every parser contract from `07-parser-marker-contracts.md` is registered
- every validation subsystem is mapped in inventory
- every evidence source type is represented
- no runtime behaviour regressions
- inventory API returns accurate current state

## Files/modules to keep small

Expected new boundaries:
- `server/repos/osDefinitionRepo.*`
- `server/repos/osBindingRepo.*`
- `server/repos/osContractRepo.*`
- `server/services/osInventoryService.*`
- `server/services/osBindingResolver.*`
- `server/routes/osInventory.*`

## Validation

Must add/update tests for:
- inventory import (all sources)
- binding associations (definition → usage site)
- parser contract registration (all 11 contracts)
- current-system coverage for known sources
