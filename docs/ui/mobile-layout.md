# Mobile layout

Responsive behaviour for viewports below 768px (Tailwind `md`). Desktop layout is unchanged above that breakpoint.

## Breakpoint

- **Hook:** `useIsDesktop()` in `src/hooks/useMediaQuery.ts` — `true` when `(min-width: 768px)`.

## App shell

- **Desktop (≥768px):** Sidebar + main content. Unchanged.
- **Mobile (<768px):** No sidebar. Top bar only: logo + “Mission Control”; tap opens dropdown with full nav (Dashboard, Activity, Chat, Sessions, Memory, Projects, Settings). Main content is full width below.

## Default route

- **Mobile:** `/` redirects to `/chat` (Chat is the primary mobile screen).
- **Desktop:** `/` shows Dashboard.

## Chat page (mobile)

- **First row:** Agent dropdown, Session dropdown, ⋯ (more menu), P (prompts).
- **Second row:** Model dropdown (same as desktop; disabled when no session). Options from gateway `models.list`; change calls `sessions.patch`.
- **⋯ menu:** New, Memory, Memory + New. Tap outside or after action to close.
- **P button:** Opens a dialog with scrollable prompts list and "Send prompt" button. Sends selected prompt to current session and closes.
- **Messages + send row:** Same behaviour as desktop; tighter padding and 40px touch targets.
- **Default when no session:** Main agent (id `main` or first) and that agent’s latest session.
## Layout components

- **MobileAppBar** (`src/components/layout/MobileAppBar.tsx`): Logo, title, nav dropdown. Rendered only on mobile in `App.tsx`.
