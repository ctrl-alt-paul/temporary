# Hooks

Custom hooks in `src/hooks/`.

| Hook | File | Purpose |
|------|------|---------|
| **useGatewayStatus** | `useGatewayStatus.ts` | Returns `{ isConnected, status }` from gateway; subscribes to status changes |
| **useMediaQuery** | `useMediaQuery.ts` | `useMediaQuery(query)` — returns boolean for a media query; updates on change |
| **useIsDesktop** | `useMediaQuery.ts` | Returns true when viewport ≥768px (Tailwind `md`). Used for desktop vs mobile layout and Chat layout |
