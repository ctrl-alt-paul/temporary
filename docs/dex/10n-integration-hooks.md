# 10n — Integration Hooks

Dex surfaces on existing pages. Per spec §10 — nothing deleted, everything composed.

---

## 1. Sidebar nav badge

**File:** `src/components/layout/DexApprovalsBadge.tsx`

Small dot badge on the Dex HQ nav icon showing pending approvals count. Same pattern as `ProposalsBadge.tsx`.

Data: poll `GET /api/dex/heartbeat` (reuse the same React Query key as pulse strip — no extra requests). Read `pending_approvals` from response.

---

## 2. Project Detail page

**File changes:** `src/features/project/ProjectDetailPage.tsx`

### Mode badge in header
Next to the project stage badge, add a Dex mode badge:

```tsx
<Badge variant={modeVariant} dot>
  {modeEmoji} {project.dex_autonomy_mode}
</Badge>
```

Mode colours: manual = tertiary, supervised = amber, autonomous = cyan, continuous = green.

### Dex activity mini-feed
Below the existing task list / pipeline section, add a small "Dex Activity" card showing last 5 Dex actions for this project:

```tsx
<Card>
  <CardContent>
    <h3>Dex Activity</h3>
    {last5.map(item => <MiniActivityRow key={item.id} item={item} />)}
    <Link to={`/dex?project=${project.id}`}>View all in Dex HQ →</Link>
  </CardContent>
</Card>
```

Data: `GET /api/dex/read/activity?project_id={id}&limit=5`

### Agent attribution on task cards
Task cards that were run by a sub-agent show "run by: Knox" (or whichever agent). Data comes from `audit_log` rows where `actor = 'sub-agent:knox'` and `entity_id = task.id`.

---

## 3. Calendar page

**File changes:** `src/features/calendar/CalendarPage.tsx` (or relevant sub-components)

### "Dex is watching" chip
Small chip in the calendar header area: "Dex is watching" with green dot (or "sleeping" / "stopped"). Data from heartbeat.

### Dex-scheduled job filter
Add a filter option: "Show: All / Dex-scheduled / Manual". Dex-scheduled jobs have `actor = 'dex'` or `actor LIKE 'sub-agent:%'` in the audit trail.

---

## 4. Proposals page

**File changes:** `src/features/proposals/ProposalsPage.tsx`

### Source badge
Each proposal card gets a source badge: "filed by Dex" / "from scan" / "manual". Source determined from `audit_log` — if the proposal was created via toolbelt `create_proposal` tool with actor containing 'dex' or 'sub-agent', it's Dex-sourced. Scan proposals have `source = 'scan'` in their metadata.

---

## 5. Credits page

**File changes:** `src/features/credits/CreditsPage.tsx`

### Dex budget banner
When Dex has paused work due to budget: show a prominent banner:

```
⚠️ Dex paused {agent} due to budget — {gate description}. [Adjust gate →]
```

Data: check if any active `dex_budget_gates` has been tripped. Query the heartbeat state or add a `credits_pressure` field to `GET /api/dex/heartbeat` response.

---

## 6. Notifications page

No changes needed — the existing `NotificationCenterPage` already renders Dex events as a category (all notifications from the dispatcher flow through the same table and UI).

---

## 7. Implementation order

These integrations are independent. Each touches one existing file + one new small component. Can be done in any order after the core Dex HQ page is built.

Priority order based on user value:
1. Sidebar nav badge (highest — always visible, zero cost)
2. Project detail mode badge + activity feed (most visited page)
3. Proposals source badge (helps distinguish Dex proposals)
4. Calendar chip + filter
5. Credits budget banner

_Last updated: 2026-04-16_
