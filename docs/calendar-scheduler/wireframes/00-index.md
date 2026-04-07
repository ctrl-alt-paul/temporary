# Calendar Page — Responsive Redesign Wireframes

## Problem

The current calendar page renders a full 7-day week view at all screen sizes. On mobile, job names are truncated to unreadable fragments and the grid becomes a dense blur. This redesign introduces breakpoint-aware default views so each screen size gets a layout that actually works.

## Breakpoint Strategy

| Breakpoint | Default View | Rationale |
|---|---|---|
| **< 500px** (small mobile) | Single-day agenda | Full-width cards, no truncation, scannable timeline |
| **500–768px** (large mobile / fold) | 4-day columns | Enough width per column to read job titles; covers a useful window |
| **> 768px** (desktop) | 7-day week grid | Room for all 7 columns with readable cards + side detail panel |
| **Any** | Month (optional) | Available everywhere as an alternate view for planning/overview |

Users can always switch views manually via the Day / 4-Day / Week / Month tabs. The breakpoints control the **default** on first load.

## Wireframes

### [Small Mobile — Day View](calendar-small-mobile-day-wireframe.html)
Single-day agenda with horizontal day picker and full-width stacked job cards. Shows how the density/blur problem disappears when you give each job a full-width card instead of cramming 7 columns onto 375px.

### [Large Mobile — 4-Day View](calendar-large-mobile-4day-wireframe.html)
Four-column time grid (Tue–Fri) sized so job titles remain readable. Includes a bottom detail tray/sheet concept for viewing full job info without leaving the calendar. Targets the Galaxy Fold 7 unfolded width.

### [Desktop — Week View](calendar-desktop-week-wireframe.html)
Polished 7-day week grid with left time rail, improved card density, hover glow effects, and a slide-in side detail panel. Shows stats row and full PS navigation sidebar.

### [Month View](calendar-month-wireframe.html)
Clean month grid with colored job pills, elegant "+N more" overflow, and a selected-day detail preview below the grid. Responsive across all breakpoints.

## Design System

All wireframes follow the [Project Studio Design System](../../project-studio/design-system.md): dark theme (`#0a0a0f`), neon accent palette, Inter/system font, glow effects on active/attention items, 3px left-border status accents on cards.

## Status Colours Used

- **Green** — running / completed
- **Cyan** — scheduled / upcoming
- **Amber** — warning / needs attention (pulsing glow)
- **Purple** — paused
- **Red** — blocked / error

_Created: 2026-04-07_
