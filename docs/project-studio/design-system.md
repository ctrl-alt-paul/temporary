# Design System

## Identity
Project Studio is a dark-themed, neon-accented command centre. It should feel like a high-end dev tool — sophisticated, information-dense but not cluttered, with strategic colour to draw the eye.

## Theme: Dark + Neon

### Background Palette
| Token | Hex | Usage |
|---|---|---|
| `bg-primary` | `#0a0a0f` | Main background |
| `bg-secondary` | `#12121a` | Cards, panels |
| `bg-tertiary` | `#1a1a28` | Elevated surfaces, modals |
| `bg-hover` | `#222235` | Hover states |
| `bg-active` | `#2a2a40` | Active/selected states |

### Neon Accent Palette
| Token | Hex | Usage |
|---|---|---|
| `neon-cyan` | `#00f0ff` | Primary accent — active states, key actions, links |
| `neon-magenta` | `#ff00e5` | Secondary accent — alerts, creative elements |
| `neon-green` | `#00ff88` | Success, on-track, approved |
| `neon-amber` | `#ffaa00` | Warning, in-progress, needs attention |
| `neon-red` | `#ff3355` | Error, blocked, rejected, overdue |
| `neon-purple` | `#aa55ff` | Info, neutral highlights |
| `neon-blue` | `#4488ff` | Links, informational badges |

### Text
| Token | Hex | Usage |
|---|---|---|
| `text-primary` | `#e8e8f0` | Main text |
| `text-secondary` | `#8888aa` | Muted text, labels |
| `text-tertiary` | `#555570` | Disabled, placeholder |

### Borders
| Token | Hex | Usage |
|---|---|---|
| `border-default` | `#2a2a40` | Default borders |
| `border-subtle` | `#1a1a28` | Subtle dividers |
| `border-accent` | Inherits neon colour | Highlighted borders (status-dependent) |

## Neon Glow Effects

Strategic use of glow — not everywhere, only on:
- Active status indicators
- Approval-required items (pulsing glow)
- Active department nodes on org chart
- Currently-in-progress pipeline stages
- Primary action buttons on hover

```css
/* Example glow */
.glow-cyan {
  box-shadow: 0 0 8px rgba(0, 240, 255, 0.3), 0 0 20px rgba(0, 240, 255, 0.1);
}
.glow-pulse {
  animation: pulse-glow 2s ease-in-out infinite;
}
@keyframes pulse-glow {
  0%, 100% { box-shadow: 0 0 8px rgba(0, 240, 255, 0.3); }
  50% { box-shadow: 0 0 16px rgba(0, 240, 255, 0.5), 0 0 32px rgba(0, 240, 255, 0.2); }
}
```

## Coloured Border Accents

Cards and panels use left-border or top-border accent colours to indicate status:

```
┌─ 🟢 ─────────────────┐    ← Green left border = on track
│ Project Alpha          │
│ 🔨 Build — In Progress │
└────────────────────────┘

┌─ 🔴 ─────────────────┐    ← Red left border = needs attention
│ Approval Required      │
│ Brief: Project Beta    │
└────────────────────────┘
```

Border width: 3px for accent borders. Colour matches status.

## Status Colour Mapping

| Status | Colour | Token |
|---|---|---|
| Awaiting Approval | `neon-red` (pulsing) | Needs CEO action |
| In Progress | `neon-cyan` | Departments working |
| On Track | `neon-green` | Healthy |
| Warning | `neon-amber` | Budget/time concern |
| Blocked | `neon-red` (solid) | Cannot proceed |
| Completed | `neon-green` (dimmed) | Done |
| Paused | `neon-purple` | Deliberately paused |
| Info / Neutral | `neon-blue` | Informational |

## Typography

| Element | Size | Weight | Font |
|---|---|---|---|
| Page title | 24px | 600 | Inter / system |
| Section header | 18px | 600 | Inter / system |
| Card title | 16px | 500 | Inter / system |
| Body text | 14px | 400 | Inter / system |
| Small / label | 12px | 400 | Inter / system |
| Code / logs | 13px | 400 | JetBrains Mono / monospace |

## Component Patterns

### Cards
- Background: `bg-secondary`
- Border: `border-default` (or accent colour for status)
- Border radius: 8px
- Padding: 16px
- Hover: `bg-hover` + subtle shadow lift

### Badges / Pills
- Small rounded pills for status, department, priority
- Background: neon colour at 15% opacity
- Text: full neon colour
- Example: `<span class="badge-cyan">Engineering</span>`

### Buttons
- **Primary**: `neon-cyan` background, dark text
- **Secondary**: transparent, `neon-cyan` border + text
- **Danger**: `neon-red` background, white text
- **Ghost**: transparent, text-secondary, subtle hover
- All buttons: rounded-md, hover glow effect

### Charts / Graphs
- Use neon palette for data series
- Dark grid lines (`border-subtle`)
- Tooltip: `bg-tertiary` with neon border

### Pipeline Visualisation
```
  ● ──── ● ──── ◉ ──── ○ ──── ○ ──── ○
 Idea   Brief  Build   Test  Launch  Maint
  ✅     ✅    🔵      ⬜     ⬜      ⬜
```
- Completed stages: `neon-green` filled dot + line
- Active stage: `neon-cyan` pulsing dot
- Future stages: `border-default` hollow dot
- Lines between: gradient from last completed to next

### Org Chart Nodes
- Department cards with icon + name + model
- Active departments: neon border glow
- Inactive: dimmed, dashed border
- Connection lines: gradient neon-cyan

## Animation Guidelines
- Keep animations subtle and purposeful
- Entry: fade-in + slight slide (150ms)
- Hover: glow + lift (100ms)
- Pulse: reserved for items needing attention (2s cycle)
- Page transitions: crossfade (200ms)
- No excessive motion — respect `prefers-reduced-motion`

## Spacing System
- Base unit: 4px
- Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64
- Card gap: 16px
- Section gap: 32px
- Page padding: 24px (desktop), 16px (mobile)

_Created: 2026-03-22_
