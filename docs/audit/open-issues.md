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

**Status:** ✅ resolved 2026-04-21 — Slice L5 commit `c4f9047`. Non-destructive approach: migration 093 adds `tasks.qa_fix_of`; `qaBugRoutingService.materialiseQaFixes` materialises fix + re-test tasks into work_queue via propose_plan + decide_plan, pre-cleans overlap rows to prevent planMaterialiser duplicates; `scheduler/planGate.js:checkPlanGate` allows qa_fix_of tasks past project.stage; fires on auto (via routeQaRecommendation action='auto_resume') or on CEO deliverable approval (via reviewDeliverable approval hook). Rejection cascade skips orphan fix tasks + re-test task. Covered by `tests/qa-block-flow.test.ts` (6 cases) + extended `tests/scheduler-plan-gate.test.ts`.
**Surfaced by:** L3 design review 2026-04-20. Wiring QA routing into the scheduler path exposed two scheduler-specific scenarios that the legacy `pipelineExecutor` handled via its stage loop; the scheduler path needs different handling.
**Date:** 2026-04-20 (updated 2026-04-21)

**Symptom.** Two flows work in pipelineExecutor but not in the scheduler path:

1. **`qa_bug_routing='auto'` + Fix Required → action=auto_resume.** `processQaCompletion` creates bug-fix tasks at `stage='build'` and a re-test QA task at `stage='test'`. In pipelineExecutor, the stage loop rewinds to `build` and runs the new tasks. In the scheduler path today, the fix tasks sit in `tasks` with `status='queued'` but no `work_queue` rows — scheduler never dispatches them. Also: project.stage stays at `'test'` so `checkPlanGate` would refuse `stage='build'` tasks anyway (`stage_already_past` guard).

2. **Smoke-harness auto-approve races the routing.** When QA returns `pause`, the smoke harness (`e2eSmokeService.js:272`) still calls `directAdvance(test → launch)` because `allStageTasksDone('test')` returns true before the new re-test QA task is created. This would skip the pause despite bugs. Currently mitigated because L3 creates the re-test task synchronously inside `routeQaRecommendation`, but the race is still fragile.

**Recommended fix — revised 2026-04-21** (original `send_back_stage`-based fix abandoned because that tool hard-deletes all tasks in the current + downstream stages; it would destroy the new re-test task, QA deliverable row, and launch task row):

1. **Do NOT roll `project.stage` back.** Keep it at `test`. No destructive operation.
2. **Materialise the new tasks into `work_queue`.** On deliverable approval after a `QA_RECOMMENDATION_PARSED` event with action ∈ {`auto_resume`, `pause`}, run the same propose_plan / decide_plan(approve_execute) pair that smoke's `replanRemaining` uses. Creates queued work_queue rows for fix task (stage=build) + re-test task (stage=test).
3. **Extend `checkPlanGate`** so that a QA-fix task at an *earlier* stage than `project.stage` is permitted. Today it returns `stage_already_past` (deferable=false) which cancels the row. Add a `task.qa_fix_of` column (or equivalent marker) that lets the gate recognise the row as a legitimate backwards-step, not a stale dispatch.
4. **Authority-first routing.** The `block` vs `auto_resume` decision consults `authority_rules` first per the L5a resolver — if CEO has granted `auto_run_qa_fixes`, Dex proceeds regardless of stage approval_mode. Otherwise pause + escalate to CEO.
5. **UI signal.** Project detail header gets a "Round 2 — addressing QA bugs" badge while the fix task is running so CEO can see what's happening without needing to scan audit log.

**Why this fix.** The destructive rollback was the wrong mental model. What CEO wants is "do the fix, then proceed" — `project.stage` doesn't need to go backwards for that to happen. Bonus: no risk of losing the QA report (already on disk) or the deliverable row (already in DB).

**Blast radius.** Scheduler dispatch rules + checkPlanGate + deliverable-approval post-hook. Medium — ships with L5. Tests: authority granted → auto-proceeds; authority not granted → pauses + emits `DEX_ESCALATION_HARD`; both paths end with the new tasks in work_queue.

**Resolution slice.** **Slice L5** — bundled with the new resolver (L5a) so authority-first routing works from day one.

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

**Status:** ✅ resolved 2026-04-24 — Slice L9 commit `2e8cee9`. New `publish_static_site` toolbelt tool at `server/services/dex/toolRegistry/publishing.js` wraps `execFile('here-now', …)` through the ledger + danger-zone pipeline. Three playbooks (design/wireframe, engineering/launch, ops/deploy) + the validation error message at `validationDeliverableChecks.js:149` now point at the tool. Binary name / default client / timeout live in `dex_settings` (seeded by migration 097 in commit `5a19e92`). 16 regression cases in `tests/publish-static-site-tool.test.ts` cover registry integration, validateInput, dispatch happy path, settings overrides, path traversal, missing dir, URL-parse failure, ENOENT propagation.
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

**Status:** ✅ resolved 2026-04-24 — Slice L9 commit `5a19e92` (migration 097). `UPDATE notification_preferences SET channels_json='{}' WHERE scope='global'`. Row preserved because `notificationDispatcher.js:342` + `notifications/quietHoursUtil.js:53` still read `quiet_hours_json` from it. With channels blanked, the `notificationDispatcher.js:164-170` merge (`prefChannels.telegram ?? rule.channels.telegram ?? false`) resolves to the rule default — chat-only events stop getting Telegram. 4 regression cases in `tests/notification-phase-e.test.ts` lock the new behaviour + repro the pre-fix forcing row to pin the regression.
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

**Status:** ✅ resolved 2026-04-21 — Slice L7 commit `b673fbd`. `ProjectReport.tsx:303` switched from `new Date(review.created_at).toLocaleString()` to `formatDateTime(review.created_at)`. Import added at the top of the file. Bundled as a drive-by since L7 modified the same file heavily.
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

**Status:** ✅ resolved 2026-04-21 — Slice L7 commit `b673fbd`. New `ReportFilesSection` component mounted on the Report tab; lists markdown files from `docs/reports/` (mtime DESC), `docs/qa/round-*.md` (round number DESC), and `docs/smoke-reports/` (mtime DESC) via a new `GET /api/pipeline/projects/:id/docs/list?folder=…` endpoint. Clicking a row expands inline and renders via `AssistantMarkdown`. Empty subsections hide entirely. Critical coupled fix: `e2eSmokeService.writeReport` was writing to `<MC>/docs/smoke-reports/` (process.cwd), so the per-project lookup would have always returned empty; it now writes to `<project.path>/docs/smoke-reports/`. Legacy smoke reports in MC root are NOT migrated — each embeds `Project id: <uuid>` so manual relocation is mechanically possible. Path-traversal mitigated by folder allowlist + existing `startsWith(root)` guard. 12 regression cases across `tests/project-docs-list.test.ts` (9) + `tests/e2e-smoke-write-location.test.ts` (3). Known limitations: unformatted markdown first pass (Phase 3 visual polish pending), no pagination, pre-existing XSS risk pattern from `renderAssistantMarkdown` untouched.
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

**Status:** ✅ resolved 2026-04-21 — Slice L6 commit `d5a8360`. `tierResolverPhaseE.resolvePin` extended with a `stage_pin` branch so `project_stage_settings.engine_override` (set via StageSettingsDialog's Engine tab) surfaces in the plan display. `e2eSmokeService` gained a second `applySmokePins` call between `directAdvance` success and `replanRemaining`, catching tasks created by gate advance before the replan reads them. Residual chat-intent wiring (pin_engine → propose_plan ctx.pinnedOverride) deferred to new issue #016 — confirmed `parseIntent` has zero production callers, so building the intent-consumer layer is Phase 2+ scope.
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

**Status:** ✅ resolved 2026-04-21 — Slice L5 commit `c4f9047`. All three call sites in `heartbeat/eventHandlers.js` swapped from `dispatcher.dispatch('EVENT', payload)` to `dispatcher.process({ event_type: 'EVENT', ...payload })`. CEO now receives TASK_FAILED escalation notifications + DELIVERABLE_CREATED queue/supervised notifications that were previously silently swallowed. 3 regression cases added to `tests/notification-phase-e.test.ts` (per this issue's stated resolution path).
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

**Resolution slice.** Bundle as drive-by with Slice L5 (QA block flow).

---

### #012 — Completion reports only fire on launch → maintain (🟡)

**Status:** ✅ resolved 2026-04-22 — Phase 3a shipped (`077c8f8` → `9f8d2ed`, 6 commits). `gateService.afterStageAdvance` now reads `projects.reports_mode` and branches: `final_only`/null → legacy launch→maintain PROJECT_COMPLETED path; `every_stage` → new STAGE_REPORT_POSTED audit on intermediate gates + canonical PROJECT_COMPLETED at launch→maintain; `off` → no report. `completionReportService.generateCompletionReport(projectId, {fromStage, toStage})` carries the per-stage ctx with a stage-scoped `gatherStats` + `stage-<fromStage>-<ts>.md` artefact + chat `meta_json.kind='stage_report'`; idempotency split into `hasReportBeenPosted` (final path) and `hasStageReportBeenPosted(projectId, toStage)` (stage path). New NOTIFICATION_RULES entry `STAGE_REPORT_POSTED → stage.report_posted` is chat-only so Telegram isn't spammed per-gate; template in `notifications/templates.js` matches `stage.standup` shape. Crucially, `PROJECT_COMPLETED` stays reserved for the actual launch→maintain transition so downstream consumers (`notificationDispatcher.js:63` Telegram/app, `e2eSmokeService.js:293` state-machine, `COMPLETION_REVIEW_OFFERED` + intentParser expiry window) are unaffected. UI: `ReportsSection.tsx` "Phase 3 pending" banner stripped; mode descriptions now reflect live behaviour. 19 new tests (`dex-completion-report-stage.test.ts` × 9; gate-completion-hook extended × 3; plus the gate-hook sweep now guards `STAGE_REPORT_POSTED`/`STAGE_STANDUP` in beforeEach). Full regression sweep green including `e2e-smoke-service` (19) and `notification-phase-e` (24).
**Surfaced by:** Smoke run `d0cd4cb3` 2026-04-21 — CEO opened Report tab, saw nothing for any stage.
**Date:** 2026-04-21 → resolved 2026-04-22

**Symptom.** Zero completion reports on disk for any project across the workspace. CEO expected per-stage reports visible on the Report tab.

**Root cause.** `completionReportService.generateCompletionReport()` is fully implemented — it writes `<project>/docs/reports/completion-<timestamp>.md`, posts to chat with `meta_json.kind='completion_report'`, fires `PROJECT_COMPLETED` audit. But the trigger at `gateService.js:138` is hardcoded `if (fromStage === 'launch' && toStage === 'maintain')`. No project in the workspace has reached maintain in this wiring's lifetime → zero reports have ever been written.

**Recommended fix.** Replace the hardcoded gate with a per-project `reports_mode` setting:
- `final_only` (default, matches current behaviour) — fire only on launch → maintain.
- `every_stage` — fire on every gate advance.
- `off` — never fire.

The setting goes in the Reports pill of the new ProjectSettingsPanel (Phase 2). Until that ships, the hardcode stays and reports don't surface.

**Why this fix.** Per-project setting matches CEO's stated intent ("project level report settings"). Keeps the default behaviour unchanged for existing projects. Lets the smoke preset (Phase 3) turn on `every_stage` reports automatically.

**Blast radius.** Every stage advance. Verify: the existing idempotency guard (`hasReportBeenPosted` at completionReportService.js:36) uses `PROJECT_COMPLETED` audit as the key — if we fire on every stage, the guard needs a (projectId, stage) composite key, not a single flag.

**Resolution slice.** Phase 3 — after ProjectSettingsPanel ships.

---

### #013 — `deliverChat` never persists chat delivery status (🔵)

**Status:** ✅ resolved 2026-04-21 — Slice L8 commit `2be8430`. `deliverChat` now mirrors `deliverTelegram`'s pattern (`notificationDispatcher.js:358`): awaits `invoke('post_message', …)`, inspects `result.ok`, writes `UPDATE notifications SET channels_json = json_set(channels_json, '$.chat', ?) WHERE id = ?` with `'delivered'` or `'failed'`. Signature changed to `deliverChat(notifId, evt, invokeFn = null)` — the `invokeFn` third parameter is a test-only DI seam (production omits it, defaults to real toolbelt). Call site at line 237 passes `id` generated at line 190. Four regression cases added to `tests/notification-phase-e.test.ts` covering delivered / failed / throw / null-notifId (chat-only STAGE_STANDUP) paths. Known limitation: chat-only rules like STAGE_STANDUP (`channels: {chat:true}, no app`) still have no `notifications` row, so UPDATE matches 0 rows (benign no-op) — pre-existing architectural gap, not L8's scope.
**Surfaced by:** Smoke run `d0cd4cb3` 2026-04-21 — every `notifications` row shows `channels_json.chat = "pending"`, never `"delivered"` or `"failed"`.
**Date:** 2026-04-21

**Symptom.** 100% of chat-channel notifications stay at status `pending` in the DB, regardless of whether `deliverChat` actually succeeded or failed. Makes it impossible to tell from audit what went out.

**Root cause.** `notificationDispatcher.deliverChat` at line 361-372 calls `toolbelt.post_message` and awaits it, but — unlike `deliverTelegram` at line 358 which does `UPDATE notifications SET channels_json = json_set(channels_json, '$.telegram', ?)` — there's **no equivalent update for the chat key**. On error, the function logs a warning but never persists a `failed` state either.

**Recommended fix.** Add a DB update after `await invoke('post_message', ...)` that sets `channels_json.chat` to either `'delivered'` or `'failed'` based on the invoke result. Pattern already proven by `deliverTelegram`. Needs the `notifId` passed through to `deliverChat` (currently only receives `evt`).

**Why this fix.** One-function fix that brings chat delivery on par with Telegram for observability. Does NOT touch the architectural question of WHICH chat surface (`dex_messages` vs `project_chat_messages`) receives the message — that stays in open investigation #I01.

**Blast radius.** `deliverChat` callers + the one function signature change (adds `notifId` parameter). Tests: extend `tests/notification-phase-e.test.ts` with a case that checks `channels_json.chat` flips to `'delivered'` on success.

**Resolution slice.** Slice L8.

---

### #014 — Execution paths read different subsets of stage settings (🟡)

**Status:** ✅ resolved 2026-04-21 — Slice L5a commit `bac81da`. New `stageSettings/executionContext.js` is the single resolver all four execution paths (pipeline / scheduler / heartbeat / manual) consult. Covered by `tests/stage-settings-resolver.test.ts` (12 cases). Status row stale until 2026-04-23 backlog refresh swept it.
**Surfaced by:** Settings-architecture investigation 2026-04-21.
**Date:** 2026-04-21

**Symptom.** Same user action (e.g., "run this task") behaves differently depending on which path fires it:

- **pipelineExecutor** — reads `approval_mode`, `qa_bug_routing`, `wireframe_mode`, `auto_retry_*`, and resolves engine/model via `stageSettingsService`.
- **scheduler dispatch** — reads budget gates + plan-row gate only. **Does NOT read stage approval_mode, qa_bug_routing, wireframe_mode, or retry policy at dispatch time.** Approval is deferred to post-execution deliverable review; QA routing is only partial.
- **heartbeat** — reads `dex_autonomy_mode` + `resolveTaskStageApproval` for auto-approve decisions.
- **runJobNow (manual)** — same as scheduler; skips most stage settings.

So setting `approval_mode='manual'` on the design stage + triggering a design task via Dex HQ chat (scheduler path) vs via "Run pipeline" on the project detail page (pipeline path) produces different behaviour.

**Root cause.** Each path was built independently and touches settings directly. No single resolver that all paths call. `stageSettingsService.resolveStageApproval` and `resolveStageEngine` exist but aren't consulted uniformly.

**Recommended fix.** **Slice L5a** introduces `stageSettingsService.resolveExecutionContext(projectId, taskId)` returning a single typed object (`approvalMode`, `qaBugRouting`, `wireframeMode`, `retryPolicy`, `engineOverride`, `modelOverride`, `autonomyMode`, `dangerZonePolicy`). All four execution paths are refactored to call it at dispatch time. Authority-first override chain is baked into the resolver (CEO-granted capabilities override stage manuals; `force_manual` is the escape hatch that overrides even authority). Tests lock behaviour across the four paths.

**Why this fix.** Eliminates the "where I triggered from changes what happens" confusion. Single source of decision logic = single source of bugs = single source of tests. Unblocks Phase 3 per-project settings work because every new setting is added to the resolver once, not to four paths.

**Blast radius.** Big-scope refactor across pipelineExecutor, scheduler/dispatch, heartbeat/eventHandlers, scheduler/lifecycle (runJobNow), taskRunner. Medium risk if the resolver has bugs; low regression risk because we're consolidating existing logic, not introducing new defaults. Tests: matrix of (path × setting × outcome) covering at least approval_mode, qa_bug_routing, retry policy.

**Resolution slice.** Slice L5a — ships before L5.

---

### #015 — `force_manual` escape hatch not consistently honoured (🔵)

**Status:** ✅ resolved 2026-04-21 — Slice L5a commit `bac81da`. `stageSettings/approval.js:31-33` short-circuits `force_manual` as a hard lock — authority grants cannot override. Comment in code: *"#015 — hard lock. force_manual beats authority."* Tests added in `stage-settings-resolver.test.ts`. Status row stale until 2026-04-23 backlog refresh swept it.
**Surfaced by:** Settings-architecture investigation 2026-04-21.
**Date:** 2026-04-21

**Symptom.** `project_stage_settings.approval_mode` can be set to `'force_manual'` to lock a stage as CEO-approval-only, overriding even Dex authority grants. But only the pipeline path honours it today; scheduler/heartbeat/manual paths don't consistently check for it.

**Root cause.** `stageSettingsService.resolveStageApproval` accepts `force_manual` as input but lines 232-248 treat it identically to `manual` when an authority grant overrides. So an authority rule with `resolution='auto'` for `approve_deliverable_when_stage_manual` will override `force_manual` too, defeating the escape hatch.

**Recommended fix.** In the new `resolveExecutionContext` (L5a), treat `force_manual` as a strict short-circuit: if stage is `force_manual`, skip authority lookup entirely and return `manual`. CEO retains a hard lock regardless of granted authorities.

**Why this fix.** Preserves CEO emergency control. Without it, "dangerous: approve tasks automatically" globally nukes any attempt to say "but not for this one specific stage".

**Blast radius.** The resolver's approval-decision branch. Tests: authority granted + stage `auto` → auto; authority granted + stage `manual` → auto; authority granted + stage `force_manual` → **manual** (new correct behaviour); authority ungranted + stage anything → stage default.

**Resolution slice.** Slice L5a — same service change as #014.

---

### #016 — Chat intent-consumer layer unwired (🔵)

**Status:** open
**Surfaced by:** Slice L6 investigation 2026-04-21 (deferred residual from concern #010).
**Date:** 2026-04-21

**Symptom.** Every intent parsed by `server/services/dex/intentParser.js` (`pin_engine`, `complete_project`, etc.) goes nowhere. CEO can type "use gpt-5.4 for all tasks in Gloworm" and the parser recognises it, but no downstream tool or service ever calls `parseIntent`, so the intent dies silently.

**Root cause.** Grep confirms `parseIntent` has ZERO production callers across `server/` and `src/`. The only reference outside the module itself is a doc-comment in `completionReportService.js:354-358`. There is no chat-completion middleware that routes parsed intents to toolbelt tools.

**Recommended fix.** Dedicated slice that builds the intent-consumer layer: on each CEO chat message, call `parseIntent(text, ctx)` and route the result to the matching tool (`pin_engine` → `propose_plan` with `ctx.pinnedOverride`, etc.). Needs design input on where the routing lives (chat handler? Dex HQ chat service? per-intent handler map?). Likely pairs with the Phase 2 Projects-tab settings UI since some intents (set autonomy mode, set QA routing) overlap with per-project settings.

**Why this fix.** Without it, the natural-language CEO shortcut "pin this engine" never works. L6's stage_pin branch covers the UI path (StageSettingsDialog → stage.engine_override → plan shows it), so the chat path is the only remaining CEO surface that promises pinning without delivering.

**Blast radius.** New code, no existing behaviour changes. Tests: end-to-end "CEO types X → plan reflects X" coverage per supported intent.

**Resolution slice.** Phase 2+ alongside the Projects-tab / per-project settings work.

---

### #017 — `max_concurrent_agents` UI surface has no save path (🔵)

**Status:** open
**Surfaced by:** P2a cross-check 2026-04-22 (ProjectDexSettings legacy component audit).
**Date:** 2026-04-22

**Symptom.** The old Dex tab inside StageSettingsDialog renders a `Max concurrent sub-agents` number input (`ProjectDexSettings.tsx:85-96`), but the value never persists. The component reads the current value from `/dex/read/projects/:id` via `fetchJson` + `setMaxConcurrent`, yet there is **no mutation** — changes live in component state only and evaporate on close. CEO thinks they've capped concurrency; dispatch is unaffected.

**Root cause.** Half-shipped feature. The column `projects.max_concurrent_agents` may or may not exist (verify on the fix slice); the UI input never had a PUT wired. The component pre-dates the Phase 2 panel; P2a deliberately did not replicate the input because wiring a new save path belongs to a dedicated slice per the plan's Q2 recommendation.

**Recommended fix.** Own slice, small:
1. Verify `projects.max_concurrent_agents` column exists; if not, add via migration.
2. Extend `projectService.updateProject` allowlist to accept `max_concurrent_agents`.
3. Surface the input on the General pill's "Scheduling" block in the new `ProjectSettingsPanel`. Use the existing `updatePipelineProject` service wrapper.
4. Verify the runtime consumer (scheduler dispatch cap) actually reads the column per-project.

**Why this fix.** Honest UI — when a CEO sets a cap, it should bind. Current behaviour is misleading.

**Blast radius.** New wiring only; no existing callers change. Tests: extend `scheduler-plan-gate.test.ts` with a per-project cap assertion.

**Resolution slice.** Dedicated slice after P2a. Not blocking the Phase 2 implementation.

---

### #019 — `PLAN_CHAIN_PAUSED` duplicates chat messages (🔵)

**Status:** ✅ resolved 2026-04-24 — Slice L9 commit `5572efd`. `chainFailureService.emitChainPaused` posted a rich dex-role brief (alternatives + action buttons); the `PLAN_CHAIN_PAUSED` notification rule also had `chat: true`, so `notificationDispatcher.deliverChat` posted a second assistant-role template summary — CEO saw two chat messages per pause. Fix dropped `chat: true` from the rule at `notificationDispatcher.js:61`. Telegram + app notifications unchanged. Test at `notification-phase-e.test.ts:283` flipped to match + new case asserts `channels_json.chat` is undefined post-dispatch.
**Surfaced by:** Backlog refresh 2026-04-23.
**Date:** 2026-04-23 → resolved 2026-04-24

**Symptom.** Two chat messages per `PLAN_CHAIN_PAUSED`: (1) dex-role brief with alternatives table + 4 action buttons; (2) assistant-role template summary with no actions.

**Root cause.** `chainFailureService.js:88-102` posts the dex-role message via `sessionService.addMessage`, then `logAudit('PLAN_CHAIN_PAUSED', …)` fires the notification dispatcher which had `channels: { app:true, telegram:true, chat:true }` — the `chat:true` branch invoked `deliverChat` at `notificationDispatcher.js:239`, producing the assistant-role dupe.

**Recommended fix.** Strip `chat: true` from the `PLAN_CHAIN_PAUSED` rule. Dex-role brief is the single chat surface (has actions; CEO acts on it). Telegram template remains.

**Blast radius.** One chat message per event; telegram + app paths untouched.

---

### #020 — Smoke harness hardcodes `supervised`; Smoke preset says `autonomous` (🔵)

**Status:** ✅ resolved 2026-04-24 — Slice L9 commit (final, this one). `e2eSmokeService.js:113-116` previously called `projectRepo.updateField(project.id, 'dex_autonomy_mode', 'supervised')`. Migration 095 seeds `workflow_presets.smoke.autonomy = 'autonomous'` — the hardcode ignored its own preset. Fix reads `workflowPresets.getPreset('smoke')?.autonomy || 'supervised'`. `dex_settings.workflow_presets` is now the single source of truth for smoke autonomy. 4 regression cases in `tests/e2e-smoke-service.test.ts` cover preset-present happy path, preset-row-missing fallback, 'smoke'-key-missing fallback, and CEO-edited preset value honoured.
**Surfaced by:** Backlog refresh 2026-04-23.
**Date:** 2026-04-23 → resolved 2026-04-24

**Symptom.** Smoke runs behaved inconsistently with the Smoke preset CEO had configured — preset said `autonomous`, harness forced `supervised`.

**Root cause.** Harness predated the workflow-presets seed; the inline assignment at `e2eSmokeService.js:116` was never revisited when migration 095 landed.

**Recommended fix.** Pull `autonomy` from `workflowPresets.getPreset('smoke')`. Keep `'supervised'` as the fallback only when the preset is missing (fresh-install ordering / wiped dex_settings).

**Blast radius.** Smoke harness only. Race conditions under `autonomous` already mitigated by Fix A (`maybeReplanAfterAdvance`) + Fix C (`updateStageIfMatches`) from the 2026-04-22 smoke-race slice.

---

# Known gaps from the 15-concern audit

See [system-concerns/00-index.md](./system-concerns/00-index.md) for the architectural concerns list. The issues above are the correctness bugs derived from those concerns. Other concerns (authority cascade composition, maintain-stage behaviour, CEO↔Dex chat wiring) will get their own entries here as they're investigated.

# Test-suite health

Test-only failures (zero production impact) live in a separate doc so this file stays focused on bugs that affect the running app.

→ [`test-suite-health.md`](./test-suite-health.md) — current count: 45 failures across 22 files, all drift (source-inspection, count, text, schema). Zero real bugs. Cleanup queued as its own dedicated slice.

---

# How to use this document

- Skim the severity section you're working in. Add your issue if it's not already here.
- Before picking up any issue: read the Blast radius. Understand what will change.
- When you close an issue: change status to `✅ resolved (YYYY-MM-DD)`. Leave the entry for 30 days for context, then delete.
- This document IS the todo list. No in-code TODOs.

_Last updated: 2026-04-24 (Slice L10 shipped — orphan-task reconcile tick + autonomy-gated dispatch now catches any task lacking a work_queue row, surfacing the weather-widget (#018, tracked in outstanding-work.md) class of stuck state and any future equivalent. Per-project reconcile failures write `ORPHAN_RECONCILE_FAILED` audit rows so broken projects can't rot silently. Separately, Slice L9 shipped earlier the same day — #003 / #004 / #019 / #020 resolved.)_
