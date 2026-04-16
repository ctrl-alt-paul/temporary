# Phase C — Notifications Rebuild (Spec 06)

**Status:** Planning (started 2026-04-16)
**Scope:** Full rebuild of PS notifications. Persistent DB store, event dispatcher, preference model, OC Telegram integration (not direct Bot API — routes through `openclaw message send`), daily digest, severity-based toasts, notification center page, upgraded bell dropdown. Runs as a standalone workstream; Dex toolbelt (Phase B) is the event source.

---

## 1. Exit criteria

Phase C is done when:

1. Every event from spec 06 §5 (45 event types across tasks, pipelines, deliverables, proposals, validation, budget, Dex, sessions, providers, jobs, system/OS) writes a persistent `notifications` row — survives server restart, paginated, filterable.
2. Notification preferences (global + per-project + per-type) control which channels fire (app toast, bell dropdown, Telegram) and which are silenced.
3. Telegram sends structured messages via OC CLI (`openclaw message send`) with inline keyboard buttons for actionable notifications (approve/reject/defer/view).
4. Bell icon shows unread count, dropdown shows 20 most recent + inline action buttons, click-through deep-links.
5. Toast system uses severity-based behaviour (6s auto-dismiss → 12s → sticky → modal overlay).
6. Daily digest fires at configurable time (default 07:00 Brisbane), delivered to Telegram + app.
7. `/notifications` full page with filters (severity, project, type, unread, archived), pagination, bulk actions.

## 2. Key design decision: Telegram via OC, not direct Bot API

Spec 06 §15.1 originally said "Replace shell execFile with direct Bot API call." Paul overrides: **keep OC as the single Telegram interface** so he doesn't maintain bot tokens in two places. PS sends via `openclaw message send --channel telegram --target 6869966788 --message <text> [--buttons <json>]`. OC handles auth, delivery, rate-limiting.

Implication: no Bot token in PS, no webhook server in PS, no HMAC verification in PS. Callback handling (when CEO taps an approval button in Telegram) requires OC to forward `callback_query` events back to PS — that's a follow-up if OC doesn't already support it. Phase C ships one-way Telegram (send-only); two-way callbacks are Phase C.2.

## 3. Dependency order

```
09a-migrations           ─►  067 notifications, 068 notification_preferences + seeds
09b-dispatcher           ─►  event → notification projection, preference resolution, channel routing
09c-telegram             ─►  OC CLI wrapper, structured messages, inline buttons, deep-links
09d-api-routes           ─►  CRUD + action endpoints, adaptive polling, unread count
09e-frontend-bell        ─►  upgraded NotificationBell, severity toasts, unread badge
09f-notification-page    ─►  full /notifications page, filters, pagination, bulk actions
09g-digest               ─►  daily digest cron, Telegram delivery, dashboard notification
09h-integration          ─►  wire dispatcher to existing event sources (taskRunner, pipelineExecutor, gateService, etc.)
```

Buildable in three groups:
- **Group 1 (foundation):** 09a + 09b + 09c — migrations, dispatcher, Telegram sender. ~2 days.
- **Group 2 (API + frontend):** 09d + 09e + 09f — routes, bell, toasts, page. ~3 days.
- **Group 3 (integration + digest):** 09g + 09h — digest job, wire all event sources. ~2 days.

## 4. What Phase C does NOT cover

- **Two-way Telegram callbacks** (OC needs to forward `callback_query` → PS). Phase C.2.
- **Dex HQ UI** (spec 02) — separate workstream after Phase C.
- **SSE for general notifications** — polling-first per spec 06 §13. SSE upgrade only if polling proves inadequate.
- **Multi-user** — single-user (CEO) assumption held.
- **Email channel** — explicitly cut per spec 06 §20.
- **Browser push / PWA** — deferred per spec 06 §20.

## 5. Sub-doc map

| Doc | Covers |
|---|---|
| `09a-migrations.md` | Migrations 067 + 068, seed data, rollback notes |
| `09b-dispatcher.md` | Event projection rules, preference resolution, channel routing, EventEmitter hooks |
| `09c-telegram.md` | OC CLI wrapper service, message formatting, inline buttons, deep-link URLs |
| `09d-api-routes.md` | Notification CRUD, action handler, adaptive polling, unread-count endpoint |
| `09e-frontend-bell.md` | NotificationBell upgrade, severity-based toasts, unread badge |
| `09f-notification-page.md` | `/notifications` full page, filters, pagination, bulk actions |
| `09g-digest.md` | Daily digest job, content generation, Telegram + dashboard delivery |
| `09h-integration.md` | Wire dispatcher to 12+ existing event sources, backwards-compat with legacy buffer |

## 6. Migration numbers

Per `00-index.md` updated allocation:
- 067 → `notifications` table
- 068 → `notification_preferences` table + seed defaults

_Last updated: 2026-04-16_
