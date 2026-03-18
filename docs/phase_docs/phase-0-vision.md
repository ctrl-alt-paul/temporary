# Phase 0: Vision & Design

App vision, purpose, and visual design direction.

## Overview

**Mission Control** is a lightweight, premium dashboard for managing OpenClaw locally. It replaces the heavy Control UI with a focused, fast command centre.

## Purpose

- Monitor agents, sessions, cron jobs, logs in one place
- Quick access to chat with any agent
- View and manage memory/journals
- Track token usage and system health
- **Fast, lightweight, local-first**

## Why This App

The current OpenClaw Control UI is:
- Too heavy (resource intensive)
- Slow to load
- Overkill for daily monitoring

Mission Control is:
- Built specifically for your use case
- Fast and responsive
- Premium feel without bloat

## Visual Style

### Reference: Linear (https://linear.app/)

Linear's design system key characteristics:

1. **Deep dark backgrounds** — `#08090a` (not pure black)
2. **Text hierarchy** — 4 levels: primary, secondary, tertiary, quaternary
3. **Inter font** — Clean, variable weight sans-serif
4. **Subtle borders** — Very thin, often transparent/subtle
5. **Tight spacing** — Dense but breathable
6. **Smooth micro-interactions** — Button presses, hovers, transitions
7. **No gradients** — Flat, solid colors
8. **Minimal shadows** — When used, very soft

### Our Interpretation

| Element | Linear | Mission Control |
|---------|--------|-----------------|
| Background | `#08090a` | `#0D0D0F` |
| Card BG | `#0F0F12` | `#121214` |
| Border | `#1F1F23` | `#27272A` |
| Accent | `#5E6AD2` (indigo) | `#00D9FF` (cyan) |

### Color Palette

```
Backgrounds:
- bg-primary:    #0D0D0F  (page)
- bg-secondary:  #121214  (cards)
- bg-tertiary:   #1A1A1D  (elevated)
- bg-glass:      rgba(18, 18, 20, 0.8)

Text:
- text-primary:    #FAFAFA  (headings, main)
- text-secondary:  #A1A1AA  (labels)
- text-tertiary:   #71717A  (hints, disabled)

Accents:
- accent-cyan:    #00D9FF  (primary actions, links)
- accent-purple:  #A855F7  (secondary accent)
- accent-green:   #10B981  (success, online)
- accent-red:     #EF4444  (error, offline)
- accent-yellow:  #F59E0B  (warning)
```

### Typography

- **Font:** Inter (variable weight)
- **Headings:** Medium weight, tight letter spacing
- **Body:** Regular weight, good line height
- **Mono:** For logs, code

### Glassmorphism

Cards use subtle backdrop blur:
```css
background: rgba(18, 18, 20, 0.8);
backdrop-filter: blur(12px);
border: 1px solid rgba(255, 255, 255, 0.05);
```

### Animations (Framer Motion)

- **Page transitions:** Fade + slide (150ms)
- **Card hover:** Scale 1.02, shadow lift
- **Loading:** Skeleton shimmer
- **Buttons:** Press scale (0.98)
- **Toggles:** Smooth slide

## Layout

### Structure

```
┌──────────────────────────────────────────┐
│  Sidebar (collapsible)  │  Main Content  │
│  ─────────────────────  │  ─────────────  │
│  • Dashboard            │  [Page Title]  │
│  • Activity             │                │
│  • Chat                 │  [Content]      │
│  • Sessions             │                │
│  • Memory               │                │
│  • Projects             │                │
└──────────────────────────────────────────┘
```

### Sidebar

- Collapsed: Icons only (48px wide)
- Expanded: Icons + labels (200px wide)
- Top: Logo/brand
- Bottom: Settings, collapse toggle

### Pages

1. **Dashboard** — Overview widgets
2. **Activity** — Event feed
3. **Chat** — Agent conversation
4. **Sessions** — Live session management
5. **Memory** — Journals, context
6. **Projects** — (Placeholder)

## Components

### Cards

- Rounded corners (8-12px)
- Glassmorphism effect
- Subtle border
- Hover lift effect

### Buttons

- Primary: Cyan accent
- Secondary: Ghost/tertiary
- Destructive: Red accent

### Badges

- Status indicators
- Small, pill-shaped
- Color-coded

### Tables

- Minimal borders
- Alternating subtle backgrounds
- Sticky headers

### Inputs

- Dark background
- Subtle border
- Focus ring in accent color

## Design Principles

1. **Premium, not chaotic** — Clean command centre
2. **Fast** — Instant interactions
3. **Dark-first** — Deep backgrounds, bright accents
4. **Glassmorphism** — Subtle depth
5. **Linear-inspired** — Tight spacing, smooth animations
6. **Functional** — Every pixel serves a purpose

## Deliverables for Phase 0

- [x] Vision document (this file)
- [x] Visual style guide
- [x] Color palette defined
- [x] Typography defined
- [x] Layout structure defined

## Next

[Phase 1: Foundation](./phase-1-foundation.md) — Build the app shell
