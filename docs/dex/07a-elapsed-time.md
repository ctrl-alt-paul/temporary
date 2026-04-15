# Task 07a — Elapsed Time Display

**Status:** not started
**Effort:** ~2–3 hours
**Depends on:** nothing
**Unblocks:** 07c (visual refresh reuses the elapsed-time hook)

---

## Read first

- `docs/dex/07-phase-a-index.md` — Phase A conventions
- `docs/dex/03-calendar-redesign-spec.md` §8 — elapsed-time requirements
- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md` — binding rules
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md` — confirm `task_run_attempts.started_at` + `job_run_log.started_at` shapes

---

## Context

The data already exists in DB. The UI doesn't render it. The user's original complaint: "currently, the time elapsed for a running task is not captured anywhere". That's actually half-true — `started_at` is captured on every attempt; it's just not surfaced.

Fixing this is the quickest visible win in Phase A.

---

## Scope

### Backend

`task_run_attempts` table (migration 015) already stores `started_at` per attempt. `job_run_log` table (migration 037) stores `started_at` for scheduled jobs. **Data exists; verification is about response serialization.**

Verify each of these returns `started_at` for running entities:
- `GET /api/tasks/:id` (for the running attempt — may need to join latest `task_run_attempts` row and include in response)
- `GET /api/tasks/:id/attempts` (already returns it — confirm)
- `GET /api/work-queue/:id` (confirm running job's latest `job_run_log.started_at` surfaces — note `work_queue` table has `last_run_at` but attempt-level `started_at` lives in `job_run_log`)
- `GET /api/work-queue/running` (per-row latest-attempt `started_at`)
- `GET /api/projects/:id/pipeline/status` (for current running task's `started_at`)

If any endpoint omits it, patch the service/serializer (don't change semantics — just surface existing DB data).

### Frontend
1. **New hook** `src/hooks/useElapsedTime.ts`:
   ```ts
   /** Returns live-ticking elapsed string (e.g. "14m 22s") from an ISO start time. Returns null if input null. */
   export function useElapsedTime(startedAt: string | null, running: boolean): string | null
   ```
   - Ticks every 1s while `running=true`
   - Returns frozen string when `running=false` (e.g. "ran 14m 22s")
   - Formats: <1m → "Xs" · <1h → "Xm Ys" · ≥1h → "Xh Ym"
   - Unit tests covering edge cases (null start, 0s, 59s→1m rollover, 1h boundary)

2. **Render on running task blocks** (calendar):
   - `src/features/calendar/JobBlock.tsx` — add elapsed string under time row when `status === 'running'`
   - Position per spec 03 §6.2 — under time row, 11px muted

3. **Render on detail overlay**:
   - `src/features/calendar/JobDetailPanel.tsx` — elapsed readout in header + delta chip vs `estimated_duration_min`
   - Delta chip: green if under estimate, red if over, neutral if equal (tokens only)

4. **Render on project detail running task cards**:
   - `src/features/project/StageContent.tsx` — task cards in `in_progress` or `validating` status show elapsed under the status dot

5. **Render on pipeline status header**:
   - `src/features/project/ProjectDetailPage.tsx` header — when pipeline running, show "running for Xm Ys" next to the Stop button

---

## Acceptance criteria

- [ ] `useElapsedTime` hook exists with unit tests
- [ ] Running calendar block shows ticking elapsed, updates every 1s
- [ ] Completed calendar block shows static "ran Xm Ys"
- [ ] Detail overlay shows elapsed + delta-vs-estimate chip, tokens-only styling
- [ ] Project detail task cards show elapsed on running status
- [ ] Pipeline status header shows elapsed when running
- [ ] No hardcoded colours or sizes in any new/modified component
- [ ] Strict TS — no `any`
- [ ] Module header on new file; JSDoc on exported hook
- [ ] All 5 surfaces verified in browser on a real running task
- [ ] No regressions: completed tasks still render, queued tasks unchanged

---

## Files to touch

**New:**
- `src/hooks/useElapsedTime.ts` (~60 lines)
- `tests/useElapsedTime.test.ts` (~80 lines)

**Modified:**
- `src/features/calendar/JobBlock.tsx` — add elapsed line (minor)
- `src/features/calendar/JobDetailPanel.tsx` — add elapsed + delta chip (minor)
- `src/features/project/StageContent.tsx` — add elapsed to running task cards (minor)
- `src/features/project/ProjectDetailPage.tsx` — header pipeline elapsed (minor)
- Possibly: `server/services/workQueueService.js` if `started_at` not returned — **verify first, patch only if missing**

---

## Out of scope

- Redesigning JobBlock layout (that's 07c)
- Status-fill colour system, agent icons, project pills (07c)
- Cost chips (07c)
- Progress bars (different data, 07c)
- Pulse strip elapsed counters (07c)

---

## Implementation notes

- Use `Date.now()` for tick reference; no server roundtrip
- Hook should NOT set up timer if `running=false` (avoid idle timers)
- Use `useInterval` pattern (common React idiom) — extract as shared util if not already in `@/hooks`
- Format function extracted to `src/utils/duration.ts` (plain TS, no React) — reusable for agenda + history views later
- Respect Brisbane TZ for display via `Intl.DateTimeFormat` — don't manually adjust timestamps

### Why this first

Smallest diff, highest visibility. Ships in a couple of hours. Proves the end-to-end pattern (confirm data exists → surface via hook → render with tokens) before we tackle 07c's bigger visual refactor.

---

## Verification steps

1. Start a task in any project
2. Open calendar → block shows live ticking elapsed
3. Click block → detail overlay shows elapsed + delta chip
4. Open project detail page → task card in build stage shows ticking elapsed
5. Check pipeline running header → shows total pipeline elapsed
6. Let task complete → all surfaces show frozen "ran Xm Ys"
7. Refresh browser → elapsed recomputes from `started_at` correctly

---

_Task doc locked. Mark this task `in progress` when starting; update memory + index status table on completion._
