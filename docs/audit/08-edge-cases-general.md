# Edge Cases & General Issues — Frontend Audit
**Focus:** Cross-cutting concerns, race conditions, UX gaps, and things that don't fit neatly into the other audit docs.

---

## Issues

### E1 🔴 HIGH — Race condition: `handleRunTask` response returns before SSE event delivery

**What happens:** The full sequence when clicking "Run":

1. `handleRunTask` sets `running = taskId` (local state → shows "Running…" on button)
2. `onManualRunStart()` calls `connectSse()` (async, not awaited)
3. `POST /api/tasks/:id/run` fires, backend validates and responds `202 Accepted`
4. Backend starts `taskRunner.runTask(taskId)` in background
5. `handleRunTask` gets the 202, calls `queryClient.invalidateQueries`
6. `handleRunTask.finally` sets `running = null`

Meanwhile, the backend:
- Calls `startTask(taskId)` → sets task status to `in_progress` in DB
- Calls `emitProgress(projectId, 'task_started', { ... })`

The React Query invalidation from step 5 triggers a refetch of `project-detail`. If this refetch completes before step 6, the task shows as `in_progress` in the data. But `running` is still `taskId` (hasn't hit finally yet). Then `running` gets set to `null`, and for ~200ms the task has `in_progress` status from the DB but the local `running` flag is gone. The Session button logic uses both:

```js
const taskRunning = task.status === 'in_progress' || running === task.id || pipelineCurrentTaskId === task.id
```

So the Session button stays visible — but with `isRunning: false` if `pipelineCurrentTaskId` isn't set yet (SSE `task_started` may not have arrived).

**Result:** The Session dialog opens thinking the task is NOT running → no live polling, no "Working..." indicator. The user sees stale data.

**Where:** `ProjectDetail.tsx` StageContent handleRunTask + Session button onClick

**Fix:** The Session dialog should check the actual `task.status` from the React Query data, not just the parent's state. Pass `isRunning` based on the DB status:
```js
const taskRunning = task.status === 'in_progress' || task.status === 'validating'
```

This is the source of truth — don't rely on local flags or SSE state for the running determination.

---

### E2 🟡 MEDIUM — Pipeline log and SSE log can diverge

**What happens:** The `usePipelineRunner` hook maintains an in-memory `log` array built from SSE events. The `PipelineLogDialog` fetches persisted logs from `GET /api/projects/:id/pipeline/runs` (which reads `log_json` from `pipeline_runs` table). These two log sources can diverge:

1. **Manual task runs without a pipeline:** SSE events are emitted, `usePipelineRunner` captures them in-memory, but there's no `pipeline_runs` row. The inline log panel shows events, but the Log Dialog shows nothing (or the last pipeline run from days ago).

2. **SSE disconnection mid-pipeline:** The inline log stops updating (SSE events lost), but the backend keeps writing to `pipeline_runs.log_json`. The Log Dialog shows the complete log, but the inline panel is missing entries.

3. **Page refresh during pipeline:** The hydration logic reads `pipeline_runs.log_json` and populates the inline log. But the format is raw event objects, processed by `formatRawLogEntry()`. This formatter doesn't handle all event types that `addLog()` handles (it's a separate code path with potential format mismatches).

**Where:** `usePipelineRunner.ts` (in-memory log) vs `PipelineLogDialog.tsx` (DB log)

**Fix:** For issue 1, the inline log for manual runs should clearly indicate "Manual task execution — not part of a pipeline run". For issue 2, add a "Log may be incomplete — view full log" link to the Log Dialog. For issue 3, audit `formatRawLogEntry` against the SSE handlers to ensure parity.

---

### E3 🟡 MEDIUM — `validating` status has no dedicated UI treatment in task cards

**What happens:** The `validating` status is defined in `TASK_STATUS_CONFIG`:
```js
validating: { label: 'Validating', colour: 'text-accent-purple', dot: 'bg-accent-purple' }
```

And the task card glow includes it:
```js
(task.status === 'in_progress' || task.status === 'validating' || ...)
  ? 'border-accent-cyan shadow-[0_0_20px...]'
```

But the **action buttons** for validating tasks are the same as in_progress:
```js
{(task.status === 'in_progress' || running === task.id) && (
  <button onClick={() => handleStopTask(task.id)}>Stop</button>
)}
```

Validating tasks don't get a Stop button (they'd need it — validation can hang). Also, no "Validating..." label badge is shown next to the task title (unlike "Review" or "Manual" which have badges).

**Where:** `ProjectDetail.tsx` task card rendering ~lines 1370-1430

**Fix:** 
- Add Stop button for `validating` status
- Add a badge: `{task.status === 'validating' && <span>🔍 Validating</span>}`
- Show attempt count in the badge: "Validating (2/3)"

---

### E4 🟡 MEDIUM — Manual task claim ("I'll Do This") has no gate check

**What happens:** The "I'll Do This" button calls `claimTask(task.id)` which transitions the task to `manual_in_progress`. This bypasses the gate system — a user can claim a task and mark it complete without the pipeline orchestrator knowing. The task shows as `done` after `completeManualTask()`, but:

1. No deliverable is created (manual tasks don't produce deliverables through the automated system)
2. No validation runs
3. The gate checker counts the task as done, allowing stage advancement

This means a manually-completed task can advance the project past a gate without any quality check.

**Where:** `ProjectDetail.tsx` claim/complete buttons + backend `completeManualTask`

**Fix:** This may be intentional (CEO manually overriding), but there should be a visual warning on the gate check: "1 task was manually completed — no automated validation." The `validateGate` response could include a `manualTaskCount` field.

---

### E5 🟡 MEDIUM — Multiple task dialogs can pile up (no exclusive open logic)

**What happens:** Each `StageContent` component has its own `sessionViewer` state. If you expand a task and click "Session" in the Build stage, then navigate to Test stage and click "Session" on another task, both dialogs are open (they're fixed-position overlays). The second dialog renders on top of the first.

The `ConfirmDialog`, `InputDialog`, and `NoticeDialog` also stack — they're all within `StageContent` and rendered conditionally. If a user triggers a confirm dialog while a session dialog is open, they layer on top of each other.

**Where:** `ProjectDetail.tsx` StageContent — multiple dialog states

**Fix:** Lift session viewer state to the parent `ProjectDetail` component (so only one session dialog can be open at a time). The dialog states within `StageContent` should close when `sessionViewer` opens.

---

### E6 🔵 LOW — PipelineLogDialog doesn't auto-refresh when pipeline completes

**What happens:** `PipelineLogDialog` polls every 10 seconds:
```js
refetchInterval: open ? 10_000 : false,
```

When a pipeline completes, the log dialog shows the old "running" status badge until the next poll. The inline log panel (from `usePipelineRunner`) shows completion immediately via SSE, but the dialog doesn't.

**Where:** `PipelineLogDialog.tsx` useQuery configuration

**Fix:** Listen to a query invalidation signal — when `usePipelineRunner` receives `pipeline_complete`, it should also invalidate `['pipeline-runs', projectId]`. It already does for `qa_bugs_found` but not for terminal events:
```js
// Add to pipeline_complete handler in usePipelineRunner.ts:
queryClient.invalidateQueries({ queryKey: ['pipeline-runs', projectId] })
```

---

### E7 🔵 LOW — Stage breadcrumb `stagesWithQueuedTasks` doesn't account for validating/in_progress

**What happens:** The breadcrumb checks if past stages have queued tasks to prevent showing them as "completed":
```js
stagesWithQueuedTasks={new Set(
  (project.tasks ?? []).filter((t) => t.status === 'queued').map((t) => t.stage)
)}
```

But a past stage could have a task that's `in_progress` or `validating` (e.g., after a send-back and re-run). These stages would still show the green checkmark because only `queued` tasks are checked.

**Where:** `ProjectDetail.tsx` ~line 2059

**Fix:** Extend the filter:
```js
.filter((t) => t.status !== 'done' && t.status !== 'skipped')
```

---

### E8 🔵 LOW — `handleStopTask` doesn't provide feedback on what happened

**What happens:** Clicking "Stop" calls `POST /api/tasks/:id/abort`, which calls `taskRunner.abortTask()`. The response is `{ ok: true }` on success. But the UI only does:
```js
await fetch(`/api/tasks/${taskId}/abort`, { method: 'POST' })
queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
```

No success message, no indication of what happened to the task (was it reverted? did it go to `blocked`? was the session killed?). The user has to wait for the refetch and visually inspect the task card.

**Where:** `ProjectDetail.tsx` StageContent handleStopTask

**Fix:** Show a brief notice: "Task stopped. Changes will be reverted." or whatever the actual behavior is. Also check `res.ok` and show an error if the abort failed.

---

### E9 🔵 LOW — "Run Pipeline" button enabled when no queued tasks AND no resumeFromStage

**What happens:**
```js
disabled={!project.tasks?.some((t) => t.status === 'queued') && !pipeline.resumeFromStage}
```

If all tasks are done and `resumeFromStage` is null, the button is disabled — correct. But if there are queued tasks in a *future* stage that the pipeline can't reach (e.g., queued tasks in `launch` but project is in `build`), the button is enabled. Clicking it starts the pipeline from the current stage, but those queued tasks are unreachable until gates are passed. The pipeline runs and immediately completes with 0 tasks.

**Where:** `ProjectDetail.tsx` ~line 2000

**Fix:** Check for queued tasks in the current or reachable stages:
```js
const queuedInReachableStages = project.tasks?.some(t => 
  t.status === 'queued' && stageOrder.indexOf(t.stage) >= stageOrder.indexOf(project.stage)
)
```

Or let the pipeline handle it gracefully (it already does — it completes with "0 tasks"). But the UX is confusing.

---

## Summary Table

| ID | Severity | Issue | Impact |
|----|----------|-------|--------|
| E1 | 🔴 HIGH | Race condition: Session dialog opens with wrong isRunning | Stale session view during active task |
| E2 | 🟡 MEDIUM | Pipeline log (SSE) and Log Dialog (DB) diverge | Inconsistent information |
| E3 | 🟡 MEDIUM | Validating status missing Stop button and badge | No way to stop hung validation |
| E4 | 🟡 MEDIUM | Manual task claim bypasses quality gates | Unvalidated tasks can advance stages |
| E5 | 🟡 MEDIUM | Multiple session dialogs can stack | UI clutter, confusing z-index |
| E6 | 🔵 LOW | PipelineLogDialog doesn't refresh on completion | Stale status badge for ~10s |
| E7 | 🔵 LOW | Breadcrumb "completed" check only looks at queued | Past stages with active tasks shown as complete |
| E8 | 🔵 LOW | Stop task gives no feedback | User unsure what happened |
| E9 | 🔵 LOW | Run Pipeline enabled with unreachable queued tasks | Pipeline starts and does nothing |

_Last updated: 2026-04-02_
