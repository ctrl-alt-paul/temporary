# Phase E §05 — Notifications & Receipts

**Status:** Draft (2026-04-17)
**Scope:** Fix the notification dispatcher mislabels found in the Gloworm 2.0 audit, populate notification bodies, add task-level preference scope, surface the decision record as a first-class receipt, and add Phase-E-specific events (plan.*, quality_floor_pause, credits_pause, project.completed). Everything here builds on Phase C's notification infrastructure (spec 06); it does not replace it.

---

## 1. Problems being fixed

From the Gloworm 2.0 audit:

1. **Every `TASK_STATUS_CHANGED` → `task.blocked`** (mislabel). A normal progression ("Queued → In Progress") fires as a warning-severity "blocked" notification.
2. **Bodies empty on almost all notifications** (`processFromAudit` hardcodes `body: null`).
3. **5–6 notifications per task** with no bundling across event types.
4. **No task-level preference scope** — you cannot say "only notify me when wireframe task completes".
5. **Toast + activity + approvals use inconsistent time formats** (bypass shared formatter).
6. **Quality-floor vetoes, credits pauses, plan lifecycle events do not exist** yet.

Phase E §05 closes all six.

## 2. Event-type remap (fix the mislabel)

Today (broken):
```js
'TASK_STATUS_CHANGED': { event_type: 'task.blocked', severity: 'warn', channels: { app: true, telegram: true } }
```

Phase E (split by target status, using metadata):

| Audit event | Condition | Notification event_type | Severity | Default channels |
|---|---|---|---|---|
| `TASK_STATUS_CHANGED` | `to='in_progress'` | `task.started` | info | app |
| `TASK_STATUS_CHANGED` | `to='in_review'` | `task.review_pending` | info | app |
| `TASK_STATUS_CHANGED` | `to='done'` | `task.completed` (existing type) | info | app, telegram |
| `TASK_STATUS_CHANGED` | `to='blocked'` | `task.blocked` | warn | app, telegram, chat |
| `TASK_STATUS_CHANGED` | `to='queued'` AND `from='in_progress'` | `task.reset` | info | app |
| `TASK_STATUS_CHANGED` | `to='paused_quality_floor'` | `task.quality_floor_pause` | warn | app, telegram, chat, approvals |
| `TASK_STATUS_CHANGED` | `to='paused_credits'` | `task.credits_pause` | warn | app, telegram, chat, approvals |

`TASK_FAILED` (separate audit event) stays mapped to `task.failed` with channels `app+telegram+chat`, severity `error`.

Implementation: `notificationDispatcher.js` gains a small splitter that inspects `TASK_STATUS_CHANGED.metadata_json.to` and selects rule.

## 3. Bodies populated via templates

Problem: `processFromAudit()` passes `body: null`. Fix: each rule gets a `body_template` function that formats `{message, metadata}` into a human sentence.

Example:

```js
'TASK_STATUS_CHANGED:started': {
  event_type: 'task.started',
  severity: 'info',
  channels: { app: true },
  title_template: (evt) => `${evt.task_title} — started`,
  body_template: (evt) => `Agent ${evt.specialist} on ${evt.engine}/${evt.model}. Est ${evt.est_duration_min}m, $${evt.est_cost}.`,
}
```

Required metadata keys added to relevant audit log entries so templates have data:

| Audit event | Required metadata | Source |
|---|---|---|
| `TASK_STATUS_CHANGED` | `{task_title, specialist, engine, model, est_duration_min, est_cost}` | decision record at dispatch |
| `DELIVERABLE_CREATED` | `{task_title, stage}` | already present |
| `DELIVERABLE_APPROVED` | `{task_title, approved_by, auto: bool}` | add `approved_by` from caller |
| `GATE_APPROVED` | `{from_stage, to_stage, tasks_completed_count}` | already present except count |
| `TASK_FAILED` | `{task_title, error, attempt, will_retry: bool}` | existing error field |

All templates live in one file: `server/services/notifications/templates.js`. Each rule references a template function; no inline strings.

## 4. Bundling across event types for the same task

Current: bundle key is `${event_type}:${project_id}:${5min_window}`. So 5 different events on the same task → 5 unread rows.

Fix: **task-scoped bundling** within a 5-minute window, by entity:

```
bundle_key = entity_type === 'task'
  ? `task-activity:${entity_id}:${window}`
  : `${event_type}:${project_id || 'global'}:${window}`
```

This collapses all task-level events (started, deliverable-created, completed, etc.) within the window into one bundle on the app surface. Telegram still sends individually if channel=true (simpler; Telegram bundling is a Phase 2 concern).

## 5. Task-level preference scope (new)

Today `notification_preferences.scope ∈ {'global', 'project', 'event_type', 'compound'}`. Add `'task'` and `'compound_task'`.

### 5.1 Schema change (migration 075)

```sql
ALTER TABLE notification_preferences ADD COLUMN task_id TEXT;

-- Composite index for fast lookup
CREATE INDEX idx_notification_prefs_task ON notification_preferences(scope, task_id, event_type);
```

Scope semantics:
- `scope='task'` + `task_id` → applies to all events on that task.
- `scope='compound_task'` + `project_id, task_id, event_type` → most-specific rule.

### 5.2 Resolution cascade (update)

Most-specific wins. Order:

```
compound_task (project + task + event)
  > task (task + event)
    > compound (project + event)
      > project (project)
        > event_type (event)
          > global
```

Existing `resolvePreference()` extended with the two new checks at the top.

### 5.3 Dex primitive (in toolbelt)

New tool:

```
name: 'set_task_notification_rule'
danger_zone: false
input: { task_id, event_types: string[], channels: {app, telegram, chat}, muted: bool }
```

Usage flow: CEO says "only notify me when the wireframe task completes" → Dex parses intent → identifies the wireframe task → calls `set_task_notification_rule({task_id, event_types:['task.completed'], channels:{app:true, telegram:true}})` and mutes other events on that task (`muted: true` on global events for that task_id).

Implementation: the tool writes two preference rows:
- `scope='task', task_id, channels: {all: false}, muted: true` — mutes everything
- `scope='compound_task', task_id, event_type='task.completed', channels: {app:true, telegram:true}, muted: false` — opts back in for this event

Most-specific wins, so the specific event fires and all others are silenced for this task.

## 6. New Phase E events

Added to `NOTIFICATION_RULES`:

| event_type | severity | default channels | Body template |
|---|---|---|---|
| `plan.proposed` | info | app | "Plan for <project>: <n> tasks, est $<cost>, <duration>. Review in chat." |
| `plan.approved` | info | app, chat | "Plan approved. First task starting <when>." |
| `plan.rejected` | info | app | "Plan rejected. No work queued." |
| `plan.materialised` | info | app | "<n> tasks queued in calendar from <time>." |
| `plan.drift` | warn | app, chat | "Plan drift: tier for <task> changed at dispatch (<from> → <to>). Cost est +<delta>." |
| `plan.delayed` | warn | app, chat | "Plan delayed: <task> overran by <delta>m; remaining tasks pushed." |
| `stage.standup` | info | chat | (full standup template from §04 §6) |
| `project.completed` | info | app, telegram, chat | "Project <name> complete. $<cost> over <days>d. Report: <link>." |
| `task.quality_floor_pause` | warn | app, telegram, chat, approvals | "<task> paused: <role> tier below floor. 3 options: approve higher tier / wait / force-run." |
| `task.credits_pause` | warn | app, telegram, chat, approvals | "<task> paused: <provider> out of credits. Next reset: <eta>. 3 options: wait / switch provider / pause project." |
| `task.vetoed_soft` | info | app | "<task> soft-vetoed by <role>: <reason>. Proceeding unless you intervene." |
| `proposal.created_by_dex` | info | app | "Dex filed proposal: <title> (<source>, <type>). Review in Proposals." |
| `proposal.validation_started` | info | app | "Validation started for <proposal> on <provider>/<model>. ETA <min>m." |
| `proposal.validation_completed` | info | app, chat | "Validation complete: <proposal>. Recommendation: <rec>, confidence <c>." |
| `authority.escalation_queued` | warn | app, telegram, approvals | "<tool> needs your approval for <scope>. Reason: <rationale>." |

## 7. Decision record as a first-class receipt

### 7.1 Task card chip

On every task card (list view + detail drawer), a compact chip:

```
[<specialist>] [tier-<N>] [$<cost>] [Why?]
```

`[Why?]` opens a drawer rendering the decision record (§01 §4.3) — signals considered, alternatives rejected, floor evaluation, veto/override if any, confidence.

### 7.2 Activity feed filter

Dex HQ Activity tab gains a filter: **Dex judgment** (showing only events tied to decision records — dispatches, vetoes, overrides, upgrades). Separate from general activity.

### 7.3 Decision tab on task detail

New tab on the task detail sheet: `Decision`. Renders the decision_json with human labels. Shows history if multiple attempts have different decisions.

### 7.4 Dex judgment feed (page-level)

New link in Dex HQ left rail: "Judgment log" — read-only feed of all decisions across all projects. Filterable by specialist, project, veto/override, pinned.

## 8. Time formatting consolidation

(Cross-reference §07 UI parity.) Relevant here: every notification surface (toast, bell dropdown, notification page, activity, approvals) uses the shared `dateTimeFormat.ts` formatter, parameterised with `dex_settings.default_timezone`. This fixes:

- Toast showing 24hr (NotificationToast.tsx:76)
- Activity tab using custom inline `timeAgo()` (ActivityTab.tsx:41-47)
- Approvals tab using custom inline `timeAgo()` (ApprovalsTab.tsx:64-70)

`daily_digest_timezone` is removed (migration 076) — consolidates to one `default_timezone`.

## 9. Telegram delivery hardening

- Retry on transient failure: 3 attempts with 5/15/30s backoff.
- Failure detail persisted: `channels_json.telegram_error` field captures the error string (truncated) so it's debuggable.
- For approval-kind notifications (quality_floor_pause, credits_pause, authority.escalation_queued), retries are aggressive; for info, single attempt.

## 10. Digest adjustments

Daily digest (existing) picks up:
- Count of quality-floor vetoes in the last 24h
- Count of CEO-forced overrides
- Project completions
- Plans materialised vs. completed
- Credits trajectory (pct at midnight vs. now)

Template update in `server/services/digestService.js` (file exists; just extend content).

## 11. Implementation touchpoints

Files touched:

- `server/services/notificationDispatcher.js` — new splitter for TASK_STATUS_CHANGED, extended resolvePreference cascade, updated bundle key logic.
- `server/services/notifications/templates.js` (new) — all body_template functions.
- `server/services/telegramSender.js` — retry logic.
- `server/services/dex/toolRegistry/notifications.js` (new) — `set_task_notification_rule` tool.
- `server/db/migrations/075_notification_prefs_task_scope.sql` — column + index.
- `server/db/migrations/076_dex_settings_phase_e.sql` — removes `daily_digest_timezone`.
- `src/features/dex/components/ActivityTab.tsx` — remove custom `timeAgo`, use shared formatter.
- `src/features/dex/components/ApprovalsTab.tsx` — same.
- `src/components/ui/NotificationToast.tsx` — same.
- `src/features/tasks/TaskCard.tsx` (or wherever) — decision chip + drawer.
- `src/features/dex/components/JudgmentLog.tsx` (new) — page-level feed.

## 12. Acceptance checks

Phase E §05 is done when:

1. A task going `queued → in_progress → in_review → done` produces 3 distinctly-labelled notifications (started, review_pending, completed), none labelled "blocked".
2. Every notification has a non-empty body.
3. Task-level bundling collapses multiple events into one app-surface row.
4. CEO can set "only notify when task X completes" via chat and no other events on task X fire.
5. Quality-floor veto, credits pause, project completion all produce correctly-formatted notifications with working action buttons.
6. Decision record chip on task card opens a drawer showing full record.
7. All four time-surfaces (toast, activity, approvals, notifications page) use shared formatter and respect default_timezone.
8. Digest includes veto + override counts and plan lifecycle summary.

## 13. Resolved decisions

- **Split TASK_STATUS_CHANGED by target status** rather than renaming the one event — preserves existing audit schema.
- **Task-scoped bundling on app surface only** — Telegram sends individually to keep delivery predictable.
- **Decision record has three UI surfaces** (chip, task Decision tab, page-level Judgment log) — different use cases.
- **Consolidate timezone settings** — one `default_timezone`, `daily_digest_timezone` removed.
- **Retry aggressively for approval events, single-attempt for info** — matches blast-radius.

_Last updated: 2026-04-17_
