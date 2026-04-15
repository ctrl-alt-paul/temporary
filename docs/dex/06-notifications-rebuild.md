# Notifications Rebuild

**Status:** Locked (2026-04-15)
**Scope:** Full rebuild of PS's notifications system. Persistent store, event dispatcher, preferences model, channel delivery, Telegram two-way, daily digest, notification center UI. This runs as a **parallel workstream** to the Dex autonomy build — Dex relies on it but the rebuild stands alone.

---

## 1. Framing

The current system is ephemeral: 50-item in-memory buffer, 30s poll, 6s toasts, 2 event types, Telegram one-way, no DB persistence. Everything vanishes on reload. Dex HQ + the autonomy loop need reliable delivery, persistence, read-state sync, and approval callbacks. The rebuild is the foundation of that; done poorly, Dex is unusable.

Principles:
1. **Persistent** — nothing is ephemeral. Every notification has a DB row with read/snooze/archive state.
2. **Polling-first, SSE-later** — SSE had past issues (frontend hang, nginx proxy drops). Polling is reliable; 5s/30s adaptive cadence covers real-world latency needs.
3. **Channel-aware** — one event, multiple channels (app toast, notification center, Telegram), each with its own delivery record.
4. **Preference-rich** — mute per-type × per-project × per-severity; quiet hours; per-project subscription levels.
5. **Action-carrying** — notifications can carry structured actions (approve/reject/view/snooze) rendered consistently across channels.

## 2. Architecture

```
   ┌──────────────┐   writes  ┌─────────────┐
   │ Source events│──────────►│  audit_log  │  (existing, immutable)
   │ - scheduler  │           └─────────────┘
   │ - task runner│                 │
   │ - pipeline   │                 │ projection filter
   │ - Dex tools  │                 ▼
   │ - budget gate│           ┌─────────────┐    ┌─────────────┐
   │ - sub-agents │           │ dispatcher  │───►│ preferences │  mute / quiet / subs
   │ - provider   │           │ service     │    └─────────────┘
   │ - heartbeat  │           └──────┬──────┘
   └──────────────┘                  │ creates notification rows
                                     ▼
                             ┌──────────────────┐
                             │ notifications tbl│  persistent, read/unread/snooze/archive
                             └────────┬─────────┘
                                      │
                       ┌──────────────┼───────────────┐
                       ▼              ▼               ▼
                  ┌─────────┐  ┌───────────┐  ┌────────────┐
                  │ App UI  │  │ Telegram  │  │ Digest job │
                  │ (poll)  │  │ (send +   │  │ (cron 7am) │
                  │         │  │ callback) │  │            │
                  └─────────┘  └───────────┘  └────────────┘
```

Every source event hits `audit_log` first (existing behaviour preserved). With spec 04 §3.1 extending `audit_log` (new columns: `actor`, `severity`, `tool_name`, etc.), the dispatcher filters by `severity != null` and `actor` to select which rows become notifications. Dispatcher projects a subset into `notifications`, applies preferences, and delivers to enabled channels. The dispatcher is the single chokepoint for event → notification logic.

Dispatcher also subscribes to in-process EventEmitter signals from services that don't necessarily write audit_log (budget gate transitions per spec 05 §12, credits fetch failures, heartbeat state changes). Two input paths, one output.

## 3. `notifications` schema (migration 064)

```sql
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,                 -- UUID, matches PS convention
  event_type TEXT NOT NULL,            -- see §5
  severity TEXT NOT NULL,              -- 'info' | 'warn' | 'error' | 'critical'
  title TEXT NOT NULL,
  body TEXT,
  project_id TEXT REFERENCES projects(id),
  entity_type TEXT,                    -- 'task' | 'job' | 'proposal' | etc.
  entity_id TEXT,                      -- TEXT because all entity tables (tasks, proposals, etc.) use TEXT UUID pks
  audit_log_id TEXT REFERENCES audit_log(id),   -- back-ref to source, nullable for purely-runtime events
  actions_json TEXT,                   -- [{label, action_key, payload, confirm?}] — see §11
  channels_json TEXT,                  -- {app: 'delivered', telegram: 'delivered'|'failed'|'muted'|'quiet_hours'}
  deep_link TEXT,                      -- path to navigate on click
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT,
  snooze_until TEXT,                   -- notification hidden from lists until this time
  archived_at TEXT,
  pinned INTEGER DEFAULT 0,            -- survives retention pruner
  bundled_into TEXT REFERENCES notifications(id),  -- this row is a child of a bundle
  bundle_key TEXT,                     -- identifies bundle group for 5-min coalescing
  bundle_count INTEGER DEFAULT 1       -- on the parent row of a bundle
);
CREATE INDEX idx_notif_unread ON notifications(read_at) WHERE read_at IS NULL AND archived_at IS NULL;
CREATE INDEX idx_notif_project ON notifications(project_id, created_at);
CREATE INDEX idx_notif_severity ON notifications(severity, created_at);
CREATE INDEX idx_notif_bundle ON notifications(bundle_key, created_at) WHERE bundled_into IS NULL;
```

### 3.1 Retention
- **Active**: last 90 days queryable + paginated
- **Archive**: older than 90 days moved to cold storage (same table, `archived_at IS NOT NULL`) — still queryable via "show archived"
- **Pinned**: `pinned=1` rows survive pruning entirely
- Daily pruner at 3am Brisbane deletes un-pinned rows older than 1 year

## 4. `notification_preferences` schema (migration 065)

Single-user for now; rows are global defaults + overrides.

```sql
CREATE TABLE notification_preferences (
  id TEXT PRIMARY KEY,                 -- UUID
  scope TEXT NOT NULL,                 -- 'global' | 'project' | 'event_type' | 'compound'
  project_id TEXT REFERENCES projects(id),
  event_type TEXT,                     -- null = all
  severity_floor TEXT,                 -- 'info' | 'warn' | 'error' | 'critical' — anything below floor is silent
  channels_json TEXT NOT NULL,         -- {app: true, telegram: true}
  muted INTEGER DEFAULT 0,             -- full mute
  subscription_level TEXT,             -- per-project: 'silent' | 'normal' | 'loud' | 'muted'
  quiet_hours_json TEXT,               -- {start: '22:00', end: '07:00', tz: 'Australia/Brisbane', critical_overrides: true}
  updated_at TEXT DEFAULT (datetime('now'))
);
```

Preference resolution on dispatch (most specific wins):
```
compound (project_id + event_type) → project-level → event_type-level → global default
```

Project subscription level maps to channel defaults:
- `loud` — all severities → Telegram (even info)
- `normal` — warn+ → Telegram; info → app only
- `silent` — nothing to Telegram; app still receives
- `muted` — no notifications at all (not even app)

## 5. Event taxonomy

Severity assignment: `info` · `warn` · `error` · `critical`.

### 5.1 Tasks
| event_type | severity | default channel |
|---|---|---|
| `task.started` | info | app (often audit-only via prefs) |
| `task.completed` | info | app |
| `task.failed` | error | app + telegram |
| `task.blocked` | warn | app |
| `task.stalled` (>1h running) | warn | app + telegram |
| `task.retry_auto` | info | app |

### 5.2 Pipelines
| event_type | severity | default channel |
|---|---|---|
| `pipeline.stage_advanced` | info | app |
| `pipeline.gate_pending` | warn | app + telegram |
| `pipeline.gate_rejected` | warn | app + telegram |
| `pipeline.cancelled` | warn | app + telegram |

### 5.3 Deliverables
| event_type | severity | default channel |
|---|---|---|
| `deliverable.pending_review` | warn | app + telegram |
| `deliverable.approved` | info | app |
| `deliverable.rejected` | warn | app + telegram |

### 5.4 Proposals
| event_type | severity | default channel |
|---|---|---|
| `proposal.created_by_scan` | info | app (digest candidate) |
| `proposal.created_by_dex` | warn | app + telegram |
| `proposal.approved` | info | app |
| `proposal.rejected` | info | app |

### 5.5 Validation
| event_type | severity | default channel |
|---|---|---|
| `validation.failed` | error | app + telegram |
| `validation.blocked` | warn | app |
| `validation.passed` | info | **audit-only** (usually silent) |

### 5.6 Budget (spec 05)
| event_type | severity | default channel |
|---|---|---|
| `budget.warn_70` | info | app |
| `budget.throttle_85` | warn | app + telegram |
| `budget.stop_95` | critical | app + telegram + chat |
| `budget.gate_edited` | info | app |

### 5.7 Dex (spec 02, 04)
| event_type | severity | default channel |
|---|---|---|
| `dex.escalation_hard` | critical | app + telegram + chat |
| `dex.escalation_soft` | warn | app |
| `dex.plan_ready_for_review` | warn | app + telegram |
| `dex.plan_applied` | info | app |
| `dex.clarifying_question` | warn | app + telegram + chat |
| `dex.reached_out` | info | app |
| `dex.action_reverted` | warn | app |
| `dex.asleep` | info | app |
| `dex.resumed` | info | app |
| `dex.tier_downgraded` | info | app (feed-only in autonomous; approval in supervised) |
| `dex.subagent_consecutive_failures` | warn | app + telegram |
| `dex.approval_expired_stale` | warn | app + telegram (escalating 1h/4h/24h per spec 04) |
| `dex.approval_resolved` | info | app |

### 5.8 Sessions & engines
| event_type | severity | default channel |
|---|---|---|
| `session.window_reset` | info | app |
| `engine.unavailable` (fallback triggered) | warn | app |

### 5.9 Provider / credits
| event_type | severity | default channel |
|---|---|---|
| `provider.auth_expired` | error | app + telegram |
| `provider.fetch_failed_persistent` (>1h) | warn | app + telegram |
| `provider.credits_low` | warn | app + telegram |

### 5.10 Jobs
| event_type | severity | default channel |
|---|---|---|
| `job.completed` | info | app (respects work_queue.notify_on_complete) |
| `job.failed` | error | app + telegram |
| `job.schedule_conflict` | warn | app |

### 5.11 System / OS
| event_type | severity | default channel |
|---|---|---|
| `system.job_completed` | info | app |
| `system.job_failed` | error | app + telegram |
| `system.server_restarted` | info | app |
| `system.daily_digest` | info | app + telegram |
| `os.definition_reverted` | warn | app + telegram |

## 6. Severity → behaviour (single rule table)

| Severity | Toast behaviour | Bundle eligible | Quiet-hours overridden | Telegram inline-buttons |
|---|---|---|---|---|
| `info` | 6s auto-dismiss | ✓ | ✗ | optional |
| `warn` | 12s auto-dismiss | ✓ | ✗ | yes if actionable |
| `error` | sticky until dismissed | restricted (only identical events) | ✗ | yes if actionable |
| `critical` | sticky + overlay-style | ✗ (never bundled) | ✓ | always |

## 7. Bundling (per-channel, per-type, 5-min window)

- App notification center: shows each event as its own row (scannable, filter-friendly). Not bundled visually, but receives a `bundle_key` so a "show related" expand button can group them.
- Telegram: **bundled** — identical `bundle_key` arriving within 5 min of previous delivery to Telegram amend an edit to the previous message ("10 tasks completed in last 5m") instead of sending a fresh message.
- `critical` severity never bundles (always sends a fresh message).

Bundle-key generator: `${event_type}:${project_id ?? 'global'}:${floor(ts/5min)}`.

## 8. Quiet hours

Default off. When configured (`quiet_hours_json`), applies only to Telegram channel:
- App notifications continue (no interruption)
- Telegram deliveries held in a queue; released at `end` time in a single digest message
- If `critical_overrides: true`, critical-severity bypasses the hold
- Quiet-hours log shown in notification center: "3 notifications held until 07:00"

## 9. Toast behaviour (frontend)

Updated toast component:
- Info: 6s auto-dismiss
- Warn: 12s auto-dismiss
- Error: sticky until dismissed (persistent bottom-right, stackable)
- Critical: sticky + modal-style overlay centre-screen, requires click-through

Max 3 non-sticky toasts stacked; sticky ones collapse into a compact "N unread critical" chip if more than 2 pile up.

## 10. Notification center (dropdown + page)

### 10.1 Bell dropdown (pulse strip)
- Shows 20 most recent unread + a few read (for context)
- Each row: icon (severity) · title · project chip · relative time · inline action buttons (Approve / View / Snooze)
- Footer: "Mark all read" + "View all →" (goes to full page)

### 10.2 Full page (`/notifications`)
- Left rail: filter by severity · project · type · unread-only · archived
- Main: paginated list (50/page), virtualised for speed
- Top bar: search, mark-all-read, bulk-archive, bulk-pin, "export range" (future)
- Row actions: individual mark read / archive / pin / snooze (dropdown with durations) / mute this type (shortcut to prefs)
- Settings link top-right → Dex Settings → Notifications

## 11. Action payload model

```jsonc
{
  "actions_json": [
    { "key": "approve",  "label": "Approve",  "confirm": false, "payload": { "approval_id": 42 } },
    { "key": "reject",   "label": "Reject",   "confirm": true,  "payload": { "approval_id": 42 } },
    { "key": "defer_1h", "label": "Defer 1h", "confirm": false, "payload": { "approval_id": 42, "hours": 1 } },
    { "key": "view",     "label": "View",     "confirm": false, "payload": { "deep_link": "/proposals/42" } }
  ]
}
```

Renders consistently across channels:
- **App**: buttons in the toast + dropdown row + full-page row
- **Telegram**: `inline_keyboard` array with `callback_data: "act:<notif_id>:<key>:<hmac>"` (reuses HMAC scheme from spec 04 §8)

Action handler endpoint: `POST /api/notifications/:id/action` with `{ key, payload, confirmation? }` — validates, invokes the corresponding tool (via spec 04 toolbelt), records result in `notifications.channels_json`, edits Telegram message to show resolution.

## 12. Daily digest

Cron job at **07:00 Brisbane** (configurable):
1. Query notifications from past 24h grouped by type + project
2. Summarise via Dex prompt (reuses `dexReviewService` pattern from spec 04 investigation)
3. Insert `system.daily_digest` notification with `body` = markdown summary
4. Deliver to Telegram as a single formatted message

Digest content:
- Completed tasks + cost
- Failures (with top error if any)
- Proposals filed by Dex or scans
- Budget pressure changes
- Approvals resolved + pending
- Dex's "overnight highlights" if continuous mode was on

## 13. Polling strategy (adaptive)

Client-side:
- **Fast poll** every **5s**: `GET /api/notifications/unread-count?max_severity=` — tiny response, just counts by severity. Triggers full refresh if count changes.
- **Full poll** every **30s** as a safety net: `GET /api/notifications?since=X&limit=50`.
- When notification center is open, fast poll tightens to 2s.
- When tab is backgrounded (Page Visibility API), all polling halts; resumes + forces full refresh on foreground.

Server-side: both endpoints are cheap (indexed queries). 5s is fine single-user.

SSE upgrade path: if future proves polling adequate, leave it. If we need sub-second updates for specific UIs (Dex HQ activity feed while autonomous work churns), wire SSE for that one surface only — not general notifications.

## 14. Deep-linking

Every notification carries `deep_link: "/path/in/app"`:
- Task event → `/projects/:id?tab=build&task=:tid`
- Proposal → `/proposals/:id`
- Budget → `/credits`
- Approval → `/dex?approval=:aid`
- Gate pending → `/projects/:id?gate=pending`

Telegram messages include:
- Inline buttons (action handlers)
- A trailing "View in PS: {URL}" where URL is `{PS_PUBLIC_URL}/notifications/:id` (PS_PUBLIC_URL configurable in Dex Settings → Notifications; defaults to tailnet URL)
- `/notifications/:id` route resolves and redirects to the notification's `deep_link`

## 15. Telegram integration

### 15.1 Send path

Replace shell `execFile('openclaw', ['message', 'send', ...])` with direct **Telegram Bot API call** from PS:
- `POST https://api.telegram.org/bot{BOT_TOKEN}/sendMessage`
- Body includes `chat_id`, `text`, `parse_mode: 'MarkdownV2'`, optional `reply_markup.inline_keyboard`
- Bot token + chat_id from Dex Settings → Notifications
- Reason for direct call: we need the returned `message_id` for bundling (editMessageText) and for button-resolution edits

### 15.2 Callback webhook

`POST /api/notifications/telegram/callback` — Telegram webhook endpoint:
1. Receive `update.callback_query`
2. Verify `from.id === CONFIGURED_CHAT_ID` (chat-ID check)
3. Parse `callback_data` → `act:<notif_id>:<key>:<hmac>` → verify HMAC + 24h expiry
4. Dispatch to notification action handler (§11)
5. `answerCallbackQuery` with brief confirmation ("✓ Approved")
6. `editMessageText` to strike through the original, append resolution + timestamp
7. Write audit + ledger row (spec 04 compliance)

Webhook URL is configured once via Bot API `setWebhook`; PS serves the route; nginx must pass this through untouched (no buffering). Alternative fallback: polling mode (`getUpdates`) if webhook can't be reached.

### 15.3 Bundling (Telegram-only)

When dispatcher determines new notification shares `bundle_key` with an already-delivered Telegram message from the same window:
1. Fetch previous `message_id` + `bundle_count`
2. `editMessageText` with updated text: "10 tasks completed in last 5m · latest: <title>"
3. Increment `bundle_count` on parent row
4. New notification rows get `bundled_into: <parent_id>`

## 16. Integration with spec 04 (ledger) and spec 05 (safety)

- Ledger actions (spec 04) that have user-facing impact automatically project to notifications via dispatcher rules. E.g. `publish_definition_version` → `os.definition_reverted` notification if actor=dex.
- Budget gate verdicts (spec 05) fire notifications at each severity crossing — dispatcher subscribes to `budget_gate_state_changed` events emitted by `budgetGateService`.
- Approval queue (spec 02) items are backed by notifications with `actions_json` set. Dex HQ Approvals tab renders from notifications where `actions_json != null AND read_at IS NULL`.

## 17. Migration plan

1. Add `notifications` + `notification_preferences` tables (migrations 064, 065)
2. Seed default `notification_preferences` row: `scope=global, channels={app:true,telegram:true}, severity_floor=info`
3. Build dispatcher service (`server/services/notificationDispatcher.js`)
4. Wire dispatcher to existing audit_log write sites (wrap `logAudit()` to also call `dispatcher.process()`)
5. Backfill event types from task runner, pipeline executor, scheduler, gate service (each currently emits specific audit events)
6. Replace `server/utils/notifications.js` (50-item buffer) with DB-backed `getRecent()` etc.
7. Ship `/api/notifications`, `/api/notifications/unread-count`, `/api/notifications/:id/action`, `/api/notifications/:id/read`, `/api/notifications/:id/archive`, `/api/notifications/:id/pin`, `/api/notifications/:id/snooze`
8. Ship Telegram send refactor (direct Bot API) + webhook endpoint
9. Frontend: new `NotificationCenterPage`, upgraded dropdown, new toast with severity behaviours
10. Dex Settings → Notifications tab (preferences UI)
11. Daily digest cron
12. Deprecate the in-memory `emitNotification` path (still fires for backwards-compat for one release, then removed)

Phase-safe — each step doesn't break anything before the next.

## 18. Must-build list

Backend:
1. `notifications` + `notification_preferences` tables + pruner job
2. `notificationDispatcher` service (event projection + preference resolution)
3. Notification CRUD + action endpoints (7 routes)
4. Telegram Bot API direct client (`telegramClient.js`) — send/editMessageText/answerCallbackQuery
5. Telegram webhook handler with HMAC + chat-ID verification
6. Adaptive bundling logic (5-min window, `bundle_key` generator)
7. Quiet-hours queue + release job
8. Daily digest generator (runs `dexReviewService`-style prompt)
9. Backfill hooks into existing event emitters (taskRunner, pipelineExecutor, scheduler, gateService, deliverableService, proposalService, validationService)
10. `/notifications/:id` redirect route for Telegram URL

Frontend:
11. `NotificationCenterPage` (full page `/notifications`)
12. Upgraded bell dropdown (20 items + inline actions)
13. Upgraded toast system (severity-based stickiness)
14. Preferences UI in Dex Settings → Notifications
15. Adaptive polling (5s/30s/2s-when-open)
16. Deep-link resolution handler

## 19. v1 checklist

- [x] Persistent `notifications` table with read/snooze/archive/pin
- [x] `notification_preferences` with global + project + type + compound overrides
- [x] 4 severity levels with distinct toast behaviours
- [x] All ~45 event types taxonomised with default channels
- [x] Dispatcher projects from audit_log + runtime events
- [x] App + Telegram channels with delivery-state tracking per notification
- [x] 5-min bundling (Telegram edits, app shows individually)
- [x] Quiet hours with critical-overrides option
- [x] Daily digest at configurable local time
- [x] Action buttons (approve/reject/defer/view/snooze) rendered consistently across channels
- [x] HMAC-signed Telegram callback with chat-ID verification
- [x] Adaptive polling (5s count / 30s full / 2s when open)
- [x] Deep-linking with PS_PUBLIC_URL config
- [x] Per-project subscription levels (silent/normal/loud/muted)
- [x] Notification center dropdown + full page
- [x] 90-day retention + pinned exemption + 1-year archive prune

## 20. Deferred / non-goals

- **Email channel** — explicitly out of scope (user confirmed).
- **Browser push / PWA service worker** — deferred indefinitely; Telegram + polling is sufficient.
- **SSE for general notifications** — deferred; revisit only if polling proves inadequate for specific surfaces (Dex HQ activity feed may be the exception).
- **Multi-user notification routing** — single-user only; `notification_preferences` schema leaves room to add `user_id` later.
- **Cross-device read-state sync** — server-persisted read-state handles this automatically for single-user.
- **Notification export** — audit log export is spec 04's territory.
- **Machine-learned severity tuning** — static severity table; no ML today.

## 21. Open items (not blocking lock-in)

- Exact digest time (default 07:00 Brisbane; configurable — confirm first)
- PS_PUBLIC_URL default — tailnet URL vs localhost vs configurable only
- Whether `task.completed` warrants a Telegram ping by default or is app-only (currently app-only; tune after 2 weeks of live use)
- Bundle window tuning (5 min) — may adjust after real traffic observed
- Whether to expose a "recent" view on the Dex HQ homepage vs keeping it dropdown-only

_Locked 2026-04-15. Changes require a new version of this doc + migration plan._
