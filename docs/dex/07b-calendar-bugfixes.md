# Task 07b — Calendar Audit Bug Fixes

**Status:** not started
**Effort:** ~1 day
**Depends on:** nothing
**Unblocks:** 07c (the visual refresh assumes these fixes)

---

## Read first

- `docs/dex/07-phase-a-index.md` — Phase A conventions
- `docs/dex/03-calendar-redesign-spec.md` §11 — audit bug → fix mapping
- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`

---

## Context

The original audit (captured at the start of this initiative) identified 8 concrete bugs. Spec 03 §11 maps each to a fix location. This task resolves the 5 that must ship **before** the visual refresh (07c) — because 07c builds on top of a correctly-sized, correctly-rendering grid.

The remaining 3 bugs (no history surface, no system-job filter, no elapsed-time) are addressed by other Phase A tasks.

---

## Scope — five surgical fixes

### Bug 1 — Cron round-trip broken on recurring edit

**File:** `src/components/ui/schedule/scheduleUtils.ts:440–487` — `tryParseFriendlyCron()`

**Current behaviour:** Only parses trivial patterns. Anything with ranges (`1-7`), steps (`*/4`), or lists (`15,30`) falls back to `pattern: 'custom'`, breaking the friendly UI edit flow.

**Fix:** Extend `tryParseFriendlyCron()` to handle:
- Day-of-month ranges: `0 9 1-7 * 1` → "first Monday of month"
- Step expressions: `0 */4 * * *` → "every 4 hours"
- Day lists: `0 9 15,30 * *` → "twice monthly on 15th + 30th"
- Weekday ranges: `30 2 * * 1-5` → "weekdays at 2:30am"
- Weekend lists: `0 0 * * 0,6` → "weekends at midnight"

For patterns that still can't be mapped, stay on `custom` (as today). The goal is 80%+ coverage, not 100%.

**Verification:** unit tests in `tests/scheduleUtils.test.ts` — test each pattern above round-trips `cron → config → cron` identically.

---

### Bug 2 — Hardcoded `maxHeight` doesn't fit viewport

**File:** `src/features/calendar/WeekView.tsx:156`

**Current:** `maxHeight: 'calc(100vh - 320px)'` — hardcoded 320px assumed header overhead. On a real 1080p desktop this produces ~400px grid when ~580px is actually available, forcing unnecessary scroll.

**Fix:** Replace with `ResizeObserver`-based dynamic calculation:
1. Add ref to calendar page header + stats strip
2. Use `ResizeObserver` to measure actual occupied chrome height
3. Compute `gridHeight = viewportHeight - chromeHeight - marginBuffer`
4. Apply as inline style; recompute on window resize + DOM layout changes

Extract logic to a new hook: `src/hooks/useAvailableViewportHeight.ts` — reusable for Day / 4-Day / Month views later.

**Verification:** Open calendar on 1080p, 1440p, 2560p viewports. Confirm grid fills available space without internal scroll. Test with detail panel open (should still fit).

---

### Bug 3 — Month cells truncate without indicator + only show 3 pills

**File:** `src/features/calendar/MonthView.tsx` (line 13: MAX_PILLS=3, line 76: min-h-[86px])

**Current:** `min-h-[86px]` cells with 3 pills max. Overflow shows "+N more" but pills with long titles truncate without `title` attribute — no tooltip.

**Fix:**
- Change `MAX_PILLS = 3` → `MAX_PILLS = 5`
- **Add token first:** in `src/theme/tokens.ts` under spacing section, add `calendarMonthCellMin: '140px'`. Then reference in MonthView via the Tailwind config bridge or style attribute — whichever pattern existing calendar components use for token-driven heights. Verify existing calendar spacing tokens first and match the convention.
- Change `min-h-[86px]` → driven by the new token (no hardcoded value in the component)
- On each pill element, add `title={job.title}` so the browser-native tooltip shows on hover
- Long-term: replace with a dedicated `<Tooltip>` component, but for this task the `title` attr is sufficient

**Verification:** Open month view on a day with 6+ jobs. Confirm 5 pills visible + "+N more" + hover reveals full title.

---

### Bug 4 — Agenda doesn't group by system jobs

**File:** `src/features/calendar/AgendaView.tsx:12–30`

**Current:** `groupOrder` groups by date only; system jobs mingle with general/task/scan entries.

**Fix:** Add a secondary grouping step within each date group — separate by `job.type` sections with small headings (Tasks · Scans · General · System). Each section collapsible. Preserve existing chronological order within each sub-section.

Use the same type colour tokens as the calendar chips (left-rail in 07c). Do not introduce new tokens here.

**Verification:** Open agenda view. Each date shows sub-sections when multiple types present. System jobs visually separated.

---

### Bug 5 — Legend hidden by default

**File:** `src/features/calendar/ColourLegend.tsx` + `src/features/calendar/CalendarPage.tsx`

**Current:** Legend starts collapsed. First-time users don't know what colours mean.

**Fix:**
- Change default state to `isOpen = true` on first visit
- Persist user preference in `localStorage` key `calendar.legend.open` — respect their choice on subsequent visits
- If `localStorage` is empty → open by default
- Once user explicitly collapses → remember that

**Verification:** Fresh browser profile → legend visible. Collapse it → reload → stays collapsed. Clear localStorage → open again.

---

## Acceptance criteria

- [ ] Cron parser handles 5 additional patterns (tests pass)
- [ ] Calendar grid fits viewport at 1080p/1440p/2560p without internal scroll
- [ ] Month cells show 5 pills + tooltips on truncated titles
- [ ] Agenda groups by type within date
- [ ] Legend visible by default, persists user preference
- [ ] No hardcoded sizes in new/modified code — tokens only
- [ ] No `any`; all functions typed
- [ ] No regressions: existing recurring jobs still parse; single-day month cells still render cleanly; agenda single-type days still work
- [ ] Unit tests for scheduleUtils + useAvailableViewportHeight

---

## Files to touch

**New:**
- `src/hooks/useAvailableViewportHeight.ts`
- `tests/scheduleUtils.test.ts` (if not already exists — add cases)
- `tests/useAvailableViewportHeight.test.ts`

**Modified:**
- `src/components/ui/schedule/scheduleUtils.ts` — parser extension
- `src/features/calendar/WeekView.tsx` — replace hardcoded maxHeight
- `src/features/calendar/MonthView.tsx` — cell height, pill count, tooltips
- `src/features/calendar/AgendaView.tsx` — type grouping
- `src/features/calendar/ColourLegend.tsx` — default open state
- `src/features/calendar/CalendarPage.tsx` — legend preference wiring
- `src/theme/tokens.ts` — add `spacing.calendarMonthCellMin = '140px'` (token file confirmed location)

---

## Out of scope

- Full visual redesign (07c)
- Swim lanes, 2-week view (phase 2)
- Pulse strip, running band (07c)
- History tab, heatmaps, cost tint (07d)

---

## Implementation notes

- For the ResizeObserver hook, cleanup subscription on unmount — don't leak observers
- For the cron parser extension, keep pure-function shape (input: cron string; output: config object or `null`) — avoid side effects
- Month cell token: `--spacing-calendar-month-cell-min: 140px` (or equivalent design token value)
- The `localStorage` legend preference is a minor UX polish; if this grows into multi-setting user preferences in Phase B, extract to a shared `useUserPreference` hook

---

## Verification steps

1. Run `tests/scheduleUtils.test.ts` — all patterns pass
2. Create recurring job with custom cron (e.g. `0 9 1-7 * 1`) → edit → form shows friendly fields populated correctly → edit time → save → cron re-emits correctly
3. Open calendar on different viewport sizes → grid fills without scroll
4. Month view on busy day → 5 pills visible, tooltips work
5. Agenda view → grouped by type within date
6. Fresh localStorage → legend visible; toggle, refresh → persists

---

_Task doc locked. Update memory + index status table on completion._
