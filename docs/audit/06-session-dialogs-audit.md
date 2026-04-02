# Session Dialogs — Frontend Audit
**Focus:** Session viewer dialogs for all engines — live history, correctness, refresh behaviour, edge cases.

## Dialog Architecture

There are **two** session viewer dialogs, selected based on the `session_key` format:

| Dialog | Used When | Data Source | Live Updates |
|--------|-----------|-------------|--------------|
| `SessionViewerDialog` | OC gateway tasks (`session_key` doesn't start with `cli:`) | Gateway RPC `chat.history` via `getChatHistory()` | Listens to `gateway.onEvent` for chat events |
| `CliSessionDialog` | CLI engine tasks (`session_key` starts with `cli:`) | Backend REST `GET /api/tasks/:id/transcript?attempt=N` | Polls every 2s when `isLive` |

The dialog is opened from the task card's "Session" button:
```js
const isCliTask = sessionKey.startsWith('cli:')
// Opens CliSessionDialog or SessionViewerDialog accordingly
```

---

## Issues

### S1 🔴 HIGH — SessionViewerDialog doesn't poll or refetch for live OC gateway tasks

**What happens:** `SessionViewerDialog` fetches chat history once via `useQuery` with `staleTime: 5_000` but no `refetchInterval`. It relies on `gateway.onEvent` to trigger invalidation:

```js
useEffect(() => {
  const unsub = gateway.onEvent((ev) => {
    if (ev.event !== 'chat' || !ev.payload) return
    const p = ev.payload
    if (p.sessionKey === sessionKey || p.session === sessionKey) {
      queryClient.invalidateQueries({ queryKey: ['session-viewer', sessionKey] })
    }
  })
  return unsub
}, [sessionKey, queryClient])
```

**Problem 1:** The gateway event stream uses a WebSocket connection to the OC gateway. When tasks run via the backend `taskRunnerService`, messages are sent through the *backend's* gateway connection (in `gatewayWsUtil.js`), not through the *frontend's* WebSocket. The frontend's `gateway.onEvent` only receives events that the gateway broadcasts to all connected clients — specifically `event` type messages. Chat message events (`chat` events) may not be broadcast to operator connections by default, depending on gateway configuration.

**Problem 2:** Even if chat events are received, the event shape check `ev.event !== 'chat'` may not match. The OC gateway sends events with `event: "chat"` and `payload.sessionKey`, but the exact structure depends on the gateway version and event type.

**Problem 3:** There's no `refetchInterval` fallback. If gateway events don't work, the dialog shows stale data forever. The user sees "No messages yet" or an incomplete transcript with no indication that data should be loading.

**Where:** `SessionViewerDialog.tsx` lines 230-240

**Fix:** Add a polling fallback:
```js
const { data, isLoading } = useQuery({
  queryKey: ['session-viewer', sessionKey],
  queryFn: () => getChatHistory(sessionKey, 200),
  staleTime: 5_000,
  refetchInterval: isRunning ? 3000 : false,  // Poll while task is running
})
```

But this requires the dialog to know if the task is running. Currently it infers `isRunning` from the last message role:
```js
const isRunning = messages.length > 0 && messages[messages.length - 1].role === 'user'
```

This heuristic is fragile — it breaks when the last message is an assistant message that was streamed partially, or when tool calls are the last block. The dialog should accept an `isRunning` prop from the parent (which already knows the task status).

---

### S2 🟡 MEDIUM — SessionViewerDialog `isRunning` detection is a heuristic, not a prop

**What happens:** The dialog determines "running" by checking if the last message is from the user:
```js
const isRunning = messages.length > 0 && messages[messages.length - 1].role === 'user'
```

This fails when:
- The last message is a partial assistant response (still running, but last message role = 'assistant')
- The session has tool calls as the last content (role = 'assistant')
- The task just started and the first user prompt was sent, but no response yet (correctly shows running, but for the wrong reason)

Meanwhile, the *parent* (`StageContent`) knows the exact task status and passes `isRunning` to `CliSessionDialog` but **not** to `SessionViewerDialog`:

```js
// StageContent opens the dialog with:
setSessionViewer({
  sessionKey, taskTitle, taskId, isCliTask,
  isRunning: taskRunning,   // ← computed from task.status
  attempt,
})

// But SessionViewerDialog only accepts:
export function SessionViewerDialog({ sessionKey, taskTitle, onClose }: { ... })
// No isRunning prop!
```

**Where:** `SessionViewerDialog.tsx` line 285 + `ProjectDetail.tsx` ~line 1510

**Fix:** Add `isRunning?: boolean` prop to `SessionViewerDialog` and use it instead of the heuristic. Pass it from the parent.

---

### S3 🟡 MEDIUM — CliSessionDialog attempt tabs don't update for late-starting attempts

**What happens:** `CliSessionDialog` fetches the attempt list:
```js
const attemptsQuery = useQuery({
  queryKey: ['task-attempts-dialog', taskId],
  queryFn: async () => { ... fetch `/api/tasks/${taskId}/attempts` ... },
  staleTime: isRunning ? 5000 : 30_000,
  refetchInterval: isRunning ? 5000 : false,
})
```

The `refetchInterval` is 5 seconds when running. If validation fails and a new attempt starts (attempt 2 → new session), the new attempt tab appears after up to 5 seconds. But the `activeTab` state doesn't automatically switch to the new attempt:

```js
useEffect(() => {
  if (isRunning) setActiveTab(latestAttempt)
}, [isRunning, latestAttempt])
```

This `useEffect` only triggers when `isRunning` or `latestAttempt` changes. `isRunning` stays true throughout. `latestAttempt` changes when the attempts refetch returns a new attempt. So the tab *does* switch — but with a 5-second delay, during which the user sees a stale transcript.

**Where:** `CliSessionDialog.tsx` lines 260-280

**Fix:** Reduce refetch interval to 2-3s during running, or listen to SSE `task_validating` events to trigger an immediate refetch. Not critical but noticeable.

---

### S4 🟡 MEDIUM — CliSessionDialog transcript shows nothing for OC gateway attempts

**What happens:** If a task ran via the OC gateway (not CLI), the `CliSessionDialog` is not opened (the parent checks `isCliTask`). But if a task was *first* run via OC gateway (attempt 1) and then re-run via CLI engine (attempt 2 after engine override change), the `CliSessionDialog` opens because the *latest* session key starts with `cli:`. Attempt 1's transcript is fetched via:

```js
const res = await fetch(`/api/tasks/${taskId}/transcript?attempt=${attempt}`)
```

The backend `GET /api/tasks/:id/transcript` endpoint reads `transcript_json` from the `task_run_attempts` table. For OC gateway tasks, `transcript_json` may be null (OC gateway history lives in the gateway, not in the local DB). The dialog shows "No transcript available" for attempt 1 — no way to view it.

**Where:** `CliSessionDialog.tsx` TranscriptContent component + backend `index.js` line 1321

**Fix:** For OC gateway attempts (where `session_key` doesn't start with `cli:`), the dialog should fall back to showing a "View in OC Session Viewer" link, or embed a `SessionViewerDialog`-style view for that attempt. Alternatively, the parent could detect mixed engine attempts and warn the user.

---

### S5 🟡 MEDIUM — Session button silently does nothing when no session key exists

**What happens:** The Session button's onClick handler:
```js
onClick={() => {
  const liveKey = taskSessionKeys?.[task.id]
  const dbKey = (task as any).last_session_key
  const sessionKey = liveKey || dbKey
  if (!sessionKey) return  // ← silently does nothing
  ...
}
```

When `last_session_key` is null (e.g., task hasn't started yet, or DB hasn't been queried since the task completed), clicking "Session" does absolutely nothing. No feedback, no error, no loading state.

**Where:** `ProjectDetail.tsx` ~line 1405-1420

**Fix:** Either:
- Disable the button when `!sessionKey` with a tooltip explaining why
- Show a brief toast/notice: "Session data not available yet"
- Or hide the button entirely when there's no session key (it's already conditionally shown, but the condition `task.status !== 'queued'` includes states where the session key might not exist yet)

---

### S6 🔵 LOW — SessionViewerDialog shows stale context window data

**What happens:** The dialog fetches session metadata (label, context tokens) from `sessions.list` via gateway RPC. This data is cached with `staleTime: 10_000` and never refetched during the session:
```js
const sessionsQuery = useQuery({
  queryKey: ['sessions-for-viewer'],
  queryFn: () => listSessions(),
  staleTime: 10_000,
})
```

For long-running sessions, the context window usage bar shows stale token counts. Not critical but misleading for tasks that run 10+ minutes.

**Where:** `SessionViewerDialog.tsx` lines 225-228

**Fix:** Add `refetchInterval: isRunning ? 15000 : false` to the sessions query.

---

### S7 🔵 LOW — CliSessionDialog SummaryContent shows "Attempt 1 — Initial Build" for all task types

**What happens:**
```js
<span className="text-xs font-semibold text-text-primary">
  Attempt {att.attempt}
  {att.attempt === 1 ? ' — Initial Build' : ' — Validation Fix'}
</span>
```

This assumes all tasks are engineering build tasks. For spec, design, test, or QA tasks, "Initial Build" and "Validation Fix" are misleading.

**Where:** `CliSessionDialog.tsx` SummaryContent ~line 210

**Fix:** Use generic labels ("Initial Run" / "Retry") or accept the task type as a prop and label accordingly.

---

### S8 🔵 LOW — Neither dialog handles the case where the gateway is disconnected

**What happens:** If the OC gateway is disconnected:
- `SessionViewerDialog` calls `getChatHistory()` which calls `gateway.request('chat.history', ...)` which throws "Gateway not connected". The query fails, but the error is swallowed — the dialog just shows "Loading session..." forever (the loading spinner), or "No messages yet" after the query error.
- `CliSessionDialog` fetches from the backend REST API, so it works fine regardless of gateway state.

**Where:** `SessionViewerDialog.tsx` — useQuery error handling

**Fix:** Show a connection error state in the dialog: "Gateway disconnected — reconnect to view session history."

---

## Summary Table

| ID | Severity | Issue | Impact |
|----|----------|-------|--------|
| S1 | 🔴 HIGH | SessionViewerDialog doesn't poll for live OC tasks | Stale/empty transcript during execution |
| S2 | 🟡 MEDIUM | isRunning is a heuristic, not a prop | Wrong running state detection |
| S3 | 🟡 MEDIUM | CliSessionDialog attempt tabs have 5s lag | Stale transcript during validation retry |
| S4 | 🟡 MEDIUM | Mixed engine attempts — OC attempt shows "No transcript" | Lost history for OC gateway attempts |
| S5 | 🟡 MEDIUM | Session button silently fails when no key exists | No user feedback |
| S6 | 🔵 LOW | Stale context window data in SessionViewerDialog | Misleading token usage |
| S7 | 🔵 LOW | "Initial Build" / "Validation Fix" labels for all task types | Misleading labels |
| S8 | 🔵 LOW | No error state when gateway is disconnected | Stuck loading spinner |

_Last updated: 2026-04-02_
