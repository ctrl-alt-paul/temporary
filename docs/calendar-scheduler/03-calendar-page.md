# Phase 2: Calendar Page

## Route: `/calendar`

Add to `App.tsx` routes and `Sidebar.tsx` navItems (icon: `Calendar` from lucide-react).

## Default View: 7-Day

Three view tabs. All times rendered in `Australia/Brisbane` regardless of job timezone.

| View | Default? | Description |
|---|---|---|
| **Week** | ✅ Yes | 7-day strip with time slots |
| **Month** | No | Traditional calendar grid |
| **Agenda** | No | Chronological list grouped by date |

## Page Structure

```
CalendarPage.tsx
├── CalendarHeader        — title, view tabs, navigation, "+ Schedule" button
├── CalendarStats         — today's spend, queued count, running count, next up
├── NowLine               — real-time current time indicator
├── WeekView              — default 7-day view
│   └── DayColumn         — single day with time-slotted job blocks
├── MonthView             — traditional grid (lazy loaded)
│   └── MonthDayCell      — single day cell with job pills
├── AgendaView            — grouped list (inline expand for detail)
│   └── AgendaGroup       — date group with job rows
├── JobBlock.tsx           — single job display (used by all views)
├── JobDetailPanel.tsx     — slide-out side panel (week/month), inline (agenda)
├── ColourLegend.tsx       — toggleable colour/status legend
└── ScheduleDialog        — reusable modal (separate doc: 04-schedule-dialog.md)
```

### File Split (700-line cap)
- `CalendarPage.tsx` — page shell, tab state, data fetching (~150 lines)
- `CalendarHeader.tsx` — title, tabs, nav arrows, today button, legend toggle (~100 lines)
- `CalendarStats.tsx` — stats bar (~100 lines)
- `WeekView.tsx` — 7-day column layout + now line (~200 lines)
- `DayColumn.tsx` — single day's time slots + job blocks + drag handlers (~180 lines)
- `MonthView.tsx` — month grid (~200 lines)
- `MonthDayCell.tsx` — day cell with pills (~100 lines)
- `AgendaView.tsx` — grouped list with inline expand (~150 lines)
- `JobBlock.tsx` — single job display with progress fill + quick actions (~150 lines)
- `JobDetailPanel.tsx` — slide-out panel with run log history (~150 lines)
- `ColourLegend.tsx` — status colour reference (~60 lines)

All files in `src/features/calendar/`.

## Stats Bar (above calendar)

Horizontal bar with key metrics. Same card style as Discover page status row.

| Stat | Source | Display |
|---|---|---|
| Running now | `GET /api/work-queue/running` | Count + pulse dot, first job title |
| Queued | `GET /api/work-queue?status=queued` | Count |
| Next up | `GET /api/work-queue/upcoming` | Time + title of next scheduled job |
| Today's spend | `GET /api/work-queue/cost-summary?start=today&end=today` | Sum from job_run_log |

## "Now" Line

A horizontal line across today's column at the current time position.
- **Colour:** Cyan (`accent-cyan`) with subtle glow
- **Updates:** Every 60 seconds via `setInterval`
- **Small dot** on the left edge marks the exact position
- **Only visible** on today's column in week view and in single-day view on mobile
- Scrolls into view on initial load so "now" is visible without manual scrolling

## Week View (Default)

7 columns, one per day. Each column:
- **Header**: Day name + date (e.g. "Sun 5"), today highlighted with cyan
- **Time slots**: 6am–midnight in 1-hour increments (subtle grid lines)
- **Now line**: Cyan horizontal line at current time on today's column
- **Job blocks**: Positioned at scheduled time, height proportional to `estimated_duration_min`
  - Colour by type/status (see table below)
  - Recurring jobs show ↻ icon in top-right corner
  - Running jobs: amber border + pulse glow + progress fill
  - Click job → slide-out `JobDetailPanel` from right
  - Hover job → quick action icons appear (see Quick Actions below)
- **Drag to reschedule**: Drag a job block to a new time slot or different day column
  - Ghost preview shows where the block will land
  - Drop triggers `PATCH /api/work-queue/:id` with new `scheduled_at`
  - Only works for `queued` and `scheduled` jobs (not running/completed/failed)
  - Snaps to 15-minute increments
  - Shows conflict warning if dropping onto an occupied slot
- **Click empty slot** → open ScheduleDialog pre-filled with that date+time

### Navigation
- `< This Week >` arrows shift 7 days
- "Today" button jumps to current week

## Job Block Design

Each block contains:
- **Left colour bar**: 3px vertical bar in type colour
- **Title**: Truncated with ellipsis if too long
- **Time**: e.g. "10:00 PM" in subtle text
- **Model badge**: Small pill (e.g. "S4" for Sonnet 4) — only if model override set
- **Recurring icon**: ↻ in top-right for recurring jobs
- **Progress fill** (running only): Background fills left-to-right proportional to elapsed/estimated
  - e.g. 15 min into 30 min job = 50% of block filled with amber/10
  - Updates every 30 seconds
  - If elapsed > estimated: fill goes full + border turns red-ish amber as warning

### Quick Actions (hover/long-press)

On desktop hover (or mobile long-press), 2-3 icon buttons appear overlaid on the block:

| Status | Actions shown |
|---|---|
| Scheduled/Queued | ▶ Run Now, ⏸ Pause, ✕ Cancel |
| Running | ⏹ Stop |
| Paused | ▶ Resume, ✕ Cancel |
| Failed | ↻ Retry, ✕ Cancel |
| Completed | (no actions) |

Icons are small (20px), appear in a row at top-right of the block on hover. Fade in with short transition.

On mobile: long-press shows a context menu (bottom sheet on Fold front) with the same actions as text labels.

## Job Block Colours (CSS classes)

| Status/Type | Border | Background | Text |
|---|---|---|---|
| Scheduled task | `border-accent-cyan` | `bg-accent-cyan/10` | `text-accent-cyan` |
| Scheduled scan | `border-accent-purple` | `bg-accent-purple/10` | `text-accent-purple` |
| General | `border-accent-blue` | `bg-accent-blue/10` | `text-accent-blue` |
| Running | `border-accent-amber` | `bg-accent-amber/10` | `text-accent-amber` + pulse |
| Completed | `border-accent-green/50` | `bg-accent-green/5` | `text-accent-green` dimmed |
| Failed | `border-accent-red` | `bg-accent-red/10` | `text-accent-red` |
| Paused | `border-zinc-500` | `bg-zinc-500/10` | `text-zinc-400` |

## Colour Legend

Toggleable panel (button in CalendarHeader, icon: palette or info-circle).

- Shows all 7 status colours with labels
- Also shows type indicators: cyan dot = task, purple dot = scan, blue dot = general
- Collapsed by default — first-time users see a subtle "?" hint that fades after first toggle
- On mobile: renders as bottom sheet

## Job Detail Panel

**Week/Month views:** Slide-out side panel from the right (overlay, doesn't shift calendar layout).
- Width: 360px desktop, full-width on mobile
- Backdrop: subtle dark overlay on the calendar behind it
- Close: ✕ button, click backdrop, or Escape key

**Agenda view:** Inline expand below the clicked row (pushes content down).

**Panel contents:**
- Title, type badge, status badge, model badge
- Scheduled time + estimated duration
- For recurring: cron description in human-readable form + next 3 upcoming runs
- Budget cap vs actual cost (with progress bar if cap set)
- Notification setting indicator
- **Run log** — scrollable table of past executions from `job_run_log`:
  - Date, duration, cost, status, error (if any)
  - Most recent first
- Actions bar at bottom: Run Now, Pause/Resume, Cancel, Stop (if running), Edit Schedule, Delete

## Month View

Standard calendar grid.
- Day cells show: count + colour-coded mini pills (max 3 visible, "+N more" overflow)
- Today: cyan border + subtle glow
- Click day → navigate to Week view focused on that day
- Click a pill → slide-out JobDetailPanel
- Daily spend mini-bar at bottom of each cell

### Navigation
- `< April 2026 >` arrows
- "Today" button

## Agenda View

Chronological list grouped by date sections:
- **Today**, **Tomorrow**, **This Week**, **Next Week**, **Later**
- Each row: time, type icon (with ↻ for recurring), title (with project name if applicable), status badge, model badge, estimated duration
- Click row → inline expand with full details (description, cost, retry count, error, run log)
- Completed jobs in a collapsed "Completed" section at bottom

**Date grouping:** "This Week" = remaining days of current Mon–Sun week. "Next Week" = following Mon–Sun.

## Data Fetching

```typescript
const upcomingQ = useQuery({
  queryKey: ['work-queue', 'upcoming', dateRange],
  queryFn: () => getUpcoming(dateRange.start, dateRange.end),
  refetchInterval: 10_000,
})

const runningQ = useQuery({
  queryKey: ['work-queue', 'running'],
  queryFn: getRunningJobs,
  refetchInterval: 5_000,
})
```

## Mobile Behaviour

### Small screen (Galaxy Fold front, <500px)
- **Single-day view** with horizontal day selector strip at top (pill per day, today highlighted, swipe to scroll)
- Tap a day pill to switch
- Now line visible on today
- Time slots stacked vertically, job blocks full-width
- Long-press job → bottom sheet context menu (actions)
- Touch targets: 44px minimum everywhere
- Drag-to-reschedule: disabled (use edit instead)
- Legend + detail panel: full-screen bottom sheets

### Large screen (Galaxy Fold inner, 500px–768px)
- Full **week view** — 7 columns fit on the wider display
- Slightly compressed time labels
- Drag-to-reschedule enabled
- Detail panel: slide-out overlay (full width)

### Desktop (>768px)
- Full week view with comfortable spacing
- Drag-to-reschedule enabled
- Detail panel: 360px slide-out from right
- Hover quick actions on job blocks

### Month/Agenda views
- Month: smaller cells on mobile, pills → dot indicators on <500px
- Agenda: works naturally (list layout), full-width on all sizes

## Empty State

```
📅 Nothing scheduled
Use "+ Schedule" to queue work, or tell Dex in chat.
[+ Schedule]
```

_Last updated: 2026-04-05_
