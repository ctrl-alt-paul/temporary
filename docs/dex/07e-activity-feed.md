# Task 07e — Cross-Project Activity Feed

**Status:** not started
**Effort:** ~1 day
**Depends on:** nothing (parallel-safe with 07a/b/c/d)
**Unblocks:** Phase B Dex HQ (reuses this as the Activity tab backbone)

---

## Read first

- `docs/dex/07-phase-a-index.md`
- `docs/dex/02-dex-hq-ui-spec.md` §2.4 (Canvas Activity tab) — **this task builds the reusable component that the Dex HQ Activity tab will embed in Phase B**
- `docs/dex/06-notifications-rebuild.md` §5 — event taxonomy (for future notification↔activity alignment)
- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md` — `audit_log` current columns

---

## Context

Phase A delivers a cross-project activity feed as a standalone page (`/activity`) and as a reusable component. In Phase B, Dex HQ embeds the same component in its Canvas Activity tab. Build once, use twice.

**What it shows:** a unified chronological stream of activity derived from existing `audit_log` entries + `job_run_log` + `task_run_attempts`. No Dex-specific data yet — that arrives when spec 04's audit_log extension (new columns `actor`, `tool_name`, etc.) ships in Phase B.

Key principle: **build against today's audit_log schema**, then in Phase B we add richer filtering (by actor, by tool, by severity) when those columns exist. The component shape doesn't need to change — only filter options expand.

---

## Scope

### Backend

**New endpoint:** `GET /api/activity/feed`

Query params:
- `project_id` (single or array; optional — omit for cross-project)
- `entity_type` (task | job | deliverable | gate | proposal | scan; optional; multi)
- `event_type` (exact audit `event_type` values; optional; multi)
- `since` (ISO; pagination cursor)
- `limit` (default 50, max 200)

Response shape:
```jsonc
{
  "items": [
    {
      "id": 12345,
      "timestamp": "2026-04-15T09:32:11+10:00",
      "event_type": "TASK_STATUS_CHANGED",
      "entity_type": "task",
      "entity_id": 487,
      "project_id": 12,
      "project_name": "Apollo",
      "message": "task 'Build auth' → in_progress",
      "metadata": { ... },
      "duration_sec": null,
      "cost_usd": null,
      "actor": null,
      "tool_name": null
    }
  ],
  "next_cursor": "2026-04-15T09:12:00+10:00"
}
```

**Service:** `server/services/activityFeedService.js`
- `getActivityFeed(filters)` — joins audit_log + work_queue/tasks for entity context + project_name
- Enriches event rows:
  - On `task.*` events → attaches `duration_sec` + `cost_usd` from latest `task_run_attempts` row
  - On `job.*` events (if audit emits them) → attaches from `job_run_log`
- Fields like `actor`, `tool_name` return `null` in Phase A (Phase B populates after spec 04 migration)

**Routes:** `server/routes/activity.js` — new file, mount in server `index.js` with other routes.

---

### Frontend — reusable component

**New component:** `src/components/activity/ActivityFeed.tsx` (generic, reusable)

Props:
```ts
type ActivityFeedProps = {
  filters?: ActivityFilters;             // initial filters
  showFilters?: boolean;                 // if false, consumer controls filter UI
  onFiltersChange?: (f: ActivityFilters) => void;
  pollInterval?: number;                 // default 10_000
  emptyState?: ReactNode;                // customisable
  onItemClick?: (item: ActivityItem) => void;
};
```

Structure:
- Filter bar (project chips, type chips, date presets) — hidden when `showFilters=false`
- Virtualised list (react-window or similar — don't render 1000 rows at once)
- Each row: timestamp, entity type icon (generic in Phase A, agent icon in Phase B), project chip, message, duration/cost when present
- Infinite scroll — load older pages via cursor
- Polls every `pollInterval` for new items at head; merge without scroll jump

**Types:** `src/types/activity.ts` — `ActivityItem`, `ActivityFilters`, `EventType` enum.

**Service:** `src/services/ActivityService.ts` — typed wrapper around `/api/activity/feed`.

**Hook:** `src/hooks/useActivityFeed.ts` — wraps the service + React Query infinite query pattern.

---

### Frontend — standalone page

**New file:** `src/features/activity/ActivityPage.tsx` (route: `/activity`)

Wraps `ActivityFeed` at full-page size with:
- Page heading
- Filter bar visible
- Cross-project by default

**Nav:** add "Activity" to the main sidebar (`src/components/layout/Sidebar.tsx`) between Calendar and Proposals. Icon suggestion: lucide `Activity`.

Phase B's Dex HQ will embed `<ActivityFeed showFilters={false} filters={...} />` in its right-panel Activity tab — no second page needed.

---

## Acceptance criteria

- [ ] Endpoint returns paginated activity with correct filters and enrichment
- [ ] Component renders 1000+ items smoothly (virtualised)
- [ ] Filters work: project, entity_type, event_type, date range
- [ ] Poll every 10s merges new items at head without scroll jump
- [ ] Click row navigates to relevant entity detail (task → project detail; job → calendar)
- [ ] Standalone `/activity` page renders; nav link works
- [ ] Reusable component accepts filters via props; reusable without modification
- [ ] No hardcoded colours/sizes; tokens only
- [ ] No `any`; full types from backend through hook through component
- [ ] JSDoc on exported component, hook, service
- [ ] Module header on every new file

---

## Files to touch

**New:**
- `server/routes/activity.js`
- `server/services/activityFeedService.js`
- `src/services/ActivityService.ts`
- `src/hooks/useActivityFeed.ts`
- `src/types/activity.ts`
- `src/components/activity/ActivityFeed.tsx`
- `src/components/activity/ActivityRow.tsx` (extracted from feed if it grows)
- `src/features/activity/ActivityPage.tsx`

**Modified:**
- `server/index.js` — mount activity routes
- `src/components/layout/Sidebar.tsx` — add nav link
- Router config (wherever route tables live) — register `/activity`

---

## Out of scope

- Dex-specific filtering (actor, tool_name, severity) — Phase B after spec 04 migration
- EventEmitter runtime events (e.g. heartbeat ticks) — Phase B via notification dispatcher per spec 06
- Grouping/bundling similar consecutive events — Phase B (notifications spec handles bundling)
- Inline action buttons on activity rows (approve / view / snooze) — Phase B; Phase A uses navigation click only
- SSE upgrade — polling is correct choice for Phase A per spec 00

---

## Implementation notes

- **Virtualization:** use `react-window` (lightweight) or existing pattern in repo if any. Row heights should be fixed or estimated — measure before rendering large lists.
- **Polling strategy:** React Query with `refetchInterval: 10_000` + `refetchIntervalInBackground: false`. Polling must return only items with `id > lastSeenId` OR `timestamp > lastSeenTimestamp` to keep responses small.
- **Cursor pagination:** server returns `next_cursor` = oldest timestamp in current page. Client passes as `since` on next fetch (reversed — we use `since` for pagination because it's an older-bound). Naming: consider renaming query params for clarity — `before` for pagination cursor, `since` for polling new-items cursor.
- **Brisbane TZ:** `timestamp` field returned as ISO with offset (e.g. `2026-04-15T09:32:11+10:00`) — UI renders as-is, no client-side conversion.
- **Entity-type icon map:** small helper in `ActivityRow.tsx` — `task` → `ListTodo`, `job` → `Calendar`, `deliverable` → `FileCheck`, `gate` → `Flag`, `proposal` → `Lightbulb`, `scan` → `Search`.
- **Message formatting:** audit_log `message` field is already human-readable ("task 'Build auth' → in_progress"). No LLM or elaborate formatting needed.
- **No new PS definitions** — this task doesn't introduce prompts, validations, or parsers.

---

## Verification steps

1. Run a few tasks across projects; transition a gate; approve a deliverable; fail a task
2. Open `/activity` — rows appear chronologically, correct enrichment (duration/cost where applicable)
3. Filter by project → only that project's rows visible
4. Filter by entity_type = "task" → only task rows visible
5. Scroll down → older rows load via pagination
6. Wait 10s with new events — new rows appear at head without losing scroll position
7. Click a task row → navigates to project detail page, correct task highlighted
8. Verify virtualized rendering performance with 500+ rows (no jank)
9. Confirm component reusable: instantiate `<ActivityFeed filters={{project_id: 5}} showFilters={false} />` in a test page — works identically

---

_Task doc locked. Parallel-safe — can be picked up any time during Phase A. Update memory + index on completion._
