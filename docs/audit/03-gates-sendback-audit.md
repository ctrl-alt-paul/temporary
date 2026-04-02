# Gates, Send Back & Status Transitions — Full Flow Audit

## Overview

Gates control stage advancement. Send-back reverses stages. This doc covers every gate path, send-back behavior, and status transition scenarios.

---

## Gate Advancement Flow

### 1. Request Advancement (`requestAdvancement`)

Validates requirements per stage:

| From Stage | Requirement |
|-----------|------------|
| spec | At least 1 done task |
| design | At least 1 done task |
| build | ALL build tasks must be done |
| test | At least 1 done task |
| launch | Always met |
| maintain/grow | No gate defined |

**Override:** CEO can force-advance with a rationale (min 10 chars).

Records request in `audit_log` with `pending: true`.

⚠️ **Issue G1 — Build stage requires ALL tasks done, others require only 1:** This is intentional (all engineering work must complete before testing), but it means a project with 10 spec tasks only needs 1 approved to advance to design. This could lead to incomplete specs being advanced.

### 2. Approve Advancement (`approveAdvancement`)

1. Find pending gate request from audit log
2. Branch strategy:
   - **New (branch exists):** squash-merge PS branch into main, tag for send-back, push to GitHub
   - **Legacy (no branch):** git commit + tag
3. Mark gate as resolved
4. Advance project stage
5. Auto-create README update task (at build→test and launch→maintain gates)

✅ **Finding:** Branch merge + push is well-handled. v1.0 tag at launch completion is a nice touch.

⚠️ **Issue G2 — Pending gate lookup uses `LIKE '%"pending":true%'`:** This JSON string search in audit_log is fragile. If any other field contains the string `"pending":true`, it would match. Better to use a dedicated status column or JSON_EXTRACT. Low risk in practice since audit_log metadata is controlled.

### 3. Reject Advancement (`rejectAdvancement`)

1. Find pending gate request
2. Require rejection reason (min 5 chars)
3. Mark as resolved with `resolved: 'rejected'`
4. Does NOT change project stage or task statuses

✅ **Finding:** Clean rejection — nothing changes except the gate record.

### 4. Direct Advance (`directAdvance`)

Used for auto-advancing when all stage tasks are done and auto-approval is on:

1. Validates same as `requestAdvancement`
2. Same branch merge + push logic
3. Advances project stage directly (no pending/approve cycle)
4. **Does NOT check auto-approval setting** — that's the caller's job

Called from:
- `createDeliverable()` in orchestratorService — when all stage tasks are done and auto-approve is on
- `executePipeline()` — after QA ships

⚠️ **Issue G3 — `directAdvance` race with pipeline:** When `createDeliverable()` triggers `directAdvance()`, it runs as an async `.then()`:
```js
directAdvance(project_id, 'Auto-advanced: all stage tasks complete')
  .then(advResult => { ... })
  .catch(e => console.error(...))
```
This is fire-and-forget. If a pipeline is running and calls `createDeliverable()`, the direct advance runs concurrently with the pipeline's stage loop. The pipeline might try to fetch tasks from the next stage before `directAdvance` has updated the project stage. In practice this is harmless because the pipeline fetches tasks by explicit stage name, not by project stage. But it means the project stage in DB and the pipeline's current stage can be briefly out of sync.

---

## Auto-Approval Logic (`createDeliverable` side effects)

When a deliverable is created:

1. Check if auto-approval is on for this stage
2. If yes → call `reviewDeliverable(id, 'approved', 'Auto-approved')` which:
   - Sets deliverable status to `approved`
   - Transitions task to `done`
   - For spec tasks: parses TASK_PLAN, creates tasks for future stages
   - For assessment tasks: applies PROJECT_META
   - Saves spec content to disk (if not already there)
3. Then checks if ALL stage tasks are now done
4. **Exception:** QA tasks are excluded from auto-advance (to allow bug routing)
5. If all done and not QA → `directAdvance()`

### Auto-Approve + Pipeline Interaction

The pipeline calls `executeTask()`, which eventually calls `createDeliverable()` in `captureDeliverable()` or `runEngineeringTaskWithValidation`.

When auto-approve is on:
- `createDeliverable()` auto-approves the deliverable
- The deliverable goes straight to `approved`, task to `done`
- `directAdvance()` fires if all stage tasks are done

When auto-approve is off:
- Deliverable is `pending_review` (engineering) or `review` (others)
- Pipeline checks post-execution status and sees `review`/`pending_review`
- Pipeline pauses for CEO review

✅ **Finding:** The QA exception is critical and correctly implemented. Without it, auto-advance would fire before bug routing runs.

⚠️ **Issue G4 — Spec auto-approve creates tasks during pipeline:** When spec tasks are auto-approved, `reviewDeliverable` calls `createTasksFromPlan()` which creates new tasks in the design/build/test stages. These new tasks won't be picked up by the current pipeline iteration because the pipeline fetches tasks at the start of each stage loop:
```js
const stageTasks = db.prepare("SELECT ... WHERE stage = ? AND status IN ('queued', 'manual_in_progress')").all(projectId, stage)
```
However, the code comment notes:
```js
// NOTE: New tasks created by spec plan go to OTHER stages (design, build, etc.)
// They'll be picked up when the pipeline enters those stages.
```
This is correct — spec tasks create tasks for future stages, which the pipeline will process when it reaches those stages. ✅

---

## Send Back (`sendBack`)

### Pre-Conditions
1. Project exists
2. Reason provided (min 5 chars)
3. No tasks currently running (`in_progress`, `validating`, `manual_in_progress`)
4. Not already at earliest stage (spec)

### Actions
1. **Cancel non-terminal pipelines:** Sets running/paused pipelines to `cancelled`
2. **Reset all tasks in current stage:**
   - Delete deliverables (hard delete)
   - Delete `task_run_attempts`
   - Delete CLI transcripts
   - Reset to `queued`, clear `completed_at`, `validation_attempts = 0`
   - **Clear manual `engine_override`** (but keep non-manual overrides)
3. **Branch strategy:**
   - If PS branch exists → delete it (main untouched)
   - If no branch (legacy) → `gitResetToGate()` (reset to previous gate tag)
4. **Move project stage backward** to previous stage

### What send-back does NOT do:
- Does NOT touch tasks in other stages
- Does NOT reset tasks that are `done` in other stages
- Does NOT remove the gate tag (for further send-back capability)

✅ **Finding:** Send-back is well-designed. Cancelling pipelines prevents conflicts.

⚠️ **Issue G5 — Send-back hard-deletes deliverables:** Unlike `resetTask()` which archives deliverables (`archived_at`), `sendBack()` hard-deletes them:
```js
db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(task.id)
```
This means deliverable content, costs, and review history are permanently lost. Consider using soft-delete (archive) like `resetTask()` does.

⚠️ **Issue G6 — Send-back doesn't check for blocked tasks:** If a task in the current stage is `blocked` (not running), send-back still resets it. This is correct behavior, but the guard only checks for `in_progress`/`validating`/`manual_in_progress`. A `blocked` task can be sent back without issues.

⚠️ **Issue G7 — Legacy git reset can fail silently:** When no branch exists, `sendBack` falls back to `gitResetToGate()`. If the gate tag doesn't exist (e.g., project never had a gate approval for that stage), the reset fails silently:
```js
catch (e) {
  console.error('[Gate] gitResetToGate failed:', e.message)
  // Non-fatal — DB state is already correct
}
```
The DB stage is still moved backward, but the git state might be inconsistent with the DB stage.

---

## Send Back at Every Stage

### From `design` → `spec`
- Design tasks reset (deliverables deleted, QA reports renamed/deleted)
- Project moves to spec stage
- Spec tasks remain `done` (their deliverables are untouched)
- To re-do spec, CEO would need to reset individual spec tasks

### From `build` → `design`
- Build tasks reset (engineering deliverables deleted, git changes reverted via branch delete)
- Project moves to design stage
- Design tasks remain `done`

### From `test` → `build`
- Test tasks reset (QA reports deleted)
- Project moves to build stage
- **Bug fix tasks in build stage are NOT affected** (they were created by QA routing and live in build stage)
- Build tasks remain `done`

⚠️ **Issue G8 — QA-created fix tasks survive send-back from test:** If QA found bugs and created fix tasks in the build stage, then the CEO sends back from test to build, the test-stage tasks are reset but the build-stage fix tasks remain. The CEO can then run the fix tasks from the build stage. This is arguably correct (the fixes are still needed), but it could be confusing — the fix tasks reference a QA report that was just deleted by the send-back.

### From `launch` → `test`
- Launch tasks reset (ops reports deleted, published URLs preserved in DB)
- Project moves to test stage

### From `maintain` → `launch`
- Maintain tasks reset
- Project moves to launch stage

---

## Deliverable Review Decisions

### Approve
1. Deliverable status → `approved`
2. Task status → `done`
3. **Spec approval:** Parses TASK_PLAN, creates tasks in future stages
4. **Assessment approval:** Extracts PROJECT_META, updates project record
5. Saves spec content to disk (if agent wrote inline)

### Reject / Revision Requested
1. Task status → `queued`
2. Deliverable is **hard-deleted** (not archived)

⚠️ **Issue G9 — Rejected deliverables are hard-deleted:** Same concern as send-back — `reviewDeliverable` with `rejected` or `revision_requested` does:
```js
db.prepare("UPDATE tasks SET status = 'queued', ...").run(del.task_id)
db.prepare('DELETE FROM task_deliverables WHERE id = ?').run(id)
```
The cost data, session keys, and review notes on the deliverable are permanently lost. The audit log captures the event, but the deliverable content is gone.

### Engineering-Specific Review

Three options for engineering pending_review tasks:

1. **Approve** (`/engineering/approve/:id`):
   - Git tags the commit
   - Task → `done`

2. **Reject with Revert** (`/engineering/reject-revert/:id`):
   - `gitRevertLast()` — reverts the most recent commit
   - Task → `queued`
   - Deliverable deleted

3. **Reject with Notes** (`/engineering/reject-notes/:id`):
   - Code stays on disk
   - Task → `in_progress` (agent can fix)
   - Deliverable deleted

⚠️ **Issue G10 — "Reject with notes" sets task to `in_progress` but nobody is listening:** When the CEO rejects an engineering task with notes, the task goes to `in_progress`. But there's no running pipeline or task runner to act on this. The task is `in_progress` with no active abort controller, no SSE listener, no execution loop. The CEO would need to manually trigger a re-run, but `runTask()` requires `queued` status. **The task is stuck in `in_progress` until manually reset.**

**Fix:** Either transition to `queued` (like reject-revert does) and let the CEO re-run, or transition to a new status like `needs_fix` that the pipeline can pick up.

---

## Status Transition Scenarios — Full Matrix

### Happy Path (Manual Run)
```
queued → in_progress → validating → pending_review → done
```

### Happy Path (Pipeline, Auto-Approve)
```
queued → in_progress → validating → pending_review → done (auto)
                                                     ↓
                                          directAdvance() fires
```

### Gateway Error (Manual Run)
```
queued → in_progress → queued (reverted)
```

### CLI Error (Manual Run)
```
queued → in_progress → blocked
```

### Validation Failure (Retry Available)
```
queued → in_progress → validating → in_progress (retry) → validating → pending_review → done
```

### Validation Failure (Max Retries)
```
queued → in_progress → validating → blocked
```

### Task Abort/Stop
```
queued → in_progress → queued (reverted, attempts deleted)
```

### Task Reset
```
(any non-running status) → queued (deliverable archived, git reverted)
```

### CEO Reject (Standard)
```
pending_review → queued (deliverable deleted)
review → queued (deliverable deleted)
```

### CEO Reject with Revert (Engineering)
```
pending_review → queued (git reverted, deliverable deleted)
```

### CEO Reject with Notes (Engineering)
```
pending_review → in_progress ⚠️ STUCK — see Issue G10
```

### Manual Claim
```
queued → manual_in_progress → done (manual completion)
```

### Manual Unclaim
```
manual_in_progress → queued
```

### Send Back
```
(all tasks in current stage) → queued (deliverables deleted, stage moved back)
```

### QA Bug Routing (Auto)
```
QA task: queued → in_progress → review → done
Fix tasks created in build stage
Pipeline loops back: build → test (new QA round)
```

### QA Bug Routing (Pause)
```
QA task: queued → in_progress → review → done
Fix tasks created in build stage
Pipeline paused — CEO resumes from build stage
```

---

## Cross-Cutting Concerns

### Concurrent Task Guard
- `getActiveTask(projectId)` checks for `in_progress`, `validating`, `manual_in_progress`
- Used by `startTask()` and `runTask()` API layer
- **Only one task per project can be active at a time**

### Pipeline vs Manual Run Guards
- Running pipeline blocks manual task runs (API check)
- Active task blocks pipeline start (API check)
- Pipeline tasks share the pipeline's abort controller

### Audit Logging
- All status transitions are logged via `logAudit()`
- Gate requests, approvals, rejections logged
- Deliverable creation and review logged
- But: some status changes bypass `transitionTask()` (CLI retry path, manual reset in pipeline)

---

## Summary of Issues

| ID | Severity | Description |
|----|----------|-------------|
| G1 | Low | Only 1 done task needed to advance spec/design (intentional but risky) |
| G2 | Low | Pending gate lookup uses fragile JSON string matching |
| G3 | Low | `directAdvance` race with pipeline (harmless in practice) |
| G4 | — | ~~Spec tasks during pipeline~~ (verified correct) |
| G5 | Medium | Send-back hard-deletes deliverables (loses cost/content data) |
| G6 | — | Send-back correctly handles blocked tasks |
| G7 | Low | Legacy git reset can fail silently |
| G8 | Low | QA fix tasks survive send-back from test (potentially confusing) |
| G9 | Medium | Rejected deliverables hard-deleted (loses data) |
| G10 | **High** | "Reject with notes" leaves task stuck in `in_progress` |
