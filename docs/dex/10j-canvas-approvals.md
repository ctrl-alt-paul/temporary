# 10j — Canvas: Approvals Tab

Actionable queue of items needing CEO decision.

---

## 1. Component

**File:** `src/features/dex/components/ApprovalsTab.tsx`

---

## 2. Data source

**Hook:** `src/features/dex/hooks/useDexApprovals.ts`

Calls `GET /api/dex/approvals?status=pending` (existing route in `dexApprovals.js`). Polls every 5 seconds (synced with heartbeat). Also provides resolved approvals via `?status=resolved` for recent-history display.

---

## 3. The 11 item types (spec §4.1)

| Type | Origin | Resolution |
|---|---|---|
| Gate advance | Dex decides stage is ready | Inline approve / reject |
| Proposal filed | Dex assessed something | Link-out to Proposals page |
| Danger Zone action | Playbook edit, validation rule change | Inline confirm + diff preview |
| Budget threshold crossed | Spend gate hit | Inline approve / pause |
| Plan apply | Rift produced plan.json | Link-out to Plan tab |
| New project creation | Dex wants to create project | Inline confirm + brief preview |
| CEO info request | Dex asks clarifying question | Reply in chat (link to chat) |
| Schedule conflict | Two jobs want same slot | Inline choose priority |
| Credit window warning | Provider window near limit | Inline throttle / continue |
| Stalled human task | `manual_in_progress` idle > 24h | Inline reassign / dismiss |
| Tier downgrade blocked | Budget pressure on critical task | Inline approve downgrade / wait |

Type is derived from the approval's `target_tool` and `reason` fields (set by `approvalsService.enqueue()`).

---

## 4. Approval card component

**File:** `src/features/dex/components/ApprovalCard.tsx`

Layout:
```
┌─ severity icon ─ title ─────────────────── time ago ─┐
│ description / context                                 │
│ [project pill] [entity link]                          │
│                                                       │
│ [Approve] [Reject] [Defer ▾]          deferred 2x ◌  │
└───────────────────────────────────────────────────────┘
```

- Severity icon: colour-coded (info=blue, warn=amber, error=red, critical=red+pulse)
- Title: human-readable from type + target
- Context: approval `reason` field, parsed for display
- Project pill: `<ProjectPill>` component (existing)
- Entity link: clickable link to the entity (task, proposal, gate, etc.)

---

## 5. Resolution actions

**Inline actions** (approve, reject, defer):

```ts
POST /api/dex/approvals/:id/approve  → { actor: 'ceo' }
POST /api/dex/approvals/:id/reject   → { actor: 'ceo' }
POST /api/dex/approvals/:id/defer    → { hours: N }
```

All existing endpoints. On success, invalidate approvals query + show success toast.

Approve on a `target_tool` approval triggers the toolbelt to execute the original blocked action (handled server-side by `approvalsService.approve()`).

**Defer dropdown:** 1h, 4h, 24h, indefinite.

**Link-out actions:** Navigate to relevant page with context:
- Proposal → `/proposals?id={entity_id}`
- Plan → switch to Plan tab in canvas
- Chat → switch to chat panel and scroll to the relevant message

---

## 6. Stale badge + Telegram reminders

Items pending > 1 hour show an amber "stale" badge. Items pending > 24 hours show a red "stale" badge. Per spec §4.2, no auto-resolution — items persist until acted on.

**Telegram escalation:** The heartbeat service checks for stale approvals and dispatches Telegram reminders via `notificationDispatcher` at three intervals:
- 1 hour stale → first Telegram reminder
- 4 hours stale → second reminder (more urgent tone)
- 24 hours stale → third reminder (flagged as critical)

Implementation: add a stale-approval check to the heartbeat slow-tick (30m cycle). On each tick, query approvals older than the threshold that haven't been reminded yet. Track `last_reminded_at` on the approval row to avoid duplicate sends.

---

## 7. Sorting

Default: severity desc (critical first), then age asc (oldest first within same severity). Deferred items sorted to bottom with "deferred N times" count badge.

---

## 8. Empty state

```tsx
<EmptyState
  icon={<CheckCircle className="w-8 h-8 text-accent-green" />}
  message="All clear"
  description="No pending approvals. Dex is operating within permissions."
/>
```

_Last updated: 2026-04-16_
