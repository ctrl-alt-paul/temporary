# R13: Backend Route Through taskService

**Phase:** 1
**Effort:** M
**Risk:** Medium
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R29, R30, R31, R32, R33, R34

## Current State
- File(s):
  - `server/services/taskService.js` (293 lines) — canonical `createTask` and `transitionTask` functions
  - `server/services/gateService.js` (480 lines) — bypasses `createTask` at line 232 (README task), bypasses `transitionTask` in `sendBack`
  - `server/services/importService.js` (538 lines) — bypasses `createTask` at lines 409-427 (assessment + plan tasks)
  - `server/services/manualWorkService.js` (402 lines) — bypasses `createTask` at lines 128, 238; bypasses `transitionTask` in `claimTask`, `unclaimTask`, `completeManualTask`
  - `server/services/taskResetService.js` (207 lines) — bypasses `transitionTask` in `resetTask`
  - `server/services/qaBugRoutingService.js` (533 lines) — bypasses `createTask` at line 339; dual ownership of `project_stage_settings.qa_bug_routing` with stageSettingsService
  - `server/services/stageSettingsService.js` (334 lines) — also reads/writes `qa_bug_routing` field
- Violations: Backend audit Section 6.3 identifies 5 services bypassing `createTask` and 3 services bypassing `transitionTask` with raw SQL. Backend audit H6 identifies dual ownership of `qa_bug_routing` between qaBugRoutingService and stageSettingsService.

## What To Do

### Step 1: Audit current taskService API surface

Review `server/services/taskService.js` to understand the existing contract:

- `createTask(projectId, data)` — INSERT INTO tasks with randomUUID, audit log entry
- `transitionTask(taskId, newStatus, details)` — UPDATE tasks SET status, audit log entry, validates allowed transitions
- `startTask(taskId)` — transition to `in_progress`
- `getTask(taskId)` — SELECT by id
- `updateTask(taskId, fields)` — UPDATE specified fields
- `deleteTask(taskId)` — DELETE
- `getKanbanData()` — aggregate query

### Step 2: Extend taskService with missing transition methods

Add the following methods to `server/services/taskService.js` to cover the transitions that are currently done via raw SQL:

```js
/**
 * Claim a task for manual work. Sets status to manual_in_progress
 * and records the claimed_by field.
 */
function claimTask(taskId, claimedBy) {
  // Wraps: UPDATE tasks SET status = 'manual_in_progress', claimed_by = ?
  // Calls transitionTask internally + sets claimed_by
}

/**
 * Unclaim a manual task. Reverts to queued.
 */
function unclaimTask(taskId) {
  // Wraps: UPDATE tasks SET status = 'queued', claimed_by = NULL
  // Calls transitionTask internally + clears claimed_by
}

/**
 * Complete a manual task. Sets status to done.
 */
function completeManualTask(taskId) {
  // Wraps transitionTask(taskId, 'done', { manual: true })
}

/**
 * Reset a task to queued status. Clears runtime fields.
 */
function resetTask(taskId) {
  // Wraps transitionTask(taskId, 'queued') + clears started_at, cost_usd, etc.
}

/**
 * Send back tasks to queued (used by gate rejection).
 * @param {string[]} taskIds
 */
function sendBackTasks(taskIds) {
  // Batch transition: for each taskId, transitionTask(id, 'queued')
}
```

### Step 3: Route gateService through taskService

In `server/services/gateService.js`:

1. **Line 232 — `approveAdvancement` creates README task with raw INSERT:**
   - Replace with `taskService.createTask(projectId, { title: 'Update README', stage: nextStage, type: 'standard', sort_order: 0 })`
   - Add `const taskService = require('./taskService')` to imports

2. **`sendBack` function — resets tasks with raw UPDATE:**
   - Replace raw `UPDATE tasks SET status = 'queued'` with `taskService.sendBackTasks(taskIds)` (the new method from Step 2)
   - This ensures audit log entries are created for each transition

### Step 4: Route importService through taskService

In `server/services/importService.js`:

1. **Lines 409-427 — `importProject` creates assessment and plan tasks with raw INSERT:**
   - Replace each `db.prepare('INSERT INTO tasks...').run(...)` with `taskService.createTask(projectId, { title, stage, type, sort_order, ... })`
   - Add `const taskService = require('./taskService')` to imports
   - The current code creates tasks with `randomUUID()` for IDs — `taskService.createTask` already handles this

### Step 5: Route manualWorkService through taskService

In `server/services/manualWorkService.js`:

1. **Line 128 — `createRetroactiveTasks` creates tasks with raw INSERT:**
   - Replace with `taskService.createTask(projectId, { title, stage, type: 'manual', ... })`

2. **Line 238 — `ingestManualWorkFile` creates tasks with raw INSERT:**
   - Replace with `taskService.createTask(projectId, { title, stage, type: 'manual', ... })`

3. **`claimTask` — updates status with raw UPDATE:**
   - Replace with `taskService.claimTask(taskId, claimedBy)`

4. **`unclaimTask` — updates status with raw UPDATE:**
   - Replace with `taskService.unclaimTask(taskId)`

5. **`completeManualTask` — updates status with raw UPDATE:**
   - Replace with `taskService.completeManualTask(taskId)`

6. Add `const taskService = require('./taskService')` to imports.

### Step 6: Route taskResetService through taskService

In `server/services/taskResetService.js`:

1. **`resetTask` — sets status directly with raw UPDATE:**
   - Replace the status update portion with `taskService.resetTask(taskId)` (the new method from Step 2)
   - Keep the cleanup logic (deleting deliverables, attempts) in taskResetService — only the status transition moves to taskService
   - Alternatively, move the cleanup logic into `taskService.resetTask` itself if it makes sense for all reset callers

2. Add `const taskService = require('./taskService')` to imports if not already present.

### Step 7: Route qaBugRoutingService through taskService

In `server/services/qaBugRoutingService.js`:

1. **Line 339 — `createBugFixTasksAndRetest` creates tasks with raw INSERT:**
   - Replace with `taskService.createTask(projectId, { title, stage: 'build', type: 'engineering', ... })`

2. Add `const taskService = require('./taskService')` to imports.

### Step 8: Resolve qa_bug_routing dual ownership

Currently both `qaBugRoutingService.js` and `stageSettingsService.js` read/write the `project_stage_settings.qa_bug_routing` column (backend audit H6).

1. **Choose single owner:** `stageSettingsService` should own ALL `project_stage_settings` columns, including `qa_bug_routing`.
2. **In `stageSettingsService.js`:** Ensure `getQaBugRouting(projectId)` and `setQaBugRouting(projectId, value)` exist as exported functions. Check if they already exist — they may be part of `getStageSettings`/`updateStageSettings`.
3. **In `qaBugRoutingService.js`:** Replace all direct reads of `qa_bug_routing` from `project_stage_settings` with calls to `stageSettingsService.getQaBugRouting(projectId)` or read it from the settings object returned by `stageSettingsService.getStageSettings(projectId)`.
4. **In `index.js`:** The routes `GET/PUT /api/projects/:id/qa-routing` (lines 1848-1861) should delegate to `stageSettingsService` for the actual data access, with `qaBugRoutingService` only handling the business logic (processing QA results, deciding routing).

### Step 9: Verify transitionTask state machine

Review `taskService.transitionTask` to ensure it supports all the transitions that are currently done via raw SQL:

| From | To | Used By |
|------|----|---------|
| `queued` | `in_progress` | taskRunnerService (startTask) |
| `queued` | `manual_in_progress` | manualWorkService (claimTask) |
| `in_progress` | `validating` | taskRunnerService |
| `in_progress` | `blocked` | taskRunnerService |
| `in_progress` | `done` | taskRunnerService |
| `validating` | `pending_review` | orchestratorService |
| `validating` | `blocked` | orchestratorService |
| `validating` | `in_progress` | orchestratorService (retry) |
| `pending_review` | `done` | orchestratorService |
| `pending_review` | `in_progress` | orchestratorService (rejection retry) |
| `manual_in_progress` | `done` | manualWorkService (completeManualTask) |
| `manual_in_progress` | `queued` | manualWorkService (unclaimTask) |
| `blocked` | `queued` | taskResetService (resetTask) |
| `in_progress` | `queued` | taskResetService (resetTask) |
| `done` | `queued` | taskResetService (resetTask) |
| `*` | `queued` | gateService (sendBack) |

If any of these transitions are not in the allowed transition map, add them.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| (none) | | |

## Files Modified
| File | Change |
|------|--------|
| `server/services/taskService.js` | Add `claimTask`, `unclaimTask`, `completeManualTask`, `resetTask`, `sendBackTasks`; verify transition map covers all states |
| `server/services/gateService.js` | Replace raw task INSERT (line 232) with `taskService.createTask`; replace raw sendBack UPDATEs with `taskService.sendBackTasks` |
| `server/services/importService.js` | Replace raw task INSERTs (lines 409-427) with `taskService.createTask` |
| `server/services/manualWorkService.js` | Replace raw task INSERTs (lines 128, 238) and raw status UPDATEs in `claimTask`/`unclaimTask`/`completeManualTask` with taskService calls |
| `server/services/taskResetService.js` | Replace raw status UPDATE in `resetTask` with `taskService.resetTask` |
| `server/services/qaBugRoutingService.js` | Replace raw task INSERT (line 339) with `taskService.createTask`; replace direct `qa_bug_routing` reads with `stageSettingsService` calls |
| `server/services/stageSettingsService.js` | Add explicit `getQaBugRouting`/`setQaBugRouting` exports if not already present |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Pipeline execution creates tasks correctly (assessment, plan stages)
- [ ] Gate approval creates README task and transitions stage
- [ ] Gate send-back resets tasks to queued
- [ ] Manual work: claim, unclaim, complete all work correctly
- [ ] Task reset clears status and runtime fields
- [ ] Import project creates assessment and plan tasks
- [ ] QA bug routing creates bug fix tasks correctly
- [ ] QA routing config reads/writes work from both stageSettings UI and pipeline execution
- [ ] Audit log entries are created for all task transitions (no silent transitions)
- [ ] `grep -rn "INSERT INTO tasks" server/` returns only `server/services/taskService.js`
- [ ] No direct `UPDATE tasks SET status` outside of `taskService.js` (grep to verify)

## Notes
- **Circular dependency risk:** `taskResetService` is dynamically imported by `taskRunnerService` (see backend audit Section 3.1 dependencies). If `taskResetService` now imports `taskService`, and `taskService` is imported by `taskRunnerService`, check that no circular require chains form. Since `taskService` does not import `taskRunnerService`, this should be safe.
- **manualWorkService has the most changes** — 5 raw SQL operations need to be routed through taskService. Test manual work flows thoroughly: detect manual commits, claim task, do work, complete task.
- **transitionTask validation:** The existing `transitionTask` likely has an allowed transitions map. Adding all the transitions from the table above may require loosening it. Be precise: `sendBack` can reset from ANY status to `queued`, which is unusual. Consider whether `sendBackTasks` should bypass the transition map or whether `queued` should be reachable from all states.
- **qa_bug_routing dual ownership:** The core issue is that `qaBugRoutingService` reads `project_stage_settings.qa_bug_routing` to decide routing behavior, while `stageSettingsService` provides the CRUD API for it. The fix is read-only: `qaBugRoutingService` should read via `stageSettingsService` instead of direct SQL. It should NOT write the `qa_bug_routing` value — that is the user's configuration, not a runtime state.
- **Performance consideration:** `importService.importProject` creates multiple tasks in a loop (lines 409-427). Calling `taskService.createTask` per task means N separate INSERT statements instead of a batch. This is acceptable for the small task counts in play (typically 5-15 tasks per import), but if performance becomes an issue, add a `taskService.createTasks(projectId, tasksArray)` batch method later.
- This is Phase 1 Medium effort because it touches 7 service files and requires understanding the task state machine. The risk is Medium because incorrect transition routing could break pipeline execution. Test pipeline runs end-to-end after this change.
