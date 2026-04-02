# Manual Run Task — Full Flow Audit

## Overview

Manual "Run Task" is triggered from the frontend on a single queued task. The API endpoint is `POST /api/tasks/:id/run`.

---

## Pre-Flight Validation (index.js → API layer)

Before any execution starts, the API performs **synchronous validation**:

| Check | What it does | Failure response |
|-------|-------------|-----------------|
| Task exists | `getTask(taskId)` | 404 |
| No running pipeline | `SELECT ... pipeline_runs WHERE status = 'running'` | 409 |
| No active task | `SELECT ... tasks WHERE status = 'in_progress'` | 409 |
| Task is queued | `task.status !== 'queued'` | 409 |
| Preceding tasks done | `SELECT ... WHERE sort_order < X AND status NOT IN ('done', 'skipped')` | 409 |

✅ **Finding:** Solid guard rails. All critical state checks happen synchronously before the 202 response.

⚠️ **Issue M1 — Race condition window:** After 202 is returned but before `runTask()` calls `startTask()`, another request could also pass validation. `startTask()` has its own concurrent guard (`getActiveTask`), but the first request to call it wins — the second would throw, and the error is caught by `.catch()` in the fire-and-forget pattern. The user wouldn't see this error in the UI. **Impact:** Low (unlikely with single user), but the frontend won't know the task didn't actually start.

⚠️ **Issue M2 — Sort order check doesn't account for `blocked` tasks:** The preceding task check only accepts `done` or `skipped`. If a preceding task is `blocked`, the current task can't be manually run either — but the error message says it's about "approval", which is misleading. A blocked task needs reset, not approval.

---

## Task Execution Flow (taskRunnerService.js → `runTask()`)

### Step 1: runTask()

1. `getTask(taskId)` — re-reads task from DB
2. Checks no running pipeline for this project (**duplicates** the API check)
3. `startTask(taskId)` — transitions `queued → in_progress`, checks no concurrent task
4. Clears `status_reason`
5. **Deletes all old `task_run_attempts`** for this task — clean slate
6. Creates `AbortController`, stores in `activeAbortControllers` map keyed by taskId
7. Calls `executeTask(taskId, projectId, abortController)`
8. Cleans up abort controller from map in `finally` block

### Step 2: executeTask()

1. Reads execution settings (timeout config)
2. Sets up configurable activity-based timeout (resets on each activity event)
3. Stores `_resetTimeout` on the AbortController for cross-function access
4. Calls `executeTaskInner()`
5. Clears timeout in `finally` block

### Step 3: executeTaskInner()

**Engine resolution:**
1. Gets project from DB
2. Resolves engine: `resolveStageEngine()` → `getEffectiveEngine()`
3. Determines if it's an engineering build task or QA task

**Routing:**

| Engine | Task Type | Handler |
|--------|----------|---------|
| `claude-code` / `cursor` | engineering + build | `runCliEngineeringTask()` |
| `claude-code` / `cursor` | any other | `runCliGenericTask()` |
| `openclaw` | engineering + build | `runEngineeringTaskWithValidation()` |
| `openclaw` | QA | `runQaTaskWithValidation()` |
| `openclaw` | anything else | `runStandardTask()` |

✅ **Finding:** Clear routing logic, all paths covered.

---

## Engine-Specific Execution Paths

### Path A: OC Gateway — Standard Task (`runStandardTask`)

**Loop:** Up to 3 attempts (MAX_VALIDATION_ATTEMPTS).

Each iteration:
1. Check abort signal → transition to `queued`, emit `task_cancelled`
2. Record attempt start
3. `sendWithStallDetection()` — sends prompt, handles nudging (up to 2 nudges if no TASK_COMPLETE marker)
4. On `Aborted` error → record attempt as aborted, transition to `queued`, emit cancel
5. On other error → record attempt as failed, transition to `queued`, emit failure
6. Check for TASK_COMPLETE marker in response or chat history
7. Run `validateDeliverable()` — content checks per stage/department
8. If validation fails and attempts remain → send feedback as next prompt, continue loop
9. If validation passes (or max attempts reached) → `captureDeliverable()`

**captureDeliverable():**
1. Strips TASK_COMPLETE marker
2. Gets cumulative usage
3. Extracts file paths from response
4. Calls `createDeliverable()` (orchestratorService)
5. If deliverable creation fails → saves recovery file, transitions to `blocked`

✅ **Finding:** Solid error handling. Each failure path has a defined outcome.

⚠️ **Issue M3 — Standard task failures go to `queued`, not `blocked`:** When `sendWithStallDetection()` returns an error, or the agent fails to produce TASK_COMPLETE after all attempts, the task transitions back to `queued`. This means it can be re-run immediately. For engineering tasks, failures go to `blocked`. The inconsistency means standard tasks silently reset — the user might not realize they failed. **Recommendation:** Consider using `blocked` for standard tasks too when they fail after max attempts, or at least use `status_reason` to explain what happened.

### Path B: OC Gateway — Engineering Task (`runEngineeringTaskWithValidation`)

**Loop:** Up to 3 attempts.

Each iteration:
1. Check abort → `queued` + cancel
2. First attempt: uses initial prompt. Subsequent: uses validation feedback
3. Record attempt, send via `sendWithStallDetection()`
4. On Aborted → `queued` + cancel
5. On error → `queued` + failure
6. Check TASK_COMPLETE marker
7. Create deliverable with cumulative tokens
8. Sync `validation_attempts` in DB
9. Run `processEngineeringCompletion()` — filesystem validation + git commit
10. If passed → emit `task_validated` + `task_complete`, return
11. If blocked or max attempts → emit `task_blocked`, return
12. If failed with retries remaining → delete deliverable, reset status to `in_progress`, continue

✅ **Finding:** Well-structured. Deliverable deletion before retry prevents duplicates.

⚠️ **Issue M4 — Attempt counting mismatch:** The loop uses `attempt` (1-indexed), but `sendWithStallDetection` internally uses its own nudge counter. A single "attempt" can involve multiple HTTP requests (initial + up to 2 nudges). This is correct behavior (nudges are within an attempt), but the recorded `attempt` number doesn't fully capture the cost. Token tracking via `recordAttemptEnd` only captures the initial send, not the nudges within `sendWithStallDetection`. **Wait — actually, `sendWithStallDetection` aggregates `totalUsage` across nudges and returns it.** So this is correct. ✅

### Path C: CLI Engine — Engineering Task (`runCliEngineeringTask`)

**Pre-flight:**
1. Check engine availability (binary exists)
2. Check engine auth (API key valid)
3. Either check fails → `blocked` with reason

**Loop:** Up to 3 attempts.

Each iteration:
1. Check abort → `queued` + cancel
2. On retry → `discardChanges(projectPath, baselineHash)` to restore clean state
3. Write system prompt / Cursor rules
4. Spawn CLI engine process
5. Clean up temp files
6. Handle abort → `queued`
7. Handle rate limit → `queued` + reason
8. Handle auth error → `blocked`
9. Handle timeout with partial work detection
10. Handle other errors → retry or `blocked` after max
11. Check for git changes (no changes = failure)
12. Create deliverable
13. Run `processEngineeringCompletion()` — validation + git commit
14. If passed → emit complete
15. If failed with retries → attempt **session resume** for Claude Code
16. Resume validation loop (create new deliverable, re-validate)
17. Resume failure → revert everything, `blocked`

✅ **Finding:** Comprehensive error handling with partial work detection.

⚠️ **Issue M5 — Resume increments attempt beyond MAX_VALIDATION_ATTEMPTS:** When Claude Code resume happens at attempt 2, it writes `attempt + 1 = 3` as the next attempt. But the outer for-loop has already used iteration 2. The resume effectively runs as attempt 3, and the for-loop won't iterate again. This is actually fine — the resume IS the last chance. But it's confusing code-wise because the loop variable `attempt` and the recorded attempt count diverge.

⚠️ **Issue M6 — Non-Claude-Code engine resume fallback:** For Cursor (or when no sessionId), the code falls through to:
```js
dbInner.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').run(taskId)
dbInner.prepare("UPDATE tasks SET status = 'in_progress', ...").run(taskId)
```
Then the outer for-loop continues. This means Cursor gets a full retry (discard + fresh run), which is correct. But the deliverable deletion + status reset is done manually, bypassing `transitionTask()`. This skips audit logging for the status change.

### Path D: CLI Engine — Generic Task (`runCliGenericTask`)

Single attempt only — no validation loop, no retry.

1. Pre-flight (availability + auth)
2. Write system prompt / rules
3. Spawn CLI engine
4. Handle errors (abort, rate limit, generic error → `blocked`)
5. Create deliverable → emit `task_complete`
6. Deliverable creation failure → `blocked`

⚠️ **Issue M7 — No retry for generic CLI tasks:** If a non-engineering CLI task fails or produces no output, it immediately goes to `blocked`. Engineering tasks get 3 attempts. This seems intentional (non-engineering tasks are simpler), but there's no retry at all — even for transient failures like timeouts.

### Path E: OC Gateway — QA Task (`runQaTaskWithValidation`)

Similar to standard task but with QA-specific features:

1. Optionally runs project tests first and injects results into prompt
2. Standard send + nudge loop (up to 3 attempts)
3. Validates QA report on disk using `validateQaReport()`
4. Checks: recommendation line valid, BUG_FIXES block present if needed
5. On validation failure → sends targeted feedback for agent to fix report

✅ **Finding:** QA-specific validation is thorough.

---

## Auto-Retry (runTask only, not pipeline)

After `executeTask()` completes, `runTask()` checks:
1. Is `_isRetry` flag set? (prevents infinite recursion)
2. Is auto-retry enabled in execution settings?
3. Did the task end up `blocked`?
4. Have we exceeded `auto_retry_max`?

If all conditions met:
1. `resetTask(taskId)` — archives deliverable, resets to queued
2. `runTask(taskId, { _isRetry: true })` — recursive call

⚠️ **Issue M8 — Auto-retry cycle counting is fragile:** The cycle count is calculated from `task_run_attempts` using a convoluted query:
```js
SELECT COUNT(DISTINCT CASE WHEN session_key NOT LIKE ? THEN 1 END) as fresh_cycles
```
This tries to count non-resume attempts, but the `CASE WHEN ... THEN 1 END` always returns 1 when true, so `COUNT(DISTINCT ...)` will always be 0 or 1. The `Math.ceil()` then gives 1. **This means auto-retry will always think it's on cycle 1**, and will retry up to `auto_retry_max` times if the task keeps failing. Each retry calls `resetTask()` which deletes all `task_run_attempts`, so the count resets. The recursion guard `_isRetry` prevents infinite recursion within a single call chain, but multiple retries happen because `resetTask` + `runTask` start fresh.

**Actually, let me re-read:** The `_isRetry` flag is checked, and if set, auto-retry is skipped entirely. So auto-retry only runs once per manual `runTask()` call. If the retry also fails, it won't retry again. This is correct but the cycle counting code is still misleading/unused effectively.

---

## Abort / Stop Task

`abortTask(taskId)`:
1. Gets AbortController from map, calls `.abort()`
2. Checks if task is `in_progress` or `validating`
3. For CLI tasks: `discardChanges()` to revert file changes
4. For OC tasks: `abortChat()` via gateway WS
5. Deletes `task_run_attempts`
6. Transitions to `queued`
7. Emits `task_cancelled`

✅ **Finding:** Clean abort with proper cleanup.

⚠️ **Issue M9 — Abort controller might not exist:** If the task is marked `in_progress` in the DB but the process crashed, `activeAbortControllers` won't have an entry. The `controller.abort()` is guarded (`if (controller)`), and the rest of the cleanup still runs. This is fine — it's a fallback for crash recovery. But the OC `abortChat()` call depends on `lastAttempt.session_key`, which might not exist if attempts were deleted by a previous reset.

---

## Reset Task

`resetTask(taskId)` (taskResetService.js):

1. **Guard:** Blocks if task is `in_progress` or `validating`
2. **Guard:** Blocks if another task in the project is running
3. For engineering tasks: finds commit hash from audit log, runs `gitRevertTaskCommit()`
4. For non-engineering tasks: renames output files with `.archived-` suffix
5. Archives deliverable (soft-delete via `archived_at`)
6. Deletes `task_run_attempts`
7. Deletes CLI transcripts
8. Resets task: `status = 'queued'`, `completed_at = NULL`, `validation_attempts = 0`
9. Audit logged

✅ **Finding:** Comprehensive reset with proper git cleanup.

⚠️ **Issue M10 — Reset doesn't clear `engine_override`:** If a task was claimed manually (`engine_override = 'manual'`) and then reset, the override persists. This could cause issues if the task is later run via the pipeline — it would still try to use the manual engine. **Wait — checking sendBack:** `sendBack()` does clear engine_override if it was 'manual':
```js
engine_override = CASE WHEN engine_override = 'manual' THEN NULL ELSE engine_override END
```
But `resetTask()` doesn't do this. If a user claims a task, then resets it (without sendBack), the override persists.

---

## Status Transition Map (taskService.js)

```
queued → in_progress, manual_in_progress
in_progress → validating, review, blocked, queued
validating → in_progress, pending_review, blocked
pending_review → done, in_progress, queued
review → done, in_progress
blocked → queued, in_progress
manual_in_progress → done, queued
done → (terminal)
```

### What each manual run outcome maps to:

| Scenario | Final Status | Reversible? |
|----------|-------------|------------|
| Gateway error during send | `queued` | ✅ Auto-reverted |
| Agent aborted/stopped | `queued` | ✅ Auto-reverted |
| Agent timeout | `queued` | ✅ Auto-reverted |
| Rate limit (CLI) | `queued` | ✅ Auto-reverted |
| Auth error (CLI) | `blocked` | ✅ Via reset |
| No TASK_COMPLETE after max attempts | `queued` (standard) / `blocked` (engineering) | ✅ |
| Validation failed max times | `blocked` | ✅ Via reset |
| Deliverable creation failed | `blocked` | ✅ Via reset |
| Standard task success | `review` | CEO approves/rejects |
| Engineering success (auto-approve ON) | `done` | Via reset |
| Engineering success (auto-approve OFF) | `pending_review` | CEO approves/rejects |
| QA task success | `review` | CEO approves/rejects |

---

## Summary of Issues

| ID | Severity | Description |
|----|----------|-------------|
| M1 | Low | Race condition between 202 response and startTask() |
| M2 | Low | Preceding task check doesn't explain blocked tasks well |
| M3 | Medium | Standard task failures silently revert to queued (no blocked, no status_reason) |
| M4 | — | ~~Attempt counting~~ (verified correct) |
| M5 | Low | Resume attempt numbering is confusing but functionally correct |
| M6 | Low | Cursor retry path bypasses transitionTask() audit logging |
| M7 | Low | Generic CLI tasks have no retry at all |
| M8 | Medium | Auto-retry cycle counting query is broken (always returns 0 or 1) |
| M9 | Low | Abort fallback handles missing controller gracefully |
| M10 | Low | resetTask doesn't clear manual engine_override |
