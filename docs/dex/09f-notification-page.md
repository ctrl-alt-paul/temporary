# 09f — Notification Center Page

**Scope:** Full `/notifications` page for browsing, filtering, and bulk-managing notifications. Linked from bell dropdown "View all →" and from Dex HQ (when it ships).

---

## 1. Layout

Desktop:
```
┌─ Sidebar (existing) ──┬─ Top bar ──────────────────────────────┐
│                        │ Search · Mark all read · Bulk archive  │
│                        │ Bulk pin · Filter chips                │
│                        ├────────────────────────────────────────┤
│                        │ Notification list (virtualised, 50/pg) │
│                        │ Each row: severity icon · title ·      │
│                        │ project chip · time · action buttons   │
│                        │                                        │
│                        │ [Load more] at bottom                  │
└────────────────────────┴────────────────────────────────────────┘
```

Mobile: full-width, filter chips collapse into a dropdown.

## 2. Filters

Left rail or top chips:
- **Severity**: info / warn / error / critical (toggle each)
- **Project**: dropdown of all projects
- **Type**: grouped by spec 06 §5 category (task / pipeline / deliverable / proposal / budget / dex / system)
- **Unread only**: toggle
- **Archived**: show / hide

All filters are query-param driven (`/notifications?severity=error&project_id=...`) for shareable URLs.

## 3. Row actions

Each notification row has:
- Click → navigate to `deep_link` + mark read
- Inline buttons (if `actions_json` present): Approve / Reject / Retry / View
- Context menu (right-click or `⋮`): Archive, Pin, Snooze (30m/1h/4h/tomorrow), Mute this type

"Mute this type" creates a `notification_preferences` row with `muted=1` for that `event_type`.

## 4. Search

Top bar search box queries `title` + `body` fields via `LIKE '%term%'` (SQLite). For Phase C.1 this is adequate; full-text search (FTS5) is a Phase C.2 upgrade if the table grows large.

API: `GET /api/notifications?search=term` — added to the endpoint in 09d.

## 5. Bulk actions

Top bar:
- "Mark all read" → `POST /api/notifications/mark-all-read` (optionally filtered by current project)
- "Bulk archive" → `POST /api/notifications/bulk-archive` with selected ids
- "Bulk pin" → `POST /api/notifications/bulk-pin` with selected ids + `{ pinned: true/false }`
- Checkbox on each row for multi-select

## 5. Component

`src/features/notifications/NotificationCenterPage.tsx`

Route: add to `App.tsx` routes + `Sidebar.tsx` nav items (between Activity and Settings, or near the bell).

## 6. Nav integration

- Sidebar: "Notifications" item with unread badge (reuses count from `useNotifications` hook).
- Bell dropdown footer: "View all →" links here.
- Telegram "View" buttons: `/notifications/:id` redirects to the page with the row highlighted.
