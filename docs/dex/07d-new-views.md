# Task 07d — New Calendar Views & Overlays

**Status:** not started
**Effort:** ~1 day
**Depends on:** 07c (visual foundation must be in place)
**Unblocks:** nothing in Phase A

---

## Read first

- `docs/dex/07-phase-a-index.md`
- `docs/dex/03-calendar-redesign-spec.md` §4.4 (month overlays), §4.6 (History tab), §9 (v1 features checklist)
- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md` — confirm `job_run_log` columns for aggregation queries

---

## Context

With the visual refresh shipped (07c), this task adds the four observability surfaces that make the calendar genuinely useful for cross-project monitoring:

1. **History tab** — first-class past-runs view
2. **Failure heatmap** overlay on month view
3. **Cost intensity tint** overlay on month view
4. **"Rerun all failed today"** one-click header action

None of these need new schema — all derive from existing `job_run_log` + `task_run_attempts`.

---

## Scope

### 1. History tab

**New file:** `src/features/calendar/HistoryView.tsx`

Reverse-chronological list of past executions. Filters:
- Project (multi-select)
- Type (Tasks / Scans / General / System)
- Status (completed / failed)
- Date range (quick presets: today / this week / this month / custom)

Columns:
- Time (local Brisbane, formatted)
- Agent icon (generic fallback in Phase A — real agent attribution in Phase B)
- Title
- Duration (`ran 14m 22s`)
- Cost actual (formatted USD)
- Status (neon pill)
- Output-preview button → opens JobDetailPanel overlay (reuses 07c's overlay)

**Backend:**
- New endpoint `GET /api/work-queue/history?project_id=&type=&status=&since=&until=&limit=&offset=`
- Service method in `server/services/workQueueService.js` — aggregates from `job_run_log` + joins work_queue for title/type context
- Pagination — `limit` default 50, max 200
- Respect Brisbane TZ for date range interpretation per spec 05 §11

**Frontend:**
- Register as a new calendar view tab alongside Week / Month / Agenda (update `CalendarHeader.tsx` tabs)
- Use React Query with `keepPreviousData` for smooth pagination
- Service method: `src/services/WorkQueueService.ts` → `getHistory(filters)`

### 2. Failure heatmap — month view overlay

**File:** `src/features/calendar/MonthView.tsx` — add overlay rendering

Each day cell gets a small red dot in the top-right corner when any `job_run_log` entry with `status='failed'` exists for that day.

Rules:
- Dot size: `--size-indicator-sm` (4px diameter via token)
- Color: `--color-state-failed` (neon red)
- Click dot → navigate to History tab pre-filtered to that day's failures
- Toggle via new month-view menu button "Failures" (persisted in localStorage)

**Data source:** No dedicated month-view aggregation service currently exists — MonthView today fetches via the existing calendar jobs query. **New aggregation method needed:** add `getMonthOverlays(year, month, tz)` to `server/services/workQueueService.js` that returns `{ date: { failed_count, cost_usd_total } }[]` keyed by Brisbane-local day boundaries. New endpoint `GET /api/work-queue/month-overlays?year=&month=`. Polled 30s.

### 3. Cost intensity tint overlay

**File:** same `MonthView.tsx` — additional overlay layer

Days tinted by dollar spend relative to daily average. Five intensity bands — **add tokens first** to `src/theme/tokens.ts` under a new `calendar` color group:
- `calendar.costNone` (transparent) — no spend
- `calendar.costLow` — below 50% of daily avg
- `calendar.costMid` — 50-100%
- `calendar.costHigh` — 100-200%
- `calendar.costPeak` — >200%

Neon-themed low-opacity values to match existing design system (see spec 03 §6.1). Tint applied as `background-color` on the cell's outer container.

Toggle independent from failure overlay. Both can be on simultaneously.

**Data source:** `getMonthOverlays()` service method (see Failure Heatmap above) returns `cost_usd_total` per date. Daily average computed server-side over current month.

### 4. "Rerun all failed today" action

**File:** `src/features/calendar/CalendarHeader.tsx` — new action button

Shown only when `failures_today_count > 0`. Button label: `Rerun failed (N)`.

Click → confirmation dialog → on confirm, invokes new endpoint:
- `POST /api/work-queue/rerun-failed-today` — finds all jobs with a failed run today, creates new `run_now` executions for each
- Returns summary `{ rerun_count, errors: [] }`
- Show result in toast (existing notification system — old toast OK for Phase A; 07e infra if built first)

**Backend:** service method `workQueueService.rerunFailedToday(tzOffset)` — Brisbane boundary. Uses existing `run_now` primitive per job.

---

## Acceptance criteria

- [ ] History tab accessible from calendar view tabs; filters work; pagination smooth
- [ ] History rows clickable; detail overlay opens with full output
- [ ] Failure heatmap dot appears on month cells with failures; click navigates to History filtered
- [ ] Cost tint overlay shades cells by spend intensity; toggleable
- [ ] "Rerun failed (N)" button appears when failures today > 0; confirmation flow works
- [ ] All colours via tokens — no hardcoded hex
- [ ] No `any`; backend endpoints typed in service + frontend
- [ ] No regressions on existing Week/Month/Agenda views
- [ ] Pagination works on history with large datasets (test with >100 rows)

---

## Files to touch

**New:**
- `src/features/calendar/HistoryView.tsx`
- possibly `src/features/calendar/MonthOverlays.tsx` — extract overlays if MonthView.tsx approaches 400 lines

**Modified:**
- `src/features/calendar/CalendarHeader.tsx` — add History tab + "Rerun failed" button
- `src/features/calendar/CalendarPage.tsx` — route to HistoryView when tab active
- `src/features/calendar/MonthView.tsx` — add overlay rendering
- `src/services/WorkQueueService.ts` — new history + rerun-failed methods
- `server/services/workQueueService.js` — `getHistory()`, `rerunFailedToday()`, aggregated month-view query
- `server/routes/workQueue.js` — new endpoints (`history`, `rerun-failed-today`, `month-overlays`)
- `src/theme/tokens.ts` — add `calendar.{costNone,costLow,costMid,costHigh,costPeak}` + `size.indicatorSm = '4px'`

---

## Out of scope

- Swim lanes (phase 2)
- 2-week view (phase 2)
- Dependency arrows (phase 3)
- Success streak badges (phase 3)
- Dex-specific filters (Phase B — needs audit_log extension from spec 04)

---

## Implementation notes

- Use React Query's `useQuery` with stable query keys including all filters for cache correctness
- Brisbane day boundaries: use `Intl.DateTimeFormat` with `timeZone: 'Australia/Brisbane'` to compute start-of-day ISO strings for API queries. Don't rely on server-local date math.
- Heatmap + cost tint are visually distinct overlay layers — implement as two optional children of the cell, not a combined tint calculation
- The `rerun-failed-today` endpoint should be idempotent-ish — if called twice quickly, second call finds nothing failing (first already re-queued them). Safe.
- Reuse JobDetailPanel overlay from 07c for history row detail — no new panel

---

## Verification steps

1. Switch to History tab → list renders; filter by project → list updates
2. Scroll to load more → pagination works
3. Click history row → detail overlay opens with output
4. On month view, toggle failure overlay → dots appear on failed days; click dot → History opens filtered
5. Toggle cost tint → cells shade by spend; try mid-spend day (should be mid tint)
6. Fail several tasks today → "Rerun failed (N)" button appears → click → confirm → jobs re-queued; running-now band picks them up
7. Check token usage — no hardcoded colours

---

_Task doc locked. Update memory + index status table on completion._
