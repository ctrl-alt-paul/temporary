# Task Detail & Deliverable Views — Frontend Audit
**Focus:** How task details, deliverables, activity summaries, and completion data are shown when a task is expanded (clicked).

## Architecture Summary

When a task card is expanded (`expandedTask === task.id`), two things render:

1. **`TaskExpandedDetails`** — description, metadata, edit form, engine override chips
2. **`DeliverablePanel`** — deliverable content, validation results, file manifest, approve/reject actions

`DeliverablePanel` only renders when `hasDeliverable` is true:
```js
const hasDeliverable = task.status === 'review' || task.status === 'done' || task.status === 'pending_review'
```

---

## Issues

### D1 🔴 HIGH — Completed standard (non-engineering) tasks may show no deliverable

**What happens:** `DeliverablePanel` fetches the deliverable via:
```js
const delQuery = useQuery({
  queryKey: ['task-deliverable', taskId],
  queryFn: () => getTaskDeliverable(taskId),
})
```

`getTaskDeliverable()` calls `GET /api/orchestrator/deliverables/:taskId`. This endpoint returns the deliverable from the `deliverables` table. However, for tasks that completed via the pipeline and were auto-approved (no review step), the deliverable may have `status: 'approved'` but the `content` field could be empty or minimal.

More critically, for tasks that were **reset** (via the reset button), the deliverable is archived (soft-deleted). The next time the task runs and completes, a new deliverable is created. But during the window between reset and re-run, `hasDeliverable` is true (task status is `done` from the previous run... wait, no — reset sets status back to `queued`). 

The real issue: for tasks that complete but the `captureDeliverable()` call in `taskRunnerService` fails or produces empty content (e.g., the OC gateway response was empty due to a stall), the deliverable is created with empty content. The panel renders but shows nothing meaningful — just a blank area with the footer stats (model, tokens, cost).

**Where:** `ProjectDetail.tsx` DeliverablePanel component + `taskRunnerService.js` captureDeliverable function

**Current behavior:** The deliverable content area renders `dangerouslySetInnerHTML` with whatever `renderAssistantMarkdown()` returns for an empty/null string. This produces an empty `<div>` — no error, no "No content" message, just blank space.

**Fix:** Add a fallback in `DeliverablePanel`:
```jsx
{tabContent ? (
  <div dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(tabContent) }} />
) : (
  <p className="text-xs text-text-tertiary italic">No deliverable content recorded</p>
)}
```

Also check `captureDeliverable` to ensure it never stores truly empty content.

---

### D2 🟡 MEDIUM — `TaskExpandedDetails` shows no execution summary for completed tasks

**What happens:** When you expand a completed (done) task, `TaskExpandedDetails` shows:
- Description
- Metadata row: task_type, model_used, token_actual, validation_attempts, created_at

What it does **NOT** show:
- ❌ Total cost for this task
- ❌ Duration (how long it took to complete)  
- ❌ Number of attempts (only shows `validation_attempts` which is the raw DB field, not the count from `task_run_attempts`)
- ❌ Engine used (only shows `model_used`, not which engine ran it)
- ❌ Completion timestamp
- ❌ Any indication of whether it passed validation
- ❌ Link to the session/transcript

The `DeliverablePanel` has some of this (cost, tokens in the footer), but `TaskExpandedDetails` is the first thing you see, and it has very little completion context.

**Where:** `ProjectDetail.tsx` TaskExpandedDetails component ~lines 773-840

**Fix:** Add a "Completion Summary" section for done tasks:
```jsx
{task.status === 'done' && (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px]">
    {task.completed_at && <span>Completed: {new Date(task.completed_at).toLocaleString()}</span>}
    {task.cost_usd && <span>Cost: ${task.cost_usd.toFixed(4)}</span>}
    {task.last_session_key?.startsWith('cli:') && <span>Engine: {engineLabel}</span>}
    {/* Duration from started_at to completed_at */}
  </div>
)}
```

Note: `completed_at` and `cost_usd` may need to be added to the `getProjectWithDetails` task query (they're available on `task_run_attempts` but may not be on the `tasks` table directly).

---

### D3 🟡 MEDIUM — DeliverablePanel attempt tabs fetch from `task_run_attempts` but show result_text, not deliverable content

**What happens:** The `DeliverablePanel` has two data sources:
1. `delQuery` — fetches the deliverable (content, validation_json, files_json, status)
2. `attemptsQuery` — fetches attempt history (attempt number, cost, result_text, session_key)

The tab content logic:
```js
const tabContent = activeTab === 'summary'
  ? deliverable.content      // ← from deliverable table
  : attempts.find(a => a.attempt === activeTab)?.result_text || '(No output recorded)'  // ← from task_run_attempts
```

**Problem:** `result_text` in `task_run_attempts` is the raw output text captured from the agent, while `deliverable.content` is the processed/cleaned deliverable. For engineering tasks, `result_text` may contain the full agent conversation including tool calls, while the deliverable content is just the summary. Showing `result_text` on attempt tabs gives inconsistent formatting compared to the summary tab.

Additionally, for tasks where `result_text` is null (common for OC gateway tasks that stalled or timed out), the attempt tab shows "(No output recorded for this attempt)" which isn't helpful.

**Where:** `ProjectDetail.tsx` DeliverablePanel ~line 710

**Fix:** For attempt tabs, try to show `result_text` through `renderAssistantMarkdown` (already done), but add a "View full session" link that opens the session dialog for that specific attempt. Also add a note when result_text is null explaining why.

---

### D4 🟡 MEDIUM — Validation results only shown on summary tab

**What happens:** Validation checks (`validationData.checks`) and file manifest (`filesData`) are only rendered on the summary tab:
```jsx
{activeTab === 'summary' && validationData?.checks && <ValidationResults checks={validationData.checks} />}
{activeTab === 'summary' && filesData.length > 0 && <FileManifest files={filesData} />}
```

If a user clicks on "Attempt 2" to see what happened in validation, they see the raw `result_text` but **not** the validation check results for that attempt. The validation data is stored per-deliverable (not per-attempt), so there's only one set of checks. But the user doesn't know which attempt those checks apply to.

**Where:** `ProjectDetail.tsx` DeliverablePanel ~lines 700-705

**Fix:** Either:
- Show validation results on all tabs (they apply to the final state)
- Add a note on the summary tab: "Validation results from final attempt"
- Store per-attempt validation results in `task_run_attempts` (backend change)

---

### D5 🔵 LOW — `status_reason` banner only shown for `blocked` or `failed` tasks

**What happens:**
```jsx
{(task as any).status_reason && (task.status === 'blocked' || task.status === 'failed') && (
  <div className="...">Reason: {(task as any).status_reason}</div>
)}
```

The `status_reason` field is also set for other states (e.g., timeout, cancelled). A timed-out task that was then reset still has the reason in the DB. If the task is in `queued` status after a reset, the reason is hidden but still relevant context.

**Where:** `ProjectDetail.tsx` TaskExpandedDetails ~line 835

**Fix:** Show `status_reason` for any non-done, non-queued task that has one. Or clear it on reset.

---

### D6 🔵 LOW — Edit button visible on queued tasks in past stages

**What happens:**
```jsx
const canEdit = task.status === 'queued'
{canEdit && isCurrent && ( <button>Edit</button> )}
```

The `isCurrent` check prevents editing tasks in past stages — good. But tasks in past stages can still be `queued` (e.g., if the stage was advanced manually with tasks still queued). These tasks show as editable in current stage view but not in past stage view, which is inconsistent. More importantly, there's no visual indication that a past-stage queued task is unusual (it probably shouldn't exist).

**Where:** `ProjectDetail.tsx` TaskExpandedDetails ~line 847

**Fix:** Low priority — could add a warning badge "Queued task in completed stage" or auto-skip these during pipeline runs.

---

## Summary Table

| ID | Severity | Issue | Impact |
|----|----------|-------|--------|
| D1 | 🔴 HIGH | Empty deliverable content shows blank panel | No feedback for completed tasks with empty output |
| D2 | 🟡 MEDIUM | No execution summary in TaskExpandedDetails | Missing cost, duration, engine, completion time |
| D3 | 🟡 MEDIUM | Attempt tabs show raw result_text, inconsistent with summary | Confusing formatting differences |
| D4 | 🟡 MEDIUM | Validation results only on summary tab | Can't see what failed on specific attempts |
| D5 | 🔵 LOW | status_reason hidden for non-blocked/failed tasks | Lost context after state changes |
| D6 | 🔵 LOW | Queued tasks in past stages — no warning | Unusual state goes unnoticed |

_Last updated: 2026-04-02_
