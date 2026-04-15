# Task 07c — Calendar Visual Refresh

**Status:** not started
**Effort:** ~2 days
**Depends on:** 07a (reuses `useElapsedTime`), 07b (viewport fit + month density)
**Unblocks:** 07d (new views built on refreshed visual foundation)

---

## Read first

- `docs/dex/07-phase-a-index.md`
- `docs/dex/03-calendar-redesign-spec.md` §2–8, §11 — the whole visual target
- `docs/dex/01-agents-and-tiers.md` — locked sub-agent names (Rift/Nova/Knox/Stitch/Stride/Echo/Dex)
- `docs/project-studio/design-system.md` — neon tokens reference
- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`

---

## Context

This task is the CEO-grade visual lift. Largest Phase A task. Breaks into 7 sub-pieces — each shippable in sequence, each verifiable in the browser. Recommend committing after each sub-piece.

The underlying structure (WeekView, JobBlock, JobDetailPanel, CalendarPage) stays — we refresh, not rewrite. Reuse existing components per Boy Scout rule.

---

## Sub-pieces (build in order)

### 1. Pulse strip
**Files:** new `src/features/calendar/PulseStrip.tsx`, wire into `CalendarPage.tsx`

Four metrics + two controls, left-to-right (spec 03 §3.1). Components:
- Running count (live, polled 5s)
- Approvals waiting (polled; in Phase A this count = 0 since Dex HQ approvals not built yet — display 0, wire to endpoint that returns 0 for now, ready for Phase B data)
- Credits % — highest-pressure window. Phase A reads existing `/api/costs/credits` and computes max utilization across windows. Forecast integration is spec 05 / Phase B.
- Failures today — count from `job_run_log` where `status='failed' AND started_at >= today_start_brisbane`
- Sleep button — placeholder (opens a "not yet available" tooltip). Phase B wires.
- STOP button — placeholder same pattern. Phase B wires `/api/dex/stop`.

**Note:** Stubbing Sleep + STOP is intentional. The pulse strip should be visually complete in Phase A so we can evaluate the layout; functionality lands Phase B.

### 2. Running-now band
**File:** new `src/features/calendar/RunningNowBand.tsx`, embedded in `WeekView.tsx` + `DayView.tsx` + `FourDayView.tsx`

- Auto-collapses when nothing running (0px height)
- Up to 5 job cards visible; `+N more` drawer for overflow
- Each card: agent icon, title, elapsed time (uses `useElapsedTime`), project dot, progress bar if available, inline actions (Logs · Stop)
- Subscribe to the same running-jobs query CalendarPage already uses — don't duplicate fetches

### 3. Job block redesign
**File:** `src/features/calendar/JobBlock.tsx` — refactor in place

Per spec 03 §6:
- Fill tint = status (tokens only): queued · running · completed · failed · paused · system
- Agent icon top-left 14px — per-agent icon map (see Agent Icons sub-piece below)
- Title: 13px bold, 2-line clamp, `title=` tooltip
- Time + duration: 11px muted
- Project pill chip at end of title row — colour dot + name
- Cost chip top-right (when known): running = estimate from `config_json.estimated_cost_usd` or `budget_cap_usd`; completed = `actual_cost_usd` + delta colour vs estimate. If neither estimate nor cap set, omit chip until complete. Verify estimated-cost source in existing work_queue service first — don't assume fields exist.
- Progress bar: only when `status='running'` and progress available
- Pulsing neon glow on running blocks via CSS animation using tokens — define `.neon-glow-running` utility class in `tokens.css` (or equivalent) with `@keyframes` pulse using existing `glow.cyan` / `glow.amber` tokens from `src/theme/tokens.ts`. Similar `.neon-glow-failed` for failed state.

Extract shared elements:
- `src/components/ui/StatusFill.tsx` — takes status, returns classes
- `src/components/ui/AgentIcon.tsx` — takes agent key, returns icon component
- `src/components/ui/ProjectPill.tsx` — takes project, returns chip

All reusable in 07e activity feed and Phase B Dex HQ.

### 4. Agent icons
**File:** new `src/components/ui/AgentIcon.tsx`

Seven agents + Dex. Use existing icon library (lucide-react — already in project per NotificationToast etc.). Proposed map:

| Agent | Icon (lucide) |
|---|---|
| Dex | `Brain` |
| Rift | `Compass` |
| Nova | `Palette` |
| Knox | `Wrench` |
| Stitch | `Bug` |
| Stride | `Rocket` |
| Echo | `Satellite` |

These are placeholders; any lucide icon that matches semantically is fine. Final icon choice can be revised in Phase B without refactoring — the component abstracts it.

For Phase A, every job's agent is `null` (no sub-agents running yet). Show a generic fallback icon (`Zap` or `Circle`) when no agent assigned. Infrastructure ready for Phase B when real agent attribution lands.

### 5. Inline hover action row
**File:** part of `JobBlock.tsx` refactor

Appears on block hover (desktop only). Buttons: Run now · Pause · Logs · Edit. Use existing endpoints from ps-operations.md. Minimal height — don't let hover row cover block content; render below block at position:absolute if height tight.

Touch devices: hover row not shown; context menu on long-press instead (deferred to phase 2).

### 6. Detail overlay — slide-in over grid
**File:** `src/features/calendar/JobDetailPanel.tsx` — refactor positioning

Currently: side-rail at 360px width, shrinks grid.
Target: slide-in overlay at 40% viewport width, grid stays full-width beneath.

Mechanics:
- `position: fixed` anchored to right edge
- `transform: translateX(...)` + transition for slide animation
- Grid no longer receives a layout signal — it always renders full width
- Dismiss: close button, `Esc` key, click outside (add backdrop click handler but DO NOT render a visible backdrop — grid should remain visible and interactive underneath)
- On phone/tablet (<768px): becomes bottom sheet instead (existing responsive pattern)

### 7. Three-way recurrence edit
**File:** new `src/components/ui/schedule/RecurrenceEditDialog.tsx`

When user clicks "Edit" on a recurring job (existing flow), intercept → show three-way prompt:
- "This event only" — create an exception for this occurrence
- "This and following" — split the series at this point
- "All events in series" — edit the master recurrence

Backend implications:
- **"This event only"** — requires a new primitive: an override row. For Phase A, this creates a new one-off `work_queue` entry at the new time and adds a skip rule to the recurring job's config (specifically, a `skip_dates: [ISO]` array in `config_json`). **Scheduler currently does NOT support skip_dates — this is new logic to add** in `computeNextCronRun()` or equivalent in `server/services/workQueueService.js`. Read existing function first to understand extension point.
- **"This and following"** — mark current series ending at this date, create new series from this date with new config
- **"All in series"** — edits the existing cron (existing flow; just route through three-way dialog)

**This is the biggest sub-piece.** If it gets complex, it can split off into its own follow-up task (07c.1) — but defer that decision only if real scope creep emerges mid-build.

---

## Acceptance criteria

- [ ] Pulse strip renders with 4 metrics + 2 stub buttons; metrics update live
- [ ] Running-now band pinned at grid top; cards show live elapsed; collapses cleanly when empty
- [ ] Job blocks use status-fill tokens, agent icon, project pill, cost chip, progress bar (running)
- [ ] Running blocks have pulsing neon glow; failed blocks have red accent + glyph
- [ ] Hover action row appears with Run now / Pause / Logs / Edit
- [ ] Detail overlay slides in over grid; grid stays full-width; dismissible multiple ways
- [ ] Three-way recurrence prompt on editing recurring jobs; all three paths work end-to-end
- [ ] Scheduler respects `skip_dates` when set
- [ ] No hardcoded colours/sizes anywhere; tokens only
- [ ] No `any`; JSDoc on exported components
- [ ] 700-line cap respected — split JobBlock.tsx if it grows beyond
- [ ] Responsive — mobile bottom-sheet for detail panel; phone day view uses same job block styling

---

## Files to touch

**New components (most):**
- `src/features/calendar/PulseStrip.tsx`
- `src/features/calendar/RunningNowBand.tsx`
- `src/components/ui/StatusFill.tsx`
- `src/components/ui/AgentIcon.tsx`
- `src/components/ui/ProjectPill.tsx`
- `src/components/ui/schedule/RecurrenceEditDialog.tsx`

**New hooks/services:**
- `src/hooks/usePulseMetrics.ts` — aggregates running count, failures today, credits %

**Modified:**
- `src/features/calendar/CalendarPage.tsx` — mount PulseStrip + RunningNowBand
- `src/features/calendar/JobBlock.tsx` — refactor to new visual spec
- `src/features/calendar/JobDetailPanel.tsx` — overlay positioning
- `src/features/calendar/WeekView.tsx` / `DayView.tsx` / `FourDayView.tsx` — embed RunningNowBand
- `server/services/workQueueService.js` — respect `skip_dates` in `config_json` for recurring jobs
- `design-system.md` + tokens — add any missing status / glow tokens

---

## Out of scope

- History tab (07d)
- Failure heatmap, cost tint (07d)
- Cross-project activity feed (07e)
- Sleep Dex / STOP actual functionality — buttons are placeholders (Phase B)
- Autonomy mode badges on projects (Phase B)
- Dex activity attribution on blocks (Phase B — agent icon defaults to generic)

---

## Implementation notes

- **Design tokens:** every colour, padding, shadow, radius via CSS variable or token object. If a token is missing, add it to `design-system.md` and the token file — don't inline.
- **Neon glow pattern:** use `box-shadow` with multiple layers at increasing blur radius. Wrap in `@keyframes` for the pulse; extract to a utility class `.neon-glow-running`, `.neon-glow-failed`.
- **Polling cadence:** pulse strip metrics polled 5s when tab focused; 30s when backgrounded. React Query `refetchInterval` + `refetchIntervalInBackground: false`.
- **Skip-dates pattern:** in `config_json`, shape is `{ cron: "...", skip_dates: ["2026-04-20T09:00:00Z", ...] }`. Scheduler's `computeNextCronRun()` iterates through next N candidates and filters out skip matches.
- Reuse 07a's `useElapsedTime` hook everywhere elapsed time is shown.
- Reuse any existing icon abstractions rather than rolling new ones.

---

## Verification steps

1. Open calendar — pulse strip visible with correct counts
2. Start task → running-now band appears, card shows, elapsed ticks
3. Complete task → band card disappears, calendar block shows completed fill + actual cost delta
4. Fail task → red accent + glyph visible without hover
5. Click block → detail overlay slides in, grid stays full width beneath
6. Hover block (desktop) → action row appears
7. Edit a recurring job → three-way prompt → test each path, verify scheduler respects skip_dates
8. Resize browser down to mobile → detail panel becomes bottom sheet
9. Check visual polish against spec 03 §6 examples

---

_Task doc locked. This is the biggest Phase A task — commit frequently, review intermediate state. Update memory + index on completion._
