# Phase A — Build Plan Index

**Status:** In planning → execution
**Goal:** Ship visible observability improvements to the calendar + cross-project activity feed + elapsed-time display. **No autonomy primitives** (those are Phase B). Everything in Phase A stands on existing infrastructure and delivers value on ship.

**Timeline estimate:** 5–6 focused days of work across 5 tasks.

---

## Mandatory reads before starting any task

Every task doc lists its specific reads at the top. But every session should have these loaded:

- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md` — all rules apply
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md` — API surface
- `docs/dex/00-index.md` — roadmap + locked decisions
- `docs/dex/03-calendar-redesign-spec.md` — the visual target (most Phase A work derives from this)

For any task that touches data:
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md`

For any task that touches scheduling:
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-task-scheduling.md`

---

## Task list (ordered)

| # | File | Status | Summary | Depends on |
|---|---|---|---|---|
| 1 | [07a-elapsed-time.md](./07a-elapsed-time.md) | not started | Render `started_at` → live ticking elapsed time on running blocks/cards | — |
| 2 | [07b-calendar-bugfixes.md](./07b-calendar-bugfixes.md) | not started | Fix 5 audit bugs: viewport fit, cron round-trip, month density, agenda grouping, legend default | — |
| 3 | [07c-calendar-visual.md](./07c-calendar-visual.md) | not started | Visual refresh: pulse strip, running band, job block redesign, detail overlay, 3-way recurrence | 07b (fit bug) |
| 4 | [07d-new-views.md](./07d-new-views.md) | not started | History tab, failure heatmap, cost intensity tint, rerun-failed action | 07c |
| 5 | [07e-activity-feed.md](./07e-activity-feed.md) | not started | Cross-project activity feed reading from existing `audit_log` | — (parallel-safe) |

**Dependency graph:**
```
07a  ──┐
07b ───┴─►  07c  ──►  07d
07e (independent, can run in parallel)
```

Recommended order: **07a → 07b → 07c → 07d**, with 07e slotted in whenever a dev is blocked on the main thread.

---

## What Phase A ships

After these 5 tasks:
- Calendar is **CEO-grade visual quality** matching spec 03 (pulse strip, soft-fill blocks with agent icons, running-now band, three-way recurrence edit)
- **Elapsed time visible everywhere** — running task blocks tick live, completed blocks show actual duration, detail panels show actual-vs-estimate delta
- All 5 calendar audit bugs resolved
- **History, failure heatmap, cost tint overlays** on month view
- **Cross-project activity feed** — foundation component ready for Dex HQ to embed in Phase B

Phase A adds zero autonomy. Dex's tools, ledger, budget gate, notification rebuild, Dex HQ page — all Phase B+.

---

## Global conventions for Phase A

### File discipline
- **700-line hard cap**; target under 400
- Module header on every new file
- JSDoc on every exported function

### Styling
- **Design tokens only** — no hardcoded hex, px, or rgba
- Token source: `design-system.md` + `tokens.css`/`tokens.ts`
- Neon tokens for states (see spec 03 §6.1 mapping)

### Data / services
- New API endpoints live in `server/routes/*.js` + corresponding service in `server/services/`
- Frontend fetchers in `src/services/*.ts` (typed)
- React Query for server state; no manual fetch loops
- No API calls in components

### TypeScript
- Strict mode; no `any`
- Shared types in `src/types/`

### Sub-components
- Generic UI → `src/components/ui/`
- Feature-scoped → `src/features/{feature}/`
- Extract anything reused 2+ times

### PS definitions
- Phase A should not need new prompts/validations/parsers
- If a task's implementation requires one, **stop and escalate** — do not hardcode. Prompts must go through `osImport*` pattern per coding-standards.md §PS Definitions

---

## Pre-flight state confirmed

Validated against repo 2026-04-15:
- Token location: `src/theme/tokens.ts` (add new tokens here, not `design-system.md`)
- `task_run_attempts` table exists (migration 015) — has `started_at`, `cost_usd`, `model_used`
- `job_run_log` table exists (migration 037) — has `started_at`, `completed_at`, `actual_cost_usd`
- `audit_log` table active with 39+ `logAudit()` callsites — safe foundation for 07e activity feed
- Line refs confirmed: `WeekView.tsx:156` maxHeight, `MonthView.tsx:13` MAX_PILLS, `MonthView.tsx:76` min-h-[86px], `scheduleUtils.ts:440-490` tryParseFriendlyCron (small offset), `AgendaView.tsx:13-29` groupOrder (1-line offset)
- `lucide-react` in use; React Query in use; no virtualisation lib installed (07e adds `react-window`)
- Scheduler `computeNextCronRun()` does **not** currently support `skip_dates` — 07c treats this as new logic

## Status tracking

This table updated in place as tasks complete. Update memory file (`MEMORY.md`) with one-liner per task completion so new sessions auto-orient.

| Task | Started | Completed | Branch / PR | Notes |
|---|---|---|---|---|
| 07a | 2026-04-15 | 2026-04-15 | feat/phase-a-07a-elapsed-time | Hook + duration util + 27 tests; calendar/detail/project-page wiring; SQLite-tz parser fix; existing ElapsedTimer consolidated |
| 07b | 2026-04-15 | 2026-04-15 | feat/phase-a-07b-calendar-bugfixes | 5 audit fixes: cron parser extended (ranges/lists), useAvailableViewportHeight hook + tests, month 5-pills+140px+tooltips, agenda type sub-grouping, legend default-open with localStorage persist |
| 07c | 2026-04-15 | 2026-04-15 | feat/phase-a-07c-calendar-visual | Foundation components (AgentIcon, StatusFill, ProjectPill), JobBlock redesign with status fill + agent icon + cost chip + hover actions, PulseStrip, RunningNowBand, detail panel as overlay + sectioned content, ScheduleDialog polish (sectioned + sticky footer + portal'd Select dropdowns). 14 iterative commits + 7 unit tests. Three-way recurrence edit DEFERRED to Phase B (needs scheduler skip_dates backend work) |
| 07d | 2026-04-15 | 2026-04-15 | feat/phase-a-07d-new-views | New calendar views & overlays: HistoryView tab with Period/Status/Type/Project filters, failure-heatmap dot + cost-intensity tint overlays on month view (toggleable, persisted), "Rerun failed (N)" header action with confirm. New backend: getMonthOverlays, getHistory, getFailedJobIdsForToday + 3 routes. New frontend service methods + tokens (calendar.cost*, indicatorSm). Failure-dot click navigates to History pre-filtered. Calendar timestamps unified to formatDateTime (DD/MM/YYYY HH:MM:SS am/pm en-AU). |
| 07e | 2026-04-15 | 2026-04-15 | feat/phase-a-07e-activity-feed | Cross-project activity feed at /activity. Reusable `<ActivityFeed>` component (used standalone now, embedded in Dex HQ in Phase B). Backend `activityFeedService.getActivityFeed()` + `/api/activity/feed` route reading from audit_log with project_name + task cost/duration enrichment. `useActivityFeed` hook with infinite-scroll pagination + 10s head-poll for new items. Replaces the old gateway-logs activity page. |

---

## Follow-ups (deferred from Phase A)

These items came up during 07a-e iteration but weren't part of Phase A's scope.
None block Phase B; revisit when the relevant page/feature gets next attention.

- **Global date/time format audit.** `src/services/dateTimeFormat.ts` provides
  `formatDate` / `formatTime` / `formatDateTime` (DD/MM/YYYY, HH:MM:SS am/pm,
  en-AU). Calendar surfaces unified to use these in 07d.4. Other pages
  (Projects, Proposals, Discover, Credits, Settings, etc.) still have ad-hoc
  `toLocaleString` calls — `grep -r toLocaleString src/` to find them. Replace
  with the centralized formatters so timestamps are consistent across the app.
- **Three-way recurrence edit dialog** (deferred from 07c per spec). Needs
  scheduler `skip_dates` support — fits Phase B autonomy plumbing.
- **Backend memory leak.** `node server/index.js` grows ~100MB/hour. Restart
  via `systemctl --user restart mission-control-dev.service`. Root-cause
  investigation is Phase B/C — likely chat session / DB pool growth.

## When Phase A is done

Criteria: all 5 tasks' acceptance checks pass + no calendar audit bugs remain + elapsed time visible in all specified surfaces + activity feed component shippable and documented.

Then:
1. Update `MEMORY.md` — Phase A complete
2. Demo session — walk through every changed surface in the browser
3. Write Phase B plan (`08-phase-b-plan.md`) — Dex toolbelt + supervisor + Dex HQ page

**Do not start Phase B planning until Phase A is demonstrably done.**

_Last updated: 2026-04-15_
