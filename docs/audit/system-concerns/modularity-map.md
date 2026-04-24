# Modularity map — files to split

**Source of truth:** this file. One short doc, not a series of deep dives.
**Purpose:** drive refactor slices. Each row here = one slice that splits a file into smaller, focused modules (and fixes any correctness bug surfaced by the split in the same commit).

## Rules

- Hard cap: 700 lines per file (from CLAUDE.md). Target: <400.
- Every split keeps tests green. No functional regressions.
- Correctness bugs found during a split (e.g. dead imports, unreachable code paths) get fixed in the same slice — the split surfaces them naturally. Log them in `../open-issues.md` BEFORE the fix.
- Pure behaviour changes that don't come from a split (e.g. wiring a dead import, changing auto-advance rules) are their own slice, named `slice-LN`, not `slice-MN`.

## For a new session — start here

1. Read this file + [`open-issues.md`](../open-issues.md) + [`00-index.md`](./00-index.md) in that order. Under 250 lines total.
2. The next slice to pick up is the first 🔴 **open** row in the "Backend refactors" table below.
3. Branch: `system-audit`. Commits that land the refactors stay local until CEO says ship.
4. Before any code change, follow the "Review the full flow" rule in `docs/agent-references/coding-standards.md`.

## Shipped so far (local commits on branch `system-audit`)

| Slice | Commit | Result |
|---|---|---|
| **M1** — taskRunnerService.js | `e1bc2c8` | 1052 → 456 + 5 sub-modules under `taskRunner/` |
| **M2** — orchestratorService.js | `cc36764` | 916 → 68 barrel + 7 sub-modules under `orchestrator/` |
| **L3** — QA routing fires on scheduler path (concern #001) | `a455d12` | `routeQaRecommendation` wired in `taskRunner/qaTask.js`; ship/pause paths work |
| **L1** — schedulerService.js split + concern #002 retry-drift fix | `d674e86` | 696 → 32 barrel + 5 sub-modules under `scheduler/`; `checkPlanGate` trusts `tasks.status`; new `workQueueService.syncFailedRowsForTask` |
| **L2** — dex/heartbeatService.js split + concern #005 stop-gap + concern #006 drive-by | `f986eba` | 698 → 24 barrel + 5 sub-modules under `dex/heartbeat/`; 10s dedup on `emitHeartbeatNote`; `standupService` enum fix (`completed`→`done`) |
| **L5a** — modular settings resolver + authority-first + force_manual strict | `bac81da` | stageSettingsService 272 → 44 barrel + 12 sub-modules under `stageSettings/`; new `resolveExecutionContext`; closes #014 (execution-path drift) + #015 (force_manual strict) |
| **L5** — non-destructive QA block/fix flow + #011 dispatcher wiring | `c4f9047` | `tasks.qa_fix_of` marker + `materialiseQaFixes` helper + `checkPlanGate` qa_fix override + reviewDeliverable approval hook + rejection cascade; closes #001b + #011 |
| **L6** — plan display respects stage-pin + smoke pin fidelity | `d5a8360` | `tierResolverPhaseE.resolvePin` extended with stage_pin branch; `e2eSmokeService` second `applySmokePins` call post-directAdvance; closes #010 (residual chat-intent wiring opened as #016) |
| **L8** — `deliverChat` persists chat delivery status (closes #013) | `2be8430` | `deliverChat(notifId, evt, invokeFn=null)` in `notificationDispatcher.js` now mirrors `deliverTelegram`'s UPDATE pattern; DI seam for tests; 4 regression cases covering delivered/failed/throw/null-notifId |
| **L7** — Report tab surfaces `docs/` markdown reports (closes #009, #007) | `b673fbd` | New `ReportFilesSection` + `GET /api/pipeline/projects/:id/docs/list` endpoint + `listProjectDocsFolder` service; smoke reports re-pointed from `<cwd>/docs/smoke-reports/` to `<project.path>/docs/smoke-reports/`; drive-by #007 `toLocaleString → formatDateTime`; 12 regression cases |
| **Phase 2 design** — ProjectSettingsPanel design doc + wireframe (planning slice, no code) | `4ed5730` | 9 markdown sub-docs under `docs/dex/phase-2-projects-settings/` + interactive HTML wireframe; 7-pill panel replacing StageSettingsDialog + new gear icon entry point in Dex HQ chat; 4 workflow presets (engine pins excluded); 2-or-3 new nullable columns on `projects` depending on Open Decision A; breaks out P2a-P2e implementation slices for subsequent plan cycles |
| **P2a** — ProjectSettingsPanel shell + 7 pills wired + migration 094 + notification-preferences project endpoint | `b39c5b8` → `cdc2abf` (8 commits) | New `src/features/project/settings/ProjectSettingsPanel.tsx` + 7 section files (General / Engine pins / Qa / Notifications / Reports / Integrations / DangerZone); new migration `094_projects_phase2_mode_columns.sql` adds nullable `projects.reports_mode` + `qa_block_mode`; new `PUT/GET /api/dex/notification-preferences/project/:projectId` (A2 write path); extracted shared `AuthorityRow` + `ToolPermissionsSection` from `ProjectCard.tsx`; extended `stageSettings.updateStageSettings` to accept `min_tier_override` (column existed since 073 but UI surface was absent); mount swap at `ProjectDetailPage.tsx:568-570` replaces StageSettingsDialog site #1; legacy dialog kept importable for site #2 (P2d) + panel footer escape hatch (P2e); design-doc drift fixes for Modal sizing + authorityActions line citations + PATCH allowlist wording. Logs #017 (`max_concurrent_agents` UI has no save path). Tests added: `tests/project-settings-phase2-migration.test.ts` (6 cases), `tests/notification-preferences-project-scope.test.ts` (7 cases). Critical suites green: stage-settings-resolver (11), notification-phase-e (24), qa-block-flow (6), scheduler-plan-gate (10), heartbeat-service (9), project-delete (5), qa-bug-routing (69). Post-ship geometry tweaks per CEO smoke: `3b3bdde` (max-w-4xl + h-[85dvh] fixed), `5df90c0` (bump to max-w-6xl), `be8e1e4` (controlClassName prop on SettingRow + per-row widths). |
| **P2c** — Gear icon in Dex HQ ChatPanel header | `6645972` | Appends `<Settings>` icon button to ChatPanel header row (lines 176-202) with `session.type === 'project' && session.project_id` guard. Click mounts the shared `ProjectSettingsPanel` in a `<Modal className="max-w-6xl h-[85dvh] flex flex-col">` — identical geometry to site #1. Streaming unaffected (messages query keyed on session.id keeps polling). Ceremony: skip plan, execute directly. Depends on P2a. |
| **P2b** — Workflow preset bar + apply-preset endpoint + orchestrator | `85ec9c5` → `906eb23` (3 commits) | New migration `095_workflow_presets_seed.sql` seeds 4 CEO-locked bundles (Production / Smoke / Background / Off-hours) into `dex_settings.workflow_presets`. New `server/services/dex/workflowPresets.js` orchestrator — best-effort fan-out to stageSettings + projectService + authorityService + notification_preferences inline upsert, ledgers `PRESET_APPLIED` / `PRESET_PARTIAL`. New endpoints: `GET /api/pipeline/workflow-presets` (preview data source) + `POST /api/pipeline/projects/:id/apply-preset` (200 on valid input; body.partial signals partial-apply, not 207). Frontend: `PresetService.ts` wrapper, `PresetBar` sticky row (4 colour-coded buttons), `PresetDiffModal` two-column Current → After diff with "Engine pins unchanged" callout + green/amber banners. Invalidates 7 React Query cache keys on success. Idempotent — re-apply yields identical state (2 ledger rows). Engine pins deliberately never written. Tests added: `tests/workflow-presets.test.ts` (11 cases covering seeded/defaults load, 4 bundles, engine-pin invariant, idempotency, partial failure via vi.spyOn, unknown-preset rejection); `tests/apply-preset-route.test.ts` (5 cases). All 9 regression suites green post-slice. |
| **P2d** — Soft-deprecate Dex HQ Projects tab + remove StageSettingsDialog site #2 | `07da362` → `bff6011` (2 code commits) | `07da362` — removed StageSettingsDialog mount site #2 from `src/features/dex/settings/ProjectCard.tsx`. Dropped `Sliders` + `StageSettingsDialog` imports + `showStageDialog` state + the `{showStageDialog && <StageSettingsDialog …/>}` block. Collapsed CardHeader's two trailing controls ("Project" link + "Stage Settings" button) into one cyan-pill `<Link to="/projects/:id">Open settings</Link>` using the already-imported `ExternalLink` icon. Extended exported `ProjectRow` interface with `stage?: string` + `updated_at?: string` (both on the wire via `SELECT * FROM projects` at `projectService.listProjects`; just un-typed before). Post-commit grep confirms `rg 'StageSettingsDialog' src/features/dex/` → 0. `bff6011` — rewrote `src/features/dex/settings/ProjectsTab.tsx` as a read-only overview. Default render is a divided row list with `<ProjectOverviewRow>` per project: name (truncate), `stage / autonomy / updated {formatDateTime}` joined by `·` separators, right-aligned cyan-pill "Open settings" deep-link to `/projects/:id`. `?legacy=1` URL param reads via `useSearchParams()` and renders the existing `<ProjectCard>` list unchanged, fronted by an amber "legacy layout" banner. Both modes share the same `['dex-projects-with-scheduling']` + `['authority-rules-all']` React Query keys so flipping `?legacy=1` is free (warm cache). No backend change. No test additions (thin layout; data paths covered by existing suites). Regression sweep green: authority-rules-route (9), authority-service (19), workflow-presets (11), apply-preset-route (5), stage-settings-resolver (12), qa-block-flow (6), notification-phase-e (24), project-delete (5), heartbeat-service (9). P2e will delete `ProjectCard.tsx` + its sub-components + `StageSettingsDialog.tsx` + the panel footer escape hatch + the `?legacy=1` path. |
| **P2a follow-ups (CEO-directed 2026-04-22)** | `ae2f458` → `7ef3924` (5 commits) | (1) `ae2f458` — `auto_run_qa_fixes` promoted to 7th General-pill authority row (new `qa` group in `AUTHORITY_ACTIONS`). Now appears on General + Dex HQ Projects tab + Danger Zone global defaults — all backed by the same `authority_rules` row. (2) `16c2638` — Rules of Hooks fix in QaSection: `useMemo` moved ABOVE the loading early-return to stop the render-count mismatch crash. (3) `c77dfb4` — **Standardised UI constraint pattern** via new `src/features/project/settings/authorityConstraints.ts` + `Constraint` prop on `AuthorityRow`. Three helper functions surface cross-cutting constraints: `autoRunQaFixesLockedByForceManual` (lock: force_manual blocks authority grant), `stageApprovalOverriddenByAuthority` (override: authority=auto disables per-stage manual), `qaBugRoutingOverriddenByAuthority` (override: authority=auto disables per-stage qa_bug_routing). Rendered on General + ProjectCard + EnginePins StageTable + QaSection. Principle: primitive stays dumb, domain helpers compute constraint, callers pass through. (4) `234b0b4` — Removed QA-pill duplicate `AuthorityGrantBlock` (auto_run_qa_fixes now lives only in the General pill's authority list, not both). Added UI `globalBlockLockout` to AuthorityRow — red hint + disabled pill when global=block + no project row. (5) `7ef3924` — **Global block hard-floor backend enforcement (Option B)**: `authorityService.resolve()` short-circuits when a global-scope rule with resolution='block' exists for the action, regardless of project override. Matches Danger Zone UX contract. Only `block` is hardened; `auto` + `escalate` at global stay as soft defaults. AuthorityRow now also surfaces "projectRowIgnored" state (legacy bypass rows marked IGNORED in red). DangerZoneTab retitled "Authority — global governance" with two-bullet contract explainer. Tests added: 6 hard-floor cases in `authority-service.test.ts` (total 19 passing), +1 updated `stage-settings-resolver.test.ts` test + 1 new hard-floor sibling (12/12). |
| **M6** — workQueueService.js split | `80f0834` → `ed28ed7` (2 commits) | 737 → 49-line barrel + 8 sub-modules under `workQueue/` (constants · helpers · validate · insert · mutate · state · read · reports). Largest sub-module is `read.js` at 195 lines; all others ≤ 180. `scheduleNextRun` lives in `state.js` (dispatch-side hook, not CEO mutate). No public-API change, zero caller edits; `markFailed` transaction + cascade + `chainFailureService` lazy-import behaviour byte-identical. Critical suites green: work-queue (58), work-queue-api (22), work-queue-mark-failed-cascade (6), scheduler (9), scheduler-plan-gate (10), dex-plan-materialiser (18), chain-failure-service (8), e2e-smoke-service (23), job-run-log (5), dex-plan-tools (24); `tsc --noEmit` clean. Follow-up flagged: **L14** — consolidate the three raw-SQL work_queue writers (`planMaterialiser.js`, `planControlService.js`, `qaBugRoutingService.js`) that still bypass this service. |
| (audit scaffolding) | `4ae82a7`, `3dbf891`, `8e7d59a` | index + modularity-map + open-issues.md + coding-standards update |

Plus an earlier merged slice (`#82`, commit `d9d3ffc`) that shipped the completion-hook fix, smoke engine/model pin, and delete/archive UI.

## Backend refactors — next up (CEO priority: backend first)

| # | Slice | File | Lines | Bundles bug | Status | Est. effort |
|---|---|---|---|---|---|---|
| L1 | schedulerService split + #002 retry-drift fix | `schedulerService.js` | 696 | 🔴 #002 | ✅ `d674e86` | medium |
| L2 | heartbeatService split + #005 stop-gap + #006 drive-by | `dex/heartbeatService.js` | 698 | 🟡 #005 (stop-gap), 🟡 #006 (resolved) | ✅ `f986eba` | medium |
| M5 | projectService.js split | `projectService.js` | 878 | — | open | small-medium |
| M6 | workQueueService.js split | `workQueueService.js` | 737 → 49 barrel + 8 sub-modules | — | ✅ `80f0834` → `ed28ed7` | small |
| M7 | cliTaskRunner split | `cliTaskRunner.js` | 753 | — | open | medium |
| M8 | cliEngineService split | `cliEngineService.js` | 656 | — | open | small-medium |
| M9 | costService split | `costService.js` | 646 | — | open | small |
| M10 | dex/e2eSmokeService split | `dex/e2eSmokeService.js` | **680** (was 591 → +89 lines across smoke race fix + pin fidelity slices) | tracked in open-issues | open | small |

## Frontend refactors — after backend is clean

**Note (2026-04-23):** F1 / F2 / F4 / F5 statuses updated to reflect Phase 3 CEO↔Chief model decisions. See `docs/dex/phase-3-ceo-chief/07-implementation-phasing.md`.

| # | Slice | File | Lines | Status |
|---|---|---|---|---|
| F1 | ChatPage split | `features/chat/ChatPage.tsx` | 1725 | **KEEP** — ChatPage is general chat, not Dex HQ. Split later if still warranted |
| F2 | ProjectChatPage split | `features/project/ProjectChatPage.tsx` | 1128 | **DELETE via B5** — absorbed into Dex HQ scope=project |
| F3 | GitOperationsDialog split | `features/status-bar/GitOperationsDialog.tsx` | 864 | open (Phase D) |
| F4 | IdeasLabPage split | `features/ideas/IdeasLabPage.tsx` | 862 | **DELETE via B1** — absorbed into Dex HQ scope=idea |
| F5 | StageSettingsDialog split | `features/project/StageSettingsDialog.tsx` | 857 | **DELETE via P2e** — drops off queue entirely |
| F6 | StageContent split | `features/project/StageContent.tsx` | 850 | open (Phase D) |
| F7 | ScheduleDialog split | `components/ui/ScheduleDialog.tsx` | 711 | open (Phase D) |

Approaching cap (watch list): `features/proposals/ProposalDetail.tsx` (667), `features/dex/components/DexGuidePanel.tsx` (658), `features/calendar/JobDetailPanel.tsx` (642), `features/project/ProjectDetailPage.tsx` (630), `features/workspace/WorkspaceBrowserPage.tsx` (608), `features/project/ProjectChatCanvas.tsx` (600).

**Backend watch list (added 2026-04-23):** `server/services/qaBugRoutingService.js` (633 · grew in L5 qa_fix_of cascade), `server/services/gateService.js` (591 · grew in `83008b0` directAdvance race guard). Both sub-cap but trending up.

---

# Split plans — remaining backend slices

## L1 — `schedulerService.js` (696 lines → ~4 files) + fix concern #002

**Why now.** `checkPlanGate` at `schedulerService.js:346` reads `prev.wq_status` (stale `work_queue.status`). When a task's first attempt fails then a retry succeeds, the work_queue row stays `failed` forever and every downstream plan row is silently blocked. Concern #002 in open-issues.md.

**What's inside today** (from `grep -n "^// ─── X ───" schedulerService.js`):
- Constants + module state
- `getStatus` (dashboard metrics)
- `runJobNow` (manual job kickoff)
- `tick` (the 60s scheduler loop)
- `checkPlanGate` (predecessor + stage + plan sequence validation — the bug lives here)
- Plan-row reschedule/pause logic
- Dispatch (`taskRunner.runTask` vs `runPipeline`)

**Proposed split:**
- `schedulerService.js` — barrel + init + tick entry point (~120 lines)
- `scheduler/tick.js` — the 60s loop body (~150 lines)
- `scheduler/planGate.js` — `checkPlanGate` with the FIX (~120 lines)
- `scheduler/reschedule.js` — reschedule + pause logic (~150 lines)
- `scheduler/dispatch.js` — map work_queue row to runTask/runPipeline (~150 lines)

**Correctness fix to land in same slice** (#002):
- `planGate.js`: drop the `prev.wq_status !== 'completed'` check at the equivalent of line 346. Trust `prev.t_status !== 'done'` at line 352 only — `tasks.status` is the source of truth; `work_queue.status` is operational.
- Add retry logic to flip `work_queue.status` from `failed` → `completed` when a later attempt on the same task succeeds. Likely the post-run update path in the scheduler dispatch.

**Tests:** new `tests/scheduler-plan-gate.test.ts`:
- Retry scenario: task attempt 1 fails (wq=failed), attempt 2 succeeds (tasks.status=done). Dependent task must dispatch.
- Legitimate failure: task fails all retries (tasks.status=blocked). Dependent task must NOT dispatch.
- Normal sequence: no retry. Downstream dispatches cleanly.

**Risk / blast radius:**
- Every scheduled task run goes through `checkPlanGate`. The fix is a tightening (less restrictive), not a broadening. Low regression risk.
- `workQueueService` may need a `markCompletedAfterRetry` method or equivalent — check before adding.

## L2 — `dex/heartbeatService.js` (698 lines → ~4 files) + fix concern #005

**Why now.** `emitHeartbeatNote` posts raw audit strings to Dex HQ chat ("Deliverable ready for review: Deliverable created for task: <uuid>"). Independent of `notificationDispatcher` which already templates the same events. User sees duplicates, bare UUIDs, "Task completed: Task completed" doubled text.

**What's inside today:** fast tick (audit polling), reconcile tick (5-min system monitors), slow tick (30-min summarisation), event handlers for TASK_FAILED / TASK_COMPLETED / DELIVERABLE_CREATED / GATE_ADVANCE_REQUESTED, `emitHeartbeatNote` (the duplicate chat path).

**Proposed split:**
- `dex/heartbeatService.js` — barrel + boot + tick scheduling (~80 lines)
- `dex/heartbeat/fastTick.js` — 5s audit polling loop (~120 lines)
- `dex/heartbeat/reconcileTick.js` — 5-min system-monitor tick (~150 lines)
- `dex/heartbeat/slowTick.js` — 30-min summarisation (~100 lines)
- `dex/heartbeat/eventHandlers.js` — TASK_FAILED/COMPLETED/DELIVERABLE_CREATED/GATE_ADVANCE_REQUESTED handlers (~150 lines)

**Correctness fix to land in same slice** (#005):
- Delete `emitHeartbeatNote`. Every chat post routes through `notificationDispatcher.process` with proper templates. Duplicate chat messages stop.
- Also fix concern #006 (one char): `standupService.js:~103` `status='completed'` → `status='done'`. Landed as a drive-by since the heartbeat eventHandlers touch standup triggers.

**Tests:** extend `tests/heartbeat-service.test.ts` (if it exists) or create — verify chat posts go through dispatcher, no duplicate messages within a 10s window for the same (project_id, event_type, entity_id).

**Risk / blast radius:** touches every chat message in Dex HQ. Verify by triggering the smoke post-slice and reading the chat log — should be cleaner than before, no missing messages.

## M5 — `projectService.js` (875 lines → ~3 files)

Pure modularity, no correctness fix bundled. Proposed:
- `projectService.js` — CRUD + re-exports (~250)
- `project/lifecycle.js` — cleanupProject, deleteProjectRecords, deleteProject, archiveProject, unarchiveProject, returnToIdeas (~300)
- `project/reviews.js` — Dex review helpers (~150)

(Earlier slice `0321f57` already expanded the FK cleanup in `deleteProjectRecords` — pick up from there.)

## M7–M10 — follow the same pattern as M1/M2

Read sections, group by concern, extract into subfolder, preserve public API via barrel re-export.

---

# Execution order if picking up cold

1. **L1** (scheduler + retry fix) — highest correctness value, touches concern #002.
2. **L2** (heartbeat + chat fix) — hygiene win, touches concern #005.
3. **M5** (projectService) — low-risk modularity.
4. **M7–M10** — roll through.
5. **F1** (ChatPage) — biggest frontend offender. Fresh session recommended.
6. **F2–F7** — in line-count order.

---

# How new sessions verify my work

Every slice commit lists: files touched, line-count delta, tests run (at minimum the critical suites: `gate-completion-hook`, `e2e-smoke-service`, `project-delete`, `completion-review-hook`, `qa-bug-routing`, `qa-routing-scheduler`, `dex-plan-service`, `dex-plan-materialiser`, `scheduler`), and service-restart outcome. Copy that format.

If a slice doesn't need a correctness fix, label `refactor(slice-mN):`. If it bundles a fix, label `fix(slice-lN):`.

_Last updated: 2026-04-24 (M6 workQueueService split shipped · L14 raw-SQL writer consolidation flagged as follow-up)._
