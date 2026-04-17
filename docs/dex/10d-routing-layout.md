# 10d — Routing & Layout

Wire the `/dex` route and build the three-column page shell.

---

## 1. Routing

**App.tsx** — add two routes:

```tsx
import DexHqPage from '@/features/dex/DexHqPage'
import DexSettingsPage from '@/features/dex/DexSettingsPage'

<Route path="/dex" element={<DexHqPage />} />
<Route path="/dex/settings" element={<DexSettingsPage />} />
```

---

## 2. Sidebar nav item

**Sidebar.tsx** — insert between Projects and Calendar:

```ts
{ path: '/dex', icon: BrainCircuit, label: 'Dex HQ' },
```

Uses `BrainCircuit` from lucide-react (already imported in Sidebar.tsx). Add approvals badge (same pattern as `ProposalsBadge`):

**File:** `src/components/layout/DexApprovalsBadge.tsx`

Polls `GET /api/dex/approvals?status=pending&limit=1` (or uses the heartbeat's `pending_approvals` count). Renders a small count dot on the nav icon when > 0.

---

## 3. Desktop layout

**File:** `src/features/dex/DexHqPage.tsx`

```
┌─ PulseStrip (56px, full width) ──────────────────────────────────┐
├─ LeftRail (240px) ─┬─ ChatPanel (flex-1) ─┬─ CanvasPanel (380px)─┤
│                    │                       │                      │
│                    │                       │                      │
│                    │                       │                      │
└────────────────────┴───────────────────────┴──────────────────────┘
```

The page takes full height (`h-full`), no `PageContainer`/`PageHeader` wrapper — Dex HQ has its own layout like ProjectChatPage.

```tsx
export default function DexHqPage() {
  const isDesktop = useIsDesktop()
  if (!isDesktop) return <DexHqMobile />

  return (
    <div className="flex flex-col h-full">
      <PulseStrip />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <LeftRail />
        <ChatPanel />
        <CanvasPanel />
      </div>
    </div>
  )
}
```

---

## 4. Canvas collapse

Canvas is collapsible to an icon rail (spec §2.4). A close/tab button hides the canvas, chat expands to fill. A small icon rail (40px) shows tab icons; clicking one re-opens the canvas to that tab.

State: `canvasVisible` boolean + `activeCanvasTab` string.

---

## 5. Feature directory structure

```
src/features/dex/
  index.ts                    ← barrel
  DexHqPage.tsx               ← desktop layout + mobile switch
  DexHqMobile.tsx             ← mobile tabbed layout (10m)
  DexSettingsPage.tsx          ← settings route (10c)
  components/
    PulseStrip.tsx            ← (10e)
    LeftRail.tsx              ← (10f)
    ProjectCard.tsx           ← (10f)
    SessionSidebar.tsx        ← (10f)
    ChatPanel.tsx             ← (10g)
    ChatInput.tsx             ← (10g)
    DexMessage.tsx            ← (10g)
    CanvasPanel.tsx           ← (10i-10k)
    ActivityTab.tsx           ← (10i)
    ApprovalsTab.tsx          ← (10j)
    PlanTab.tsx               ← (10k)
    HistoryTab.tsx            ← (10k)
  hooks/
    useDexHeartbeat.ts        ← polls /api/dex/heartbeat
    useDexSessions.ts         ← session CRUD + selection
    useDexChat.ts             ← dual-transport send/receive
    useDexActivity.ts         ← activity feed polling
    useDexApprovals.ts        ← approvals polling + actions
  services/
    DexHqService.ts           ← API wrappers for Dex HQ specific endpoints
    DexSettingsService.ts     ← settings CRUD (from 10b)
  settings/
    GeneralTab.tsx            ← (10c)
    AgentsTab.tsx
    ... (10 tab components)
  types.ts                    ← shared types
```

---

## 6. Design tokens

No new tokens needed — reuse existing. Key mappings:

| Element | Token |
|---|---|
| Pulse strip background | `bg-bg-secondary` |
| Left rail background | `bg-bg-secondary` |
| Canvas background | `bg-bg-primary` |
| Active session highlight | `bg-bg-tertiary text-accent-cyan` |
| Mode dropdown accent | per mode: manual=text-tertiary, supervised=accent-amber, autonomous=accent-cyan, continuous=accent-green |
| STOP button | `bg-accent-red` |
| Sleep button | `bg-accent-purple` |

_Last updated: 2026-04-16_
