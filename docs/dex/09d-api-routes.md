# 09d — Notification API Routes

**Scope:** CRUD endpoints, action handler, adaptive polling, unread-count. Replaces the legacy 50-item in-memory buffer.

---

## 1. Endpoints

| Method | Path | Body / Query | Returns |
|---|---|---|---|
| GET | `/api/notifications` | `?since=&severity=&project_id=&type=&unread=true&limit=50` | Paginated list, newest first |
| GET | `/api/notifications/unread-count` | `?max_severity=` | `{ total, by_severity: {info, warn, error, critical} }` — tiny payload, polled at 5s |
| GET | `/api/notifications/:id` | — | Full notification row |
| POST | `/api/notifications/:id/read` | — | Set `read_at = now` |
| POST | `/api/notifications/:id/archive` | — | Set `archived_at = now` |
| POST | `/api/notifications/:id/pin` | `{ pinned: true/false }` | Toggle retention pin |
| POST | `/api/notifications/:id/snooze` | `{ duration_minutes }` | Set `snooze_until` |
| POST | `/api/notifications/:id/action` | `{ key, payload }` | Execute an action (approve/reject/retry/view) |
| POST | `/api/notifications/mark-all-read` | `{ project_id? }` | Bulk mark read |
| POST | `/api/notifications/bulk-archive` | `{ ids: [...] }` | Bulk archive |
| POST | `/api/notifications/bulk-pin` | `{ ids: [...], pinned: true/false }` | Bulk pin/unpin |
| DELETE | `/api/notifications/:id` | — | Hard delete (admin) |

## 2. Action handler

`POST /api/notifications/:id/action` receives `{ key, payload }` where `key` matches an entry in the notification's `actions_json`.

Action dispatch:
- `approve` / `reject` / `defer_1h` → routes to `approvalsService.approve/reject/defer()` using the payload's `approval_id`.
- `retry` → routes to `toolbelt.invoke('retry_task_with_prompt', payload)`.
- `view` → returns `{ redirect: deep_link }` (client navigates).

After resolution: update `channels_json` to mark the action as resolved, update notification body with resolution timestamp.

## 3. Adaptive polling (frontend)

- **Fast poll** every 5s: `GET /api/notifications/unread-count` — returns counts only (~100 bytes). Triggers full refresh if count changes.
- **Full poll** every 30s: `GET /api/notifications?since=<last_fetch>&limit=50` — safety net.
- When notification center is open: fast poll tightens to 2s.
- When tab is backgrounded (Page Visibility API): all polling halts; full refresh on foreground.

## 4. Backwards compatibility

Legacy `GET /api/notifications` (from `server/routes/notifications.js`) currently returns the 50-item in-memory buffer. Migration:
1. Keep both routes live during transition — old route at `/api/notifications/legacy`, new at `/api/notifications`.
2. `emitNotification()` in `server/utils/notifications.js` continues writing to the in-memory buffer for one release (backwards compat for any frontend code still reading the old shape).
3. Dispatcher ALSO writes to the in-memory buffer as a bridge.
4. After full frontend migration: remove legacy route + buffer.

## 5. Deep-link resolution

`GET /notifications/:id` route: look up the notification's `deep_link` field, 302 redirect to it. Used by Telegram URL buttons — CEO taps "View" in Telegram → opens PS web app at the right page.
