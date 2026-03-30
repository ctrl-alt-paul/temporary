# Phase: Backend Gateway — Server-Side Task Execution

_Scoped: 2026-03-26. Builds before Phase 6. Prerequisite for Calendar, Cost Tracking, and all future autonomous work._
_Updated: 2026-03-26 — engineering validation reframe, cumulative token tracking._

---

## 1. Why

Pipeline execution lives in the browser. Four separate places duplicate the same gateway send → listen → capture pattern. Close the tab, navigate away, or refresh — work is lost or orphaned. localStorage persistence is a band-aid that doesn't survive backend restarts.

OpenClaw 3.24 added an OpenAI-compatible HTTP API (`/v1/chat/completions`) with SSE streaming. This lets the backend execute tasks with simple `fetch()` calls instead of managing a persistent WebSocket.

**What this phase delivers:**
- Pipeline and task execution runs server-side — survives tab close, navigation, browser restart
- Single implementation replaces 4 copies of stall detection / TASK_COMPLETE / nudge logic
- Deliverables capture real token counts and costs (currently all zeros)
- Pipeline state in DB, recoverable after backend restart
- Foundation for all future autonomous work (scheduling, budgets, R&D)

---

## 2. Prerequisite: OpenClaw Upgrade 3.13 → 3.24

### 2.1 Breaking Changes (PS Impact: None)

| Breaking Change (3.22) | Impact |
|---|---|
| Device auth v1 removed — must use v2 with nonce | PS proxy already signs v2 with nonce. Safe. |
| Control UI rejects insecure HTTP without device identity | PS proxy sends device auth. Fallback: `gateway.controlUi.allowInsecureAuth: true` |
| Legacy `CLAWDBOT_*` / `MOLTBOT_*` env names removed | PS doesn't use these. Safe. |
| Plugin SDK surface changed to `openclaw/plugin-sdk/*` | PS doesn't import plugin SDK. Safe. |
| WS protocol version | Still v3. PS handshake unchanged. |

### 2.2 Beneficial Changes

| Change | Impact |
|---|---|
| Agent default timeout 600s → 48h | **Big deal.** Gateway was killing long tasks at 10 min. Our stall detection was masking this — "stalled" tasks were actually gateway-killed. After upgrade, PS's 30-min timeout is the sole authority. |
| `/v1/chat/completions` + SSE streaming | **Enables this entire phase.** |
| Gateway restart sentinel improved | Agent sessions woken via heartbeat after restart, not just a note. |
| webchat session route inheritance fix | Pipeline sessions won't inherit stale routes from other channels. |

### 2.3 Upgrade Steps

1. `npm update -g openclaw` to 3.24
2. `openclaw gateway restart`
3. Add to `~/.openclaw/openclaw.json`:
   ```json5
   { gateway: { http: { endpoints: { chatCompletions: { enabled: true } } } } }
   ```
4. Smoke test HTTP: `curl -sS http://127.0.0.1:18789/v1/models -H 'Authorization: Bearer TOKEN'`
5. Smoke test SSE: `curl -N http://127.0.0.1:18789/v1/chat/completions -H 'Authorization: Bearer TOKEN' -H 'Content-Type: application/json' -d '{"model":"openclaw/main","stream":true,"messages":[{"role":"user","content":"say hello"}]}'`
6. Verify all PS pages work (chat, ideas lab, project detail, sessions, settings)

---

## 3. Architecture

### 3.1 Two Transport Paths

| Transport | Owner | Purpose |
|---|---|---|
| HTTP `/v1/chat/completions` | Backend → Gateway | Task execution with SSE streaming |
| WS Proxy (`/gateway-ws`) | Browser → Gateway | Interactive chat, session management, read-only queries |

```
┌──────────────┐       HTTP POST /v1/chat/completions        ┌─────────┐
│  PS Backend   │ ──────────────────────────────────────────▸ │ Gateway │
│  (server/)    │ ◂────────────── SSE stream ─────────────── │  :18789 │
│               │                                             │         │
│  WS Proxy ────┼── browser WS ──▸ gateway WS (interactive)  │         │
└──────────────┘                                              └─────────┘
       │
       │  SSE /api/pipeline/events
       ▼
┌──────────────┐
│   Browser    │
└──────────────┘
```

### 3.2 HTTP API Gaps and Resolutions

| Need | HTTP API | Resolution |
|---|---|---|
| Send prompt + stream | ✅ `POST /v1/chat/completions` | Primary path |
| Set model | ✅ `x-openclaw-model` header | Better than WS — atomic with send |
| Set session key | ✅ `x-openclaw-session-key` header | Same as WS |
| Abort running task | ❌ None | Browser sends `chat.abort` via WS proxy (user-initiated) |
| Set session label | ❌ None | Backend calls `sessions.patch` via internal WS utility |
| Check chat history | ❌ None | Backend calls `chat.history` via internal WS utility (restart recovery only) |

**Unknown to test:** Does gateway abort the agent run when HTTP client disconnects? Test after upgrade — determines abort implementation.

---

## 4. Current Flows → New Flows

### 4.1 Manual Task Run ("Run" Button on ProjectDetail)

**Current flow (browser-side, ProjectDetail.tsx `handleRunTask`):**

```
1.  setRunning(taskId) — UI shows spinner on task card
2.  transitionTask(taskId, 'in_progress') — POST /api/tasks/:id/transition
3.  getTaskPrompt(taskId) — GET /api/orchestrator/task-prompt/:id
    → returns: { prompt, sessionKey, model, taskType, isEngineering }
4.  setActiveSessionKeys — store session key in React state (for Session Viewer)
5.  sendMessage(sessionKey, prompt) — browser WS → gateway chat.send
    → returns: { runId }
6.  patchSession(sessionKey, { model, label }) — browser WS → gateway sessions.patch
    (must be after sendMessage — session doesn't exist until first message)
7.  Create Promise that resolves on TASK_COMPLETE:
    a. Register gateway.onEvent listener filtered by sessionKey
    b. On each event: update lastEventAt timestamp
    c. On 'error' state: reject with error message
    d. On 'final'/'aborted' state:
       - Try extractTextFromEventMessage(payload.message) for TASK_COMPLETE
       - If not found: call getChatHistory(sessionKey, 200) and scan for TASK_COMPLETE
    e. Every 2 min: stall check
       - Call getChatHistory to check for silent completion
       - If stalled 5+ min and nudges < 2: sendMessage with nudge prompt
    f. After 30 min: hard timeout → reject
8.  Extract file paths from response via regex
9.  createDeliverable({ task_id, project_id, department_id, content, summary, files_json })
    → POST /api/deliverables
    → Backend: stores deliverable, transitions task to pending_review or review,
       checks auto-approve settings, may auto-advance gate
10. queryClient.invalidateQueries(['project-detail', projectId])
11. queryClient.invalidateQueries(['kanban'])
12. On error: transitionTask(taskId, 'queued'), show error notice
13. setRunning(null)
```

**Problems with current flow:**
- Steps 5-7 block the browser. Navigate away → Promise abandoned → deliverable never captured.
- `setActiveSessionKeys` is React state — lost on unmount.
- No token/cost capture (usage data in gateway events is ignored).
- extractTextFromEventMessage duplicated from IdeasLab.
- checkHistoryForCompletion logic duplicated 4 times.
- 30-min timeout was actually 10 min due to gateway's 600s default.
- No automatic engineering validation loop — after deliverable, task waits for manual CEO trigger.

**New flow (server-side):**

```
Frontend:
1. User clicks "Run" button
2. POST /api/tasks/:taskId/run
3. UI shows "Running" badge (from SSE events or pipeline status API)
4. User can navigate away — task continues server-side
5. SSE events update UI in real-time if page is open
6. Session Viewer dialog still works (reads from gateway via WS proxy)

Backend (POST /api/tasks/:taskId/run):
1.  Validate: task exists, status is 'queued', no other task in_progress for this project
2.  transitionTask(taskId, 'in_progress')
3.  buildTaskPrompt(taskId) — existing orchestratorService function
    → returns: { prompt, sessionKey, model, taskType, isEngineering, projectPath }
4.  Emit SSE event: task_started { taskId, title, stage, sessionKey }
5.  POST gatewayUrl/v1/chat/completions:
    - Headers: Authorization Bearer, x-openclaw-session-key, x-openclaw-model
    - Body: { model: 'openclaw/main', stream: true, messages: [{ role: 'user', content: prompt }] }
6.  Set session label via internal WS utility:
    gatewayRpc('sessions.patch', { key: sessionKey, label: '🔨 Task Title', model })
7.  Stream SSE response:
    a. Accumulate text from choices[0].delta.content
    b. Track lastDataAt for stall detection
    c. On stall (5 min no data, max 2 nudges):
       - Send new HTTP request to same session key with nudge prompt
    d. On timeout (30 min): abort via AbortController
    e. Check accumulated text for TASK_COMPLETE marker after each delta
    f. On stream end ([DONE]): extract usage { prompt_tokens, completion_tokens }
8.  Record attempt in task_run_attempts table:
    INSERT { task_id, attempt: 1, session_key, tokens_input, tokens_output, cost_usd, model_used, status: 'completed' }
9.  Emit SSE event: task_progress { taskId, tokensUsed, elapsed } (periodic)
10. Extract file paths from accumulated response
11. If engineering build task: run automatic validation loop (see Section 11.3)
    - May produce multiple attempts, each recorded in task_run_attempts
    - On completion (pass or block): query cumulative totals from task_run_attempts
12. Calculate cumulative cost from task_run_attempts:
    SELECT SUM(tokens_input), SUM(tokens_output), SUM(cost_usd) FROM task_run_attempts WHERE task_id = ?
13. createDeliverable({
      task_id, project_id, department_id, content: response,
      summary: response.slice(0, 200),
      model_used: model, session_key: sessionKey,
      tokens_input: cumulativeTokensInput,
      tokens_output: cumulativeTokensOutput,
      cost_usd: cumulativeCost,
      files_json: fileManifest
    })
    → Existing orchestratorService.createDeliverable handles:
      - DB insert
      - Task status → pending_review or review
      - Auto-approve check (per stage settings)
      - Auto-advance gate check (if all stage tasks done)
      - Published URL extraction (launch stage)
      - Spec task plan parsing (spec stage → creates downstream tasks)
14. Emit SSE event: task_complete { taskId, deliverableId, tokensInput, tokensOutput, costUsd, attempts }
15. On error handling:
    - If error during steps 5-7 (gateway send/stream): transitionTask(taskId, 'queued'), emit task_failed
    - If error during step 13 (createDeliverable DB write fails): persist raw response text to a recovery file
      (`workspace/projects/{slug}/.recovery/task-{id}.txt`), log error, emit task_failed with
      "Deliverable capture failed — response saved for manual recovery". Task stays in_progress for retry.
    - All errors: emit task_failed SSE event with error message

Recovery (backend restart during step 7):
- pipeline_runs table has current_task_id in 'running' state
- On startup: check chat.history via internal WS for TASK_COMPLETE
- If found: capture deliverable (step 13)
- If not: re-send prompt via HTTP (nudge)
```

### 4.2 Pipeline Run ("Run Pipeline" Button)

**Current flow (browser-side, usePipelineRunner.ts `start`):**

```
1.  Reset state, set isRunning=true, clear log
2.  Fetch stage settings (auto-approve config per stage)
3.  Log: "Pipeline started from {stage}"
4.  For each stage in order (spec, design, build, test, launch, maintain, grow):
    a. If not the starting stage: check if next stage is auto-approve
       - If manual: stop pipeline ("manual review required")
       - If auto: log "Advanced to {stage}"
    b. Fetch fresh project data (tasks may have been created/advanced by auto-approve)
    c. Check if project already advanced past this stage (skip if so)
    d. Get queued tasks for this stage, sorted by sort_order
    e. If no queued tasks: skip stage
    f. Log: "{N} tasks in {stage}"
    g. For each task:
       - Check if cancelled
       - Call runSingleTask(task) — see section 4.1 above, same flow
       - If failed: stop pipeline
       - Wait 1 second between tasks
5.  Log: "Pipeline complete"
6.  Set isRunning=false

State persistence (localStorage):
- Every state change saves to localStorage (projectId, isRunning, currentTaskId, etc.)
- On page mount: load from localStorage, check if task completed while away
- If completed: capture deliverable, pause pipeline
- If still running: re-attach gateway event listener

Cancel:
1. Set cancelledRef = true
2. abortChat(currentSession, '') — WS proxy → gateway
3. transitionTask(currentTaskId, 'queued')
4. Set isRunning=false, log "Pipeline cancelled"
```

**Problems with current flow:**
- Entire loop runs in a React hook — browser-dependent
- localStorage persistence is fragile (cleared on logout, different browsers, incognito)
- Reconnect logic is complex (~100 lines) and unreliable
- Auto-advance detection requires fetching fresh project data each stage (race conditions)
- Cancel is best-effort (abortChat may fail silently)

**New flow (server-side):**

```
Frontend:
1. User clicks "Run Pipeline"
2. POST /api/projects/:projectId/pipeline/start { fromStage }
3. Subscribe to SSE: EventSource('/api/pipeline/events?projectId=xxx')
4. UI shows pipeline log from SSE events
5. User can navigate away — pipeline continues
6. On return: GET /api/projects/:projectId/pipeline/status → hydrate UI state
7. Cancel: POST /api/projects/:projectId/pipeline/cancel

Backend (POST /api/projects/:projectId/pipeline/start):
1.  Validate: no running pipeline for this project
2.  Create pipeline_runs record (status: 'running', from_stage)
3.  Emit SSE: pipeline_started { projectId, fromStage }
4.  Fetch stage settings (auto-approve config)
5.  For each stage in order from fromStage:
    a. If not starting stage:
       - Check stage settings: auto-approve?
       - If manual: update pipeline_runs status='paused', emit pipeline_paused, stop
       - If auto: emit stage_advanced { from, to }
    b. Get queued tasks for this stage (sorted by sort_order)
    c. If no tasks: skip (emit stage_skipped)
    d. For each task:
       - Update pipeline_runs.current_task_id
       - Call runTask(taskId) — see section 4.1 backend flow
       - If failed/blocked: update pipeline_runs status='error', emit pipeline_error, stop
       - Wait 1 second between tasks
    e. After each task completes (not just at stage end):
       - If this was a spec-stage task and its deliverable was auto-approved:
         `createDeliverable` triggers `parseTaskPlan` → `createTasksFromPlan` synchronously,
         creating downstream tasks in DB. Pipeline must re-query tasks from DB before
         proceeding to the next task or stage.
       - After all stage tasks complete:
         Check if gate auto-advances (existing directAdvance logic)
       - Before entering next stage: always re-query tasks from DB (fresh data, not cached)
6.  Update pipeline_runs status='completed', emit pipeline_complete
7.  On cancel (POST /api/projects/:projectId/pipeline/cancel):
    a. Set pipeline_runs status='cancelled'
    b. If current task running: abort HTTP request (AbortController.abort())
    c. Also abort via WS: gatewayRpc('chat.abort', { sessionKey, runId })
    d. transitionTask(currentTaskId, 'queued')
    e. Emit pipeline_cancelled

Recovery (backend restart):
- On startup: check pipeline_runs for status='running'
- For each: check current task completion via chat.history
- Resume from where we left off
```

### 4.3 Generate Tasks — Dead Code Cleanup

**The "Generate Tasks" button no longer exists in the UI.** The code is dead — `handleGenerateTasks`, `generating`, `genError` state, and the gateway event listener are defined but never called from the JSX.

**Why it's dead:** The spec playbook was updated to include a `<!--TASK_PLAN-->` JSON block directly in the spec deliverable. When the spec is approved, `reviewDeliverable` → `parseTaskPlan` → `createTasksFromPlan` creates tasks instantly. No agent call needed. This replaced the old manual "Generate Tasks" flow.

**Cleanup in this phase (frontend):**
- Remove `handleGenerateTasks` function from ProjectDetail.tsx
- Remove `generating` and `genError` state variables
- Remove `getTaskGenerationPrompt` import
- Remove `createTasksFromGeneration` import
- Remove unused `processEngineeringCompletion` import from ProjectDetail.tsx (imported but never called)

**Cleanup in this phase (frontend services):**
- Remove `getTaskGenerationPrompt()` from OrchestratorService.ts
- Remove `createTasksFromGeneration()` from OrchestratorService.ts
- Remove `TaskGenerationPrompt` type

**Backend — keep but don't expose as new API:**
- `buildTaskGenerationPrompt()` in orchestratorService.js — keep in case we need it later
- `createTasksFromGeneration()` in orchestratorService.js — keep as fallback
- The existing API routes (`/api/orchestrator/generate-prompt/:id`, `/api/orchestrator/create-tasks`) — keep for now, remove in a future cleanup pass

**No new `/api/projects/:id/generate-tasks` endpoint needed.** Task creation is handled automatically on spec approval.

### 4.4 Pipeline Cancel

**Current flow:**

```
1. cancelledRef.current = true (checked in stall/event loops)
2. abortChat(currentSession, '') — WS → gateway chat.abort
3. transitionTask(currentTaskId, 'queued')
4. Reset UI state
```

**New flow:**

```
Frontend:
1. POST /api/projects/:projectId/pipeline/cancel

Backend:
1. Find running pipeline_runs for projectId
2. Set status = 'cancelled'
3. Get current task and session key from pipeline_runs
4. Abort HTTP request: controller.abort() (kills the SSE stream)
5. Also send chat.abort via internal WS utility (belt and suspenders)
6. transitionTask(currentTaskId, 'queued')
7. Emit SSE: pipeline_cancelled
```

### 4.5 Abort Single Running Task

**Current flow:** User clicks Stop → abortChat via WS proxy → gateway stops the run.

**New flow — both paths, belt and suspenders:**

```
Frontend:
1. User clicks Stop
2. POST /api/tasks/:taskId/abort
   → Backend: sets abort flag, aborts HTTP stream (AbortController), calls chat.abort via internal WS
   → Backend: transitions task back to 'queued', emits task_cancelled SSE event
   → Backend: if mid-engineering-validation-loop, breaks out of loop
3. Simultaneously (as backup): browser sends chat.abort via WS proxy
```

**Why both paths:** The backend may be in an engineering validation loop (Section 11.3) — sending feedback, streaming a fix, re-validating. Simply aborting the gateway session via browser WS wouldn't stop the backend loop. The backend endpoint sets an abort flag that the loop checks, AND aborts the HTTP stream, AND sends chat.abort to the gateway.

The browser WS abort is the backup — if the backend endpoint fails or is slow, the gateway still gets the abort signal directly.

---

## 5. Per-Page Impact

| Page | Change | Details |
|---|---|---|
| **Project Detail** | **Major** | `handleRunTask`: 120 lines → 10 lines (API call). Remove dead `handleGenerateTasks`/`generating`/`genError` (~40 lines). Remove `extractTextFromEventMessage`, gateway/ChatService imports for task execution. Running state hydrated from backend on mount. |
| **Chat** | **Minor** | Add "Thinking..." spinner when streaming and last message is user (matches Ideas Lab). ~10 lines. |
| **Ideas Lab** | **None** | Stays on WS. v2 candidate for server-side extraction. |
| **Settings** | **None** | Gateway URL/token changes propagate to backend HTTP client automatically (reads from app_state on each request). |
| **Session Viewer** | **None** | Still loads via WS `chat.history` + `gateway.onEvent`. Works regardless of who sent the prompt. |
| **Dashboard** | **None** | No gateway usage. (Cost widgets come in Phase 6.) |
| **Sessions** | **None** | WS proxy unchanged. |
| **DevOps** | **None** | Backend HTTP API only. |
| **OrgChart** | **None** | Backend HTTP API only. |
| **Tasks/Kanban** | **None** | Backend HTTP API only. |
| **Activity** | **None** | Backend HTTP API only. |
| **Memory** | **None** | Backend HTTP API only. |
| **Prompts** | **None** | Backend HTTP API only. |

---

## 6. New Backend Components

### 6.1 `server/services/gatewayHttpClient.js`

```javascript
// Reads gateway URL + token from app_state (same source as WS proxy)
// Re-reads on every call — stateless, picks up Settings changes automatically

async function sendAndStream(sessionKey, prompt, options)
  // options: { model, signal (AbortController), onDelta, onUsage }
  // POST /v1/chat/completions with stream:true
  // Parse SSE: accumulate choices[0].delta.content, extract usage from final chunk
  // Returns: { text, usage: { prompt_tokens, completion_tokens }, error }

async function send(sessionKey, prompt, options)
  // Non-streaming variant (available for future use — e.g., short one-shot requests)
  // Returns: { text, usage, error }

async function getGatewayConfig()
  // Read from server's app_state
  // Returns: { gatewayUrl, token }
```

~100 lines.

### 6.2 `server/services/gatewayWsUtil.js`

```javascript
// For RPCs not available over HTTP: sessions.patch, chat.history, chat.abort
// Connect briefly, call, disconnect. NOT a persistent connection.

async function gatewayRpc(method, params)
  // Connect to gateway WS (localhost, same auth)
  // Handle connect.challenge
  // Send RPC
  // Wait for response
  // Disconnect
  // Returns: result

// Convenience wrappers:
async function setSessionLabel(sessionKey, label, model)
async function getChatHistory(sessionKey, limit)
async function abortChat(sessionKey, runId)
```

~80 lines.

### 6.3 `server/services/taskRunnerService.js`

```javascript
// Core task execution — single implementation replacing 4 frontend copies

async function runTask(taskId)
  // See section 4.1 backend flow

async function runPipeline(projectId, fromStage)
  // See section 4.2 backend flow

// Stall detection (single implementation):
const STALL_THRESHOLD_MS = 5 * 60 * 1000
const MAX_NUDGES = 2
const TASK_TIMEOUT_MS = 30 * 60 * 1000

// Attempt tracking:
function recordAttempt(taskId, attempt, sessionKey, usage, model, status)
function getCumulativeUsage(taskId)

// SSE event emitter (for frontend progress):
function emitProgress(projectId, event, data)

// Restart recovery:
async function recoverRunningPipelines()
  // Called on backend startup
  // Checks pipeline_runs for status='running'
  // Uses chat.history to check task completion
  // Resumes or re-nudges
```

~350 lines.

### 6.4 DB Migration: `015_pipeline_runs.sql`

```sql
-- Pipeline execution state
CREATE TABLE IF NOT EXISTS pipeline_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  current_task_id TEXT,
  current_session_key TEXT,
  current_stage TEXT,
  from_stage TEXT NOT NULL,
  tasks_completed INTEGER DEFAULT 0,
  stages_completed INTEGER DEFAULT 0,
  total_cost_usd REAL DEFAULT 0,
  error TEXT,
  log_json TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pipeline_runs_project ON pipeline_runs(project_id);
CREATE INDEX IF NOT EXISTS idx_pipeline_runs_status ON pipeline_runs(status);

-- Per-attempt token and cost tracking
-- Records every gateway call, including failed validation retries.
-- Deliverable gets cumulative SUM of all attempts for accurate cost reporting.
CREATE TABLE IF NOT EXISTS task_run_attempts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  session_key TEXT,
  tokens_input INTEGER DEFAULT 0,
  tokens_output INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  model_used TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_run_attempts_task ON task_run_attempts(task_id);
```

### 6.5 New API Routes (in server/index.js)

| Method | Path | Handler |
|---|---|---|
| `POST` | `/api/tasks/:taskId/run` | taskRunnerService.runTask |
| `POST` | `/api/tasks/:taskId/abort` | taskRunnerService.abortTask (sets abort flag + aborts HTTP stream + gateway chat.abort) |
| `POST` | `/api/projects/:projectId/pipeline/start` | taskRunnerService.runPipeline |
| `POST` | `/api/projects/:projectId/pipeline/cancel` | taskRunnerService.cancelPipeline |
| `GET` | `/api/projects/:projectId/pipeline/status` | Read from pipeline_runs |
| `GET` | `/api/pipeline/events` | SSE stream (query: projectId) |

### 6.6 SSE Progress Events

```
event: pipeline_started
data: {"projectId":"...","fromStage":"build"}

event: task_started
data: {"taskId":"...","title":"Scaffolding","stage":"build","sessionKey":"agent:main:..."}

event: task_progress
data: {"taskId":"...","tokensUsed":2400,"elapsed":45}

event: task_stall_nudge
data: {"taskId":"...","nudgeCount":1,"maxNudges":2}

event: task_complete
data: {"taskId":"...","deliverableId":"...","tokensInput":4521,"tokensOutput":1893,"costUsd":0.04,"attempts":1}

event: task_failed
data: {"taskId":"...","error":"Validation failed 3 times","blocked":true}

event: task_validating
data: {"taskId":"...","attempt":1}

event: task_validated
data: {"taskId":"...","commitHash":"abc123","attempt":1}

event: task_validation_failed
data: {"taskId":"...","attempt":1,"maxAttempts":3,"feedback":"Build errors: ..."}

event: stage_skipped
data: {"stage":"design","reason":"no queued tasks"}

event: stage_advanced
data: {"from":"build","to":"test"}

event: pipeline_paused
data: {"stage":"test","reason":"manual review required"}

event: pipeline_complete
data: {"tasksCompleted":7,"totalCost":0.52,"elapsed":1240}

event: pipeline_error
data: {"error":"Task blocked after 3 validation failures","taskId":"..."}

event: pipeline_cancelled
data: {"reason":"user"}
```

---

## 7. Frontend Code Changes — Specific

### 7.1 Files Modified

| File | Change |
|---|---|
| `src/hooks/usePipelineRunner.ts` | **Rewrite** — ~400 lines → ~80 lines. SSE consumer + API calls. |
| `src/pages/ProjectDetail.tsx` | **Simplify** — remove `handleRunTask` event listener/stall/parsing (~120 lines), remove dead `handleGenerateTasks`/`generating`/`genError` (~40 lines), remove `extractTextFromEventMessage`, remove gateway/ChatService imports for task execution, remove unused `processEngineeringCompletion` import. Add running state hydration from backend. |
| `src/pages/Chat.tsx` | **Add** — "Thinking..." spinner (~10 lines, matches Ideas Lab) |
| `src/services/OrchestratorService.ts` | **May simplify** — `getTaskPrompt` and `createDeliverable` calls from frontend may no longer be needed for pipeline/task paths (backend calls them internally). Keep for deliverable review UI. |

### 7.2 Files Unchanged

| File | Why |
|---|---|
| `src/services/GatewayService.ts` | Browser WS client — still used for Chat, Ideas Lab, Session Viewer |
| `src/services/ChatService.ts` | Still used by Chat page, Ideas Lab |
| `src/services/SessionService.ts` | Still used by Chat page, Sessions page |
| `src/pages/IdeasLab.tsx` | All WS flows stay |
| `src/pages/Chat.tsx` | Only addition is thinking spinner |
| `src/components/project/SessionViewerDialog.tsx` | Reads via WS proxy, unaffected |
| `src/pages/Settings.tsx` | Config propagation is automatic |
| All other pages | No gateway usage |

### 7.3 Files Created (Backend)

| File | Lines (est) |
|---|---|
| `server/services/gatewayHttpClient.js` | ~100 |
| `server/services/gatewayWsUtil.js` | ~80 |
| `server/services/taskRunnerService.js` | ~350 |
| `server/db/migrations/015_pipeline_runs.sql` | ~35 |

### 7.4 Code Removed

| What | Where | Lines |
|---|---|---|
| localStorage persistence | usePipelineRunner | ~50 |
| Reconnect/resume logic | usePipelineRunner | ~80 |
| `runSingleTask` gateway event listener + stall | usePipelineRunner | ~120 |
| `listenForCompletion` (reconnect path) | usePipelineRunner | ~80 |
| `checkTaskCompletion` | usePipelineRunner | ~20 |
| `extractTextFromEventMessage` | usePipelineRunner | ~15 |
| `extractFilePaths` | usePipelineRunner | ~10 |
| `handleRunTask` event listener + stall | ProjectDetail | ~120 |
| `handleGenerateTasks` + `generating`/`genError` state (dead code) | ProjectDetail | ~40 |
| `extractTextFromEventMessage` (duplicate) | ProjectDetail | ~15 |
| Unused `processEngineeringCompletion` import | ProjectDetail | ~1 |
| `getTaskGenerationPrompt`, `createTasksFromGeneration`, types | OrchestratorService.ts | ~20 |
| **Total removed** | | **~571 lines** |

### 7.5 Net Change

~571 lines removed from frontend, ~530 lines added to backend (3 new services + migration + routes). Roughly net neutral on line count but:
- One implementation instead of four
- Server-side resilience instead of browser dependency
- Real token/cost data instead of zeros (including failed validation attempts)
- DB persistence instead of localStorage
- Automatic engineering validation loop (previously manual)

---

## 8. Token & Cost Fix

### 8.1 Current Bug

All deliverables show `tokens_input: 0`, `tokens_output: 0`, `cost_usd: 0.00`.

The frontend never captures usage data. Gateway events contain it, but the pipeline/task code ignores it. The `calculateCost()` function in `orchestratorService.js` exists and works — it just never receives real numbers.

### 8.2 Fix

HTTP SSE final chunk includes:
```json
{ "usage": { "prompt_tokens": 4521, "completion_tokens": 1893, "total_tokens": 6414 } }
```

Backend records each attempt in `task_run_attempts` with per-attempt token counts and cost. When creating the final deliverable, it queries cumulative totals:

```javascript
const cumulative = db.prepare(`
  SELECT SUM(tokens_input) as total_input, SUM(tokens_output) as total_output, SUM(cost_usd) as total_cost
  FROM task_run_attempts WHERE task_id = ?
`).get(taskId)
```

This means deliverable cost includes ALL gateway calls for that task — initial prompt, stall nudges, and failed validation retries. No token usage is lost.

Existing `calculateCost()` computes USD from `openclaw.json` pricing per attempt. No new calculation code needed — just real inputs at every attempt.

---

## 9. Recovery

### 9.1 Backend Restart During Task Execution

```
1. Backend restarts
2. On startup: query pipeline_runs WHERE status = 'running'
3. For each running pipeline:
   a. Get current_task_id and current_session_key
   b. Call chat.history via internal WS utility
   c. Scan for TASK_COMPLETE in assistant messages
   d. If found: capture deliverable, advance pipeline
   e. If not found: check task status
      - If task still in_progress: re-send prompt (nudge) via HTTP
      - If task was transitioned by gateway restart sentinel: handle accordingly
4. Resume pipeline from current position
```

### 9.2 Gateway Restart During Task Execution

```
1. HTTP SSE stream errors/closes
2. Backend detects via fetch error or stream end without [DONE]
3. Wait 30 seconds (gateway restarting)
4. Check chat.history for task completion (gateway 3.24 wakes sessions via heartbeat)
5. If completed: capture deliverable
6. If not: retry the HTTP request (re-sends prompt to same session)
```

---

## 10. Implementation Order

| # | Step | Effort | Details |
|---|---|---|---|
| 1 | OC upgrade 3.13 → 3.24 | Small | Section 2 |
| 2 | Enable HTTP API, smoke test | Small | curl tests |
| 3 | Verify all PS pages still work | Small | Manual check |
| 4 | `gatewayHttpClient.js` | Small | HTTP send + SSE parsing |
| 5 | `gatewayWsUtil.js` | Small | Internal WS for labels/history |
| 6 | `015_pipeline_runs.sql` migration | Small | DB tables (pipeline_runs + task_run_attempts) |
| 7 | `taskRunnerService.js` — runTask + attempt tracking | Medium | Core single-task execution with per-attempt token recording |
| 8 | `taskRunnerService.js` — runPipeline | Medium | Sequential stage execution |
| 9 | API routes in server/index.js | Small | 6 new endpoints |
| 10 | SSE progress endpoint | Small | EventSource server |
| 11 | Restart recovery | Small | Check pipeline_runs on startup |
| 12 | Rewrite `usePipelineRunner.ts` | Medium | SSE consumer + API calls |
| 13 | Simplify `ProjectDetail.tsx` handlers | Medium | Remove gateway listeners |
| 14 | Dead code cleanup (handleGenerateTasks, generating state, processEngineeringCompletion import, OrchestratorService functions) | Small | Grouped with frontend changes |
| 15 | Add Chat thinking indicator | Small | ~10 lines |
| 16 | Integration test: full pipeline, browser closed | — | Smoke test |
| 17 | Integration test: abort mid-task | — | Verify WS abort path |
| 18 | Integration test: backend restart recovery | — | Kill and restart backend |
| 19 | Integration test: engineering validation loop (pass + fail + block) | — | Verify attempt tracking + cumulative costs |
| 20 | Keep `usePipelineRunner.legacy.ts` as backup | — | Delete after 2-3 successful runs |
| 21 | Unit tests for new services | Medium | gatewayHttpClient, taskRunner, attempt tracking |

---

## 11. Edge Cases & Details Caught in Final Audit

### 11.1 Session Viewer — Session Key Access

**Current:** `activeSessionKeys` is React state in StageContent. When user clicks "Session" button, it uses the stored key from SSE events or from the last `task_run_attempts` row.

**Problem:** After the move, the frontend never calls `buildTaskPrompt` (which generates the session key). The session key is created server-side.

**Fix:** The backend must return the session key in SSE events and in the pipeline status API:

```
event: task_started
data: {"taskId":"abc","title":"Scaffolding","stage":"build","sessionKey":"agent:main:dept-engineering:proj-xxx:task-abc:run-1"}
```

The frontend stores `sessionKey` per task from SSE events. The "Session" button uses this. For tasks that ran before the page was open, `GET /api/projects/:id/pipeline/status` includes a `taskSessionKeys` map: `{ [taskId]: sessionKey }`.

Session keys now use random UUIDs (`run-{uuid8}`) so they cannot be reconstructed from task state. The frontend relies on SSE events and `last_session_key` from `task_run_attempts`.

### 11.2 `pipelineRunning` Prop — Disabling Manual Run During Pipeline

**Current:** `StageContent` receives `pipelineRunning` from `usePipelineRunner.isRunning`. This disables the "Run" button on individual tasks while a pipeline is in progress.

**After:** `pipelineRunning` comes from the backend pipeline status. Two approaches:
1. The rewritten `usePipelineRunner` hook exposes `isRunning` from SSE events (same interface, different source). **Preferred — no StageContent changes needed.**
2. Or: `StageContent` checks backend pipeline status directly.

Approach 1 is cleaner. The `usePipelineRunner` hook signature stays the same; only its internals change.

### 11.3 Engineering Validation Loop — Automated with Cumulative Token Tracking

**What exists today:**
The backend already has full validation machinery in `orchestratorService.js`:
- `processEngineeringCompletion(projectId, taskId)` — runs validation checks, git commits on pass, returns feedback on fail, blocks after `MAX_VALIDATION_ATTEMPTS` (3)
- `validation_attempts` counter on the tasks table (synced by the validation loop during execution)
- `formatValidationFeedback()` — formats failure details for agent consumption
- `validateTaskCompletion()` — runs the actual checks (build, lint, type-check, etc.)

**What exists today is NOT automatic.** The current flow:
1. Agent completes task → deliverable created → task goes to `pending_review`
2. CEO manually triggers validation via `POST /api/engineering/complete/:taskId`
3. If validation fails: result returned to CEO, who decides what to do
4. No automatic feedback loop to the agent — retries require manual intervention

The `processEngineeringCompletion` function is imported in ProjectDetail.tsx but **never called** from `handleRunTask` or the pipeline runner. It's only used via the API endpoint for manual CEO-triggered validation.

**What this phase adds:** An automatic retry loop inside `runTask` that:
1. Runs validation automatically after deliverable creation (no CEO trigger needed)
2. On failure: sends formatted feedback to the agent in the same session
3. Agent fixes the code and responds with a new `<!--TASK_COMPLETE-->`
4. Re-validates — up to 3 total attempts
5. Records every attempt's token usage in `task_run_attempts`
6. On final success or block: deliverable gets cumulative totals from all attempts

This is new behavior built on existing machinery. The validation functions don't change — only the orchestration around them becomes automatic.

```javascript
// In taskRunnerService.runTask — automatic engineering validation loop:

async function runEngineeringTaskWithValidation(taskId, projectId, sessionKey, model, abortFlag) {
  const MAX_VALIDATION_ATTEMPTS = 3
  let validationFeedback = null
  
  for (let attempt = 1; attempt <= MAX_VALIDATION_ATTEMPTS; attempt++) {
    // Step A: Send prompt (or validation feedback on retry) and stream response
    const prompt = attempt === 1
      ? buildTaskPrompt(taskId).prompt
      : validationFeedback  // from previous failed validation
    
    // Record attempt start
    const attemptId = crypto.randomUUID()
    db.prepare(`
      INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status)
      VALUES (?, ?, ?, ?, ?, 'running')
    `).run(attemptId, taskId, attempt, sessionKey, model)
    
    const { text, usage } = await sendAndStream(sessionKey, prompt, { model, signal: abortFlag })
    
    // Record attempt completion with token usage
    db.prepare(`
      UPDATE task_run_attempts
      SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = 'completed', completed_at = datetime('now')
      WHERE id = ?
    `).run(usage.prompt_tokens, usage.completion_tokens, calculateCost(model, usage.prompt_tokens, usage.completion_tokens), attemptId)
    
    // Check abort flag (user may have clicked Stop during streaming)
    if (abortFlag.aborted) {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }
    
    // Step B: Check for TASK_COMPLETE marker
    if (!text.includes(TASK_COMPLETE_MARKER)) {
      emitProgress(projectId, 'task_failed', { taskId, error: 'No completion marker after timeout' })
      transitionTask(taskId, 'blocked')
      return
    }
    
    // Step C: Create deliverable with cumulative tokens from all attempts
    const response = text.replace(TASK_COMPLETE_MARKER, '').trim()
    const cumulative = db.prepare(`
      SELECT SUM(tokens_input) as total_input, SUM(tokens_output) as total_output, SUM(cost_usd) as total_cost
      FROM task_run_attempts WHERE task_id = ?
    `).get(taskId)
    
    const deliverable = await createDeliverable({
      task_id: taskId, project_id: projectId,
      content: response, summary: response.slice(0, 200),
      model_used: model, session_key: sessionKey,
      tokens_input: cumulative.total_input,
      tokens_output: cumulative.total_output,
      cost_usd: cumulative.total_cost,
      files_json: extractFilePaths(response),
    })
    
    // Step D: Run validation (calls existing processEngineeringCompletion)
    emitProgress(projectId, 'task_validating', { taskId, attempt })
    const result = await processEngineeringCompletion(projectId, taskId)
    
    if (result.passed) {
      emitProgress(projectId, 'task_validated', {
        taskId, commitHash: result.commitResult?.hash, attempt,
        totalCost: cumulative.total_cost
      })
      return // Success — createDeliverable already handled status transitions
    }
    
    if (result.blocked || attempt >= MAX_VALIDATION_ATTEMPTS) {
      emitProgress(projectId, 'task_blocked', {
        taskId, reason: `Validation failed ${attempt} times`, attempt,
        totalCost: cumulative.total_cost
      })
      return // Blocked — task needs CEO intervention
    }
    
    // Step E: Validation failed, retries remaining — prepare feedback for next loop
    validationFeedback = result.feedback
    emitProgress(projectId, 'task_validation_failed', {
      taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
      feedback: result.feedback.slice(0, 200), // summary for UI
      attemptCost: calculateCost(model, usage.prompt_tokens, usage.completion_tokens)
    })
    
    // Delete the failed deliverable so the next attempt can create a new one
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(taskId)
    
    // Check abort flag before next attempt
    if (abortFlag.aborted) {
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }
    
    // Loop continues: send feedback → stream fix → check TASK_COMPLETE → validate
  }
}
```

**Key points:**
- The loop is: send → stream → record attempt → check marker → create deliverable (cumulative) → validate → if fail: delete deliverable, send feedback → loop
- The `abortFlag` is an AbortController signal shared with the HTTP stream. When `POST /api/tasks/:taskId/abort` is called, it sets `abortFlag.abort()`. The loop checks this between iterations.
- Every attempt's tokens are recorded in `task_run_attempts` immediately after streaming completes — even if validation subsequently fails. No token data is ever lost.
- The deliverable always gets cumulative totals from `SUM()` across all attempts. A task that takes 3 tries shows the true cost, not just the last successful attempt.
- If all 3 attempts fail, the task is marked `blocked` — CEO sees the validation failures and can intervene.
- The frontend `processEngineeringCompletion` API endpoint stays for manual validation triggers from the deliverable review UI (CEO clicks "Re-validate").
- **Note on deliverable deletion:** `createDeliverable` inserts with a new UUID each time — no unique constraint on `task_id`. However, downstream logic (auto-approve, gate checks) keys off task status, so deleting the failed deliverable and resetting task status prevents double-processing. Verify this assumption during implementation: check whether `createDeliverable` has any unique constraints or side effects that would conflict with re-insertion after deletion.

### 11.4 `createDeliverable` Side Effects Chain

The existing `orchestratorService.createDeliverable` triggers a chain of side effects. These all stay unchanged because the backend calls `createDeliverable` internally:

1. **Auto-approve check** — if stage has `approval_mode: 'auto'`, deliverable is auto-approved
2. **Task status → done** — on approval
3. **Spec task plan parsing** — if spec-stage deliverable approved, parse `<!--TASK_PLAN-->` and create downstream tasks
4. **Stage auto-advance** — if all stage tasks are done + auto-approve, calls `directAdvance`
5. **Published URL extraction** — if launch-stage deliverable contains a URL, sets `projects.published_url`
6. **Design doc saving** — saves deliverable content as design doc on disk
7. **Audit logging** — every action logged

These side effects are triggered by `createDeliverable` and `reviewDeliverable`, both of which stay in `orchestratorService.js`. No changes needed. The backend calls the same functions the API routes call.

### 11.5 CostsFooter — Automatically Fixed

The `CostsFooter` component on ProjectDetail already renders cost data from `getProjectCosts(projectId)`. Currently shows `$0.0000 total` because deliverables have zero costs. After this phase, deliverables capture real token/cost data (including all validation attempts). The CostsFooter will display accurate numbers without any frontend changes. Visible, tangible improvement for free.

### 11.6 Concurrent Pipeline + Manual Task Prevention

The API must prevent:
- Starting a pipeline while another pipeline is running for the same project
- Starting a manual task while a pipeline is running for the same project
- Starting a pipeline while a manual task is in_progress for the same project

```javascript
// In POST /api/tasks/:taskId/run and POST /api/projects/:projectId/pipeline/start:
const runningPipeline = db.prepare(
  "SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'"
).get(projectId)
if (runningPipeline) throw new Error('Pipeline already running for this project')

const runningTask = db.prepare(
  "SELECT id FROM tasks WHERE project_id = ? AND status = 'in_progress'"
).get(projectId)
if (runningTask) throw new Error('A task is already in progress for this project')
```

### 11.7 Pipeline Start — No Tasks Array from Frontend

**Current:** `pipeline.start(project.tasks, project.stage)` passes the full task list from React Query data.

**After:** `POST /api/projects/:projectId/pipeline/start { fromStage }` sends only the project ID and starting stage. The backend fetches tasks from DB. This is better — no stale data from the frontend cache.

### 11.8 Pipeline Log Persistence

**Current:** Pipeline log is a `{ time, message }[]` array in React state. Lost on unmount.

**After:** SSE events are ephemeral — if the browser wasn't connected, events are missed. Solution:

The backend stores the pipeline log in `pipeline_runs.log_json` (TEXT column, JSON array). Each `emitProgress` call also appends to the log in DB.

When the frontend mounts and fetches `GET /api/projects/:projectId/pipeline/status`, it includes the full log. The SSE stream then adds new entries in real-time.

```javascript
// In taskRunnerService:
function emitProgress(projectId, event, data) {
  const entry = { time: new Date().toISOString(), event, ...data }
  
  // 1. Send to connected SSE clients
  sseClients.get(projectId)?.forEach(res => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  })
  
  // 2. Persist to pipeline_runs.log_json
  const run = db.prepare("SELECT log_json FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
  if (run) {
    const log = JSON.parse(run.log_json || '[]')
    log.push(entry)
    db.prepare("UPDATE pipeline_runs SET log_json = ? WHERE project_id = ? AND status = 'running'")
      .run(JSON.stringify(log), projectId)
  }
}
```

### 11.9 Multiple Browser Tabs

Multiple tabs can subscribe to the same SSE endpoint. Standard SSE handles this — each connection independently receives events. No special handling needed.

The `usePipelineRunner` hook in each tab will show the same state. No conflicts because all state comes from the backend.

### 11.10 `isConnected` Gating on Dashboard, Activity, Sessions

These pages use `useGatewayStatus()` to gate their React Query calls (only fetch when WS is connected):
- Dashboard: `agents.list`, `sessions.list`, `cron.list`, `logs.tail`
- Activity: `sessions.list`
- Sessions: `sessions.list`

These are all read-only WS proxy calls. **Zero change.** The `isConnected` gating is about the browser's WS connection, which stays exactly as-is.

### 11.11 Connection Status Bar — Backend Health

The App.tsx status bar shows browser WS connection status. After this phase, a second connection exists (backend HTTP to gateway). Should the UI show backend health too?

**Decision:** Not in v1. The backend HTTP connection is stateless (per-request). It either works or it doesn't — there's no persistent "connected" state to display. If an HTTP request fails, it shows up as a task error in the pipeline log, which is more actionable than a status dot.

In v2 (scheduler), a "Scheduler: active" indicator on the Dashboard would make sense. Deferred.

### 11.12 Pipeline Post-Execution Safety (2026-03-30 fix)

The pipeline task loop (`executePipeline`) now performs exhaustive status checking after each `executeTask` returns. Every possible task status is handled — the pipeline never silently continues.

**Post-execution status handling:**

| Task Status | Pipeline Action |
|---|---|
| `queued` | Error pipeline — task reverted (gateway error/timeout/abort) |
| `in_progress` / `validating` | Mark blocked → auto-retry or error |
| `blocked` | Auto-retry (if enabled + within limit) or error |
| `review` / `pending_review` | Pause for CEO review |
| `done` | Increment counter, continue to next task |
| Any other | Error pipeline — unexpected status guard |

**Other pipeline safety fixes:**
- `startTask` failure now errors the pipeline (previously silently skipped via `continue`)
- Auto-retry properly evaluates retried task outcome (done/review/blocked) instead of `continue`-ing past the counter
- OC gateway `task_started` event now includes `message` field for `lastActivity` display
- Abort controller cleaned up in auto-retry `finally` block

**UI update reliability:**
- `project-detail` query polls every 5s when pipeline is active (safety net for SSE)
- SSE `connectSse()` now returns a Promise resolved on `open` event (3s timeout fallback)
- Pipeline `start()` awaits SSE open instead of a fixed 300ms delay

### 11.13 sendBack / Cancel Pipeline Integrity (2026-03-30 fix)

**Root cause:** `sendBack` never cancelled stale `pipeline_runs` records. A paused/errored pipeline from a prior run persisted in the DB with its `current_stage`. On next page load, `getPipelineStatus()` returned the stale record, hydrating `resumeFromStage` to the wrong stage. Clicking "Run Pipeline" then started from the stale stage instead of the project's actual stage.

**Fixes:**

| Area | Change |
|---|---|
| `gateService.sendBack` | Cancels all `running`/`paused` `pipeline_runs` before resetting tasks |
| `ProjectDetail.tsx` | Validates `resumeFromStage` against `project.stage` — ignores stale values pointing to stages before the current one |
| `cancelPipeline` | Returns `{ cancelled, actualStatus }` instead of throwing — frontend can sync state on already-finished pipelines |
| `usePipelineRunner` cancel | Detects `cancelled === false` response and syncs `isRunning: false` + closes SSE |
| `usePipelineRunner` self-correction | Polls `/pipeline/status` every 5s while `isRunning`, auto-corrects if backend reports terminal status |

### 11.14 OC Gateway Model Resolution Fix (2026-03-30)

**Root cause:** `buildTaskPrompt` used the legacy `resolveTaskModel` which only checked `model_override`. When users set a per-stage engine override (e.g. build → OpenClaw) with a paired model, the model was stored as `model_engine_override` — which the legacy function skipped entirely.

**Secondary issue:** The DB stores models as `provider/id` (e.g. `anthropic/claude-sonnet-4-6`) but the gateway's `x-openclaw-model` header expects short IDs (e.g. `claude-sonnet-4-6`). The provider prefix was never stripped.

| File | Change |
|---|---|
| `orchestratorService.js` | Replaced `resolveTaskModel` with `resolveStageModel` in both `buildEngineeringPrompt` and `buildStandardPrompt` return values — checks `model_engine_override` correctly |
| `gatewayHttpClient.js` | Strip provider prefix before setting `x-openclaw-model` header — gateway receives short model ID |
| `taskRunnerService.js` | Added OC gateway path logging (engine, model, session). Fixed `runCliEngineeringTask` `task` variable declared after use (TDZ bug). Removed dead `resolveTaskModel` import |

### 11.15 Future-Proofing: Work Queue Integration

In Phase 6, the scheduler triggers pipeline runs via the work queue. The `taskRunnerService.runPipeline` function must be callable from both:
1. The HTTP API endpoint (user-initiated, immediate)
2. The scheduler service (scheduled, budget-gated)

**Design constraint:** `runPipeline(projectId, fromStage, options)` where `options` can include `{ model, workQueueId, budgetCap }`. The API endpoint calls it with no options. The scheduler calls it with budget/model overrides. Same function, different callers.

`runTask(taskId, options)` follows the same pattern.

---

## 12. Updated Success Criteria (Complete)

- [ ] Pipeline runs to completion with browser closed
- [ ] Manual "Run Task" works via backend API
- [ ] Deliverables show real token counts (non-zero)
- [ ] Deliverables show real cost in USD (non-zero)
- [ ] Token costs include all attempts (failed validation retries not lost)
- [ ] `task_run_attempts` table records per-attempt token usage and cost
- [ ] Deliverable `tokens_input`/`tokens_output`/`cost_usd` are cumulative SUMs from all attempts
- [ ] CostsFooter shows real project costs without frontend changes
- [ ] Pipeline state survives browser refresh and navigation
- [ ] Pipeline state survives backend restart (resumes from DB)
- [ ] Pipeline log persisted in DB, visible after page return
- [ ] Running task indicator shows correctly after page navigation and return
- [ ] Session keys returned in SSE events — Session Viewer works for backend-driven tasks
- [ ] Session labels set correctly on backend-driven sessions
- [ ] Session Viewer dialog shows live updates during backend-driven tasks
- [ ] Abort works: user clicks Stop → task aborted → task returns to queued
- [ ] Pipeline cancel works: cancel → current task aborted → pipeline status cancelled
- [ ] Cannot start pipeline while another is running for same project
- [ ] Cannot start manual task while pipeline is running for same project
- [ ] Engineering validation loop runs automatically after deliverable capture
- [ ] Engineering validation retries work (send feedback, agent fixes, re-validate)
- [ ] Blocked engineering tasks show correctly in UI
- [ ] `createDeliverable` side effects chain works (auto-approve, gate advance, spec parsing, published URL)
- [ ] Stall detection nudges stalled tasks (verify in logs)
- [ ] Gateway restart recovery works (backend detects and resumes)
- [ ] Chat page shows "Thinking..." spinner before first token
- [ ] `pipelineRunning` correctly disables manual Run buttons during pipeline
- [ ] Multiple browser tabs show consistent pipeline state
- [ ] `runPipeline` and `runTask` callable with options (future-proofed for scheduler)
- [ ] Dead code removed: `handleGenerateTasks`, `generating`, `genError`, `getTaskGenerationPrompt`, `createTasksFromGeneration`, unused `processEngineeringCompletion` import
- [ ] All existing pages work unchanged
- [ ] All existing tests pass (366+)
- [ ] Legacy `usePipelineRunner.legacy.ts` removed after confidence

---

_Last updated: 2026-03-30_
