# Slice 06.5 — End-to-end project-lifecycle smoke harness (Flavour B)

**Status:** pending
**Depends on:** slices 1–6 shipped (full pipeline, reviews, completion hook all working).
**Estimated size:** medium — 4–5 commits, core harness landing this slice; UI button + cleanup tool deferred.

## 0. CEO-driven scope (2026-04-19)

CEO proposed this slice during slice 5/6 scoping — *"then we do slice 5 and 6 and then build docs and design 6.5 flavour B."* Flavour B = real-LLM end-to-end smoke harness, to be run periodically (not CI), proving the full pipeline works end-to-end before each Phase E→F handoff.

Agreed architecture (confirmed in-session):

- **Dummy project, not a user-created one** — harness controls everything. Created via canonical `createProjectFromBrief` path (idea → brief → project → spec task auto-seeded), not via a bespoke bypass.
- **Weather widget brief** — small enough to run cheaply, complex enough to exercise multiple specialists. Brief lives as a fixture file.
- **Tool-direct API POSTs** — harness invokes `/api/dex/invoke` tool endpoints directly (`propose_plan` / `decide_plan` / `review_deliverable` / `advance_gate` / `review_project`). NOT browser automation, NOT chat-mimic through `/api/dex/chat/stream`. Deliberate MVP tradeoff: tests orchestration (scheduler, specialist fan-out, gates, completion, review) where real bugs hide — does NOT test Dex's LLM chat-interpretation layer (separate follow-up).
- **Supervised autonomy mode** — exercises the approval chain. Harness scripts the CEO "Approve" replies.
- **Event-driven state machine** — harness polls audit_log + session messages, responds on event, not on wall-clock time. Deterministic against slow LLMs.
- **Real LLM calls, Sonnet** — cost-bounded, realistic behaviour.
- **Cost + time hard caps** — abort on $10 / 90 min ceilings.
- **Post-mortem friendly** — project + folder stay after run (success or failure). Cleanup is a separate tool (deferred).

## 1. MUST READ FIRST

- `docs/dex/phase-e/slice-05-review-project.md` — review_project is invoked during the run; understand its shape first.
- `docs/dex/phase-e/slice-06-completion-hook.md` — completion offer + CEO "yes" reply are part of the state machine.
- `server/services/projectService.js` `createProjectFromBrief` — the canonical project-creation path the harness uses.
- `server/services/dex/sessionService.js` `addMessage` — how harness posts CEO prompts into the Dex HQ session.
- `docs/agent-references/coding-standards.md`.

## 2. Opening prompt (fresh session)

> Slice 6.5 on branch `phase-e-dex-intelligence`. The slice doc is already
> written — read it in full. The harness uses the canonical
> `createProjectFromBrief` path + a weather-widget brief fixture + an
> event-driven state machine polling audit_log. No browser automation.
> Autonomy mode = supervised. Per-sub-slice commits only.

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area. One discipline worth stating:

- **Don't bypass canonical paths "for the test".** The value of this harness is that it exercises the SAME code paths real users hit. If `createProjectFromBrief` seeds a spec task, the harness relies on that seed — it doesn't create tasks itself. If supervised mode pauses for deliverable review, the harness replies "Approve" via the real chat endpoint — it doesn't skip straight to `reviewDeliverable` service calls.

## 4. What's shipped (context)

Nothing — first slice in this area.

## 5. What this slice ships — acceptance criteria

### 5a. Fixtures
- [ ] `tests/fixtures/e2e-brief-weather-widget.md` — canned brief markdown (Open-Meteo-backed weather widget, plain HTML/CSS/JS).
- [ ] `tests/fixtures/e2e-harness-prompts.json` — canonical CEO prompt palette (start_project / approve_plan / approve_deliverable / advance_gate / yes_to_review / approve_review_plan).

### 5b. Settings (seeded via migration)
- [ ] `e2e_smoke_max_cost_usd` (default `10`) — hard abort if total spend exceeds this during the run.
- [ ] `e2e_smoke_max_wait_min` (default `90`) — total runtime hard cap.
- [ ] `e2e_smoke_event_poll_sec` (default `3`) — how often the state machine polls for new events.
- [ ] `e2e_smoke_per_event_timeout_min` (default `10`) — max wait between expected events before bailing.
- [ ] `e2e_smoke_model` (default `'sonnet'`) — LLM model for the harness's specialist runs.

### 5c. Harness service
- [ ] `server/services/dex/e2eSmokeService.js` (new) — the whole thing. Public API: `runSmokeTest(opts?)` returns `{ok, runId, projectId, reportPath, summary}`.
- [ ] Seeds idea + brief + project via canonical `createIdea` → brief creation → `createProjectFromBrief`. Project name: `E2E Smoke — Weather Widget (<timestamp>)`.
- [ ] After project creation, sets `dex_autonomy_mode='supervised'` on the project.
- [ ] Posts initial CEO prompt: `"Complete project Weather Widget"` into the project's Dex HQ session via `sessionService.addMessage`.
- [ ] State machine loop polls `audit_log` + `dex_messages` for events. Responds per this table:

  | Event | Harness response |
  |---|---|
  | Plan posted (kind=completion) | Post `"Approve"` |
  | Deliverable created | Post `"Approve"` |
  | Gate advance requested | Post `"Approve"` |
  | PROJECT_COMPLETED + COMPLETION_REVIEW_OFFERED | Post `"Yes, review it"` |
  | Plan posted (kind=review) | Post `"Approve"` |
  | review summary message posted | Mark run done, exit loop |

- [ ] Per-event timeout: if expected event doesn't fire within `e2e_smoke_per_event_timeout_min`, abort run, mark as failed.
- [ ] Cost check every poll iteration: sum `task_run_attempts.cost_usd` for this project since run start. If > `e2e_smoke_max_cost_usd`, abort.
- [ ] Total runtime check: if run > `e2e_smoke_max_wait_min`, abort.

### 5d. Report writer
- [ ] On completion (success or abort), writes `docs/smoke-reports/e2e-smoke-<timestamp>.md` with:
  - Run start + end timestamps, outcome (success / timeout / cost_exceeded / error), total cost
  - Timeline of events from audit_log (human-readable, one line per event)
  - Per-stage task summary (task title, engine/model used, cost, status)
  - Proposals filed during the run + the review step
  - Any specialist errors
- [ ] Writes a summary chat message to the Dex HQ global session: *"E2E smoke run <id>: <outcome>. See docs/smoke-reports/<file>. Total cost $<N>, duration <min>."*
- [ ] Logs `E2E_SMOKE_COMPLETED` audit row with summary metadata.

### 5e. Toolbelt tool
- [ ] `run_e2e_smoke` tool registered in `server/services/dex/toolRegistry/` (new file `smoke.js` or extend existing). Input: `{}` (all config from settings). Danger-zone: `true`. Requires approval in every autonomy mode.
- [ ] Tool `dispatch` kicks off the harness asynchronously (fire-and-forget with a return-immediate actionId). Returns `{started: true, runId, expected_duration_min}`.
- [ ] Intent parser rule: `"run smoke test"` / `"run e2e smoke"` / `"run end-to-end smoke"` → `intent='run_e2e_smoke'`.
- [ ] Add `'run_e2e_smoke'` to `INTENT_NAMES` in intent parser.

### 5f. Tests
- [ ] `tests/e2e-smoke-service.test.ts` (new):
  - Harness seeds idea + brief + project via canonical flow (asserts DB rows after seed)
  - Spec task auto-seeded with expected title + description (from `createProjectFromBrief`)
  - `dex_autonomy_mode` set to `supervised` after seed
  - State machine responds correctly to events when mocked (doesn't need to run real LLMs — mock session+audit events)
  - Cost cap triggers abort
  - Time cap triggers abort
- [ ] Unit tests mock `invokeSubAgent` + timestamps so tests run in seconds. NO real LLM calls in tests.

### 5g. Verification + sign-off
- [ ] Typecheck clean; service boots clean.
- [ ] CEO smokes manually: types "run smoke test" in Dex HQ, gets confirmation, watches project appear in projects list, reads report after run completes.

## 6. Files you'll touch

### Backend
- `server/db/migrations/0NN_e2e_smoke_settings.sql` (new) — seed the 5 knobs.
- `server/services/dex/e2eSmokeService.js` (new) — the harness.
- `server/services/dex/toolRegistry/smoke.js` (new) — or extend an existing group; the registered tool.
- `server/services/dex/toolRegistry/index.js` — register the new tool list.
- `server/services/dex/intentParser.js` — rule for "run smoke test".

### Fixtures
- `tests/fixtures/e2e-brief-weather-widget.md` (new)
- `tests/fixtures/e2e-harness-prompts.json` (new)

### Tests
- `tests/e2e-smoke-service.test.ts` (new)

## 7. Tests to add

- `tests/e2e-smoke-service.test.ts` — mock-driven tests of seeding, state machine response table, cap enforcement. Run individually.

Manual test: CEO types "run smoke test" → real harness run against real LLMs. Not automated; that's the point — it's the smoke.

## 8. Known gotchas + research-first items

- **Do NOT use `_e2e_smoke_*` bespoke folder.** Use canonical `createProjectFromBrief` — project lives under `~/.openclaw/workspace/projects/<slug>/` like everything else. Slug = `e2e-smoke-weather-widget-<yyyy-mm-dd-hhmm>`.
- **Brief fixture content_json shape** — canonical briefs have `{name, description, techStack, ...}`. Read an existing approved brief via `sqlite3 <db> "SELECT content_json FROM briefs WHERE status='approved' LIMIT 1"` before writing the fixture, so the shape matches.
- **Don't hardcode the initial "Complete project ..." prompt to the project slug** — resolve to the actual project name from the project row (canonical: whatever `content.name` in the brief evaluates to).
- **Autonomy mode setter** — use `updateField('dex_autonomy_mode', 'supervised')` on projectRepo, or whatever the existing setter is. **Research first:** grep for how slice 2's Projects tab sets autonomy mode.
- **Event polling contention** — heartbeat already polls audit_log every 5s. Harness polls every 3s by default. That's fine (different queries, different purposes), but keep the harness query scoped to `project_id = <dummy>` so it doesn't compete broadly.
- **Cost accounting** — `task_run_attempts.cost_usd` accumulates per attempt. Sum WHERE project_id = <dummy> AND created_at >= <run_start>. Don't double-count specialist reviews (they're their own attempts).
- **Abort path** — when abort fires, still write a report with the abort reason + partial timeline. Post summary to chat. Log audit. Then exit cleanly — don't leave a hung process.
- **Deferred to follow-up slice:**
  - UI button on Heartbeat tab Diagnostics section (works from chat alone via the toolbelt tool for now).
  - `cleanup_e2e_smoke_projects` tool (delete smoke projects + folders in bulk).
  - Parallel smoke run protection (what if CEO triggers two at once?). For now, harness refuses to start if another run is active via a setting watermark or audit check.
