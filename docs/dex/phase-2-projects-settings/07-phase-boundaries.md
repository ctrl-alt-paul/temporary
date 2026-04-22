# Phase 2 vs Phase 3 boundaries

Phase 2 owns storage + UI. Phase 3 owns resolver / consumer-side wiring for the per-project mode columns.

## What Phase 2 ships

| Item | Landing slice |
|---|---|
| `ProjectSettingsPanel` component + 7 pills | P2a |
| New nullable columns on `projects` (2 or 3 per Open Decision A) | P2a |
| Auth-rule upsert UI for `auto_run_qa_fixes` | P2a |
| GitHub repo / README-task UI (Integrations pill) | P2a |
| Danger-zone allowlist UI (relocated from ProjectsTab) | P2a |
| `POST /apply-preset` endpoint + preset bar UI + preview modal | P2b |
| Gear icon entry point in Dex HQ chat header | P2c |
| Soft-deprecation of Dex HQ Projects tab + removal of `StageSettingsDialog` mount site #2 | P2d |
| Hard-removal of `StageSettingsDialog.tsx` + legacy escape hatches | P2e |

Everything Phase 2 ships is live-readable by existing resolvers OR sits in nullable columns that don't affect behaviour (NULL = current default).

## What Phase 3 ships (separate slices, each with their own plan cycle)

| Concern | Resolver to extend | What changes |
|---|---|---|
| **#012 — reports mode** | ✅ **shipped 2026-04-22** (Phase 3a, `077c8f8` → `9f8d2ed`). `afterStageAdvance` branches on `projects.reports_mode`; intermediate gates under `every_stage` fire a new `STAGE_REPORT_POSTED` audit (chat-only) so `PROJECT_COMPLETED` stays reserved for launch→maintain. `completionReportService.generateCompletionReport(projectId, ctx?)` carries stage scope; idempotency split into `hasReportBeenPosted` (final) + `hasStageReportBeenPosted(projectId, toStage)` (stage). |
| **#001b residual — QA block mode** | `qaBugRoutingService.routeQaRecommendation` | When QA recommends `Fix Required`, branch on `projects.qa_block_mode`. `pause_until_authority` (current L5 behaviour) vs `auto_fix` (skip the authority gate, materialise fix + re-test tasks directly). |
| **#004 — notification mode** | **No resolver change needed** under A2 (locked). Phase 2 writes `notification_preferences` rows with `scope='project'`; existing `notificationDispatcher.resolvePreference` cascade at `notificationDispatcher.js:321-325` already consults them. #004's remaining scope: clean up the global fallback that currently forces Telegram on every event. |
| **#003 — here.now publishing** | Register `publish_static_site` toolbelt tool. Integrations pill's placeholder slot wires to it. Out of Phase 2 scope but lands in the Integrations pill surface. |

## Column-to-resolver mapping

When implementation agents work on Phase 3 slices, this table is the contract:

| New column | Resolver | Behaviour when NULL | Behaviour when set |
|---|---|---|---|
| `projects.reports_mode` | `gateService.js` — completion-report trigger | Fire on launch → maintain only (current default) | Fire per mode: `final_only` (launch→maintain only), `every_stage` (every gate advance), `off` (never) |
| `projects.qa_block_mode` | `qaBugRoutingService.routeQaRecommendation` | Pause-until-authority-granted (current L5 default) | `pause_until_authority` (same as NULL), `auto_fix` (bypass authority, run fix tasks immediately) |

Notifications don't appear here — locked to A2 path, which writes `notification_preferences` rows that the existing dispatcher already consults.

Nullable columns + default-NULL means Phase 3 slices can ship individually and in any order. Each column's resolver change is independent.

## Why this split

- Storage + UI in Phase 2 = CEO gets to **see and set** the mode values immediately; the UX improvement lands now.
- Resolver wiring in Phase 3 = each mode's behaviour change gets its own slice with its own tests, its own blast-radius analysis, its own rollback anchor.
- No coupling between the three modes — each Phase 3 slice is independent.
- NULL-preserves-current-behaviour means CEO can write the column today without risk; Phase 3 slice just flips the switch when ready.

## Testing stance

- P2a / P2b / P2c / P2d / P2e tests focus on UI and storage (field writes land on correct columns; panel renders correctly; preset applies all fields; legacy mount removed cleanly).
- Phase 3 tests per slice focus on the resolver change (with-mode vs without-mode behavioural diff).
- Integration test (once Phase 3 lands): preset application + mode behaviour end-to-end.
