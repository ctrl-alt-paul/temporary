# R30: Split Backend taskRunnerService.js

**Phase:** 3
**Effort:** L
**Risk:** High
**Dependencies:** R18
**Blocked by:** None
**Unblocks:** R32, R37

## Current State
- File(s): `server/services/taskRunnerService.js` (2,103 lines, 7 exported functions, 20 internal functions)
- Violations: Single file handling task execution, pipeline orchestration, SSE client management, CLI engineering tasks (453-line function), pipeline execution (339-line function), duplicate auto-retry logic at two levels (lines 307-350 AND 1714-1763), 3 copies of post-task-completion flow, 60+ raw `db.prepare()` calls, bidirectional dependency with orchestratorService, `MAX_VALIDATION_ATTEMPTS = 3` defined in both taskRunnerService and orchestratorService

## What To Do

### Step 1: Extract CLI task runners to `server/services/cliTaskRunner.js`

1. Create `server/services/cliTaskRunner.js`
2. Move `runCliEngineeringTask` (lines 738-1190, 453 lines) into the new file. This is the single most complex function in the codebase. It handles:
   - Engine availability/auth checks
   - System prompt writing
   - CLI spawning via `cliEngineService.spawnCliEngine()`
   - Output parsing and deliverable creation
   - Validation loops with retry
   - Resume logic for stalled tasks
   - Git discard/revert on failure
   - Cost calculation and attempt logging
3. Move `runCliGenericTask` (lines 1197-1358, 162 lines) into the same file. It shares significant structure with `runCliEngineeringTask`.
4. Move `runQaTaskWithValidation` (lines 1361-1466, 106 lines) — also a CLI-path function that runs QA report validation
5. Import dependencies into `cliTaskRunner.js`:
   ```js
   const cliEngineService = require('./cliEngineService');
   const orchestratorService = require('./orchestratorService');
   const validationService = require('./validationService');
   const { getDb } = require('../db/sqlite');
   ```
6. Export: `runCliEngineeringTask`, `runCliGenericTask`, `runQaTaskWithValidation`
7. Update `taskRunnerService.js` to import from `cliTaskRunner.js`:
   ```js
   const { runCliEngineeringTask, runCliGenericTask, runQaTaskWithValidation } = require('./cliTaskRunner');
   ```

### Step 2: Extract pipeline executor to `server/services/pipelineExecutor.js`

8. Create `server/services/pipelineExecutor.js`
9. Move `executePipeline` (lines 1544-1882, 339 lines) into the new file. It contains the full pipeline loop: iterating stages, checking auto-approval, fetching queued tasks, creating stage branches, executing tasks in order, handling post-execution states, QA routing.
10. Move pipeline status/cancel/recovery functions:
    - `cancelPipeline` (lines 1935-1962, 28 lines)
    - `getPipelineStatus` (lines 1969-1999, 31 lines)
    - `recoverRunningPipelines` (lines 2056-2103, 48 lines)
    - Recovery file saving logic (lines 2031-2048)
11. Move the `STAGE_ORDER` constant (used by `executePipeline`) into `pipelineExecutor.js`
12. Import dependencies into `pipelineExecutor.js`:
    ```js
    const taskService = require('./taskService');
    const stageSettingsService = require('./stageSettingsService');
    const qaBugRoutingService = require('./qaBugRoutingService');
    const gateService = require('./gateService');
    const githubService = require('./githubService');
    const manualWorkService = require('./manualWorkService');
    const { getDb } = require('../db/sqlite');
    ```
13. The `executePipeline` function calls `executeTask()` which remains in `taskRunnerService.js`. Pass it as a callback or import it:
    ```js
    // pipelineExecutor.js
    const { executeTask } = require('./taskRunnerService');
    ```
14. Export: `executePipeline`, `cancelPipeline`, `getPipelineStatus`, `recoverRunningPipelines`
15. Update `taskRunnerService.js`:
    - `runPipeline` (lines 1507-1539, 33 lines) stays in taskRunnerService as the entry point — it creates the pipeline_runs record and calls `executePipeline`
    - Import `executePipeline` from `pipelineExecutor`
    - Re-export `cancelPipeline`, `getPipelineStatus`, `recoverRunningPipelines` from pipelineExecutor for backward compatibility

### Step 3: Unify 3 copies of post-task-completion flow

16. Create a shared function `handleTaskCompletion(taskId, projectId, result, options)` in `taskRunnerService.js` (or a new `server/services/taskCompletionHandler.js` ~80 lines). The three copies are:
    - **Gateway-based** (lines 391-720): `runEngineeringTaskWithValidation` / `runStandardTask` — OC gateway path
    - **CLI engineering** (lines 748-1190 in `runCliEngineeringTask`): CLI engine path for engineering tasks
    - **CLI generic** (lines 1197-1358 in `runCliGenericTask`): CLI engine path for non-engineering tasks
17. The shared flow pattern is:
    ```
    createDeliverable(taskId, content) →
    runValidation(taskId) →
    if passed: task → pending_review or done
    if failed: retry or block
    handleAbort/cancel check →
    emitProgress(event)
    ```
18. Each caller provides engine-specific inputs (deliverable content, validation config) and the shared function handles the common orchestration. Use an options object for the divergent parts (e.g., `{ skipValidation, autoApprove, engineType }`).

### Step 4: Unify duplicate auto-retry logic

19. The two auto-retry implementations are:
    - **Single task retry** (lines 307-350 in `runTask`): Checks `auto_retry` setting, calls `taskResetService.resetTask()`, re-executes
    - **Pipeline retry** (lines 1714-1763 in `executePipeline`): Same pattern but with pipeline-specific error handling and max retry tracking
20. Extract a shared `attemptAutoRetry(taskId, projectId, retryCount, maxRetries)` function that:
    - Calls `taskResetService.resetTask(taskId)`
    - Returns `{ shouldRetry: boolean, newRetryCount: number }`
    - Leaves the actual re-execution to the caller (since single task vs pipeline have different execution paths)
21. Place this in `taskRunnerService.js` as an internal helper, or in `server/utils/retry.js` if it will be reused

### Step 5: Extract `sendWithStallDetection` to utility

22. `sendWithStallDetection` (lines 204-272, 69 lines) implements a stall detection + nudge loop for OC gateway streaming. Move to `server/utils/stallDetection.js` or keep in `taskRunnerService.js` as an internal function. It is only used by the gateway path, so keeping it is acceptable.

### Step 6: Resolve `MAX_VALIDATION_ATTEMPTS` duplication

23. `MAX_VALIDATION_ATTEMPTS = 3` is defined in both `taskRunnerService.js` and `orchestratorService.js`. Move to a shared location:
    - Option A: `server/config.js` as `module.exports.MAX_VALIDATION_ATTEMPTS = 3`
    - Option B: `orchestratorService.js` exports it and `taskRunnerService.js` imports it
    - Prefer Option A since it's a system-wide constant

### Step 7: Update imports in consuming files

24. Update `server/index.js` (or route files if R29 is done): `cancelPipeline`, `getPipelineStatus` now come from `pipelineExecutor` (re-exported through `taskRunnerService` for backward compat)
25. No other files import directly from `taskRunnerService` except `index.js` — the `addSseClient` export (lines 135-145) was extracted in R18

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/services/cliTaskRunner.js` | `runCliEngineeringTask`, `runCliGenericTask`, `runQaTaskWithValidation` | ~720 |
| `server/services/pipelineExecutor.js` | `executePipeline`, `cancelPipeline`, `getPipelineStatus`, `recoverRunningPipelines` | ~450 |
| `server/services/taskCompletionHandler.js` | Unified post-task-completion flow: deliverable creation, validation, status transitions | ~80 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/taskRunnerService.js` | Remove ~1,600 lines: CLI task runners, pipeline executor, completion handler, recovery. Retains `runTask`, `executeTask`, `executeTaskInner`, `runEngineeringTaskWithValidation`, `runStandardTask`, `sendWithStallDetection`, `runPipeline` (entry point), `abortTask`. Re-exports pipeline functions for backward compat. Add import of shared `MAX_VALIDATION_ATTEMPTS` from config. Target: ~500 lines. |
| `server/services/orchestratorService.js` | Remove local `MAX_VALIDATION_ATTEMPTS` definition, import from `server/config.js` |
| `server/config.js` | Add `MAX_VALIDATION_ATTEMPTS = 3` (create file if not done in R29) |
| `server/index.js` (or `server/routes/taskRunner.js`) | Update imports if needed — `cancelPipeline`, `getPipelineStatus` still available via `taskRunnerService` re-export |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Single task execution works end-to-end (both OC gateway and CLI engine paths)
- [ ] Pipeline execution works end-to-end (multi-stage, auto-approval, manual pause)
- [ ] Pipeline cancel works (`POST /api/projects/:id/pipeline/cancel`)
- [ ] Pipeline status returns correct state (`GET /api/projects/:id/pipeline/status`)
- [ ] Task abort works (`POST /api/tasks/:id/abort`)
- [ ] Auto-retry triggers correctly on task failure (both single task and pipeline contexts)
- [ ] SSE events emit correctly during task/pipeline execution (`task_started`, `task_complete`, `pipeline_complete`, etc.)
- [ ] Crash recovery restores running pipelines on server restart (`recoverRunningPipelines`)
- [ ] QA task routing works (pause/auto_resume/ship paths in pipeline)
- [ ] Engineering task validation loop works (validate -> retry -> pending_review)
- [ ] `MAX_VALIDATION_ATTEMPTS` is consistent (single source)

## Notes
- `runCliEngineeringTask` at 453 lines is the single most complex function in the codebase. When moving it to `cliTaskRunner.js`, do NOT attempt to refactor its internals in this ticket. Move it as-is first, then address internal complexity in a follow-up.
- The bidirectional dependency between `taskRunnerService` and `orchestratorService` is NOT fully resolved here. This refactor reduces the coupling by moving CLI task runners out, but the OC gateway path (`runEngineeringTaskWithValidation`, `runStandardTask`) still calls `orchestratorService.createDeliverable()` and `processEngineeringCompletion()`. Full decoupling is addressed in R32.
- `executeTask` (lines 360-400) and `executeTaskInner` (lines 402-483) remain in `taskRunnerService.js` as the routing layer that decides OC gateway vs CLI engine. `pipelineExecutor.js` imports `executeTask` from `taskRunnerService`, creating a one-way dependency (pipelineExecutor -> taskRunnerService).
- The `emitProgress` function is used extensively in all extracted files. It must be importable from wherever SSE management lives (R18 extracts it). Ensure the import path is `require('./sseManager')` or similar.
- The 3 copies of post-task-completion flow are not identical — they differ in: (a) how deliverable content is assembled, (b) whether validation is synchronous or asynchronous, (c) abort/cancel check timing. The unified `handleTaskCompletion` must accept these as parameters, not try to force them into one code path.
- Recovery file saving (lines 2031-2048) writes to disk so pipelines can resume after crash. This moves to `pipelineExecutor.js` alongside the recovery function that reads those files.
