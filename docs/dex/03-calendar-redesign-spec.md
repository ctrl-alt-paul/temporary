# Calendar Redesign Spec

**Status:** Locked (2026-04-14)
**Scope:** Full redesign of the PS Calendar page into a CEO-grade mission-control timeline and the primary observability surface for Dex. Covers layout, views, visual encoding, interactions, feature set, and bug fixes from the earlier audit.

---

## 1. Framing

This is not a personal/work calendar. It is a **mission-control timeline** for autonomous jobs. Every block is a task that runs, costs money, produces output, and can fail. The UI must feel alive — running jobs pulse, progress advances, costs tick, failures flag themselves. A two-second glance must answer: *what's running, what failed, what today cost, what needs attention.*

## 2. Design principles

1. **Glanceable first.** Critical signals (status, failures, running, cost pressure) readable without click.
2. **Neon-token visual language.** Matches PS design system; no hardcoded colours. Light theme deferred.
3. **Mouse + touch first.** No keyboard dependency (except `T` for today, `Esc` to close).
4. **Fit the viewport.** Desktop must not scroll internally at 1080p default.
5. **Dex-native.** Every block shows who ran it (sub-agent icon). Failures surface Dex's recovery state inline.
6. **Always single-timezone (local).** No multi-tz, no account switching.

## 3. Page composition

```
┌─ Pulse strip (always visible, ~56px) ────────────────────────────┐
│ ● 3 running · 2 approvals · Credits 78% · 1 failure today · STOP │
├─ Left rail ────┬─ Main grid (dominant) ─────────────┬─ [overlay] ┤
│ (240px slim)   │                                    │            │
│                │   [Running-now band, top, pinned]  │  Detail    │
│ Filters:       │                                    │  overlay   │
│ Type chips     │   [Time grid / month / agenda]     │  40% right │
│ Project list   │                                    │  (slide-in │
│ Status chips   │                                    │  over grid)│
│ Budget widget  │                                    │            │
└────────────────┴────────────────────────────────────┴────────────┘
```

### 3.1 Pulse strip (top, 56px)
Always visible, never collapses. Four metrics + emergency stop:

| Metric | Meaning | Click behaviour |
|---|---|---|
| **● Running** | Count of currently-executing jobs | Scroll to running-now band |
| **Approvals** | Waiting for CEO input (gates, Dex escalations) | Opens Dex HQ approvals tab |
| **Credits %** | Highest-pressure window across providers | Opens Credits page |
| **Failures today** | Count of failed jobs since 00:00 local | Filter grid to failed |

**STOP** button at far right (red outline, confirm dialog) — halts all running jobs + pauses Dex autonomy across all projects.

### 3.2 Left rail (240px, collapsible to 56px icon-only)
No mini-month (deferred). Four sections top-to-bottom:

1. **Type chips** — Tasks · Scans · General · System — each a toggle, shows live count
2. **Project list** — each project with neon colour dot + name + active job count. Click to solo/hide. "Show all" sticky at top.
3. **Status chips** — Queued · Running · Failed · Completed (each toggle, live count)
4. **Budget widget** (pinned bottom) — today's credit delta as a neon-fill bar, below it: "Highest pressure: Claude weekly · 4h 22m to reset"

### 3.3 Main grid
Dominant area. Contents depend on view (see §4). Top of the grid carries the **running-now band** (always pinned, see §5).

### 3.4 Detail overlay (slide-in right, 40% width)
- Overlays the grid — grid stays full-width underneath.
- Slides in from right on job select; dismissible via close (✕), `Esc`, or click outside.
- On tablet/phone: switches to bottom sheet.
- Contents: job header (status, elapsed, cost actual vs estimate) · last run output front-and-centre · run history table · logs tab (streams live if running) · artifacts · schedule tab (with cron edit).

## 4. View modes

### 4.1 Week (default desktop)
Primary view. Seven columns, timed grid. Fit-to-viewport: dynamic height calculation via ResizeObserver (fixes audit bug #2).
- Hour rows: 48px default, configurable.
- Time gutter: 40px (reduced from 52px — gives day columns +12px).
- Weekends always visible (no toggle — jobs run weekends).
- Now-line: neon cyan, full-width, `●` marker on left edge.
- Project swim lanes: Phase 2 toggle (see §4.7).

### 4.2 Day (primary on phones, ≤500px)
Single day, timed. Day switcher at top. Kept as existing mobile pattern.

### 4.3 4-Day (tablet, 500–768px)
Kept as current breakpoint behaviour. Renamed label on tab bar to "4-Day" explicitly (fixes audit issue where tablet users saw unexpected view).

### 4.4 Month
Cell height increased from 86px → **140px**. Pills per cell: up from 3 → 5. Truncated pills get `title` tooltip (fixes audit bug #5). "+N more" expands to a day-popover on click.

**Overlays** (toggleable via month-view menu):
- **Failure heatmap dot**: small red dot in cell corner if any job failed that day. Click dot → filter grid to that day's failures.
- **Cost intensity tint**: days tinted by spend vs. daily average. Darker = heavier spend. Cap at 4 intensity bands.

### 4.5 Agenda
Chronological list grouped by date. Each group has collapsible "Completed" section (default closed). Includes agent icon per item.

### 4.6 History (new tab — was buried in detail panel)
Past-runs view. Reverse-chronological list of every execution, filterable by:
- Project · Type · Agent · Status · Date range · Success/fail
Columns: time · agent icon · title · duration · cost actual · status · output-preview button.

### 4.6.1 "Dex-scheduled only" filter
Added as a left-rail chip (alongside the type chips). Depends on `audit_log.actor` column from spec 04 §3.1 extension — filter by `actor='dex'` on the audit row tied to the work_queue job creation. Requires spec 04 migration to ship before this filter activates.

### 4.7 Swim lanes (Phase 2, not v1)
Week view with horizontal lanes per project. Jobs render within their project's lane. Each lane 80-120px tall, collapsible. Useful once Dex runs multi-project concurrently. Build after v1 lands.

### 4.8 2-Week (Phase 2)
14-day grid. Horizontal scroll-through-time. Deferred.

## 5. Running-now band (top of main grid)

Always pinned above the time grid. Auto-collapses if nothing running.

- Shows up to **5 running jobs** as horizontal cards.
- Each card: neon glow (pulsing), title, agent icon, project dot, elapsed time (live ticking), progress bar if available, actions (Logs · Stop).
- If >5 running: "+N more" button expands a drawer with the full list.
- Card click → opens detail overlay.
- Band itself is ~88px when populated, 0px when empty.

## 6. Visual encoding — the job block

### 6.1 Colour system (second option from review)
- **Fill tint = status.** Neon tokens:
  | Status | Fill | Border/glow |
  |---|---|---|
  | Queued | `slate/8%` | solid `slate/40%` |
  | Running | `amber/15%` | pulsing neon amber glow + progress bar |
  | Completed | `green/10%` (desaturated 60%) | solid `green/30%` |
  | Failed | `red/15%` | solid `red/60%` left bar + static red glow |
  | Paused | `cyan/8%` | dashed `cyan/40%` border |
  | System | `orange/12%` | solid `orange/40%` |

- **Agent icon** in top-left corner of the block (14px):
  | Agent | Icon concept |
  |---|---|
  | Dex | brain / star |
  | Rift | compass |
  | Nova | paint palette |
  | Knox | wrench |
  | Stitch | bug / loupe |
  | Stride | rocket |
  | Echo | satellite / radar |

  Actual icon design deferred. Naming locked for implementation reference.

- **Project** indicated by a small coloured pill chip at end of title row (name + neon dot). No left-bar-by-project.

### 6.2 Typography & layout
```
┌─ [14px agent icon] Title up to 2 lines (13px bold)    [$0.42] ─┐
│                    09:00 · 15m · [project pill]                │
│                    ▓▓▓▓▓▓▓▓░░░░  58%     ← only when running   │
└───────────────────────────────────────────────────────────────┘
```

- Title: 13px bold, 2-line clamp, tooltip on truncation
- Time + duration: 11px muted
- Cost chip: top-right, only shows when known (running: estimate; completed: actual); delta colour-coded (green under, red over)
- Progress bar: only when status=running and progress available
- Minimum block height: 44px (enough for 2 lines + time + cost); blocks shorter than this get compressed single-line variant

### 6.3 Hover / select state
- Hover (desktop): inline action row appears at bottom of block — **Run now · Pause · Logs · Edit**
- Select (click): block gains cyan outline; detail overlay opens

## 7. Interactions

### 7.1 Desktop (mouse)
- Double-click empty slot → create job (defaults: 15min duration, current project filter, "general")
- Single click block → detail overlay opens
- Drag block → reschedule (snap to 15min)
- Drag bottom edge of block → resize duration
- Right-click block → context menu: Run now · Pause · Skip next · Duplicate · Edit · View history · Delete
- Hover block → inline action row (§6.3)
- `T` → today; `Esc` → close overlay/menu (only keyboard shortcuts kept)

### 7.2 Touch (phone/tablet)
- Long-press empty slot → create
- Tap block → bottom sheet detail
- Long-press block → context menu as bottom sheet
- Swipe block left in agenda → reveal Pause · Rerun · Delete
- Pinch-zoom on time grid → adjusts hour-row height

### 7.3 Recurrence editing (three-way)
When editing a recurring job, prompt:
1. **This event only** — detaches this one occurrence; series unchanged
2. **This and following** — creates a new series starting from this occurrence; prior occurrences unchanged
3. **All events in series** — edits the master recurrence rule

Modal matches Google Calendar pattern. Implementation fixes audit bug #1 (cron round-trip) — the parser must roundtrip all three choices cleanly.

## 8. Real-time & elapsed time

Mixed transport model:
| Surface | Mechanism |
|---|---|
| Chat streaming (detail panel logs) | **SSE** — only place we use it |
| Job status updates (running→done) | **Polling 5s** |
| Running-job elapsed time tick | **Client timer** from `started_at`, no network |
| Credits % in pulse strip | **Polling 30s** |
| Activity feed (deferred to Dex HQ, not in calendar) | — |

Elapsed time display (fixes audit: data exists in `task_run_attempts.started_at`, just not shown):
- On running blocks: `15m 42s` ticking every second
- On completed blocks: `ran 14m 18s` as static label
- On detail overlay: large readout + actual-vs-estimate delta chip

## 9. v1 feature checklist (must-ships)

- [x] Neon-token visual system throughout
- [x] Dynamic viewport-fit for all views (kills audit bug #2)
- [x] Week view fit-to-desktop at 1080p
- [x] Month cells 140px with 5 pills + tooltip
- [x] Agenda tab, History tab
- [x] Running-now pinned band with elapsed-time tick
- [x] Job blocks: status-fill + agent icon + project pill + cost chip
- [x] Inline hover action row on blocks
- [x] Detail overlay (40% slide-in, grid full-width beneath)
- [x] Double-click create / long-press create
- [x] Drag reschedule + drag resize
- [x] Right-click context menu (desktop)
- [x] Three-way recurrence edit + cron round-trip fix (audit bug #1)
- [x] Failure heatmap dot on month cells
- [x] Cost intensity tint overlay on month
- [x] "Rerun all failed today" header action
- [x] Elapsed-time on running blocks
- [x] Pulse strip with 4 metrics + emergency stop
- [x] Left-rail filters (type · project · status · budget widget)
- [x] Colour legend default-visible (fixes audit issue)
- [x] Real-time via polling (no SSE for event/status streams)

## 10. Deferred (Phase 2+)

- Project swim lanes (Week view)
- 2-Week view
- Dependency arrows between jobs
- Success streak badges on recurring
- Multi-select + bulk reschedule
- Drag-to-create (drag range on empty grid)
- iCal export
- Keyboard-power-user palette (`⌘K`)

## 11. Audit bugs addressed by this spec

| # | Bug | Fix location |
|---|---|---|
| 1 | Cron round-trip broken on recurring edit | §7.3 + parser fix in `scheduleUtils.ts:440-487` |
| 2 | Hardcoded `maxHeight` doesn't fit viewport | §4.1 ResizeObserver-based |
| 3 | Detail panel steals grid space | §3.4 overlay, not side-rail |
| 4 | Agenda doesn't group by system jobs | §4.5 agent icon per item, type filter in rail |
| 5 | Month pills truncate without indicator | §4.4 tooltip + "+N more" popover |
| 6 | No history surface | §4.6 dedicated History tab |
| 7 | System jobs not filterable | §3.2 type chip in left rail |
| 8 | No elapsed-time visibility | §8 client-tick + detail overlay |

## 12. Non-goals (explicit cuts)

- Multi-timezone, calendar subscriptions, availability sharing, meeting/participant concepts, weekend toggle, `⌘K` palette, keyboard-first navigation, mini-month widget (deferred), account switching.

## 13. Implementation phases (aligned with index roadmap)

- **Phase A (v1 of this spec)** — everything in §9 Must-ships. Ships before Dex autonomy lands. Benefits from day one: visible elapsed time, legible grid, working recurrence edit, fit-to-viewport, Dex/agent attribution hooks ready.
- **Phase 2** — swim lanes, 2-week view, drag-to-create, bulk multi-select.
- **Phase 3** — dependency arrows, success streak badges, iCal.

## 14. Open items (not blocking lock-in)

- Actual icon designs for agents (spec names them; implementation/design chooses glyphs)
- Exact neon token values per status (wire up against `design-system.md` at build time)
- Cost tint intensity thresholds (tune during implementation)
- Keyboard shortcut full audit — `T` and `Esc` confirmed; others TBD or explicit-no

_Locked 2026-04-14. Changes require a new version of this doc._
