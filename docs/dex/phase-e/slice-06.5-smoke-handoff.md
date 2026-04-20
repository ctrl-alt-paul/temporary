# Slice 06.5 — E2E smoke handoff for next session

**Written:** 2026-04-20 after the fourth smoke run.
**Current state:** Harness drives the pipeline end-to-end (spec → maintain, site published) but the closing handshake is broken. The launch→maintain gate advance uses `directAdvance` which skips the completion-report hook; `PROJECT_COMPLETED` / `COMPLETION_REVIEW_OFFERED` never fire; harness waits 10 min then aborts with `per_event_timeout`. Five issues identified below, three are smoke-specific, two are real pipeline bugs exposed by the smoke. No fixes shipped — this handoff is for the next agent to implement.

This doc is a handoff. Read every section before touching code. The CEO has explicitly said throughout this slice: *"investigate; don't ask me to verify facts you can check"* and *"fix it once, full scope in one slice — don't ship minimum-viable + follow-up."*

---

## 1. Before you do anything

### 1.1 Required reading (in order)

- `docs/dex/phase-e/SESSION-PROTOCOL.md` — the rulebook. Six sections. Read every section.
- `docs/dex/phase-e/SLICE-INDEX.md` — the slice roadmap, orphan-spec audit, drift history.
- `docs/dex/phase-e/slice-06.5-e2e-harness.md` — the slice doc itself. CEO-agreed scope.
- `docs/dex/phase-e/open-questions.md` — pending CEO decisions.
- **THIS doc** — end to end.

### 1.2 Required standards

- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md` — file-size cap 700 lines (target 400), no hardcoded design values, TS strict, services-layer for APIs, boy-scout rule.
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md` — schema-of-truth. Always verify column names against this before writing SQL. Example past drift: doc said column `kind`; real column is `definition_type`.
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md` — tasks / deliverables / gates / autonomy modes.

### 1.3 Memory files (auto-loaded — read them)

Located at `/home/paul/.claude/projects/-home-paul/memory/`:

- `project_phase_e_state.md` — shipped slices, next order, open questions.
- `feedback_audit_hardcoded_values.md` — every threshold / cadence / expiry goes in `dex_settings` with a UI surface. DB-only settings are a defect.
- `feedback_report_format.md` — plain English, numbered questions, recommendations with one-line rationale, concrete examples.
- `feedback_investigate_dont_ask.md` — verify facts yourself. Don't offload to CEO.
- `feedback_fix_it_once.md` — full scope in one slice. No partial shipments.

### 1.4 Verify environment BEFORE any action

```bash
git branch --show-current   # must return: phase-e-dex-intelligence
systemctl --user is-active mission-control-dev.service   # must return: active
```

If service is down: `systemctl --user restart mission-control-dev.service`.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control/`.

---

## 2. What Project Studio actually does (orient yourself)

### 2.1 The team

- **CEO (Paul)** — single user. Drives Dex via chat in **Dex HQ** (`/dex` route in the UI). Approves, directs, answers open questions.
- **Dex** — Chief of Staff. The `main` OC agent at `~/.openclaw/agents/main/`. Reasons + executes via the PS supervisor (ledger + danger-zone + budget gates wrap every tool call). Dex HQ chat reaches Dex via `POST /api/dex/chat/stream` (SSE).
- **Specialists** — six on-demand engines, NOT OC agents:
  - **Knox** — architect / scaffolding
  - **Nova** — design / UX / wireframes
  - **Stitch** — code quality (also wireframe in some task types)
  - **Stride** — engineering (build + integration)
  - **Rift** — QA / testing
  - **Echo** — publish / ops / deploy
  - Dex picks tier via `tierResolverPhaseE.resolve()` per task.

**Other `~/.openclaw/agents/` dirs** (orchestrator, harbourmaster, qa, review, …) belong to different OC workspaces. Ignore them.

### 2.2 Autonomy modes (per project, on `projects.dex_autonomy_mode`)

| Mode | What happens |
|---|---|
| `manual` | Nothing auto. Dex recommends; CEO acts. |
| `supervised` | Auto-acts on allowlisted actions; queues approval for danger-zone + deliverables + gates. |
| `autonomous` | Free within budget + retry caps + authority cascade. |
| `continuous` | Same as autonomous, plus self-initiates the next cycle on project completion. |

### 2.3 Authority cascade (server/services/dex/authorityService.js)

Most-specific first: `project + role + action` → `project + action` → `role + action` → `global + action`.
Resolutions: `auto` / `escalate` / `block` / `log_only`. Default on no match: `escalate` (fail-closed).

CEO governs via:
- **Dex HQ → Settings → Danger Zone tab** — global defaults + allowlist.
- **Dex HQ → Settings → Projects tab** — per-project overrides.

### 2.4 Project lifecycle (stages)

`spec → design → build → test → launch → maintain → grow`

Each stage has tasks. Tasks produce deliverables. Deliverables get reviewed (auto or queued for CEO depending on autonomy + stage approval mode). When all stage tasks are done + all deliverables approved, the gate advances.

**Gate advancement paths:**
- `gateService.requestAdvancement()` — logs `GATE_ADVANCE_REQUESTED`, needs approval.
- `gateService.approveAdvancement()` — resolves a pending request. **Fires `completionReportService.generateCompletionReport(projectId)` at launch→maintain.** This is the canonical CEO approval path.
- `gateService.directAdvance()` — skips the request/approve dance. Validates + merges branch + advances + logs `GATE_APPROVED`. **Does NOT fire the completion report hook.** ← This is issue #1 below.
- Toolbelt tool `approve_gate` → wraps `approveAdvancement` (needs pending request first, NOT a direct advance).
- Toolbelt tool `request_gate_advance` → wraps `requestAdvancement`.
- No tool wraps `directAdvance`; the harness calls it via the service directly.

### 2.5 Key DB tables (verify before SQL)

```bash
sqlite3 server/data/project-studio.db ".schema <table>"
```

- `projects` — 47 columns. Key ones: `id`, `name`, `stage`, `status`, `dex_autonomy_mode`, `path`, `build_engine` (defaults `'openclaw'`), `chat_model`, `review_model`, `published_url`, `total_cost_usd`, `reschedule_buffer_min`, `max_reschedule_attempts`.
- `briefs` — `id`, `project_id`, `idea_id`, `content_json` (JSON with name/description/problem/features/techStack/…), `status` (`pending`/`approved`), `version`, `approved_at`, `approved_by`.
- `ideas` — preceded by brief.
- `tasks` — `id`, `project_id`, `department_id`, `title`, `description`, `stage`, `status` (`queued`/`in_progress`/`done`/`blocked`/`skipped`/`validating`/`manual_in_progress`), `task_type`, `sort_order`, `priority`, `engine_override`, `completed_at`, `qa_round`.
- `task_run_attempts` — one row per attempt. `task_id`, `attempt`, `engine_used`, `model_used`, `cost_usd`, `decision_json`, `status`, `started_at` (**SQLite default format `YYYY-MM-DD HH:MM:SS`**), `completed_at`.
- `task_deliverables` — `task_id`, `project_id`, `content`, `summary`, `status`, `source_proposal_id`, `cost_usd`.
- `work_queue` — the scheduler's dispatch surface. One row per scheduled or queued unit of work. `task_id`, `plan_id`, `plan_sequence`, `status` (`queued`/`scheduled`/`running`/`completed`/`failed`/`cancelled`), `scheduled_at`, `model_override`, `engine_override`, `depends_on_job_id`. Plan materialisation creates these rows.
- `audit_log` — immutable event ledger. `event_type`, `entity_type`, `entity_id`, `project_id`, `message`, `metadata_json`, `created_at` (**SQLite default `YYYY-MM-DD HH:MM:SS`**), `actor`, `output_json`, `pinned`, `reverted_at`.
  - Key event types for smoke analysis: `E2E_SMOKE_STARTED`, `E2E_SMOKE_COMPLETED`, `E2E_SMOKE_FAILED`, `PLAN_PROPOSED`, `PLAN_APPROVED`, `PLAN_MATERIALISED`, `TASK_STATUS_CHANGED`, `TASK_COMPLETED`, `TASK_VALIDATION_PASSED`, `TASK_VALIDATION_FAILED`, `DELIVERABLE_CREATED`, `DELIVERABLE_APPROVED`, `TASKS_CREATED_FROM_PLAN`, `TASK_PLAN_PARSED`, `GATE_APPROVED`, `GATE_ADVANCE_REQUESTED`, `PROJECT_COMPLETED`, `COMPLETION_REVIEW_OFFERED`, `PUBLISHED_URL_SET`, `STAGE_SENT_BACK`.
  - **Datetime lex-compare gotcha**: `audit_log.created_at` stores SQLite format (`2026-04-20 12:34:56`). JS `new Date().toISOString()` is ISO (`2026-04-20T12:34:56.000Z`). Raw string comparison of SQLite-format vs ISO is BROKEN (space 0x20 < T 0x54). Always wrap the param with `datetime(?)` in SQL when comparing against `created_at`. We fixed this in `e2eSmokeService.recentEvents` and `heartbeatService.pollNewEvents`; other places may still have it.
- `dex_settings` — KV store, `key` + `value_json` (JSON string). Get/set via `settingsService.get(key, default)` and `set(key, value)`.
- `dex_sessions` + `dex_messages` — Dex HQ chat sessions.
- `project_chat_sessions` + `project_chat_messages` — per-project chat sessions (different from Dex HQ).
- `dex_monitors` — condition-based monitors fired by `monitorService`.
- `proposals` — `source`, `type`, `target_project_id`, `chat_session_id`, `similar_to_json`, `validation_id`, `evidence_json`.
- `authority_rules` — authority cascade rows; resolver reads these.
- `project_chat_sessions.session_type` — `'chat'` (default) | `'review_project'` | `'review_task'` | `'proposal'` (added in slice 5.6).

### 2.6 Chat surfaces

- **Dex HQ chat** (`/dex`):
  - Session types: `global` (one per user), `project` (per-project), `adhoc`.
  - **Only** `POST /api/dex/chat/stream` triggers Dex's LLM (SSE response).
  - `POST /api/dex/sessions/:id/messages` is a raw insert — does NOT trigger Dex.
  - Important: Dex's LLM uses the system prompt in `dex_settings.persona_prompt` + injected proposal context when `source_proposal_id` is set on the session (via `projectChatPromptBuilder.buildProposalContextSection`).
- **Project Chat** (`/projects/:id/chat`):
  - Per-project full-context chat with Claude CLI (different from Dex HQ).
  - `getPromptState(projectId, sessionId?)` assembles the system prompt via `projectChatPromptBuilder`. Includes brief, tasks, canvas, + slice-5.6 proposal-context section when the session has `source_proposal_id`.
- **Deep-linking**: `/projects/:id/chat?session=XYZ` preselects that session. `useDexSessions` reads `?session=` from the URL on mount and preselects (synchronous via useState initializer, else it loses a race with `chatQuery.data.activeSessionId`). Pre-slice-5.6 bug; now fixed.

### 2.7 Heartbeat + notifications + scheduler

- `heartbeatService` — runs a 5-second fast tick (audit_log polling) + 5-min reconcile tick (system monitors) + 30-min slow tick (summarisation). Event-driven event handlers: `TASK_FAILED` (auto-retry), `TASK_COMPLETED` (resume pipeline OR advance gate), `DELIVERABLE_CREATED` (auto-approve in autonomous OR notify in supervised), `GATE_ADVANCE_REQUESTED` (note).
  - **Bug we fixed during slice 6.5**: `pollNewEvents` was using naive lex-compare against ISO cutoff. It has been silently missing every event for who knows how long. Fixed with `datetime(?)` wrap. Audit all similar query patterns.
- `schedulerService` — 60-second tick on `work_queue`. Picks up `status='queued'` rows whose `scheduled_at` (hard floor per slice 1) has passed. `plan_sequence` + predecessor-done gating prevents out-of-order dispatch. Task-type plan rows have a `COALESCE`-floor on `next_run_at` that respects `scheduled_at`.
- `notificationDispatcher` — maps audit events to channels (app / Telegram). `DELIVERABLE_CREATED` → `deliverable.pending_review`, severity `warn`, both channels. Supervised-mode heartbeat path dispatches on this.

### 2.8 Toolbelt (server/services/dex/toolbelt.js + toolRegistry/)

Every mutation Dex makes goes through `toolbelt.invoke(toolName, input, ctx)`.
- `ctx.actor` — who's calling (`dex`, `e2e-smoke`, `ceo`, `sub-agent:rift`, …).
- `ctx.mode` — autonomy mode (`manual`/`supervised`/`autonomous`/`continuous`).
- `ctx.projectId` — for project-scoped tools.
- `ctx._bypass_gates` — skip STOP check + danger-zone gate. Used by internal approval resolver + the E2E smoke harness (since it IS the CEO-equivalent).

Danger-zone gate: tools with `danger_zone: true` + `requires_approval_in: ['supervised', 'autonomous', 'continuous']` queue for CEO unless `_bypass_gates` or the danger-zone allowlist permits.

**Tool names worth remembering** (verified in registry):
- `propose_plan`, `decide_plan`, `plan_project_schedule`, `feasibility_check`, `reschedule_plan`, `cancel_plan`
- `create_task`, `retry_task_with_prompt`, `bulk_create_tasks`
- `create_proposal`, `update_proposal`, `approve_proposal`, `reject_proposal`, `shelve_proposal`, `validate_proposal`, `merge_proposals`, `split_proposal`, `attach_evidence`, `followup_research`
- `review_deliverable` — **validator requires `decision: 'approved'` (past tense), NOT `'approve'`**
- `review_project` — the review composite from slice 5
- `request_gate_advance`, `validate_gate_ready`, `approve_gate`, `reject_gate`, `send_back_stage` — gate tools
- `send_notification`
- **`advance_gate`** — **DOES NOT EXIST.** This was a long-standing typo in heartbeat; we fixed it to call `approve_gate`. If you see `advance_gate` anywhere, it's a bug.
- `run_e2e_smoke` (slice 6.5)
- `create_definition_draft`, `update_os_definition`, etc. (os-definitions tools)

### 2.9 Personas & prompts (slice 5)

- `os_definitions` table holds managed prompts.
- Persona keys: `persona/{stitch,rift,nova,stride,knox,echo}`. Dex's persona lives separately in `dex_settings.persona_prompt`.
- Task-type prompts: `task-prompt/{agent}/{task_type}` (e.g. `task-prompt/stitch/review`).
- Loader: `server/services/promptLoader.js` `loadPrompt(key, fallback)`.
- CEO edits prompts at: **Dex HQ → Settings → Personas & Prompts tab** (7-pill agent switcher: Dex + 6 specialists, versioned via `os_definition_versions`).

### 2.10 Settings UI tabs

Dex HQ → Settings has 11 tabs. Relevant to smoke analysis:
- **Budget** — credit thresholds, planner risk, retention.
- **Heartbeat** — poll intervals, autonomous reviews, credits snapshot, **Diagnostics section (slice 6.5)** with the "Run end-to-end smoke test" button + 5 smoke settings.
- **Personas & Prompts** — prompt editor.
- **Danger Zone** — authority cascade defaults + allowlist.
- **Projects** — per-project autonomy overrides.

### 2.11 Slice index (where we are in Phase E)

Shipped on branch `phase-e-dex-intelligence`:
- Slice 1 — authority wiring + reschedule + plan rationale
- Slice 2 — UI + visibility
- Slice 4 — credits forecast + retention + projectAt
- Slice 5 — reviews + specialist personas + prompt editor + cadence UI
- Slice 5.6 — Proposals UI pass (§10 §6 + §7)
- Slice 6 — completion hook
- **Slice 6.5 — this one. In flight.**

Next (per recommended order): 7 (audit_ps) → 8 (autonomous cadence) → 11 (§05 Notifications & Receipts — placeholder, no slice doc yet) → 3 (Dex Guide, deliberately last) → 9 (§07 UI parity) → 10 (coding-standards validators).

Open questions currently blocking code:
- `open-questions.md #2` — stage coupling (out-of-stage tasks orphaned by `checkPlanGate`).
- `open-questions.md #3` — reviews at any project stage, not just completion.

Do NOT start code in those areas.

---

## 3. What the E2E smoke test is (from slice-06.5-e2e-harness.md)

### 3.1 Purpose

Prove the full project lifecycle works end-to-end before each Phase E → F handoff. This is a **periodic health check CEO triggers manually**, not a CI test. Real LLM calls (Sonnet preferred), cost-bounded (default $10 cap), time-bounded (default 90 min), visible post-mortem (project + folder kept, markdown report written).

**NOT a unit test. NOT CI. NOT automated.** The point is: one button / one chat command, CEO walks away, comes back and checks the outcome.

### 3.2 Architecture (agreed in-session)

- **Dummy project** — harness creates a throwaway project via the canonical `createProjectFromBrief` path. No bespoke bypasses. Lives at `~/.openclaw/workspace/projects/e2e-smoke-weather-widget-<timestamp>/` like any other project.
- **Canned brief** — `tests/fixtures/e2e-brief-weather-widget.json` (weather widget: HTML + CSS + JS, Open-Meteo API, no framework, no auth, no forecasts). Brief fixture is version-controlled so every smoke starts identically.
- **Supervised autonomy** — exercises the approval chain. Harness approves deliverables + advances gates as the CEO surrogate.
- **Tool-direct API POSTs** — harness invokes `/api/dex/invoke` tool endpoints directly:
  - `propose_plan` → `decide_plan(approve_execute)` (kickoff)
  - `review_deliverable(decision='approved')` — on each `DELIVERABLE_CREATED`
  - `gateService.directAdvance()` called directly (NOT `approve_gate` — that tool requires a pending request to resolve)
  - `review_project` — on `COMPLETION_REVIEW_OFFERED`
  - **NOT** `/api/dex/chat/stream` — we don't do chat-mimic. Dex's LLM chat interpretation is a separate test concern.
- **Event-driven state machine** — polls `audit_log` every 3s (via `recentEvents()` — must use `datetime(?)` wrap, see §2.5 gotcha) + polls `tasks.status` to decide when to advance gates. Doesn't rely on `GATE_ADVANCE_REQUESTED` audit because that only fires when someone explicitly calls `requestAdvancement` — which nobody does automatically.
- **Idempotent replan** — after spec completes, TASK_PLAN parses and creates design/build/test/launch task rows but they're NOT yet in work_queue. `replanRemaining()` proposes a fresh completion plan to materialise them. Skips if every queued task is already in work_queue (dedupe). Fixed during slice 6.5 — duplicate work_queue rows were making tasks run twice.
- **Cost + time caps** — settings: `e2e_smoke_max_cost_usd` (default 10), `e2e_smoke_max_wait_min` (90), `e2e_smoke_event_poll_sec` (3), `e2e_smoke_per_event_timeout_min` (10), `e2e_smoke_model` (`'sonnet'`).
- **Post-mortem** — project + folder stay after run. Markdown report written to `docs/smoke-reports/e2e-smoke-<ISO-timestamp>.md`. Summary posted to the project's Dex HQ session. One-line signal posted to the global Dex HQ session.
- **Done signal** — `E2E_SMOKE_COMPLETED` audit on success, `E2E_SMOKE_FAILED` on any abort path (`time_cap_exceeded`, `cost_cap_exceeded`, `per_event_timeout`, `propose_plan_failed`, `review_project_failed`, `seed_failed`).

### 3.3 Expected happy path

```
1. runSmokeTest() → seed idea + approved brief + project → spec task auto-seeded
2. Switch project to supervised autonomy
3. invoke propose_plan (1 task: Write product spec) → decide_plan(approve_execute)
4. Scheduler dispatches spec task
5. Specialist writes docs/spec.md with TASK_PLAN block
6. DELIVERABLE_CREATED → harness invokes review_deliverable(approved)
7. Orchestrator parses TASK_PLAN → 6 new tasks created in design/build/test/launch
8. hasUnplannedTasks=true → replanRemaining fires → propose_plan + decide_plan
9. directAdvance(project) → spec → design
10. (loop) design tasks run, deliverables approved, design → build
11. Build tasks run, deliverables approved, build → test
12. Test tasks run (QA pass), test → launch
13. Launch task publishes to here.now (PUBLISHED_URL_SET)
14. launch → maintain via directAdvance
15. *** SHOULD FIRE *** generateCompletionReport(projectId) → PROJECT_COMPLETED audit + COMPLETION_REVIEW_OFFERED audit + completion report posted to project session
16. Harness polls, sees COMPLETION_REVIEW_OFFERED → invokes review_project
17. review_project fans out Stitch/Rift/Nova/Echo, files proposals
18. Harness writes smoke report + posts summary to project session + one-liner to global
19. E2E_SMOKE_COMPLETED audit → activeRuns.delete(runId)
```

### 3.4 Where things live

- **Slice doc:** `docs/dex/phase-e/slice-06.5-e2e-harness.md`
- **Service:** `server/services/dex/e2eSmokeService.js`
- **Tool:** `server/services/dex/toolRegistry/smoke.js` (registered in `toolRegistry/index.js`)
- **Intent rule:** `server/services/dex/intentParser.js` — `"run smoke test"`, `"run e2e smoke"`, `"run end-to-end smoke test"` → `run_e2e_smoke`
- **Settings migration:** `server/db/migrations/090_e2e_smoke_settings.sql`
- **Brief fixture:** `tests/fixtures/e2e-brief-weather-widget.json`
- **Prompt palette fixture:** `tests/fixtures/e2e-harness-prompts.json` (currently unused by the tool-direct MVP; kept for future chat-mimic path)
- **UI button + settings:** `src/features/dex/settings/HeartbeatTab.tsx` → `DiagnosticsSection`
- **Tests:** `tests/e2e-smoke-service.test.ts` (15 tests, all green)
- **Reports:** `docs/smoke-reports/e2e-smoke-<ts>.md` (git-ignored? verify)

---

## 4. Last smoke run — complete history (what the next agent needs to know)

### 4.1 Run summary

- **Third run** — Run ID `53070abf-6565-4bbf-ac71-ef0c2e8a2b0e`. Failed with per_event_timeout due to duplicate work_queue rows (fixed by commit `7351766`).
- **Fourth run (last one)** — Run ID `641b8b82-46e5-458e-a3ba-13e0d1054a34`. Project ID `9f4c5378-b887-425d-a1d9-7cc8ef52ff4c`. Started `2026-04-20T03:12:45.196Z`, ended `2026-04-20T03:56:34.777Z`. Duration 43.8 min. **Outcome: `per_event_timeout`** — harness waited 10 min for `COMPLETION_REVIEW_OFFERED` after launch→maintain, got nothing (issue #1), aborted via the per-event-timeout path. `E2E_SMOKE_FAILED` audit logged; smoke report written to `docs/smoke-reports/e2e-smoke-2026-04-20T03-56-34.md`; summary posted (check project's Dex HQ session).
- **Project name:** `E2E Smoke — Weather Widget (2026-04-20T03-12)`
- **Published URL:** `https://hearty-urchin-949e.here.now` (launch task succeeded)
- **Project folder:** `~/.openclaw/workspace/projects/e2e-smoke-weather-widget-2026-04-20t03-12/`
- **All 8 tasks completed** (spec, 2 design, 3 build, 1 test/QA, 1 launch). QA recommendation: **Ship ✅** (12/12 tests).
- **Zero proposals filed** — `review_project` never ran because the harness never got the `COMPLETION_REVIEW_OFFERED` signal that would have triggered it.

### 4.2 How to replay the audit trail

```bash
cd /home/paul/.openclaw/workspace/projects/mission-control

# All events for the smoke project, chronological
sqlite3 server/data/project-studio.db "
  SELECT event_type, substr(message,1,80), created_at
    FROM audit_log
   WHERE project_id='9f4c5378-b887-425d-a1d9-7cc8ef52ff4c'
   ORDER BY created_at
"

# What engine/model each task actually ran on
sqlite3 server/data/project-studio.db "
  SELECT t.title, t.stage, tra.engine_used, tra.model_used, tra.cost_usd, tra.status
    FROM task_run_attempts tra
    JOIN tasks t ON t.id = tra.task_id
   WHERE t.project_id='9f4c5378-b887-425d-a1d9-7cc8ef52ff4c'
   ORDER BY tra.started_at
"

# Work_queue rows for the project (look for duplicates, stale scheduled rows)
sqlite3 server/data/project-studio.db "
  SELECT task_id, substr(title,1,45), status, plan_id, plan_sequence, scheduled_at
    FROM work_queue
   WHERE project_id='9f4c5378-b887-425d-a1d9-7cc8ef52ff4c'
   ORDER BY created_at
"

# Tier-resolver decision for each attempt (diagnose engine drift)
sqlite3 server/data/project-studio.db "
  SELECT substr(decision_json,1,300)
    FROM task_run_attempts
   WHERE task_id IN (SELECT id FROM tasks WHERE project_id='9f4c5378-b887-425d-a1d9-7cc8ef52ff4c')
"
```

### 4.3 Project folder artefacts

- `docs/brief.md` — the canned weather widget brief (rendered from the JSON fixture)
- `docs/spec.md` — written by the spec task (contains TASK_PLAN JSON block)
- `docs/design/wireframes/index.html` — wireframe deliverable
- `docs/qa/round-1.md` — QA report (passed 12/12, recommended ship)
- `docs/ops/publish-static-weather-widget-and-document-launch-verification.md` — launch doc
- `index.html`, `style.css`, `app.js`, `package.json` — actual weather widget app

### 4.4 Previous smoke reports (for comparison)

```bash
ls -la docs/smoke-reports/
# e2e-smoke-2026-04-19T13-40-01.md  — first run: per_event_timeout from audit-log datetime bug
# e2e-smoke-2026-04-19T23-57-14.md  — second run: advance_gate wrong tool name
# e2e-smoke-2026-04-20T01-43-48.md  — early third-run attempt
# e2e-smoke-2026-04-20T02-22-28.md  — third run: duplicate work_queue rows
# e2e-smoke-2026-04-20T03-56-34.md  — fourth run: reached maintain, but timed out waiting for COMPLETION_REVIEW_OFFERED (issue #1)
```

Read the latest report to see the full 63-event timeline. Compare with what DIDN'T fire (PROJECT_COMPLETED, COMPLETION_REVIEW_OFFERED) to understand the gap.

---

## 5. Issues identified — proposed fixes + verification protocol

Every fix below is **proposed**, not yet shipped. Read the full context, verify the root cause for yourself against the repo, then plan the smallest correct fix. **Do not implement blindly — the CEO has explicitly said so.** CEO said: *"make sure no changes break anything else and they will certainly work."*

### 5.1 Issue #1 — Harness bypasses the completion hook (PRIMARY BLOCKER)

**Symptoms:**
- Pipeline reached maintain. All tasks done. Project published.
- NO `PROJECT_COMPLETED` audit. NO `COMPLETION_REVIEW_OFFERED` audit. NO completion report in the project's Dex HQ session. NO review_project invocation. NO smoke report file written. NO `E2E_SMOKE_COMPLETED` audit.

**Root cause:**
`server/services/dex/completionReportService.generateCompletionReport(projectId)` is invoked ONLY from `gateService.approveAdvancement()` (line 350). The harness uses `gateService.directAdvance()` (lines 516+) which skips that hook. So the launch→maintain advance completes silently, no completion report fires, harness never gets the review trigger, sits in poll loop until `per_event_timeout` fires at 10 min after last progress (last progress = the deliverable approval at 03:46:34, timeout fired at 03:56:34). Fourth run's smoke report reflects this outcome.

**Proposed fix:**
In `e2eSmokeService.driveStateMachine`, after `directAdvance` returns `ok` with `toStage === 'maintain'`, explicitly call `completionReportService.generateCompletionReport(projectId)`. One import + ~3 lines.

**Verification checklist (agent must complete before committing):**

1. [ ] Read `gateService.approveAdvancement` and `directAdvance` fully. Verify the completion hook is only in `approveAdvancement`.
2. [ ] Read `completionReportService.generateCompletionReport`. Confirm it's idempotent (checks `PROJECT_COMPLETED` audit before firing) so a second call from outside gateService doesn't duplicate.
3. [ ] Grep for other callers of `directAdvance` to verify none expect the completion hook to fire automatically.
4. [ ] Think about the deeper question: should the hook be moved INTO `directAdvance`? OR into a shared `afterStageAdvance(from, to, projectId)` helper? Both approveAdvancement and directAdvance should route through it. Decide with the CEO if unsure — but don't ship a harness-local workaround if a principled fix exists.
5. [ ] If fixing in the harness only: verify no ordering issue — the gate advance must happen FIRST (so project.stage is `maintain`), THEN the completion report (which reads project.stage).
6. [ ] Add a test mirroring the flow: mock specialists, drive the state machine, assert `COMPLETION_REVIEW_OFFERED` audit fires after maintain and smoke writes a report.

**Things to double-check won't break:**

- Real projects advancing via `approveAdvancement` (the normal CEO path): must continue to fire the hook exactly once. If you move the hook into a shared helper, make sure both paths still call it and the idempotency guard works.
- Slice 6 existing tests: `tests/completion-review-hook.test.ts` — 17 tests. Must still pass.
- Slice 6's review-offer body interpolation (`completion_review_expiry_hours`).

### 5.2 Issue #2 — Plan → execution engine drift (NOT smoke-specific — real bug)

**Symptoms:**
- Plan proposes tasks with `engine: 'claude-code', model: 'sonnet'` / `'opus'`.
- Actual execution uses `engine: 'openclaw', model: null` for every task.
- `task_run_attempts.decision_json` shows `decided_by: 'ceo_manual'` with rationale `"Scheduler replayed a CEO-created job — manual intent preserved."`.
- `work_queue.model_override` was set correctly by the plan materialiser (`'sonnet'`, `'codex-5.4'`, etc.) — the scheduler just doesn't use it at dispatch time.

**Root cause (hypothesis — verify):**
- Plan materialiser writes `work_queue.model_override` and `work_queue.engine_override` from the plan's `decision.chosen.engine/model`.
- Scheduler's dispatch path (`schedulerService.tick()` → something in `taskRunnerService`) re-invokes the tier resolver without passing `work_queue.model_override` as a pinned override.
- Tier resolver in the "replayed" path returns `decided_by: 'ceo_manual'` which short-circuits engine resolution and falls back to `project.build_engine` (default `'openclaw'`).

**Verification to do BEFORE fixing:**

1. [ ] Grep for who calls `tierResolverPhaseE.resolve()` at dispatch time (vs at plan time). What ctx does it pass?
2. [ ] Trace the scheduler tick → task dispatch path end-to-end. Where does `work_queue.model_override` / `engine_override` flow?
3. [ ] Read `server/services/dex/tierResolverPhaseE.js` — understand when `decided_by: 'ceo_manual'` is set.
4. [ ] Check if there's a `pinnedOverride` ctx field that the resolver respects. Plan-time resolution probably sets it; dispatch-time probably doesn't.
5. [ ] Verify the bug reproduces: propose + approve a plan with Sonnet tasks, let the scheduler dispatch, check `task_run_attempts.engine_used`.

**Scope concern:**
This is a **real pipeline bug** that affects every project, not just smoke. The smoke exposed it. Fixing it is NOT in slice 6.5's scope — it's arguably its own slice.

**Recommendation:** do NOT fix this in the smoke slice. Log it as an open question (`docs/dex/phase-e/open-questions.md` new entry) with the investigation above. Treat it as a separate slice (call it slice 6.6 or slot it before slice 7). The CEO's "fix it once" principle argues for proper investigation before code — the resolver-vs-scheduler interaction is too load-bearing to patch around.

### 5.3 Issue #3 — Task card UI shows blank model

**Symptom:** Task detail UI shows `Stride OC 5m session · agent: ` with a blank after `agent:`.

**Root cause:** UI reads `task_run_attempts.model_used`, which is `null` for every openclaw-dispatched task (issue #2). No fallback.

**Recommendation:** fall out of issue #2's fix. If #2 populates `model_used` correctly, #3 disappears. No separate fix unless #2 is deferred long-term.

### 5.4 Issue #4 — Rift has no browser tool

**Symptom:** Rift's CLI transcript said *"Since there's no browser tool available…"* and used jsdom-based testing.

**Root cause:** CLI sub-agents (under Claude Code / Codex / Cursor CLI) only have the tools their CLI provides — Bash, Read, Write, Edit, plus any MCP servers configured for that CLI. Brave Search (`braveSearchService.js`) is a market-scan backend; it's not exposed as a sub-agent MCP tool.

**Recommendation:**
- NOT a bug. The jsdom path worked — 12/12 tests passed and Rift recommended ship.
- For UI-heavy projects, QA specialists would benefit from a headless browser tool (Playwright MCP server, for example). That's a future slice.
- **Do NOT add a browser tool in this slice** unless the CEO explicitly scopes it in.

### 5.5 Issue #5 — Validation "passed (attempt 1): 3/4 checks" — partial pass progressed as success

**Symptom:** Some tasks logged `TASK_VALIDATION_PASSED` with 3/4 or 5/6 checks. Progressed as done.

**Investigation needed:**
- What does the validator's `required_pass_threshold` look like? Where's it configured?
- Which check failed? Is it critical or cosmetic?
- Final QA round was 12/12 clean, so the partials weren't blocking — but worth knowing.

**Recommendation:** do NOT fix in this slice. Log findings into the smoke report or an open-questions entry if it turns out to be a real validator-threshold issue.

---

## 6. Smoke test vs real-world differences (important — don't conflate)

| Aspect | Smoke run | Real CEO project |
|---|---|---|
| Gate advancement | Harness uses `directAdvance()` (no completion hook) | CEO clicks "Approve" → `approveAdvancement()` (fires completion hook) |
| Deliverable review | Harness auto-approves via `review_deliverable` | CEO reviews in UI OR autonomous mode auto-approves via heartbeat |
| Telegram/app notifications | May or may not fire (depends on issue #2 of heartbeat datetime fix) | Should fire on every DELIVERABLE_CREATED in supervised mode |
| Project folder | Canonical path `~/.openclaw/workspace/projects/<slug>/` | Same path |
| Brief | Canned fixture | Human-written via Ideas Lab |
| Spec task | Auto-seeded by `createProjectFromBrief` | Same |
| Model per task | Subject to issue #2 (openclaw fallback) | Same bug — real projects affected too |
| Review after completion | Harness triggers review_project automatically (blocked by issue #1) | CEO replies "yes" to the completion offer (slice 6 flow) |

**Bugs that ARE smoke-specific:**
- Issue #1 (completion hook bypass) — caused by harness using `directAdvance`. Real projects go through `approveAdvancement`.

**Bugs that are NOT smoke-specific:**
- Issue #2 (plan→execution engine drift) — affects every project, every task.
- Issue #3 (UI blank model) — symptom of #2.
- Issue #5 (partial validation) — may affect real projects depending on thresholds.
- Heartbeat datetime bug (fixed this slice in commit `23a0c82`) — affected all autonomous projects. Fixed.
- `advance_gate` typo in heartbeat (fixed this slice in commit `88e4653`) — affected autonomous projects' auto-gate-advance. Fixed.
- `review_deliverable` decision enum `'approve'` vs `'approved'` in heartbeat's supervised-deliverable-auto-approve path (fixed this slice in commit `88e4653`) — affected supervised projects with allowlist permissions.

---

## 7. Double-check protocol (CEO's explicit standard)

Before committing anything:

1. **Does it work end-to-end?** Run the smoke yourself (or at least mock the path). Don't ship a fix and wait for the CEO to trigger the smoke to find out.
2. **Does anything else break?** Run the full test suite for affected files. Specifically:
   - `npx vitest run tests/e2e-smoke-service.test.ts`
   - `npx vitest run tests/completion-review-hook.test.ts`
   - `npx vitest run tests/dex-intent-parser.test.ts`
   - `npx vitest run tests/dex-plan-service.test.ts`
   - `npx vitest run tests/dex-feasibility.test.ts`
   - `npx vitest run tests/dex-governance-phase-e.test.ts`
3. **Typecheck:** `npx tsc --noEmit` — must be clean.
4. **Service boots:** `systemctl --user restart mission-control-dev.service && sleep 4 && systemctl --user is-active`.
5. **Live endpoint sanity:** `curl -s http://localhost:9091/api/health` returns `{"ok":true}`.
6. **Grep for regressions:** if you touched a widely-used helper, grep every caller and reason about each.
7. **Report plainly:** plain English, numbered questions if any decisions need CEO input, concrete examples for anything abstract. Don't say "redirect if I got it wrong" — the CEO said verbatim: *"I need you to investigate this, not me please."*
8. **Per-sub-slice commits:** one acceptance criterion per commit. No mega-commits.
9. **No hardcoded business values:** any threshold / cadence / expiry / user-facing copy number must go in `dex_settings` and surface on the appropriate Settings tab. DB-only settings are a defect the CEO will flag.
10. **Watch file sizes:** `server/services/dex/e2eSmokeService.js` is currently ~545 lines. If your fix pushes it over the 700-line hard cap, split before committing. Likely split: state machine loop into its own file.
11. **Always await the toolbelt:** `toolbelt.invoke()` is async. `invokeSafe()` is the harness wrapper that catches + logs `{ok:false}` (we added the logging during slice 6.5 after "silent failures" kept hiding bugs).

---

## 8. End-to-end verification once fixes ship

After any fix, verify with a fresh smoke run:

1. **Trigger smoke:** Dex HQ → Settings → Heartbeat tab → Diagnostics section → "Run end-to-end smoke test". OR type `"run smoke test"` in Dex HQ chat.
2. **Watch the projects list:** a new project appears as `E2E Smoke — Weather Widget (<timestamp>)`.
3. **Watch the audit:** events should flow spec → design → build → test → launch → maintain with gate_approved events between. Expected duration 25–45 min.
4. **Check for the completion signal:** after launch→maintain, these events must fire in order:
   - `GATE_APPROVED: launch -> maintain`
   - `PROJECT_COMPLETED` (via completionReportService)
   - Completion report message in project's Dex HQ session (contains markdown report)
   - `COMPLETION_REVIEW_OFFERED`
   - Harness invokes `review_project`
   - Review summary posts
   - `E2E_SMOKE_COMPLETED` audit
   - Smoke markdown report written to `docs/smoke-reports/`
   - Summary in project's Dex HQ session
   - One-liner in global Dex HQ session
5. **If any step missing**: diagnose via the audit log queries in §4.2. Do NOT ship a second fix without understanding the first failure.

---

## 9. Commits shipped during slice 6.5 (reference)

```
63e72ff  docs(phase-e): slice 6.5 — end-to-end smoke harness (Flavour B)
31fe6be  feat(phase-e): slice 6.5 fixtures + settings seed
98448c3  feat(phase-e): E2E smoke harness + toolbelt tool + parser rule (slice 6.5)
5c7ba03  test(phase-e): slice 6.5 harness — 13 tests covering seeding + parser + tool
ad819c4  feat(dex): Diagnostics section on Heartbeat tab — run smoke test + settings
23a0c82  fix(phase-e): audit-log datetime comparison bug + route smoke summary to project session
88e4653  fix(phase-e): tool-name + decision-enum + gate-advance-polling bugs
438b75b  fix(phase-e): harness uses gateService.directAdvance (not approve_gate)
5c57176  fix(phase-e): smoke re-plans each new stage after gate advance
7351766  fix(phase-e): replanRemaining idempotent — no duplicate work_queue rows
```

Note: commit `5c57176` introduced the `replanRemaining()` helper that `7351766` then made idempotent. The user modified the harness between those commits (see the system-reminder in session 4 around "linter or user" — the `replanRemaining` function was added out-of-band). `replanRemaining` is now the correct primary path for materialising tasks created by `TASK_PLAN_PARSED` after the spec completes.

(Commits after 7351766 are not yet shipped — this handoff represents the next agent's work.)

---

## 10. Open questions to consider asking the CEO

Before coding fixes, some decisions may be worth raising:

1. **Issue #1 — fix location.** Patch in the harness only (small, fast), or refactor the completion hook into a shared helper (bigger, more principled)? My recommendation: the shared helper. The hook's placement is fragile and any future `directAdvance` caller loses completions. Small scope increase, correct fix.

2. **Issue #2 — scope.** Is this deferred to its own slice? Or bundled with the smoke fix? My recommendation: its own slice. Pipeline bug of this magnitude deserves investigation + test coverage, not a harness-local workaround.

3. **Issue #5 — investigation depth.** Dig into validator thresholds now, or park as an open question? My recommendation: park — QA final round was clean, so the partials didn't affect ship-readiness. Investigation can wait.

---

## 11. Appendix — quick verification commands

```bash
# Which project did the last smoke run create?
sqlite3 server/data/project-studio.db "
  SELECT id, name, stage, status, published_url, created_at
    FROM projects
   WHERE name LIKE 'E2E Smoke%'
   ORDER BY created_at DESC LIMIT 3
"

# Is a smoke run currently active? (in-memory set check via API)
curl -s http://localhost:9091/api/dex/tools/run_e2e_smoke

# Trigger a smoke via curl (danger-zone; requires approval in supervised global)
curl -s -X POST http://localhost:9091/api/dex/invoke \
  -H 'content-type: application/json' \
  -d '{"tool":"run_e2e_smoke","input":{},"ctx":{"actor":"ceo","mode":"manual"}}'

# Was heartbeat's datetime bug really fixed? (should return > 0 if any audit events fired in last 10 min)
sqlite3 server/data/project-studio.db "
  SELECT COUNT(*)
    FROM audit_log
   WHERE created_at > datetime('now', '-10 minutes')
"

# Abort the current smoke if stuck (cleanup — NOT a supported flow, emergency only)
sqlite3 server/data/project-studio.db "
  INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
  VALUES ('manual-abort', 'E2E_SMOKE_FAILED', 'project', '<project_id>', '<project_id>',
          'Manually aborted by CEO', datetime('now'), 'ceo')
"
# Then restart service to clear the in-memory activeRuns set:
systemctl --user restart mission-control-dev.service
```

---

## 12. Final check before the next agent commits

Re-read this doc. For each proposed fix:
- Can you describe its blast radius in one sentence? (What else could it affect?)
- Do you have a test that would catch a regression of the fix in future?
- Have you verified the root-cause hypothesis against the repo yourself, not just trusted this doc?
- Does the CEO need to decide anything before you code, or can you proceed?

If any answer is "no" or "not sure", stop and ask.
