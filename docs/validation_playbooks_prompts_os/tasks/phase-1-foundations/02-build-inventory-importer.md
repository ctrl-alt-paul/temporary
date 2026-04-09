# Task: Build inventory importer

## Stage
build

## Priority
high

## Depends on
- Phase 1 Task 01 (schema and repos must exist)

## Goal
Create an idempotent importer that scans the current repo and seeds the OS inventory for playbooks, prompt systems, validation systems, parser contracts, scheduler/work queue systems, and evidence-source metadata.

## Build
Create `server/services/osInventoryImporter.*` (or similar) that seeds the following into the definition/binding/contract tables:

### Playbook modules (seed from filesystem)
Scan `docs/project-studio/playbooks/` and register one definition per module file:
- engineering: common, scaffolding, feature, integration, launch, assessment, readme, testing-static, testing-service
- product: common, spec, task-sizing
- design: common, visual-system, wireframe
- qa: common, test-report
- ops: common, deploy
- marketing: common, launch-copy

Key format: `{department}/{module}` (e.g. `engineering/common`). Content from file. Version 1, published.

### Prompt systems (seed from code scan)
Register one definition per prompt system (10 total per `../../03-phase-1-inventory-and-foundations.md`):
- Engineering task prompt (`server/prompts/taskPromptBuilder.js` → `buildEngineeringPrompt`)
- Standard task prompt (`server/prompts/taskPromptBuilder.js` → `buildStandardPrompt`)
- CLI task prompt (`server/prompts/taskPromptBuilder.js` → `buildCliTaskPrompt`)
- Project chat system prompt (`server/prompts/projectChatPromptBuilder.js`)
- Ideas lab system prompt (`server/prompts/ideasLabPromptBuilder.js`)
- Market validation prompt (`server/prompts/validationPrompts.js` → `buildValidationPreamble`)
- Validation challenge prompt (`server/prompts/validationPrompts.js` → `VALIDATION_CHALLENGE_SYSTEM_PROMPT`)
- Scan prompts (`server/prompts/scanPrompts.js`)
- Dex review prompt (`server/services/dexReviewService.js`)
- Task runner nudge prompt (`server/services/taskRunnerService.js`)

### Validation systems (seed from code scan)
Register definitions for each validation subsystem:
- Task completion checks (`validationService.js`)
- Nudge + timeout (`taskRunnerService.js`)
- QA bug routing (`qaBugRoutingService.js`)
- Market validation (`marketValidationService.js`)
- Validation schemas (`validationSchemas.js`)
- Gate validation (`gateService.js`)
- Pipeline execution (`pipelineExecutor.js`)
- Impact assessment (`impactService.js`)
- Dex review (`dexReviewService.js`)

### Parser contracts (seed from code scan)
Register `os_parser_contracts` rows for all 11 contracts from `../../07-parser-marker-contracts.md`:
1. TASK_COMPLETE  2. TASK_PLAN  3. PROJECT_META  4. BUG_FIXES  5. QA Recommendation
6. canvas:extract  7. ps:extract  8. AC parsing  9. File path extraction
10. Manual work parsing  11. Structured response schema

### Scheduler/work queue systems
Register definitions for: workQueueService, schedulerService, jobRunLogService, jobMemoryService, scanScheduler.

### Basic binding seeding
Create `os_bindings` rows based on current assembly rules in `orchestratorService.assemblePlaybook()`:
- `common.md` → always_included for department
- task-type modules → binding with task_type scope
- testing modules → binding with runtime_type scope

Note: full precedence resolution logic is Phase 2 Task 02. This task only seeds the initial binding associations.

## Files/areas likely affected
- `server/services/osInventoryImporter.*`
- helper modules if needed for scanning playbook directory and code references

## Acceptance criteria
- importer seeds all playbook modules listed above (21 modules across 6 departments: engineering 9, product 3, design 3, qa 2, ops 2, marketing 2)
- importer seeds all 10 prompt systems
- importer seeds all 9 validation systems
- importer seeds all 11 parser contracts with correct metadata
- importer seeds scheduler/work queue systems
- importer seeds basic binding associations for playbooks
- importer is idempotent (re-run produces no duplicates, updates content if changed)
- unresolved or ambiguous cases are surfaced clearly in logs/results

## Out of scope
- no read/write UI
- no runtime consumption of seeded definitions
- no full binding precedence resolution (Phase 2)

## Validation required
- importer coverage tests (all source types seeded correctly)
- idempotency tests (re-run safe)
- run `npm test` and report results
