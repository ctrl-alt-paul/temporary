# 10m — Mobile Layout

Single-column tabbed layout for small viewports. Follows the IdeasLabPage mobile pattern.

---

## 1. Component

**File:** `src/features/dex/DexHqMobile.tsx`

Rendered when `useIsDesktop()` returns false (breakpoint: `lg` / 1024px).

---

## 2. Layout

```
┌─ Collapsed pulse strip (two badges) ────────────────┐
│ ● 3 running  · 2 approvals          [⋮ Projects]    │
├─ Tab bar ────────────────────────────────────────────┤
│ [ Chat | Canvas ]                                    │
├─ Active view (full height) ──────────────────────────┤
│                                                      │
│  (chat messages or canvas tabs)                      │
│                                                      │
├─ Input bar (chat tab only) ──────────────────────────┤
│ [message input] [send]                               │
└──────────────────────────────────────────────────────┘
```

---

## 3. Collapsed pulse strip

Shows only two badges: running count + approvals count. Tap to expand full strip (slides down as overlay). Sleep and STOP available in expanded view.

---

## 4. Projects drawer

Top-left `[⋮ Projects]` button opens a slide-down drawer:
- Project list (same as left rail, compact)
- Mode dropdown per project
- Session list below projects
- [+ Ad-hoc] button
- Tap outside to close

Long-press project → mode dropdown (spec §8).

---

## 5. Tab bar

Two tabs: Chat | Canvas

- **Chat tab** → full-screen chat with input bar at bottom
- **Canvas tab** → full-screen canvas with internal sub-tabs (Activity · Approvals · Plan · History) as chip filters at top

Same pattern as IdeasLabPage and ProjectChatPage mobile layouts.

---

## 6. Session selector

In the top bar between pulse badges and projects button. Shows current session name. Tap to open a session picker (bottom sheet with session list).

---

## 7. Chat input

Uses `ChatInputBar` component. Toolbar chips scroll horizontally. @mention and /command autocomplete work as overlays.

Voice input supported (same as ChatPage mobile — mic button always visible when supported).

---

## 8. Canvas sub-tabs

When Canvas tab is active, the four sub-tabs render as horizontally scrollable chips:

```
[Activity] [Approvals (2)] [Plan] [History]
```

Active chip highlighted. Badge count on Approvals chip.

_Last updated: 2026-04-16_
