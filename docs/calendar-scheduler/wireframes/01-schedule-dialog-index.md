# Schedule / Edit Job Dialog — Redesigned Wireframes

## Problem

The current Schedule/Edit Job dialog exposes raw cron settings and cluttered options. It is not intuitive for non-technical operators. This redesign rebuilds the scheduling section around **intent**, not cron syntax.

## Scheduling Model

Top-level "When" choice drives everything:

| Choice | Controls Shown | Example Summary |
|---|---|---|
| **Now** | None — runs immediately | "Will run immediately" |
| **Once** | Date + time picker | "Runs once on Apr 15 at 14:00" |
| **Repeats** | Pattern picker → contextual controls | "Runs every weekday at 09:00" |

When **Repeats** is chosen, a second-level pattern selector appears:

| Pattern | Controls | Example |
|---|---|---|
| **Daily** | Time only | "Runs daily at 06:00" |
| **Weekly** | Weekday chips + time | "Runs Mon, Wed, Fri at 06:00" |
| **Monthly** | Day-of-month or Nth weekday + time | "Runs on the 1st of every month at 08:30" |
| **Custom** | Quick interval selector + advanced cron editor (collapsed) | "Runs at 17:30 every weekday" |

Every configuration produces a **plain-English summary** and a **next runs preview** so the user always knows exactly what they are scheduling.

## Wireframes

### [Small Mobile](schedule-dialog-small-mobile-wireframe.html)
Full-screen bottom-sheet dialog for phones < 500px. Compact stacked layout with thumb-friendly card selectors, weekday chips, dynamic summary, and sticky action bar.

### [Large Mobile / Fold](schedule-dialog-large-mobile-wireframe.html)
Modal dialog for 500–768px screens. Wider card choices with descriptions, side-by-side summary and next runs, two-column settings row.

### [Desktop](schedule-dialog-desktop-wireframe.html)
Two-column modal (builder + preview panel) for screens > 768px. Full schedule builder on the left, live summary/next runs/history on the right. Flagship CEO-level layout.

### [Custom / Advanced](schedule-dialog-custom-advanced-wireframe.html)
Desktop layout showing the Custom pattern mode. Demonstrates the advanced cron editor (collapsed by default), visual cron breakdown grid, preset chips, and validation — without overwhelming normal users.

## Design System

All wireframes follow the [Project Studio Design System](../../project-studio/design-system.md): dark theme (`#0a0a0f`), neon accent palette, Inter/system font, glow effects on active elements, 3px left-border accents on summary cards.

_Created: 2026-04-07_
