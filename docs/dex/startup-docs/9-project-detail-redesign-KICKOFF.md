# Step 9 · Project Detail redesign — six visibility views + two lanes

**Internal tag.** Phase 3 · B3.

**What this file is.** Copy-paste session starter for the Project Detail page rebuild. Paste the block below into a new Claude Code session.

**Where this sits.** Third step of the UI rebuild. Depends on step 7 (Dex HQ rebuild) for the "Chat about this project" deep-link.

**Ceremony.** Full plan-mode cycle — largest Phase 3 slice by scope; rebuilds the project detail page from scratch.

**Branch.** `system-audit` (local only).

**Why.** Today's project detail page is a status dashboard with some admin controls — it mixes visibility with control, and it doesn't represent reactive work at all. This step rebuilds it as a visibility-first surface with six targeted views, each answering a specific decision-support question, and introduces the two-lane model (pipeline + reactive) visually.

---

## The prompt — copy-paste below this line

```
Starting step 9 · Project Detail redesign (Phase 3 · B3). Full plan-mode cycle.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

Audit your own diff for hardcoded business values before every commit.

THE SLICE TO PICK UP:

**Phase 3 · B3 — Project Detail redesign.** Rebuild `src/features/project/ProjectDetailPage.tsx` around six visibility tabs:
1. **Overview** — stage ladder · KPI row (spend · last activity · active specialist · needs attention) · "running now" ribbon · pipeline-lane visualisation (full when stage=pipeline-active; collapsed strip when stage=maintain) · reactive-lane (Notion-style board · full width when maintain).
2. **Decision Stream** — chronological list of Dex decisions with rationale + tier badges + filter (by stage · specialist · decision type).
3. **Engine Allocation** — per-stage table: pinned engine · rationale · cost-this-project · click-to-change.
4. **Deliverables & Reports** — artifact list + rendered markdown inline (extends L7 behaviour).
5. **Proposals** — per-project proposal history across lifecycle states (pending / approved / in-progress / merged / shelved / rejected).
6. **Assets** — L13 placeholder tab; shows "Coming soon" until L13 ships.

Also absorbs #008 polling gap via SSE-driven invalidation instead of refetch-interval.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/dex/phase-3-ceo-chief/02-surfaces.md` §Project Detail.
2. `docs/dex/phase-3-ceo-chief/05-lifecycle-and-lanes.md` — pipeline + reactive lane mechanics.
3. `docs/dex/phase-3-ceo-chief/06-visibility-views.md` — full spec for all 6 views.
4. `docs/dex/phase-3-ceo-chief/wireframes/project-detail.html` (maintain-stage variant) + `project-detail-build.html` (active pipeline) + `project-detail-timeline.html` (calendar view).

Code to read:
- `src/features/project/ProjectDetailPage.tsx` — 630-line file to rewrite.
- `src/features/project/ProjectReport.tsx` — L7 behaviour; absorb into Deliverables tab.
- `src/features/project/StageContent.tsx` — existing stage visualisation; extract patterns.
- `server/services/dex/planControlService.js` — per-project plan + gate data.
- `server/services/completionReportService.js` — per-stage reports (Phase 3a).
- `server/repos/auditRepo.js` — Decision Stream source query.
- `server/services/costService.js` — per-stage cost aggregation.

---

## STEP 2 — VERIFY ENVIRONMENT

- Branch `system-audit`.
- Steps 2 (orphan) + 7 (Dex HQ) shipped. Reactive-lane UI needs orphan materialisation working.
- Service active.

---

## STEP 3 — INVESTIGATION

Resolve:

1. **Two-lane data model.** `tasks.execution_mode` column (`pipeline` | `reactive`) — does it exist? Recommend: add via new migration if not. All existing tasks default to `pipeline`; tasks created via reactive paths (review findings · CEO change-requests · approved proposals · gate-advance auto-creates) set to `reactive`.

2. **Decision Stream source.** `audit_log` has the raw data. Need a UI-friendly projection with rationale + tier. Recommend: new `server/services/decisionStreamService.js` that enriches audit rows with rationale from `decision_json` + tier inference from tool metadata.

3. **Engine Allocation source.** Per-stage pin + cost aggregation. Recommend: new `/api/projects/:id/engine-allocation` endpoint returning `[{stage, engine_pin, rationale, cost_usd_this_project, default_engine}]`.

4. **SSE for #008.** Replace `refetchInterval` polling with SSE invalidation. Does a server-side event stream exist? If not, this becomes a sub-slice (can defer to Phase D).

5. **View switcher for reactive (Board / List / Timeline).** Tab state URL-based. Recommend `?view=board` default.

End-to-end trace:
- CEO navigates `/projects/:id` → Overview tab renders with current state.
- Project in `maintain` → pipeline lane is compact strip; reactive board full width.
- Project in `build` → pipeline lane is full-width with per-stage task columns; reactive is list view (secondary).
- CEO clicks Decision Stream tab → chronological decisions render; filter by specialist.
- CEO clicks Engine Allocation → per-stage table; click a row → change-engine modal.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/B3-project-detail-redesign.md`.

Standard sections. Likely the largest plan of Phase 3.

Call `ExitPlanMode`.

---

## STEP 5 — EXECUTE

Commit prefix `feat(slice-b3):`. Multiple commits — aim for one per view.

Critical suites:
- NEW `project-detail-overview.test.tsx`
- NEW `decision-stream-service.test.ts`
- NEW `engine-allocation-endpoint.test.ts`
- `project-docs-list` (Reports tab absorbs L7)
- `dex-completion-report-stage` (stage reports render here)
- `e2e-smoke-service` (still works end-to-end)

Manual smoke: navigate to a real project in each stage; verify each tab renders; verify reactive-lane board has live data.

---

## Acceptance criteria

- `ProjectDetailPage.tsx` rebuilt; all 6 tabs render.
- Stage ladder + KPI row + running ribbon on Overview.
- Pipeline-lane visualisation adapts to stage (full in pipeline-active; collapsed in maintain).
- Reactive-lane board + list + timeline view variants accessible via URL param.
- Decision Stream renders with rationale + tier + filter.
- Engine Allocation editable with click-to-change.
- Deliverables + Reports absorbs L7 behaviour.
- Proposals tab shows per-project lifecycle history.
- Assets tab placeholder visible.
- #008 polling gap resolved (SSE or always-on short baseline).
- Critical suites green.
- Manual smoke passes across all stage types.

---

## Non-negotiable rules

Same as other slices. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-24. Delete after B3 ships._
