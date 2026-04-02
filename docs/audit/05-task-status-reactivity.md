# Task Status Reactivity — Frontend Audit
**Focus:** When a task is manually run or executed by the pipeline, the UI does not reliably reflect the current state.

## Architecture Summary

The update flow works like this:
1. **Backend** runs tasks via `taskRunnerService.runTask()` or pipeline
2. **Backend** emits SSE events (`task_started`, `task_complete`, `task_failed`, etc.) via `emitProgress()`
3. **Frontend** `usePipelineRunner` hook connects to SSE endpoint (`/api/pipeline/events?projectId=X`)
4. **Frontend** SSE handlers call `queryClient.invalidateQueries(['project-detail', projectId])` to refresh data
5. **Frontend** also stores `taskSessionKeys` and `lastActivity` in local state from SSE payloads

The project detail query (`getProjectWithDetails`) fetches tasks with `last_session_key` and `last_attempt` via subqueries on `task_run_attempts`.

---

## Issues

### T1 🔴 HIGH — SSE not connected when page loads during an active manual run

**What happens:** User opens the project detail page while a manually-triggered task is already `in_progress`. The `usePipelineRunner` hydration logic checks for an active task:

```js
// usePipelineRunner.ts ~line 370
let hasActiveTask = false
try {
  const detail = await fetchJson(`${API_BASE}/pipeline/projects/${projectId}`)
  hasActiveTask = detail?.tasks?.some((t) => t.status === 'in_progress') ?? false
} catch { /* non-critical */ }
```

This correctly detects the active task and calls `connectSse()`. However, the problem is **timing**: by the time SSE connects, the `task_started` event has already been emitted. The frontend never receives it, so:
- `pipeline.taskSessionKeys` stays empty → the "Session" button has no key to open
- `pipeline.lastActivity` stays empty → no activity indicator shown
- `pipeline.currentTaskId` is `null` → no cyan glow on the running task card

The `task_complete` event *will* be received (it fires later), but the UI shows a stale task as "in_progress" with no interactivity until that event arrives.

**Where:** `usePipelineRunner.ts` lines 350-390 (hydration effect)

**Fix:** On hydration, when `hasActiveTask` is true:
1. Read the task's `last_session_key` from the already-fetched detail data
2. Populate `taskSessionKeys` and `currentTaskId` from that data
3. *Then* connect SSE for future events

```js
if (hasActiveTask) {
  const activeTask = detail.tasks.find(t => t.status === 'in_progress')
  if (activeTask) {
    setState(prev => ({
      ...prev,
      isRunning: true,
      currentTaskId: activeTask.id,
      currentTaskTitle: activeTask.title,
      currentStage: activeTask.stage,
      taskSessionKeys: activeTask.last_session_key 
        ? { ...prev.taskSessionKeys, [activeTask.id]: activeTask.last_session_key }
        : prev.taskSessionKeys,
    }))
  }
  connectSse()
}
```

---

### T2 🟡 MEDIUM — `handleRunTask` doesn't wait for SSE before API call

**What happens:** In `StageContent`, `handleRunTask` calls `onManualRunStart?.()` (which is `pipeline.connectForManualRun`) and then immediately fires `POST /api/tasks/:id/run`. The SSE connection is async — it takes ~100-500ms to establish. The backend responds 202 immediately and starts execution. The `task_started` SSE event can fire before the SSE connection is established, so the frontend misses it.

**Where:** `ProjectDetail.tsx` ~line 1050 (handleRunTask function in StageContent)

**Current code:**
```js
const handleRunTask = async (taskId) => {
  setRunning(taskId)
  onManualRunStart?.()  // fires connectSse() but doesn't await
  try {
    const res = await fetch(`/api/tasks/${taskId}/run`, { method: 'POST' })
    ...
```

**Fix:** `connectForManualRun` should return the SSE open promise, and `handleRunTask` should await it:
```js
const handleRunTask = async (taskId) => {
  setRunning(taskId)
  await onManualRunStart?.()  // wait for SSE to connect
  try { ... }
```

And in `usePipelineRunner.ts`, `connectForManualRun` should return the promise:
```js
const connectForManualRun = useCallback(() => {
  return connectSse()  // connectSse already returns a Promise<void>
}, [connectSse])
```

---

### T3 🟡 MEDIUM — Polling safety net uses `pipelineActive` flag that doesn't cover manual runs

**What happens:** The project detail query has a polling interval:
```js
const pipelineActive = pipeline.isRunning || pipeline.currentTaskId !== null
refetchInterval: pipelineActive ? 5000 : false,
```

For manual task runs (no pipeline), `pipeline.isRunning` is false. `pipeline.currentTaskId` only gets set when a `task_started` SSE event is received. If SSE misses that event (see T1/T2), polling never starts, and the task card stays in its pre-run state until the user manually refreshes.

**Where:** `ProjectDetail.tsx` ~line 1736

**Fix:** Also check if any task in the fetched data has `status === 'in_progress'`:
```js
const hasActiveTask = data?.project?.tasks?.some(t => 
  t.status === 'in_progress' || t.status === 'validating'
)
const pipelineActive = pipeline.isRunning || pipeline.currentTaskId !== null || hasActiveTask
```

---

### T4 🟡 MEDIUM — `task_complete` SSE handler invalidates but doesn't guarantee UI state cleanup

**What happens:** When `task_complete` fires, the SSE handler does:
```js
setState(prev => ({
  ...prev,
  tasksCompleted: prev.tasksCompleted + 1,
  currentTaskId: null,
  currentTaskTitle: null,
}))
queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
queryClient.refetchQueries({ queryKey: ['project-detail', projectId] })
```

The `running` local state in `StageContent` (set by `handleRunTask`) is only cleared in the `finally` block of `handleRunTask`. But `handleRunTask` returns as soon as the 202 response comes back — it doesn't wait for execution to finish. So `running` is cleared almost immediately, which is fine. However, the task card glow depends on *multiple* conditions:

```js
(running === task.id || task.status === 'in_progress' || task.status === 'validating' || pipelineCurrentTaskId === task.id)
```

After `task_complete`, the task status in the DB changes, but the React Query cache still has the old data until the refetch completes. During that window (~200ms), the card shows the old `in_progress` status with no cyan glow (because `pipelineCurrentTaskId` was just set to null). This creates a visual "flash" where the task briefly looks queued.

**Where:** `usePipelineRunner.ts` task_complete handler + `ProjectDetail.tsx` task card styling

**Fix:** Minor — use `refetchQueries` (already there) and accept the flash, or delay clearing `currentTaskId` until the refetch completes.

---

### T5 🔴 HIGH — `task_complete` and `task_failed` SSE events clear `currentTaskId` but don't store the session key

**What happens:** When `task_complete` fires:
```js
setState(prev => ({
  ...prev,
  currentTaskId: null,  // ← cleared
  currentTaskTitle: null,
}))
```

The `taskSessionKeys` map is populated in the `task_started` handler:
```js
taskSessionKeys: data.sessionKey
  ? { ...prev.taskSessionKeys, [data.taskId]: data.sessionKey }
  : prev.taskSessionKeys,
```

This works — *if* the `task_started` event was received. But if the SSE connection was established after `task_started` fired (see T1), the session key is never stored, and clicking "Session" on a just-completed task yields nothing because:

```js
const liveKey = taskSessionKeys?.[task.id]  // undefined
const dbKey = (task as any).last_session_key  // set after refetch, but only if refetch completed
const sessionKey = liveKey || dbKey
if (!sessionKey) return  // silently does nothing
```

**Where:** `ProjectDetail.tsx` ~line 1415 (Session button onClick)

**Fix:** After task_complete, explicitly ensure the session key is preserved. Also, the Session button should gracefully handle a missing key (show a tooltip "Session data loading..." instead of silently doing nothing).

---

### T6 🔵 LOW — `ElapsedTimer` doesn't stop when task completes

**What happens:** `ElapsedTimer` uses `setInterval` to update every second based on `started_at`. When a task completes, the timer keeps ticking until the React Query refetch changes the task status (and the component unmounts or the `startedAt` prop becomes null). During that 1-5s window, the timer shows an incorrect (still-incrementing) elapsed time.

**Where:** `ProjectDetail.tsx` lines 175-185

**Fix:** Accept `completedAt` prop as well, and stop the interval when it's set. Or use a `status` prop and stop counting when status ≠ `in_progress`.

---

### T7 🔵 LOW — `LastActivityLabel` has no staleness indication

**What happens:** `LastActivityLabel` shows "Last: Write: js/main.js — 3m ago". After the task finishes, it keeps showing the last activity with an ever-growing "ago" value ("47m ago", "2h ago"). There's no visual indication that the task has completed — it just looks like a very stale activity.

**Where:** `ProjectDetail.tsx` lines 170-182

**Fix:** After task completion, either hide the activity label or change its style (e.g., grey it out, add "completed" suffix).

---

## Summary Table

| ID | Severity | Issue | Impact |
|----|----------|-------|--------|
| T1 | 🔴 HIGH | SSE not connected on page load during active manual run | Task appears stuck, no Session button, no activity |
| T2 | 🟡 MEDIUM | handleRunTask doesn't await SSE connection | Misses task_started, no session key in state |
| T3 | 🟡 MEDIUM | Polling safety net doesn't cover manual runs | No auto-refresh when SSE fails for manual tasks |
| T4 | 🟡 MEDIUM | Visual flash during task_complete → refetch window | Brief visual inconsistency |
| T5 | 🔴 HIGH | Session key not stored if task_started was missed | Session button silently fails |
| T6 | 🔵 LOW | ElapsedTimer keeps ticking after completion | Shows incorrect elapsed time briefly |
| T7 | 🔵 LOW | LastActivityLabel doesn't indicate staleness | Confusing "47m ago" on completed tasks |

_Last updated: 2026-04-02_
