# Pipeline — Full Flow Audit

## Overview

Pipeline execution runs all tasks sequentially across stages. Triggered via `POST /api/projects/:id/pipeline/start` with a `fromStage` parameter.

---

## Pre-Flight Validation (index.js → API layer)

| Check | What it does | Failure response |
|-------|-------------|-----------------|
| `fromStage` provided | Body validation | 400 |
| No running pipeline | `SELECT ... pipeline_runs WHERE status = 'running'` | 409 |
| No active task | `SELECT ... WHERE status = 'in_progress'` | 409 |

⚠️ **Issue P1 — No stage validation at API layer:** The API doesn't validate that `fromStage` is a valid stage name. `runPipeline()` does this check, but the error would be thrown in the fire-and-forget `.catch()` — the frontend already got a 202 OK. The user sees "Pipeline started" but it immediately fails silently. **Fix:** Add `STAGE_ORDER.includes(fromStage)` check before the 202 response.

⚠️ **Issue P2 — No task existence check:** The API doesn't verify there are any queued tasks in the pipeline. If all tasks are `done`, the pipeline starts, skips every stage, and completes — which is correct but confusing. Not necessarily a bug, but the frontend should show feedback.

---

## Pipeline Initialization (taskRunnerService.js → `runPipeline()`)

1. **Duplicate guard:** Checks for running pipeline and active tasks (same as API)
2. Validates `fromStage` is in STAGE_ORDER
3. Creates `pipeline_runs` record with status `running`
4. Emits `pipeline_started` SSE event
5. Creates AbortController keyed as `pipeline:{projectId}`
6. Calls `executePipeline()`
7. Cleans up abort controller in `finally`

✅ **Finding:** Pipeline ID generation with `randomUUID()` is solid. No collision risk.

---

## Pipeline Stage Loop (`executePipeline()`)

For each stage from `startIdx` to end of STAGE_ORDER:

### 1. Update Current Stage
```js
UPDATE pipeline_runs SET current_stage = ?, ...
```

### 2. Auto-Approve Gate Check

For stages beyond the starting stage (not the first one):
- If `isAutoApproval(projectId, stage)` returns false → **pause pipeline**
- Exception: `qaAutoResume` flag skips the gate check when looping back from QA auto-resume

```
Pipeline paused → status = 'paused', reason = 'Manual review required'
```

✅ **Finding:** The `qaAutoResume` flag is correctly implemented — when QA creates fix tasks and auto-resumes, the build stage gate is skipped because the CEO already approved that setting.

⚠️ **Issue P3 — Gate check skips first stage unconditionally:** If you start a pipeline from `build` but the project is at `design` stage, the pipeline runs build tasks without checking whether build-stage approval is needed. This is by design (the user explicitly chose to start from that stage), but there's no validation that the project stage matches or is past the requested stage.

### 3. Fetch Queued Tasks

```sql
SELECT ... FROM tasks WHERE project_id = ? AND stage = ? AND status IN ('queued', 'manual_in_progress')
ORDER BY sort_order ASC, created_at ASC
```

- If no queued tasks → emit `stage_skipped`, continue to next stage
- Otherwise → proceed with task execution

⚠️ **Issue P4 — `manual_in_progress` included in fetch but pauses immediately:** Tasks with `manual_in_progress` status are fetched, but when the loop reaches them, it checks `freshTask.status === 'manual_in_progress'` and pauses the pipeline. This is intentional behavior, but the initial query could be more efficient by checking for manual tasks first before entering the task loop.

### 4. Pre-Flight: Manual Work Ingestion

Before creating a stage branch:
```js
await ingestManualWorkFile(projectId)
```
- Reads `.ps-manual-work.md` from project root
- Creates retrospective tasks marked as `done`
- Deletes the file and commits deletion

✅ **Finding:** Good design — captures manual CEO work before automated pipeline runs.

### 5. Branch Strategy

- Check for existing stage branch (`findActiveStageBranch`)
- If none exists → `createStageBranch(projectId, stage)` — creates `ps/{stage}/{project-slug}` from main
- If exists → reuse (resumed pipeline)

✅ **Finding:** Correct. Resumed pipelines don't create duplicate branches.

---

## Pipeline Task Loop

For each task in the stage:

### Step 1: Update Pipeline State
```js
UPDATE pipeline_runs SET current_task_id = ?, ...
```

### Step 2: Manual Task Check
If task is `manual_in_progress` → **pause pipeline** immediately.

### Step 3: Wireframe Mode Check
If task is a wireframe and wireframe mode is `off`:
- Skip task (mark as `done`)
- Increment `tasksCompleted`
- Continue to next task

### Step 4: Start Task
- `startTask(task.id)` — transitions `queued → in_progress`
- If this fails (e.g., another task already active) → **error pipeline**, return

### Step 5: Clean Stale Attempts
```js
DELETE FROM task_run_attempts WHERE task_id = ?
```

### Step 6: Execute Task
- Store task abort controller (shares pipeline's controller)
- `await executeTask(task.id, projectId, abortController)`
- If `executeTask` throws → check if task is blocked

### Step 7: Post-Execution Status Check

This is the **most critical part** of the pipeline — it determines what happens next.

| Final Status | Pipeline Action |
|-------------|-----------------|
| `queued` | **Error pipeline** — task reverted (gateway error, timeout, abort) |
| `in_progress` | Mark task `blocked`, then handle as blocked |
| `validating` | Mark task `blocked`, then handle as blocked |
| `blocked` | Check auto-retry → if exhausted or disabled, **error pipeline** |
| `review` / `pending_review` | **Pause pipeline** — CEO must review |
| `done` | ✅ Continue to next task |
| Any other status | **Error pipeline** — unexpected |

⚠️ **Issue P5 — `queued` after execution kills the pipeline:** When a task reverts to `queued` (e.g., gateway error), the pipeline errors out with `"Task failed (reverted to queued)"`. This is correct for single failures, but it means ANY transient error kills the pipeline immediately. There's no pipeline-level retry — only the task-level retry within `executeTask()` and the auto-retry after.

⚠️ **Issue P6 — Double blocked detection:** When a task ends up `in_progress` or `validating` after execution, the code marks it `blocked`:
```js
if (finalStatus === 'in_progress' || finalStatus === 'validating') {
  transitionTask(task.id, 'blocked')
}
```
Then the next `if` block checks:
```js
if (finalStatus === 'blocked' || finalStatus === 'in_progress' || finalStatus === 'validating') {
```
This is correct but relies on checking the **original** `finalStatus` variable, not the updated DB status. If `transitionTask` fails (invalid transition), the task stays in its original status and the pipeline errors anyway. This works but is fragile.

### Step 8: Auto-Retry (Pipeline Context)

When a task is blocked and auto-retry is enabled:

1. Count attempts, calculate retry cycles
2. If under max → `resetTask()` + `startTask()` + `executeTask()`
3. If retry succeeds → check final status:
   - `done` → continue
   - `review`/`pending_review` → **pause pipeline**
4. If retry fails → **error pipeline**

⚠️ **Issue P7 — Pipeline auto-retry differs from manual run auto-retry:** In `runTask()`, auto-retry uses `runTask(taskId, { _isRetry: true })` which goes through the full `runTask` flow. In the pipeline, auto-retry calls `resetTask()` + `startTask()` + `executeTask()` directly. The pipeline version:
- Doesn't call `clearTaskStatusReason()`
- Manually calls `startTask()` instead of letting `runTask()` do it
- Doesn't clean stale `task_run_attempts` (though `resetTask()` does this)
- Uses a different retry counting method (`Math.ceil(attemptCount / 3)`)

This works but the two auto-retry paths are divergent — a bug fix in one won't apply to the other.

### Step 9: QA Bug Routing

After a QA task in the `test` stage completes:

1. `processQaCompletion(projectId, taskId, projectPath)`
2. Reads QA report from disk, parses recommendation

| QA Recommendation | Routing Setting | Pipeline Action |
|-------------------|----------------|-----------------|
| Ship ✅ | any | Continue + `directAdvance()` |
| Fix Required 🟡 | `pause` | Create fix tasks + re-test task → **pause pipeline** |
| Fix Required 🟡 | `auto` | Create fix tasks + re-test task → **loop back to build** |
| Block 🔴 | `pause` | Create fix tasks → **pause pipeline** |
| Block 🔴 | `auto` | Create fix tasks → **loop back to build** |
| Unknown | any | **Pause pipeline** |
| No report | any | **Pause pipeline** |
| Max rounds (3) | any | **Pause pipeline** |

**Build loop-back mechanism:**
```js
qaAutoResume = true
si = STAGE_ORDER.indexOf('build') - 1  // -1 because for-loop will ++
break  // break task loop → stage loop continues from build
```

✅ **Finding:** Elegant loop-back mechanism. The `qaAutoResume` flag correctly skips the build stage gate check.

⚠️ **Issue P8 — Ship recommendation calls `directAdvance()` but it can silently fail:** After QA ships, the pipeline calls `directAdvance()` to advance the stage. If this fails, it's caught:
```js
catch (e) {
  console.error('[Pipeline] directAdvance after QA ship failed:', e.message)
  // Non-fatal — pipeline continues regardless
}
```
The pipeline continues to the next stage, but the project's `stage` field in the DB might not have advanced. This could cause the next stage's gate check to use stale data.

### Step 10: Task Completion

1. Increment `tasksCompleted`
2. Update `pipeline_runs.tasks_completed`
3. Inter-task delay (1 second)

---

## Pipeline Completion

After all stages processed:

**If aborted:**
```
pipeline_runs.status = 'cancelled'
Emit: pipeline_cancelled
```

**If completed:**
```
Calculate total cost from task_run_attempts
pipeline_runs.status = 'completed'
Emit: pipeline_complete (with tasksCompleted, totalCost, elapsed)
```

⚠️ **Issue P9 — Total cost calculation is project-wide, not pipeline-specific:** The cost query sums ALL `task_run_attempts` for the project, not just the ones from this pipeline run:
```sql
SELECT COALESCE(SUM(tra.cost_usd), 0) as total_cost
FROM task_run_attempts tra
JOIN tasks t ON t.id = tra.task_id
WHERE t.project_id = ?
```
This means if you run multiple pipelines, the total cost of the latest one includes costs from all previous runs. The `task_run_attempts` are cleaned before each task execution, but completed tasks from prior runs still have attempts in the DB.

---

## Pipeline Cancel

`cancelPipeline(projectId)`:

1. Find most recent pipeline run for project
2. If not found → `{ cancelled: false, actualStatus: 'none' }`
3. If already terminal (completed/cancelled/error) → `{ cancelled: false, actualStatus }`
4. Abort pipeline controller
5. Abort current task (via `abortTask`)
6. Update pipeline to `cancelled`

✅ **Finding:** The `actualStatus` return is smart — the frontend can sync its state even if the pipeline already finished between user click and server response.

⚠️ **Issue P10 — Cancel doesn't handle `paused` status explicitly:** If a pipeline is `paused` (waiting for CEO review), the cancel endpoint checks `run.status !== 'running'` and returns `{ cancelled: false, actualStatus: 'paused' }`. The user can't cancel a paused pipeline — they can only resume it (by starting a new pipeline from the paused stage) or it stays paused forever. **This might be intentional** (paused = waiting for human, not cancellable), but it means old paused pipelines accumulate in the DB.

**Wait — checking sendBack:** `sendBack()` in gateService.js cancels non-terminal pipeline runs:
```js
UPDATE pipeline_runs SET status = 'cancelled' WHERE project_id = ? AND status IN ('running', 'paused')
```
So send-back does cancel paused pipelines. But there's no dedicated "cancel paused pipeline" action.

---

## Pipeline Resume

There is **no explicit "resume pipeline" endpoint**. To resume after a pause:

1. CEO approves the gate (advances project stage)
2. CEO starts a **new pipeline** from the next stage
3. The old pipeline stays `paused` in DB forever

⚠️ **Issue P11 — Paused pipelines never transition to completed:** When a pipeline pauses for gate approval, and the CEO approves and starts a new pipeline, the old pipeline stays `paused`. There's no cleanup. Over time, this means:
- `getPipelineStatus()` returns the most recent run (correct)
- But the DB accumulates paused runs with no terminal state
- The pipeline history (`/runs`) shows them as "paused" forever

**Exception:** `sendBack()` does cancel paused pipelines.

---

## SSE Events & Frontend Hydration

### SSE Stream
- Endpoint: `GET /api/pipeline/events?projectId=X`
- Events are pushed via `emitProgress()` to connected clients
- Also persisted to `pipeline_runs.log_json`

### Hydration on Mount
- `GET /api/projects/:id/pipeline/status` returns latest pipeline run + task session keys
- Frontend uses this to reconstruct state after page refresh

✅ **Finding:** Dual persistence (SSE + DB log) ensures no data loss on disconnect.

⚠️ **Issue P12 — SSE reconnection gap:** If the frontend disconnects and reconnects, it gets a new SSE stream. Events emitted during the disconnect are lost (SSE is stateless). The frontend mitigates this by hydrating from `getPipelineStatus()` on mount, but events during the gap (like validation progress) might not be shown. The `log_json` in the DB has them, but the frontend doesn't poll it.

---

## Restart Recovery

`recoverRunningPipelines()` — called once on backend start:

1. Find all `pipeline_runs` with status `running`
2. For each:
   - If no `current_task_id` → mark as `error`
   - If current task has a session key → check chat history for completion
   - If completed → capture deliverable, mark pipeline `paused`
   - If not completed → mark pipeline `error`, reset task to `queued`

✅ **Finding:** Good crash recovery. Tasks aren't lost.

⚠️ **Issue P13 — Recovery only checks OC gateway history, not CLI:** The recovery check uses `checkHistoryForCompletion(sessionKey)` which queries gateway chat history. If the task was running via CLI engine (Claude Code/Cursor), the session key starts with `cli:` and there's no chat history to check. The task would be reset to `queued` and the pipeline marked as `error`, even if the CLI engine completed successfully and committed changes. **Partial mitigation:** The git changes would still be on disk. A manual `git log` check could catch this.

---

## Summary of Issues

| ID | Severity | Description |
|----|----------|-------------|
| P1 | Medium | Invalid `fromStage` accepted at API layer → silent pipeline failure |
| P2 | Low | No feedback when pipeline has no queued tasks |
| P3 | Low | No validation that project stage matches/allows requested fromStage |
| P4 | Low | `manual_in_progress` tasks fetched then immediately cause pause |
| P5 | Medium | Any transient error (task → queued) kills entire pipeline |
| P6 | Low | Double blocked detection relies on stale variable (works but fragile) |
| P7 | Medium | Pipeline auto-retry diverges from manual run auto-retry |
| P8 | Low | `directAdvance()` failure after QA ship is silently ignored |
| P9 | Medium | Pipeline total cost calculation is project-wide, not run-specific |
| P10 | Low | No way to cancel a paused pipeline from UI |
| P11 | Medium | Paused pipelines never reach terminal state |
| P12 | Low | SSE reconnection gap — events during disconnect lost |
| P13 | Medium | Restart recovery doesn't handle CLI engine tasks |
