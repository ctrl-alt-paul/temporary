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

- **Agent** and **Session** are dropdowns (no left column). Session options show DD/MM/YYYY, HH:MM:SS am/pm via `formatDateTime(session.updatedAt)`.
- **Header:** Agent name + context window stats (tokens). Buttons: New chat, Save to Memory (short label).
- **Default when no session:** Main agent (id `main` or first) and that agent’s latest session.
- **Messages + send row** same behaviour as desktop; touch targets ≥44px where relevant.

## Layout components

- **MobileAppBar** (`src/components/layout/MobileAppBar.tsx`): Logo, title, nav dropdown. Rendered only on mobile in `App.tsx`.
