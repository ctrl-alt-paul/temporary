# R32: Split Backend orchestratorService.js

**Phase:** 3
**Effort:** L
**Risk:** High
**Dependencies:** R30
**Blocked by:** None
**Unblocks:** R39

## Current State
- File(s): `server/services/orchestratorService.js` (1,442 lines, 23 exported functions, 7 internal functions)
- Violations: Single file handling prompt construction (~270 lines), playbook assembly, deliverable CRUD, deliverable review (105 lines with 5+ responsibilities), cost calculation (~70 lines), task creation from LLM output (~60 lines), task plan parsing and creation from spec (~163 lines), project metadata parsing, auto-advance gate logic as side-effect inside `createDeliverable`, bidirectional dependency with `taskRunnerService`, `MAX_VALIDATION_ATTEMPTS = 3` duplicated, ~40 raw SQL queries against tasks/projects/deliverables/briefs/audit_log

## What To Do

### Step 1: Extract prompt builders to `server/prompts/taskPromptBuilder.js`

1. Create `server/prompts/` directory
2. Create `server/prompts/taskPromptBuilder.js`
3. Move from `orchestratorService.js`:
   - `buildEngineeringPrompt` (lines 159-302, 144 lines) — constructs the full engineering task prompt with brief, playbook, deliverables, stage context, validation rules
   - `buildStandardPrompt` (lines 306-429, 124 lines) — constructs prompts for non-engineering tasks (spec, design, QA, etc.)
   - `buildCliTaskPrompt` (lines 1394-1442, 49 lines) — constructs the CLI-specific task prompt variant
4. These functions depend on:
   - `assemblePlaybook` — remains in `orchestratorService.js`, pass as argument or import back
   - `getDb()` — for reading briefs, tasks, deliverables, project data
   - `stageSettingsService` — for stage-specific settings
5. Import dependencies:
   ```js
   const { getDb } = require('../db/sqlite');
   const stageSettingsService = require('../services/stageSettingsService');
   ```
6. Export: `buildEngineeringPrompt`, `buildStandardPrompt`, `buildCliTaskPrompt`
7. Update `orchestratorService.js` to import and re-export for backward compatibility:
   ```js
   const { buildEngineeringPrompt, buildStandardPrompt, buildCliTaskPrompt } = require('../prompts/taskPromptBuilder');
   // Re-export
   module.exports.buildEngineeringPrompt = buildEngineeringPrompt;
   ```
8. Update `orchestratorService.buildTaskPrompt` (lines 124-155) to call through to the extracted prompt builders. `buildTaskPrompt` is a thin dispatcher that checks task type and delegates to either `buildEngineeringPrompt` or `buildStandardPrompt` — it can stay in orchestratorService.

### Step 2: Extract task plan creation to `server/services/planService.js`

9. Create `server/services/planService.js`
10. Move from `orchestratorService.js`:
    - `createTasksFromGeneration` (lines 903-962, 60 lines) — parses LLM-generated task list and creates task records
    - `parseProjectMetadata` (lines 978-1023, ~46 lines) — internal helper that parses assessment task output to update project metadata (tech stack, complexity, etc.)
    - `createTasksFromPlan` (lines 1052-1188, 137 lines) — creates tasks from a structured plan/spec, including sort ordering, stage assignment, dependency linking
11. These functions depend on:
    - `getDb()` — for inserting into `tasks`, updating `projects`
    - `taskService` — should use `taskService.createTask()` instead of raw SQL inserts (but currently bypasses it). Note this for future cleanup.
    - `logAudit` — the local copy (lines 1190-1195). Import from shared `utils/audit.js` if R11 has extracted it, otherwise copy for now.
12. Import dependencies:
    ```js
    const { getDb } = require('../db/sqlite');
    const { randomUUID } = require('node:crypto');
    ```
13. Export: `createTasksFromGeneration`, `createTasksFromPlan`

### Step 3: Extract cost calculation to `server/services/costCalcService.js`

14. Create `server/services/costCalcService.js` (distinct from existing `costService.js` which handles external API cost fetching from Claude/Cursor/Codex)
15. Move from `orchestratorService.js`:
    - `calculateCost` (lines 833-837, 5 lines) — token count * price per token
    - `getModelPricing` (lines 839-865, 27 lines) — reads `openclaw.json` config for model pricing data
    - `getProjectCostSummary` (lines 867-899, 33 lines) — aggregates cost data for a project from `task_run_attempts`
16. Import dependencies:
    ```js
    const { getDb } = require('../db/sqlite');
    const serviceConfigService = require('./serviceConfigService');
    ```
17. Export: `calculateCost`, `getModelPricing`, `getProjectCostSummary`
18. Update `orchestratorService.js` to re-export for backward compatibility:
    ```js
    const { calculateCost, getModelPricing, getProjectCostSummary } = require('./costCalcService');
    module.exports.calculateCost = calculateCost;
    module.exports.getModelPricing = getModelPricing;
    module.exports.getProjectCostSummary = getProjectCostSummary;
    ```
19. Update `taskRunnerService.js` (or `cliTaskRunner.js` after R30): it calls `orchestratorService.calculateCost()` — can now import directly from `costCalcService`:
    ```js
    const { calculateCost } = require('./costCalcService');
    ```

### Step 4: Clarify deliverable review ownership

20. `reviewDeliverable` (lines 711-815, 105 lines) has 5+ responsibilities:
    - Fetches deliverable and task data
    - Updates deliverable status (approved/rejected)
    - Creates revision tasks on rejection
    - Updates task status
    - Triggers auto-advance via `gateService.directAdvance()`
    - Logs audit entries
21. For now, keep `reviewDeliverable` in `orchestratorService.js` — it is core orchestration logic. Mark the auto-task-creation and auto-advance side effects with `// TODO: R39 — extract to dedicated handler` comments.
22. The `createDeliverable` function (lines 584-674, 91 lines) also has the auto-advance gate logic (lines 646-672) as a side effect. Add a comment marking this for future extraction:
    ```js
    // TODO: R39 — auto-advance side effect should be event-driven, not inline
    ```

### Step 5: Resolve bidirectional dependency with taskRunnerService

23. The bidirectional dependency exists because:
    - `taskRunnerService` imports from `orchestratorService`: `buildTaskPrompt`, `buildCliTaskPrompt`, `createDeliverable`, `processEngineeringCompletion`, `calculateCost`, `reviewDeliverable`
    - `orchestratorService` imports from `taskRunnerService`: (indirectly, through shared `MAX_VALIDATION_ATTEMPTS`)
24. After this refactor:
    - Prompt building moves to `prompts/taskPromptBuilder.js` — `taskRunnerService` (or `cliTaskRunner.js`) imports from there directly
    - Cost calculation moves to `costCalcService.js` — `taskRunnerService` imports from there directly
    - `MAX_VALIDATION_ATTEMPTS` moves to `server/config.js` (done in R30)
    - `createDeliverable` and `processEngineeringCompletion` stay in `orchestratorService` — these are the remaining dependency from taskRunner -> orchestrator. This is acceptable (one-way).
25. Verify that `orchestratorService.js` has NO imports from `taskRunnerService.js` after the refactor. If any exist, refactor them out.

### Step 6: Clean up engineering completion functions

26. Keep these in `orchestratorService.js` (they are core orchestration):
    - `processEngineeringCompletion` (lines 1212-1291, 80 lines)
    - `approveEngineeringTask` (lines 1297-1318, 22 lines)
    - `rejectEngineeringTaskWithRevert` (lines 1324-1348, 25 lines)
    - `rejectEngineeringTaskWithNotes` (lines 1353-1370, 18 lines)
    - `setupProjectScaffolding` (lines 1376-1380, 5 lines)
27. Keep `assemblePlaybook` (lines 44-100, 57 lines) in `orchestratorService.js` — this is core responsibility
28. Keep `buildTaskPrompt` (lines 124-155, 32 lines) as a thin dispatcher in `orchestratorService.js` — it delegates to the extracted prompt builders
29. Keep `buildTaskGenerationPrompt` (lines 102-120) — small function for generation prompt

### Step 7: Update route-level imports

30. Update `server/index.js` (or `server/routes/orchestrator.js`):
    - `GET /api/orchestrator/costs/:id` (line 1452): now calls `costCalcService.getProjectCostSummary()` (or through orchestratorService re-export)
    - `GET /api/orchestrator/pricing/:model` (line 1457): now calls `costCalcService.getModelPricing()` (or through re-export)
    - `POST /api/orchestrator/create-tasks` (line 1389): now calls `planService.createTasksFromGeneration()` (or through re-export)
31. Update `server/index.js` (or `server/routes/engineering.js`): no import changes needed — these still call orchestratorService directly

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/prompts/taskPromptBuilder.js` | `buildEngineeringPrompt`, `buildStandardPrompt`, `buildCliTaskPrompt` | ~320 |
| `server/services/planService.js` | `createTasksFromGeneration`, `createTasksFromPlan`, `parseProjectMetadata` | ~250 |
| `server/services/costCalcService.js` | `calculateCost`, `getModelPricing`, `getProjectCostSummary` | ~70 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/orchestratorService.js` | Remove ~590 lines (prompt builders, plan creation, cost calculation). Keep assemblePlaybook, buildTaskPrompt (dispatcher), createDeliverable, reviewDeliverable, engineering completion functions. Add re-exports from extracted modules for backward compat. Target: ~850 lines. |
| `server/services/taskRunnerService.js` (or `server/services/cliTaskRunner.js` after R30) | Update `calculateCost` import to `costCalcService`. Update prompt builder imports to `prompts/taskPromptBuilder`. |
| `server/index.js` (or `server/routes/orchestrator.js`) | Update imports for cost and plan endpoints if not using re-exports |
| `server/config.js` | Ensure `MAX_VALIDATION_ATTEMPTS = 3` is here (from R30) |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Task prompt generation works for all task types (`GET /api/orchestrator/task-prompt/:id`)
- [ ] Engineering prompt includes: brief, playbook, deliverables, stage context, validation rules
- [ ] Standard prompt includes: brief, playbook, stage-specific instructions
- [ ] CLI task prompt variant works correctly
- [ ] Task creation from generation works (`POST /api/orchestrator/create-tasks`)
- [ ] Task creation from plan works (used during spec → design pipeline)
- [ ] Cost calculation returns correct values for all supported models
- [ ] Project cost summary aggregates correctly (`GET /api/orchestrator/costs/:id`)
- [ ] Model pricing lookup works (`GET /api/orchestrator/pricing/:model`)
- [ ] Deliverable creation with auto-advance still works
- [ ] Deliverable review (approve/reject) still works
- [ ] Engineering completion flow works (processEngineeringCompletion → approve/reject)
- [ ] No circular dependency between taskRunnerService and orchestratorService
- [ ] `assemblePlaybook` still correctly builds playbook from departments + project config

## Notes
- `orchestratorService.js` at ~850 lines after this refactor is still above the 700-line hard cap. Further reduction depends on R39 (extracting deliverable review side effects) and potentially moving `createDeliverable` (91 lines) to a `deliverableService.js`. This is acceptable as a Phase 3 intermediate state.
- The re-exports from `orchestratorService.js` are a backward-compatibility bridge. New code should import directly from the extracted modules. Add a `// @deprecated — import from prompts/taskPromptBuilder instead` comment on each re-export.
- `createTasksFromPlan` (137 lines) creates tasks with raw `INSERT INTO tasks` SQL instead of using `taskService.createTask()`. This is a known issue (audit Section 6.3) but should NOT be fixed in this ticket — it requires careful testing of sort order assignment, dependency linking, and stage assignment that `taskService.createTask()` may not support. File a follow-up.
- `buildEngineeringPrompt` (144 lines) and `buildStandardPrompt` (124 lines) both read from the database extensively. When moving to `prompts/taskPromptBuilder.js`, keep the DB reads inline for now. A future refactor could have the orchestrator fetch data and pass it to pure prompt-building functions.
- The auto-advance logic inside `createDeliverable` (lines 646-672) calls `gateService.directAdvance()` as a fire-and-forget `.catch()` (line 668 in audit). This is a known silent failure pattern. Do not fix it here; R39 should address it with proper event-driven advancement.
- `costCalcService.js` is intentionally separate from the existing `costService.js`. The naming distinction: `costCalcService` calculates costs from token usage; `costService` fetches external billing/credit data from Claude/Cursor/Codex APIs.
