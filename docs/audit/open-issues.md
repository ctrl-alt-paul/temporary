# Open Issues — centralised tracker

**Purpose.** Single source of truth for every known bug, gap, or concern in this codebase. Agents add new issues here. Agents read this before starting work to avoid duplicating investigation. Chat sessions come and go — this doc doesn't.

**Rules for agents.**
- **Never use in-file TODO / FIXME / XXX markers.** Add an entry here instead.
- **Never "discover" an issue without logging it here.** If you find it mid-refactor, append it before moving on.
- **Never fix an issue without reading its "Blast radius" section first.** Every fix affects something else — the radius says what to re-test.
- **Use the template below.** Be consistent so other agents can parse the doc programmatically if needed.

## Status legend

- 🔴 **critical** — causing correctness bugs in production behaviour.
- 🟡 **high** — known failure mode, not yet producing bad output but will.
- 🔵 **medium** — architectural drift, quality-of-life, cleanup.
- ⚪ **low** — nice-to-have.
- ✅ **resolved** — keep the entry for 30 days then delete.

## Entry template

```
### #NNN — Title (🔴/🟡/🔵/⚪)

**Status:** open | in progress | ✅ resolved (date)
**Surfaced by:** how this was found (smoke run / test / CEO report / code review)
**Date:** YYYY-MM-DD

**Symptom.** What the user sees.

**Root cause.** The actual bug, with file:line.

**Recommended fix.** Concrete: new code shape, or a reference to a pattern used elsewhere.

**Why this fix.** Rationale. Alternatives considered and rejected.

**Blast radius.** What else uses / depends on this code. What must be re-tested after the fix.

**Resolution slice.** Named slice expected to land this fix. (Optional — not every issue needs a dedicated slice.)
```

---

# Open investigations

Architectural directions surfaced mid-slice that deserve a dedicated session before any code lands. Not bugs — questions that need evidence-based answers first.

### #I01 — Dex HQ project-chat vs Notifications tab scoping

**Status:** open — investigation, no prescription yet.
**Date:** 2026-04-21
**Surfaced by:** CEO direction during L2 slice. Concern #005 exploration revealed that 4 of 7 `dex_messages.addMessage()` callers are non-conversational (stage standups, plan proposals, review summaries, completion reports) and a full `NotificationCenterPage` already exists (`src/features/notifications/NotificationCenterPage.tsx`) backed by the `notifications` table + `notificationDispatcher`.

**The question.** Dex HQ chat already has Activity / Approvals / Plan / History tabs. When viewing Dex HQ in a project-scoped context, do these tabs already filter to that project's data, or are they global? Should a per-project **Notifications** tab be added so that plan proposals / stage standups / completion reports / heartbeat event notes surface there instead of inline in chat — leaving chat purely for conversation? And should the same pattern apply to the project detail page's chat tab?

**Why this matters.** Concern #005's "full fix" (delete `emitHeartbeatNote`, route everything through `notificationDispatcher.deliverChat`) ships additional chat duplication unless the architectural question above is answered first. The stop-gap in L2 buys time.

**What to investigate (do NOT prescribe without answering these).**
1. Do existing Dex HQ tabs (Activity/Approvals/Plan/History) already scope by `project_id` when a project session is active? Read `ChatPanel.tsx` tab bar + the tab query hooks.
2. What does the CEO currently see on `NotificationCenterPage` vs the inline chat messages? Is the overlap wasteful, or do they serve different workflows (notifications = triage; chat = narrative)?
3. If we add a per-project Notifications tab, does it replace inline chat injection entirely, or does chat retain a sidecar ("2 new notifications — view on Notifications tab")?
4. What new event types would `NOTIFICATION_RULES` need to grow to cover the 5 currently missing chat streams (TASK_FAILED, TASK_COMPLETED, TASK_VALIDATION_PASSED, GATE_ADVANCE_REQUESTED, DELIVERABLE_CREATED)? Templates in `server/services/notifications/templates.js` would need to match.
5. Plan proposals: the Plan tab already reads plan rows independently via `sessionService.listMessages(sessionId, { has_plan: true })`. Stripping plans from chat wouldn't break the Plan tab — does it break anything else?

**Starting points.**
- UI: `src/features/dex/components/ChatPanel.tsx` (tab bar), `src/features/dex/hooks/useDexChat.ts` (chat data source), `src/features/notifications/NotificationCenterPage.tsx`.
- Backend: `server/services/dex/sessionService.js` (`addMessage` callers), `server/services/notificationDispatcher.js` (`NOTIFICATION_RULES` + `deliverChat`).
- Non-conversational writers to `dex_messages`: `standupService`, `planService` (×2 sites), `completionReportService`.

**Resolution slice.** TBD after a dedicated investigation session. Should produce a decision + a separate implementation slice if approved.

---

# Critical — correctness bugs firing in production today

### #001 — QA "Fix Required" silently treated as Ship (🔴)

**Status:** in progress — ship/pause paths fixed 2026-04-20 (commit pending); auto_resume + smoke-harness update deferred to #001b.
**Surfaced by:** slice-6.5 smoke harness (2026-04-20) — QA report said Fix Required with a valid BUG_FIXES block; pipeline ignored it, shipped broken code.
**Date:** 2026-04-20

**Symptom.** When QA task recommends `Fix Required 🟡` or `Block 🔴`, the pipeline:
- Does NOT create engineering bug-fix tasks from the `<!--BUG_FIXES-->` block.
- Does NOT roll the project back to `build` stage.
- DOES approve the QA deliverable and auto-advance the gate.

Net effect: broken code ships. Every autonomous/continuous project is exposed.

**Root cause.** `processQaCompletion` (`server/services/qaBugRoutingService.js:381`) is only called from `pipelineExecutor.js:283`. The scheduler-driven path (`schedulerService.dispatch` → `taskRunnerService.runTask` → `executeTaskInner` → `runQaTaskWithValidation` in `taskRunner/qaTask.js`) never calls it. That's the path every real autonomous/supervised project uses.

Orchestrator at `orchestratorService.js:~686` auto-fires `directAdvance` on QA deliverable approval regardless of recommendation, racing ahead of any routing check.

**Recommended fix.**
1. In `server/services/taskRunner/qaTask.js`, after `captureDeliverable`, call `processQaCompletion(projectId, taskId, projectPath)`. Act on its `{ recommendation, action }` return:
   - `ship` → continue as today.
   - `fix_required` → the service already creates engineering bug-fix tasks + a re-test QA task; then call `send_back_stage` to roll the project back to `build`.
   - `block` → pause + escalate to CEO via notification.
2. In `orchestratorService.reviewDeliverable`, when `taskMeta.department_id === 'qa'`, skip the auto-`directAdvance`. Let the QA routing own the transition.
3. In `server/services/dex/e2eSmokeService.js`, before auto-approving a QA deliverable, parse the report recommendation. If not `ship`, skip the approval and log `E2E_SMOKE_FAILED` with reason `qa_fix_required_ignored` — the smoke is then a fidelity check for QA routing.

**Why this fix.** The routing service is already correct — it's just not reached from the scheduler path. Wiring it in is the minimum change. Blocking the race via the orchestrator guard is the second half: without it, the deliverable approval beats the routing.

**Blast radius.**
- Every QA task in every project. Test with: ship path, fix_required path, block path.
- `pipelineExecutor.js:283` already calls `processQaCompletion` — decide whether to keep the duplicate call (idempotent via the same audit guard as completion reports?) or remove it. Recommended: keep pipeline path as-is for now, add scheduler path, decide in consolidation slice whether the pipeline call becomes redundant.
- `e2eSmokeService` — tests: verify smoke reports now list `qa_recommendation` and that a fix_required smoke fails clean.

**Resolution slice.** Slice L3 shipped — see commit + test file `tests/qa-routing-scheduler.test.ts` (5 tests cover ship/fix_required/block/missing-report/non-qa paths).

---

### #001b — QA auto_resume + scheduler-path fix-task dispatch (🟡)

**Status:** open — deferred from #001.
**Surfaced by:** L3 design review 2026-04-20. Wiring QA routing into the scheduler path exposed two scheduler-specific scenarios that the legacy `pipelineExecutor` handled via its stage loop; the scheduler path needs different handling.
**Date:** 2026-04-20

**Symptom.** Two flows work in pipelineExecutor but not in the scheduler path:

1. **`qa_bug_routing='auto'` + Fix Required → action=auto_resume.** `processQaCompletion` creates bug-fix tasks at `stage='build'` and a re-test QA task at `stage='test'`. In pipelineExecutor, the stage loop rewinds to `build` and runs the new tasks. In the scheduler path today, the fix tasks sit in `tasks` with `status='queued'` but no `work_queue` rows — scheduler never dispatches them. Also: project.stage stays at `'test'` so `checkPlanGate` would refuse `stage='build'` tasks anyway (`stage_already_past` guard).

2. **Smoke-harness auto-approve races the routing.** When QA returns `pause`, the smoke harness (`e2eSmokeService.js:272`) still calls `directAdvance(test → launch)` because `allStageTasksDone('test')` returns true before the new re-test QA task is created. This would skip the pause despite bugs. Currently mitigated because L3 creates the re-test task synchronously inside `routeQaRecommendation`, but the race is still fragile.

**Recommended fix.** Two-part slice:

1. **Scheduler path for auto_resume.** When `action='auto_resume'`, qaTask.js should either:
   - Call `send_back_stage(projectId)` to drop project.stage from `test` → `build` (so `checkPlanGate` permits the new fix tasks). Caveat: `sendBack` currently deletes tasks in the current stage and forward, which would nuke the just-created re-test QA task. Need a `sendBack({preserveTaskIds: [...]})` variant, OR call `sendBack` FIRST then have `processQaCompletion` create the tasks (requires a refactor of processQaCompletion).
   - AND materialise the new fix tasks into `work_queue`. Simplest: wrap in `propose_plan({kind:'completion'}) + decide_plan(approve_execute)` — same pattern as smoke's `replanRemaining`.

2. **Smoke-harness QA-aware state.** Before firing `directAdvance` on test stage, query `QA_RECOMMENDATION_PARSED` audit. If action=pause, log the bug count in the smoke report, mark the run as `qa_pause_observed`, and exit clean — this is a fidelity check that QA routing works end-to-end.

**Why this fix.** Without #001b, `qa_bug_routing='auto'` stays non-functional on the scheduler path (the primary path). CEO has to fall back to manual routing (which works fine today — the pause case is sufficient for most uses).

**Blast radius.** Scheduler dispatch rules + smoke harness. Medium — involves coordinating `sendBack` + `processQaCompletion` task creation, plus work_queue materialisation.

**Resolution slice.** Dedicated slice after the L3 commit; bundle with Slice B (retry drift + `here.now` → tool) if the scheduler surgery overlaps.

---

### #002 — work_queue.status stuck at `failed` after successful retry (🔴)

**Status:** ✅ resolved 2026-04-20 — Slice L1 commit `d674e86`. `checkPlanGate` now trusts `tasks.status` (not `work_queue.status`) for task-linked predecessors; `workQueueService.syncFailedRowsForTask` added + called from `executeJob` on task success to keep `work_queue` data honest. Covered by `tests/scheduler-plan-gate.test.ts`.
**Surfaced by:** Smoke project `6dddf864...` 2026-04-20. README task permanently blocked because predecessor Publish work_queue row stayed `failed` even though the task completed on attempt 2.
**Date:** 2026-04-20

**Symptom.** Task attempts 2+ complete and `tasks.status='done'`, but the corresponding `work_queue.status` stays `failed` from attempt 1. Downstream plan rows depending on this predecessor never dispatch — scheduler's `checkPlanGate` reads the stale wq.status and defers forever, eventually pausing the whole plan silently.

**Root cause.** Two linked bugs:
1. The runner marks a `work_queue` row `failed` when an attempt errors, but doesn't flip it to `completed` when a subsequent attempt on the same task succeeds.
2. `schedulerService.checkPlanGate` at `schedulerService.js:346` reads `prev.wq_status` (stale) instead of `prev.t_status` (truth). The comment at line 300 even says tasks.status is the source of truth, but the check at 346 uses wq.status.

**Recommended fix.**
- In the post-run work_queue update path (likely `schedulerService.js` around where it calls `runTask`), on task success flip the most-recent work_queue row for that task from `failed` → `completed`.
- In `checkPlanGate` (`schedulerService.js:346`), drop the `wq_status !== 'completed'` check. Trust `t_status !== 'done'` at line 352 only. The comment/intent at line 300-302 aligns with this.

**Why this fix.** `tasks.status` is the canonical task-completion signal. `work_queue.status` is operational (queued / scheduled / running / completed / failed / cancelled) and shouldn't gate downstream logic. The two checks today are redundant-but-contradictory.

**Blast radius.**
- Every multi-step plan. Verify: (a) normal sequential plans still progress; (b) a retried task's plan siblings now dispatch; (c) a legitimately-failed task (no retry) still blocks downstream.
- `workQueueService` — add a `markCompletedAfterRetry` method or equivalent.
- Tests: `tests/scheduler.test.ts`, `tests/work-queue.test.ts` need coverage for retry→downstream flow.

**Resolution slice.** Slice B per modularity-map.md.

---

### #003 — `here.now` CLI shell-out fails silently, causes task retries (🔴)

**Status:** open
**Surfaced by:** Smoke project 2026-04-20. Wireframe + Publish tasks each had two attempts. Deliverable summary quotes: *"I hit a missing CLI before. I'm checking the skill's bundled publish script path and using that directly."*
**Date:** 2026-04-20

**Symptom.** When a task needs to publish to here.now, it shells out to `here.now deploy ...`. If the CLI binary isn't on PATH for the engine's environment (varies per OC gateway / CLI engine), the task fails silently, retries with a workaround, and succeeds. Every publish is flaky.

**Root cause.** Agents are expected to know about the `here.now` CLI and invoke it via shell. The invocation depends on whichever engine environment is active. OC gateway ≠ claude-code CLI ≠ codex CLI ≠ cursor CLI.

**Recommended fix.** Register a new toolbelt tool `publish_static_site` in `server/services/dex/toolRegistry/`. The tool's implementation uses the here.now HTTP API (or the OC internal call) directly — no shell-out to a CLI binary. Any engine invokes it via `toolbelt.invoke('publish_static_site', { project_path, ... })`, same path as every other tool.

Update playbooks that instruct agents to "publish to here.now" — they should reference the tool, not the CLI.

**Why this fix.** Paul's direction: *"if the agent can't use the skill properly then make it a tool."* Benefits:
- Works identically across every engine (no PATH dependence).
- Goes through the toolbelt wrapper → ledger audit trail.
- Gate-able if publishing to production ever needs a danger-zone flag.
- Single source of truth for "how PS publishes".

**Blast radius.**
- Every wireframe task + every launch/publish task.
- `here.now` CLI should stop appearing in playbooks.
- Tests: add unit tests for `publish_static_site` tool; integration test via smoke harness.

**Resolution slice.** Dedicated slice after M2.

---

### #004 — Global `notification_preferences` row forces Telegram on every event (🟡)

**Status:** open
**Surfaced by:** Smoke investigation 2026-04-20 — CEO received a Telegram notification for a stage standup that shouldn't route to Telegram by default.
**Date:** 2026-04-20

**Symptom.** Events whose `NOTIFICATION_RULES` default is chat-only (e.g. `STAGE_STANDUP`) get routed to Telegram anyway. User receives alerts they didn't ask for.

**Root cause.** `notification_preferences` table has a single global row with `channels_json={"app":true,"telegram":true}` (no `event_type` filter). In `notificationDispatcher.js:164-168`, the merge is `prefChannels.telegram ?? rule.channels.telegram ?? false`. The global pref's `telegram:true` OVERRIDES every rule's default `chat:true`. User effectively has Telegram on for all events unless they explicitly mute per-event.

**Recommended fix.** Either:
- (a) Remove the global catch-all row. Let per-event-type prefs opt-in to Telegram. Users who want everything on Telegram enable it per category via the Notifications tab UI.
- (b) Change the merge semantics at `notificationDispatcher.js:164-168` so per-event rule defaults win over global pref defaults — global pref only overrides when it matches the specific event.

Recommended: (a). Simpler, safer, and matches what the NotificationsTab UI already assumes.

**Why this fix.** The global catch-all creates surprising behaviour that directly contradicts the rule-level defaults. Users can't trust the per-event toggles as the source of truth.

**Blast radius.** Every notification. Verify: (a) critical-severity events (budget stop, hard escalation) still reach Telegram even without a pref row; (b) plan.proposed and deliverable.pending_review still reach both app + telegram per their rule defaults; (c) stage.standup and validation.passed are chat-only per their rule defaults.

**Resolution slice.** Slice C per modularity-map.md (chat + notification paths consolidation).

---

### #005 — Dex HQ chat messages duplicated via two independent paths (🟡)

**Status:** stop-gapped 2026-04-21 — Slice L2 commit `f986eba` added a 10s in-memory dedup window inside `heartbeat/eventHandlers.js:emitHeartbeatNote` keyed on `(project_id, event_type, entity_id)`. Visible duplicates within 10s are now suppressed. Full consolidation (delete `emitHeartbeatNote`, route chat through `notificationDispatcher` with new `chat:true` rules for 5 event types) is deferred — see investigation #I01 before designing that slice.
**Surfaced by:** Smoke project chat review 2026-04-20 — "Deliverable ready for review: Deliverable created for task: <uuid>" + "Task completed: Task completed (deliverable approved)" firing side by side.
**Date:** 2026-04-20

**Symptom.** Chat shows raw audit strings, duplicated messages for the same event, bare UUIDs. Looks sloppy.

**Root cause.** Two independent code paths post to Dex HQ chat:
1. `heartbeatService.js:~247` — `emitHeartbeatNote(projectId, 'Deliverable ready for review: ' + evt.message)`. Raw audit string concatenation.
2. `notificationDispatcher.js:361` — `deliverChat(evt)` — templated via NOTIFICATION_RULES.

Neither knows about the other. No dedup. Plus `TASK_COMPLETED` fires both heartbeat's "Task completed:" note and dispatcher's "task.completed" template.

**Recommended fix.** Deprecate `heartbeatService.emitHeartbeatNote` for chat posts. Every audit event projects to chat via the notification dispatcher's `deliverChat`. Templates provide consistent formatting (no bare UUIDs, no duplicate text).

Stop-gap if the full consolidation is too big: add a dedup window in `emitHeartbeatNote` keyed on (project_id, event_type, entity_id) with 10s TTL.

**Why this fix.** One event projection layer. Consistent formatting. Dedup for free.

**Blast radius.** Every chat message. Verify: (a) all event types still surface in chat; (b) no message gets lost because a code path was removed; (c) messages are readable (templated, not raw).

**Resolution slice.** Slice C per modularity-map.md.

---

### #006 — `StageStandup` "Shipped: 0 tasks" always zero (🟡)

**Status:** ✅ resolved 2026-04-21 — Slice L2 commit `f986eba`. `standupService.js:103` filter updated `'completed'` → `'done'` to match the canonical `tasks.status` enum. Test seeds in `tests/dex-standup-service.test.ts` flipped to `'done'` (they had masked the bug by using the same wrong enum); two new tests added to pin correct behaviour.
**Surfaced by:** Smoke stage standups 2026-04-20.
**Date:** 2026-04-20

**Symptom.** Every stage standup in chat reads `Shipped: 0 tasks` even when 6+ tasks shipped.

**Root cause.** `server/services/dex/standupService.js:~103` filters tasks by `status='completed'`. Tasks are marked `status='done'` (`orchestratorService.js:~542`, taskRepo). Status enum mismatch — `completed` doesn't exist.

**Recommended fix.** Change `status='completed'` → `status='done'` at the filter query.

**Why this fix.** One-character bug (`'done'` vs `'completed'`). Trivial.

**Blast radius.** Standup message only. Verify with a stage completion that actually has `done` tasks.

**Resolution slice.** Absorbed into Slice C (chat cleanup), or shipped alone as a trivial one-line fix.

---

### #007 — Report tab timestamps use `toLocaleString()` instead of shared helper (🔵)

**Status:** open
**Surfaced by:** CEO screenshot 2026-04-20.
**Date:** 2026-04-20

**Symptom.** Dates on the Report tab in project detail page format inconsistently vs the rest of the app.

**Root cause.** `src/features/project/ProjectReport.tsx:~303` uses `new Date(review.created_at).toLocaleString()`. Rest of app uses `formatDateTime()` from `src/services/dateTimeFormat.ts` (en-AU locale, UTC-normalised).

**Recommended fix.**
```tsx
import { formatDateTime } from '@/services/dateTimeFormat'
// replace: new Date(review.created_at).toLocaleString()
// with:    formatDateTime(review.created_at)
```

**Why this fix.** Use the shared helper. Consistency.

**Blast radius.** One line. Verify visual output on the Report tab matches other date displays.

**Resolution slice.** Absorbed into a quality-of-life slice, or one-off micro-commit.

---

### #008 — Project detail page polling stops between task transitions (🔵)

**Status:** open
**Surfaced by:** CEO observation 2026-04-20 — some stages live-update, others need manual reload.
**Date:** 2026-04-20

**Symptom.** While a task is running, page refetches every 5s. Between tasks (transition window), refetch stops. User sees stale state until next task fires.

**Root cause.** `src/features/project/ProjectDetailPage.tsx:~75` — `refetchInterval` is `5000` only when `pipeline.isRunning || pipeline.currentTaskId || hasActiveTask`. Goes to `false` between tasks.

**Recommended fix.** Set a permanent baseline interval (`refetchInterval: 3000`, always on) so the UI converges within 3s even between task transitions.

Longer-term fix (its own slice): SSE-driven query invalidation on audit events.

**Why this fix.** Tiny cost (one DB read per 3s per open tab). Kills the "stages went quiet, had to refresh" UX entirely.

**Blast radius.** Backend query load. Verify: with multiple tabs open, DB load stays reasonable.

**Resolution slice.** Part of a CEO UX slice.

---

### #009 — Reports not surfaced on project detail page (🔵)

**Status:** open
**Surfaced by:** CEO ask 2026-04-20 — "reports should be accessible on the project details page - report button."
**Date:** 2026-04-20

**Symptom.** Completion reports (`docs/reports/completion-*.md`), QA round reports (`docs/qa/round-*.md`), and smoke-run reports (`docs/smoke-reports/*.md` for smoke projects) exist on disk but aren't linked from the UI. User has to open files directly.

**Root cause.** The Report tab in `ProjectReport.tsx` today renders only Dex-review scorecards (`project_reviews` table). It doesn't scan the project's `docs/` folder for markdown reports.

**Recommended fix.** Extend the Report tab:
1. List every `docs/reports/*.md` + `docs/qa/round-*.md` (+ `docs/smoke-reports/*.md` if this is a smoke project).
2. Click a report → render the markdown inline (use existing markdown renderer).
3. Keep existing Dex-review display as a separate section at the top.

**Why this fix.** CEO explicit direction. Reports are already being written; just need surfacing.

**Blast radius.** New backend endpoint to list reports; new frontend renderer. Verify: works for normal projects (no smoke reports), smoke projects (all three), projects with no reports yet.

**Resolution slice.** CEO UX slice.

---

### #010 — Plan display shows wrong engines when tasks pinned mid-flight (🟡)

**Status:** open
**Surfaced by:** Smoke run 2026-04-20 — plan listed sonnet/opus/codex for 6 tasks; execution correctly used openclaw+gpt-5.4 from task pin.
**Date:** 2026-04-20

**Symptom.** CEO sees a plan in chat claiming specific engines/models per task. Dispatch actually uses different engines. Plan "lies" to the CEO.

**Root cause.** In smoke harness main loop, order is: (1) `applySmokePins`, (2) process events (includes `TASK_PLAN_PARSED` which creates 6 unpinned tasks), (3) `directAdvance` + `replanRemaining`. `replanRemaining` calls `propose_plan` which reads tasks before the next tick's `applySmokePins` can pin them. Planner sees unpinned rows → resolver picks default tiers → plan shows wrong values. Dispatch is correct because pin happens on the next tick before scheduler fires.

**Recommended fix.**
1. Move `applySmokePins(projectId)` call to run between `directAdvance` and `replanRemaining` in `e2eSmokeService.js:~283`. One-line move. Smoke-specific.
2. Wire `intentParser.pin_engine` intent through to `propose_plan`'s `ctx.pinnedOverride`. Allows CEO to type "use gpt-5.4 for all tasks" and see the plan reflect it. Global.
3. In `draftPlanBuilder.buildPlanTask`, surface pin in the plan's rationale string: "pinned to openclaw + gpt-5.4 (task pin)" so users can see why the resolver chose what it chose.

**Why this fix.** (1) fixes the smoke plan fidelity immediately. (2) is the real CEO-driven use case. (3) makes the plan self-explanatory when pins are active.

**Blast radius.** (1) Smoke only. (2+3) Every plan proposal. Tests: `draft-plan-builder.test.ts`, `dex-intent-parser.test.ts`, smoke harness test.

**Resolution slice.** Own slice, medium size.

---

### #011 — heartbeat calls `dispatcher.dispatch(...)` which doesn't exist (🔵)

**Status:** open
**Surfaced by:** Slice L2 exploration 2026-04-21.
**Date:** 2026-04-21

**Symptom.** Three call sites inside `heartbeat/eventHandlers.js` (the escalation path for repeatedly-failing tasks + two DELIVERABLE_CREATED CEO-notify paths) try to invoke `dispatcher.dispatch('EVENT_TYPE', payload)`. The dispatcher module exports `process(evt)` and `processFromAudit({...})` — not `dispatch`. The call throws `TypeError: dispatcher.dispatch is not a function`, caught by the surrounding `try {} catch {}` and swallowed. The CEO gets no notification for those three paths.

**Root cause.** `dispatcher.dispatch` has never existed; the caller was written against a name that wasn't registered. Current call sites (post-L2 paths):
- `heartbeat/eventHandlers.js:171` — TASK_FAILED escalation after retries exhausted.
- `heartbeat/eventHandlers.js:250` — DELIVERABLE_CREATED when stage approval_mode is manual/force_manual.
- `heartbeat/eventHandlers.js:289` — DELIVERABLE_CREATED in supervised mode.

Behaviour preserved as-is in Slice L2 (see L2 commit body) to avoid surprising the CEO with a sudden flood of Telegram/chat notifications mid-refactor.

**Recommended fix.** Replace the three call sites with the correct `process(payload)` entry point, passing `event_type` inside the payload (`dispatcher.process({ event_type: 'TASK_FAILED', ... })`). Verify NOTIFICATION_RULES has a rule row for the event_type so `process` routes to the expected channels. Add a regression test that calls the real `process` and asserts the `notifications` row lands.

**Why this fix.** Simplest wiring change — no API surface change, no new rules. Uses the dispatcher's canonical entry point.

**Blast radius.**
- Three notification paths that are currently silent will START firing. Verify CEO actually wants escalation notifications (Telegram + chat per NOTIFICATION_RULES channels) for these cases.
- Tests: extend `tests/notification-phase-e.test.ts` to cover TASK_FAILED escalation + DELIVERABLE_CREATED (manual approval) + DELIVERABLE_CREATED (supervised).

**Resolution slice.** Bundle with the concern #005 full consolidation slice (makes sense to fix the wiring while reworking chat routing), or ship as a small dedicated slice if that's deferred.

---

# Known gaps from the 15-concern audit

See [system-concerns/00-index.md](./system-concerns/00-index.md) for the architectural concerns list. The issues above are the correctness bugs derived from those concerns. Other concerns (authority cascade composition, maintain-stage behaviour, CEO↔Dex chat wiring) will get their own entries here as they're investigated.

# Test-suite health

### #T01 — Full test suite: 45 failures across 22 files (🔵)

**Status:** open — per-file categorization complete (below), cleanup deferred to a dedicated test-health slice.
**Surfaced by:** Serial test run 2026-04-21 post-L2 (`vitest run tests/ --no-file-parallelism`). Superset of the 2026-04-20 pre-L1 baseline (19 files / 33 tests).
**Date:** 2026-04-21 (initial 2026-04-20)

**Symptom.** `Test Files 22 failed | 124 passed (146). Tests 45 failed | 2961 passed (3006)`. Failure rate: 1.5%. **No REAL_BUG production regressions.** All failures are drift from refactoring + feature additions + migration growth. Confirmed L2 did not introduce any new failures (os-importer checked against L1 tip shows same 2 failures; none of the 45 touch `heartbeat`, `standup`, `scheduler`, or files L1/L2 changed).

**Per-file breakdown — 2026-04-21.**

| File | Fails | Category | Why (one line) | Recommended fix (one line) |
|---|---|---|---|---|
| `tests/project-chat.test.ts` | 2 | SOURCE_INSPECTION | greps for `addMessage`/`getProjectChatData` signatures that moved during Phase C refactor | re-point grep to the new module or rewrite as behavioural (call fn + assert result) |
| `tests/cli-engine.test.ts` | 2 | SOURCE_INSPECTION | greps for `spawnCliChatStream` defaults + SSE inline-prompt pattern no longer in main file | update grep targets to match current cli-engine module layout |
| `tests/default-model-persistence.test.ts` | 3 | SOURCE_INSPECTION | expects StageSettingsDialog Claude-only dropdown + ProjectChat inline model selector + structured-response default — UI component shape changed | update expectations to current `StageSettingsDialog.tsx` / `ProjectChat.tsx` surface |
| `tests/engine-abstraction.test.ts` | 2 | SOURCE_INSPECTION + COUNT | engine file list missing `codexEngine.js`; delegation pattern no longer in cliEngineService | add codexEngine to expected list; re-grep the current cliEngineService entry point |
| `tests/github-lifecycle.test.ts` | 2 | COUNT + SOURCE_INSPECTION | hardcodes 27 migrations (repo has 92); greps for `engine_override` reset pattern that moved post-M2 | replace `toHaveLength(27)` with `toBeGreaterThan(27)`; re-point the sendBack grep to `orchestrator/deliverableReview.js` |
| `tests/os-importer.test.ts` | 2 | COUNT | seeds `governance` definitions: expects 5, got 6; expects 18 prompts, got 20+ (AI/verify/CLI review prompts grew) | update both constants to match seeded reality; prefer `toBeGreaterThan` where exact count isn't semantically meaningful |
| `tests/os-inventory-api.test.ts` | 3 | COUNT | same governance-count (5→6) + total-count (18→22) drift as os-importer, via the inventory query API | update all three `toBe` assertions to current seeded counts |
| `tests/os-repos.test.ts` | 1 | SCHEMA_DRIFT | `migration 038 — creates os_* foundation tables` test expects a specific set of tables; evidence tables added since | add the new evidence table names to the expected set (or switch to "contains these tables" vs "exactly this set") |
| `tests/os-workflow-api.test.ts` | 2 | COUNT + SOURCE_INSPECTION | migration-count hardcode + greps `orchestratorService` for `resolveStageModel` which now lives in `orchestrator/prompt.js` after M2 | update migration count; re-point the grep to the M2 barrel target file |
| `tests/phase1-sqlite.test.ts` | 3 | COUNT | migration-file count hardcoded at 18 (repo 92); task-type CLI-prompt assertion expects all departments in a single file post-M1 | replace with non-exact checks; update task-type grep to scan the taskRunner/ folder |
| `tests/phase2-datetime.test.ts` | 1 | COUNT | expects `ENGINE_MODELS.openclaw` empty; post-seeding it's non-empty | delete assertion (openclaw engine now has model definitions) or invert to assert non-empty |
| `tests/phase2-shared-components.test.ts` | 2 | SOURCE_INSPECTION | greps orchestratorService for `randomUUID()` + session-key format; both moved into `orchestrator/prompt.js` post-M2 | re-point the greps or test behaviourally (call the builder + inspect the key shape) |
| `tests/phase2-sse-utility.test.ts` | 1 | SOURCE_INSPECTION | expects `taskRunnerService` to import from sse utility; post-M1 barrel has the imports in `taskRunner/sseProgress.js` | re-point the grep into `server/services/taskRunner/` |
| `tests/phase5-orchestrator.test.ts` | 1 | SOURCE_INSPECTION | greps orchestratorService for CLI-prompt builders; post-M2 they live in `prompts/taskPromptBuilder.js` (re-exported) | re-point the grep to `server/prompts/taskPromptBuilder.js` |
| `tests/phase6-build-system.test.ts` | 1 | COUNT | playbook token budget check fails — `engineering/feature/static` assembles to more than 1200 tokens today | raise budget to 1500 OR trim the playbook; pick whichever matches product intent |
| `tests/pipeline-settings-integration.test.ts` | 1 | COUNT | hardcoded migration count drift (same pattern as phase1-sqlite + settings-analytics) | switch to `toBeGreaterThan(N)` with a comment explaining the floor |
| `tests/repos.test.ts` | 1 | SCHEMA_DRIFT | `migration 038` evidence-table expectation same root cause as os-repos.test.ts | same fix as os-repos; share a helper once cleanup lands |
| `tests/service-config.test.ts` | 1 | TEXT_DRIFT | expects `Modal uses overflow-auto for large sizes`; UI token swap removed the literal class | update to assert the current token-based rule or test behaviour |
| `tests/settings-analytics.test.ts` | 1 | COUNT | `files.length === 41` (repo has 92 migrations) — canonical count-drift case | replace with `toBeGreaterThan(41)` OR delete the check |
| `tests/task-cleanup-reset.test.ts` | 1 | SOURCE_INSPECTION | expects `Activity.tsx uses ErrorCard and ListSkeleton`; post-R15 refactor changed the imports | re-point grep to `src/features/activity/*` or assert a rendered element instead |
| `tests/task-description-quality.test.ts` | 1 | TEXT_DRIFT | expects `'Acceptance criteria check'` in validator detail; implementation now returns `'Some AC keywords not detected — manual review recommended...'` | update assertion OR rewrite behaviourally (was the check triggered?) |
| `tests/task-reset.test.ts` | 3 | SOURCE_INSPECTION | post-M2 greps expect patterns in orchestratorService.js that now live in `orchestrator/deliverables.js` + `orchestrator/deliverableReview.js` | re-point all three greps into the orchestrator/ sub-folder |

**Category totals.**

| Category | Files | Tests | % of failures |
|---|---|---|---|
| SOURCE_INSPECTION (grep of service source text) | 12 | ~22 | ~50% |
| COUNT (hardcoded counts that grew — migrations, prompts, governance defs) | 10 | ~18 | ~40% |
| TEXT_DRIFT (error/label string literals changed) | 2 | 2 | ~5% |
| SCHEMA_DRIFT (migration 038 evidence tables expanded) | 2 | 2 | ~5% |
| REAL_BUG | **0** | **0** | **0%** |

**Recommended fix — dedicated test-health slice.**

1. **Source-inspection tests are the root cause of brittleness** — every M1/M2/L1/L2 refactor broke more of them. Rewrite as **behavioural** where possible ("call fn(x) → assert y returned"). When that's genuinely hard (coverage for "does this file import X"), move the grep target to a stable barrel entry point and add a short `// If you move this, update tests/<file>.test.ts:<line>` comment.
2. **Count-drift tests**: swap exact `toHaveLength(N)` / `toBe(N)` for `toBeGreaterThanOrEqual(N)` with a comment explaining the floor. A count of 5→6 isn't a test failure — it's feature growth.
3. **Migration count**: stop hardcoding. Either read the floor from `migrations/` at test time and assert it's ≥ a baseline, or drop the check — it adds no signal.
4. **Text-drift**: update the two asserted strings to current reality, OR rewrite the underlying tests to assert behaviour rather than error-message wording.
5. **Schema-drift**: update the expected-table sets in `os-repos.test.ts` + `phase2-sse-utility.test.ts` (the two M038 tests share the same wrong expectation).

**Why this fix.** Brittle tests train agents to ignore failures. Today 45 failures are all drift; a genuine regression would blend in as the 46th — and a future slice might ship it unnoticed. A one-pass cleanup trades two hours of grunt work for a test suite we can trust. **Not a bundled drive-by** — touches too many files; deserves its own focused slice.

**Blast radius.** Tests only. No production behaviour change. Source-inspection pattern updates need a careful re-grep against the current code to avoid re-introducing false positives.

**Prerequisite for other slices.** None — slices can proceed against the currently-noisy suite because no failure is L1/L2-caused. But a future CI gate that fails the build on regressions becomes viable only after this cleanup.

**Resolution slice.** Dedicated `refactor(slice-tN):` test-health slice. Medium effort. Ship in one or two commits (by category). Can run in parallel with other backend slices.

---

# How to use this document

- Skim the severity section you're working in. Add your issue if it's not already here.
- Before picking up any issue: read the Blast radius. Understand what will change.
- When you close an issue: change status to `✅ resolved (YYYY-MM-DD)`. Leave the entry for 30 days for context, then delete.
- This document IS the todo list. No in-code TODOs.

_Last updated: 2026-04-21 (L2 shipped `f986eba`; #005 stop-gapped, #006 resolved, added #011 + #I01; #T01 per-file categorisation added — 0 real bugs, all drift)._
