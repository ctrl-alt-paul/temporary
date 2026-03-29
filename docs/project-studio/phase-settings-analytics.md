# Phase: Project Settings Redesign, Execution Controls & Analytics

_Depends on: CLI Engines (complete), Pipeline system (complete), QA routing (complete)._

---

## 1. What This Phase Delivers

Three major features:

1. **Redesigned Project Settings Dialog** — 3-tab layout (Engine & Model, Approvals & Gates, Execution). Per-stage engine routing for ALL task types (not just build). Clearer UI with descriptions.
2. **Execution Controls** — configurable task timeout, auto-retry, elapsed timer on task cards, last-activity tracking for CLI and OC tasks.
3. **Project Analytics / Report Page** — DB-driven metrics + "Ask Dex to Review" with scorecard and written assessment. Accessible as a stage-style button on the project page.

**What changes from current:**
- Engine/model selection moves from a single build-only panel to per-stage dropdowns covering all stages
- All task types (spec, design, QA, ops) can now use CLI engines — not just build
- Timeout and retry are configurable per-project (currently hard-coded or absent)
- Task cards show elapsed time and last activity while running
- New Analytics section on project page with cost/performance data

---

## 2. Database Changes

### Migration: `024_execution_settings.sql`
```sql
-- Execution settings on projects (timeout + auto-retry)
ALTER TABLE projects ADD COLUMN timeout_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN timeout_minutes INTEGER NOT NULL DEFAULT 15;
ALTER TABLE projects ADD COLUMN auto_retry_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN auto_retry_max INTEGER NOT NULL DEFAULT 2;
```

### Migration: `025_per_stage_engine.sql`
```sql
-- Per-stage engine and model overrides (extends existing project_stage_settings)
ALTER TABLE project_stage_settings ADD COLUMN engine_override TEXT;
ALTER TABLE project_stage_settings ADD COLUMN model_engine_override TEXT;
```

### Migration: `026_dex_review.sql`
```sql
-- Dex review storage
CREATE TABLE project_reviews (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  scorecard_json TEXT NOT NULL,    -- JSON: array of {task, engine, score, notes}
  summary_json TEXT NOT NULL,      -- JSON: {overall_score, cost, tokens, duration, first_pass_rate, issues, recommendations}
  assessment TEXT NOT NULL,        -- Markdown: full written assessment
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id)              -- one review per project, replaced on re-run
);
```

---

## 3. Settings Dialog Redesign

### Tab 1: Engine & Model

**Layout:**
- Project default engine selector: `🤖 OpenClaw | ⚡ Claude Code | ⚡ Cursor | 🔄 Auto`
- Project default model dropdown (changes based on selected engine)
- Per-stage table: all 7 stages, each with Engine dropdown + Model dropdown
- Each dropdown has "Default" as first option (inherits project default)
- Stages with overrides are visually highlighted (purple accent)

**Engine descriptions (shown below the selector):**
- OpenClaw — runs via OC gateway agent. Uses your Claude subscription.
- Claude Code — runs via CLI. Stream-json transcripts, session resume on validation failure. Uses your Anthropic subscription.
- Cursor — runs via CLI. No streaming transcripts. Uses your Cursor plan.
- Auto — spec/design/QA/ops → OpenClaw, build → Claude Code.

**Model dropdown behaviour:**
- OpenClaw selected → shows gateway models (from `models.list`)
- Claude Code selected → shows: Opus 4.6, Sonnet 4.6, Haiku 4.5
- Cursor selected → shows: 80+ models fetched live from `agent --list-models`
- "Default" selected → greyed out, inherits project default model

**Priority chain (must be documented in the UI):**
```
Task override → Stage override → Project default
```

Per-task overrides remain on individual task cards (EngineOverrideChips) for queued tasks.

**Backend changes:**
- `getEffectiveEngine(project, task)` updated to check `project_stage_settings.engine_override` between task override and project default
- `getEffectiveModel()` updated similarly
- `executeTask()` routing: currently only routes engineering build tasks to CLI engines. Must route ANY task to CLI if its effective engine is `claude-code` or `cursor`.

**Routing change for non-build tasks:**
- Spec tasks via CLI: `buildCliTaskPrompt()` already builds prompts from playbooks. Just needs to skip the engineering-only guards in `executeTask()`.
- Design tasks via CLI: same — playbook prompt + CLI spawn.
- QA tasks via CLI: builds QA prompt, spawns CLI, parses report from result.
- Ops tasks via CLI: deploy prompt, CLI spawn.
- The OC gateway path remains unchanged for tasks with engine = `openclaw`.

### Tab 2: Approvals & Gates

**Layout:**
- Per-stage dropdown: `👁 Manual` or `⚡ Auto` for each of 7 stages
- Bulk buttons: `[All Manual]` `[All Auto]`
- QA Bug Routing: dropdown — `Auto-fix` (creates fix tasks, resumes pipeline) or `CEO Review` (pauses pipeline)
- Wireframe Mode: dropdown — `CEO Review` (must approve before build) or `Auto` (auto-approves) or `Off` (skip wireframe task)

**Descriptions in the UI:**
- Manual = deliverable goes to `pending_review`, CEO approves before advancing. Pipeline pauses.
- Auto = deliverable goes straight to `done` on validation pass. Pipeline continues.
- QA Auto-fix = fix tasks created automatically, pipeline resumes build. No CEO input needed.
- QA CEO Review = pipeline pauses at test stage for CEO to review bugs and decide.
- Wireframe Off = wireframe task skipped entirely (auto-create check won't fire).

**Pipeline integration:** The pipeline runner already checks `isAutoApproval()` per stage. No change needed — just ensure the settings are read correctly.

### Tab 3: Execution

**Layout:**
- Task Timeout toggle: `[On/Off]` + minutes input
- Auto-Retry toggle: `[On/Off]` + max retries input
- Read-only info section: "Task cards always show elapsed time and last activity regardless of these settings."

**Task Timeout:**
- When enabled: if no activity detected for N minutes, task transitions to `blocked` with reason "Task timed out after Xm with no activity."
- "Activity" = different per engine:
  - Claude Code: stream-json events (tool calls, messages). Each event resets the timer.
  - OC Gateway: messages in the session (received via gateway WS events). Each message resets the timer.
  - Cursor: no activity tracking possible. Timeout uses elapsed time from task start (not last activity).
- When disabled: no automatic blocking. CEO uses the Stop button manually.
- Default: Off (CEO is in control).

**Auto-Retry:**
- When enabled: if a task is blocked (timeout, validation failure after all resume attempts, CLI error), automatically reset the task (clear deliverable, revert file changes) and re-run it. Up to N times.
- After max retries exhausted: task stays `blocked`, pipeline pauses.
- This is a full fresh restart — different from validation resume (which continues the same session).
- Default: Off.

**Backend implementation:**
- `runTask()` / pipeline runner: after a task transitions to `blocked`, check `auto_retry_enabled` and `auto_retry_max`. If retries remaining, call `resetTask()` then `runTask()` again.
- Track retry count: add `auto_retry_count` to `task_run_attempts` or use attempt number.
- Pipeline runner: if auto-retry exhausts, emit `pipeline_paused` event.

---

## 4. Task Card — Elapsed Timer & Last Activity

### Elapsed timer
- Shown on ALL `in_progress` tasks.
- Format: `⏱ 3m 42s` — updates every second via `setInterval`.
- Source: `task_run_attempts.started_at` for the current attempt.
- The timer is purely frontend — no backend polling needed.

### Last activity indicator
- Shown on `in_progress` tasks where activity data is available.
- Format: `Last: Write js/main.js — 12s ago` or `Last: agent message — 5s ago`

**Data sources by engine:**

| Engine | Activity source | How it reaches the UI |
|--------|----------------|----------------------|
| Claude Code | stream-json events via SSE `task_progress` | SSE listener in `usePipelineRunner` stores last event timestamp |
| OC Gateway | session messages via gateway WS | Gateway event listener already exists in `SessionViewerDialog` — extract last message timestamp |
| Cursor | None — no streaming | Show `⏱ 3m 42s` only, no "Last activity" |

**Implementation:**
- `usePipelineRunner` already receives `task_progress` SSE events. Store `lastActivityTime` in state.
- Task card reads `lastActivityTime` and displays relative time.
- For OC gateway: the existing gateway WS event listener (in `SessionViewerDialog`) can also update `lastActivityTime` — but this requires the session viewer to be open. Alternative: have the backend emit `task_progress` SSE events when OC gateway messages arrive, so `usePipelineRunner` receives them.

**Recommended approach for OC gateway activity:**
- In `taskRunnerService.js`, the OC gateway streaming path receives chunks from `sendAndStream`. Add an SSE `task_progress` emit every ~10 seconds during streaming with `{ taskId, message: 'Agent working...' }`. This keeps the activity tracker alive without needing the session viewer open.
- When the agent produces a substantive message (tool call, text block), emit a more specific progress event.

### Stop button
- Already implemented. Shows on `in_progress` tasks.
- Kills process (CLI) or aborts session (OC), reverts file changes, transitions to `queued`.

---

## 5. Project Analytics / Report Page

### Access
- Stage-style button on project page: `[📐 Spec] [🎨 Design] [🔨 Build] [🧪 Test] [🚀 Launch] [📊 Report]`
- Always accessible regardless of project stage.

### DB-Driven Metrics (always available, no token cost)

**Summary cards:**
- Total cost (sum of all `task_run_attempts.cost_usd`)
- Total tokens (sum of input + output)
- Total duration (first task `started_at` to last task `completed_at`)
- Completion rate (done tasks / total tasks)
- First-pass rate (tasks where attempt 1 passed / total completed tasks)
- Auto-calculated quality score (formula below)

**Quality score formula:**
```
per_task_score:
  first_pass (attempt 1 passed, no retries) = 5
  resumed_and_fixed (validation failed, resume succeeded) = 4
  retried_and_passed (full retry needed) = 3
  blocked_then_manual_fix = 2
  still_blocked = 1

project_score = average of all task scores
```

**Stage breakdown table:**
| Stage | Tasks | Done | Cost | Tokens | Avg Duration | Engine | Model | First-Pass |
|-------|-------|------|------|--------|-------------|--------|-------|------------|

**Engine comparison (if multiple engines used):**
| Engine | Tasks | Avg Cost | Avg Time | First-Pass Rate |
|--------|-------|----------|----------|-----------------|

**Task timeline:**
- Horizontal bar chart showing each task's start → end time.
- Colour-coded by status (green = done, yellow = pending, red = blocked).
- Shows attempt markers (dots) for tasks with multiple attempts.

**Attempt history per task (expandable rows):**
| Attempt | Status | Cost | Tokens | Duration | Engine/Model | Session |
|---------|--------|------|--------|----------|-------------|---------|
With a "View Transcript" link for CLI tasks.

### Dex Review (on-demand, costs tokens)

**Trigger:** `[🤖 Ask Dex to Review]` button on the Report page.

**What Dex receives:** Project brief, all task deliverable content, all attempt data, file manifest, validation results, cost data.

**What Dex produces:**

1. **Scorecard table** (stored as `scorecard_json`):
```json
[
  {"task": "Write product spec", "engine": "OC/Sonnet", "score": 5, "notes": "Clean breakdown"},
  {"task": "Scaffolding", "engine": "CC/Sonnet", "score": 4, "notes": "Minor: missing test stub for audio module"}
]
```

2. **Summary** (stored as `summary_json`):
```json
{
  "overall_score": 4.1,
  "total_cost": 2.14,
  "total_tokens": 892000,
  "total_duration_s": 2040,
  "first_pass_rate": 0.75,
  "rejection_rate": 0,
  "top_issues": [
    "Core feature task implemented beyond scope",
    "QA report was surface-level"
  ],
  "recommendations": [
    "Tighten feature task descriptions with explicit scope boundaries",
    "Use Claude Code for QA — can actually run the code"
  ]
}
```

3. **Written assessment** (stored as `assessment` markdown):
Full analysis with code examples, specific file references, comparison to brief requirements, playbook adherence check. Detailed enough to act on.

**Display:**
- Scorecard table shown at top of Report page when a review exists.
- Summary metrics merged with DB metrics cards.
- Written assessment shown below in a collapsible section.
- Button changes to `[🔄 Re-run Review]` when a review exists.
- Timestamp shown: "Reviewed by Dex on 2026-03-29 at 22:15"

### How "Ask Dex to Review" works technically
- Frontend sends `POST /api/projects/:id/dex-review`
- Backend gathers all project data (brief, tasks, deliverables, attempts, costs)
- Backend sends to OC gateway as a structured prompt with instructions to produce the scorecard + summary + assessment in a specific format
- Response parsed, stored in `project_reviews` table
- Frontend polls for completion, then displays

---

## 6. Extend Engine Routing to All Task Types

### Current state
- `executeTask()` only routes to CLI engines for `task.department_id === 'engineering' && task.stage === 'build'`
- All other tasks (spec, design, QA, ops) always go through OC gateway

### Required change
- Remove the `isEngineeringBuild` guard
- Route ANY task to CLI engine if `getEffectiveEngine()` returns `claude-code` or `cursor`
- Keep OC gateway path for engine = `openclaw`

### Task type considerations

| Task type | CLI engine viable? | Notes |
|-----------|-------------------|-------|
| Spec (product) | ✅ | Needs brief + canvas data as context. Already in the prompt. |
| Design | ✅ | Needs spec + brief. Already in the prompt. |
| Wireframe (design) | ✅ | Needs visual system output. Already in the prompt. |
| Build (engineering) | ✅ | Already working. |
| QA (test) | ✅ | Needs project files + spec. CLI can read files directly. |
| Ops (launch) | ⚠️ | Deploy tasks may need `here-now` CLI. CLI engine has Bash access. |

### Prompt building
- `buildCliTaskPrompt()` currently only handles engineering tasks.
- Extend to handle all departments: read the appropriate playbook module, inject project context, build the prompt.
- Fall back to `buildTaskPrompt()` (OC version) for structure, but strip the OC-specific TASK_COMPLETE marker instructions.

### Validation
- Engineering tasks: git diff + file validation + test runner → already working.
- Non-engineering tasks via CLI: check for expected output file (e.g. `docs/spec.md` for spec, `docs/design/visual-system.md` for design, QA report file for test). Use the existing `validateTaskCompletion()` which checks file existence.

---

## 7. File Changes Summary

### New files
- `src/components/project/ProjectReport.tsx` — Analytics/Report page component
- `server/db/migrations/024_execution_settings.sql`
- `server/db/migrations/025_per_stage_engine.sql`
- `server/db/migrations/026_dex_review.sql`

### Modified files
- `src/components/project/StageSettingsDialog.tsx` — full rewrite to 3-tab layout
- `src/pages/ProjectDetail.tsx` — Report stage button, task card timer, last activity
- `src/hooks/usePipelineRunner.ts` — track lastActivityTime from SSE events
- `server/services/taskRunnerService.js` — timeout logic, auto-retry, OC activity SSE, all-stage CLI routing
- `server/services/cliEngineService.js` — remove build-only guards
- `server/services/orchestratorService.js` — extend `buildCliTaskPrompt` for all departments
- `server/services/stageSettingsService.js` — per-stage engine/model getters
- `server/index.js` — Dex review endpoint, execution settings API, per-stage engine API
- `server/services/projectService.js` — analytics query functions

### Test files
- Update migration counts in existing tests
- New: `tests/execution-settings.test.ts`
- New: `tests/per-stage-engine.test.ts`
- New: `tests/analytics.test.ts`

---

## 8. Implementation Order

1. **Migrations** (024, 025, 026) — schema foundation
2. **Per-stage engine routing** — backend: extend `getEffectiveEngine`, stage settings service, `executeTask` routing
3. **Settings dialog redesign** — 3 tabs, all controls
4. **Execution settings** — timeout + auto-retry backend logic
5. **Task card timer + last activity** — frontend + OC activity SSE emits
6. **Analytics page** — DB metrics, layout, stage button
7. **Dex review** — endpoint, prompt, storage, display
8. **Tests** — per-stage engine, execution settings, analytics queries

_Estimated scope: ~2000 lines new, ~500 lines modified._
