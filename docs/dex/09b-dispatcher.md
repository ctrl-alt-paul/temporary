# 09b — Notification Dispatcher

**Scope:** The single chokepoint that projects source events into `notifications` rows. Applies preferences (mute, severity floor, channels, quiet hours). Dispatches to app (insert row for polling) + Telegram (via 09c OC CLI wrapper). Emits in-process events for toast delivery.

---

## 1. Architecture

```
Source events ──►  dispatcher.process(event)
                     │
                     ├── preference resolution (most-specific wins)
                     ├── quiet-hours check (Telegram hold if active)
                     ├── bundling check (5-min window per bundle_key)
                     │
                     ├── INSERT notifications row (app channel)
                     ├── call telegramSender (09c) if channel enabled
                     └── emit 'notification_created' EventEmitter event (for toast)
```

## 2. Input shape

```js
dispatcher.process({
  event_type: 'task.failed',         // from spec 06 §5 taxonomy
  severity: 'error',
  title: 'Task failed: auth feature',
  body: 'Knox failed after 3 attempts...',
  project_id: '...',
  entity_type: 'task',
  entity_id: '...',
  audit_log_id: '...',               // links back to the ledger row that caused this
  actions: [                          // optional — for actionable notifications
    { key: 'retry', label: 'Retry', payload: { task_id: '...' } },
    { key: 'view', label: 'View', payload: { deep_link: '/projects/...' } },
  ],
  deep_link: '/projects/...?tab=build&task=...',
})
```

## 3. Preference resolution

Most specific wins: `compound (project_id + event_type)` → `project` → `event_type` → `global`.

- If `muted = 1` at any matching level → skip entirely.
- `severity_floor`: if event severity < floor → skip. Ordering: info < warn < error < critical.
- `subscription_level` per project maps to channel defaults:
  - `loud` → all severities to Telegram
  - `normal` → warn+ to Telegram, info app-only
  - `silent` → nothing to Telegram, app only
  - `muted` → nothing at all
- `channels_json` overrides the subscription_level for per-type precision.

## 4. Bundling

Bundle key: `${event_type}:${project_id || 'global'}:${Math.floor(Date.now() / 300000)}` (5-min window).

When a new notification shares `bundle_key` with an existing un-read notification created in the same 5-min window:
- App: create a new row but set `bundled_into` pointing at the parent. UI groups them.
- Telegram: `openclaw message send` with updated text (edit not supported via CLI — send a fresh message with "... and N more"). Phase C.2 could edit messages if OC CLI supports it.
- `critical` severity: never bundled. Always a fresh standalone notification + Telegram message.

## 5. Quiet hours

If active (`quiet_hours_json` configured, current time within `start → end` in TZ):
- Telegram deliveries held — `channels_json.telegram = 'quiet_hours'`. Released at `end` time in a single digest message.
- App notifications continue (no interruption).
- `critical_overrides: true` → critical severity bypasses quiet hours for Telegram.
- Quiet-hours note shown in notification center: "3 notifications held until 07:00".

## 6. Channel model

Three channels, not two. Spec 06 §5 has events requiring `app + telegram + chat`:

| Channel | Implementation |
|---|---|
| `app` | INSERT into `notifications` table → polled by frontend |
| `telegram` | OC CLI `openclaw message send` (09c) |
| `chat` | `toolbelt.invoke('post_message', { project_id, role:'assistant', content })` — posts into the relevant Dex/project chat session so the CEO sees it in conversation |

Three events use all three channels: `budget.stop_95`, `dex.escalation_hard`, `dex.clarifying_question`. Most use `app` only or `app + telegram`.

## 7. Action `confirm` field

Per spec 06 §11, each action can carry `confirm: true`. When rendering:
- **App (bell/page):** confirm=true renders a modal dialog ("Are you sure?") before dispatching the action. confirm=false fires immediately on click.
- **Telegram:** confirm=true adds "(confirm)" suffix to the button label. Full confirmation happens in the PS web app when the CEO clicks through.

## 8. Deep-link generation

Dispatcher sets `deep_link` per entity_type when creating each notification row:

```js
const DEEP_LINKS = {
  task:         (n) => `/projects/${n.project_id}?tab=build&task=${n.entity_id}`,
  job:          (n) => `/calendar?job=${n.entity_id}`,
  proposal:     (n) => `/proposals/${n.entity_id}`,
  deliverable:  (n) => `/projects/${n.project_id}?tab=build&task=${n.entity_id}`,
  gate:         (n) => `/projects/${n.project_id}?gate=pending`,
  approval:     (n) => `/dex/approvals?id=${n.entity_id}`,
  budget:       () => `/credits`,
  dex_runtime:  () => `/dex`,
  scan:         (n) => `/discovery?scan=${n.entity_id}`,
  os_definition:(n) => `/workflows?def=${n.entity_id}`,
}
```

## 9. Preference resolution — SQL logic

```js
function resolvePreference(projectId, eventType) {
  const db = getDb()
  // Try compound (project + event_type) first
  let pref = db.prepare(
    `SELECT * FROM notification_preferences
      WHERE scope='compound' AND project_id=? AND event_type=? AND muted=0`
  ).get(projectId, eventType)
  if (pref) return pref
  // Try project-level
  pref = db.prepare(
    `SELECT * FROM notification_preferences WHERE scope='project' AND project_id=? AND muted=0`
  ).get(projectId)
  if (pref) return pref
  // Try event-type-level
  pref = db.prepare(
    `SELECT * FROM notification_preferences WHERE scope='event_type' AND event_type=? AND muted=0`
  ).get(eventType)
  if (pref) return pref
  // Global default
  return db.prepare(`SELECT * FROM notification_preferences WHERE scope='global'`).get()
}
```

If any level returns `muted=1`, the notification is suppressed entirely (no row created).

## 10. Integration with Phase B toolbelt

The dispatcher subscribes to two input paths:
1. **Audit-log post-insert hook:** wraps `logAudit()` in `server/utils/audit.js`. After each INSERT, dispatcher checks event_type against NOTIFICATION_RULES. Only mapped events project to notifications.
2. **EventEmitter listeners:** `budget_gate_state_changed` (from budgetGateService), heartbeat events, provider fetch failures, credits_stale events.

The watcher is a post-insert hook, not a polling loop — keeps latency low.

## 11. Quiet hours — release implementation

When quiet hours are active and a Telegram delivery is held:
- `channels_json.telegram = 'quiet_hours'` on the notification row.
- A scheduled check runs inside the dispatcher's 5s tick (piggybacking on the heartbeat): if current time >= `quiet_hours_json.end` in configured TZ AND held messages exist → batch them into one Telegram message ("N notifications during quiet hours: [summaries]") → mark `channels_json.telegram = 'delivered'`.
- `critical_overrides: true` → critical notifications bypass the hold and send immediately.

## 12. File location

`server/services/notificationDispatcher.js` — single file, ~300 lines.
