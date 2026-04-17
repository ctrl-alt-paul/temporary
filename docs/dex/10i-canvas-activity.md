# 10i — Canvas: Activity Tab

Default canvas tab. Chronological feed of Dex tool calls, sub-agent runs, and system events.

---

## 1. Component

**File:** `src/features/dex/components/ActivityTab.tsx`

---

## 2. Data source

**Hook:** `src/features/dex/hooks/useDexActivity.ts`

Calls `GET /api/dex/read/activity` with query params:
- `project_id` — filter to selected project (from left rail)
- `agent` — filter by agent name
- `status` — filter by ok/failed/pending
- `since` — ISO timestamp for time range
- `limit` + `offset` — pagination

Returns `{ activity: ActivityItem[] }`. Polls every 10 seconds (configurable). Stale-while-revalidate via React Query.

---

## 3. Activity item shape

From the existing `readActivity()` in `readTools.js`:

```ts
interface ActivityItem {
  id: string
  timestamp: string
  actor: string            // 'ceo' | 'dex' | 'sub-agent:knox' | etc.
  tool_name: string        // 'create_task' | 'advance_gate' | 'spawn_sub_agent' | etc.
  entity_type: string
  entity_id: string | null
  project_id: string | null
  severity: string         // 'info' | 'warn' | 'error'
  input_json: string | null
  output_json: string | null
  ok: boolean
  error: string | null
}
```

---

## 4. Rendering

Each activity item renders as a compact row:

```
[icon] {actor} {action description}          {time ago}
       {project name} · {entity}             {status badge}
```

- Icon: colour-coded by actor (`AgentIcon` component for sub-agents, user icon for CEO, bot icon for Dex)
- Action description: human-readable from `tool_name` (e.g. `create_task` → "created task", `advance_gate` → "advanced gate to {stage}")
- Status badge: green checkmark for ok, red X for failed, amber clock for pending
- Clicking a row → expands to show input/output JSON (collapsible detail)
- Failed items highlighted with `border-l-2 border-accent-red`

---

## 5. View modes

Toggle at top of tab:

- **Flat chrono** (default) — all items in time order
- **Group by project** — collapsible sections per project, items within each sorted by time

---

## 6. Filters

Filter bar at top:

```
[Project ▾] [Agent ▾] [Status ▾] [Time ▾]  [Group by project toggle]
```

- Project: dropdown from project list (or "All")
- Agent: dropdown from agent roster
- Status: all / succeeded / failed
- Time: last hour / today / last 24h / last 7d / custom range

Filters persist in URL search params so they survive page refresh.

---

## 7. Infinite scroll

Load 50 items initially. On scroll to bottom, load next 50. Standard intersection observer pattern.

_Last updated: 2026-04-16_
