# 09h — Dispatcher Integration

**Scope:** Wire the notification dispatcher (09b) into every existing event source so the 45 event types from spec 06 §5 actually produce notifications.

---

## 1. Integration strategy

Two paths:
- **Audit-log post-insert hook:** wrap `logAudit()` in `server/utils/audit.js` to call `dispatcher.process()` after every INSERT. The dispatcher checks event_type against spec 06 §5 rules and decides whether to create a notification.
- **EventEmitter listeners:** subscribe to in-process events from services that don't always write audit_log (budget gate transitions, heartbeat state changes, credits fetch failures).

## 2. Audit-log hook

Modify `logAudit()` to call dispatcher after the INSERT:

```js
export function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = {}) {
  // ... existing INSERT ...
  
  // Phase C: project to notifications if event_type is in the taxonomy
  try { dispatcher.processFromAudit({ eventType, entityType, entityId, projectId, message, metadata }) }
  catch { /* non-fatal — notification failure must never break the source event */ }
}
```

## 3. EventEmitter subscriptions

Wire in `server/index.js` or a dedicated `notificationWiring.js`:

```js
budgetGateService.onStateChange(evt => dispatcher.process({
  event_type: `budget.${evt.new_severity === 'stop' ? 'stop_95' : evt.new_severity === 'throttle' ? 'throttle_85' : 'warn_70'}`,
  severity: evt.new_severity === 'stop' ? 'critical' : evt.new_severity === 'throttle' ? 'warn' : 'info',
  title: `Budget ${evt.new_severity}: ${evt.dimension} ${evt.period}`,
  ...
}))
```

## 4. Event type → notification mapping (exhaustive)

Per spec 06 §5, 45 event types across 11 categories. Full NOTIFICATION_RULES map:

```js
const NOTIFICATION_RULES = {
  // §5.1 Tasks
  'TASK_STARTED':        { event_type: 'task.started',       severity: 'info',     channels: { app: true } },
  'TASK_COMPLETED':      { event_type: 'task.completed',     severity: 'info',     channels: { app: true } },
  'TASK_FAILED':         { event_type: 'task.failed',        severity: 'error',    channels: { app: true, telegram: true } },
  'TASK_BLOCKED':        { event_type: 'task.blocked',       severity: 'warn',     channels: { app: true } },
  'TASK_STALLED':        { event_type: 'task.stalled',       severity: 'warn',     channels: { app: true, telegram: true } },
  'TASK_RETRY_AUTO':     { event_type: 'task.retry_auto',    severity: 'info',     channels: { app: true } },

  // §5.2 Pipelines
  'STAGE_ADVANCED':      { event_type: 'pipeline.stage_advanced', severity: 'info', channels: { app: true } },
  'GATE_ADVANCE_REQUESTED': { event_type: 'pipeline.gate_pending', severity: 'warn', channels: { app: true, telegram: true } },
  'GATE_REJECTED':       { event_type: 'pipeline.gate_rejected',  severity: 'warn', channels: { app: true, telegram: true } },
  'PIPELINE_CANCELLED':  { event_type: 'pipeline.cancelled',      severity: 'warn', channels: { app: true, telegram: true } },

  // §5.3 Deliverables
  'DELIVERABLE_CREATED': { event_type: 'deliverable.pending_review', severity: 'warn', channels: { app: true, telegram: true } },
  'DELIVERABLE_APPROVED':{ event_type: 'deliverable.approved',      severity: 'info', channels: { app: true } },
  'DELIVERABLE_REJECTED':{ event_type: 'deliverable.rejected',      severity: 'warn', channels: { app: true, telegram: true } },

  // §5.4 Proposals
  'PROPOSAL_CREATED_SCAN':{ event_type: 'proposal.created_by_scan', severity: 'info', channels: { app: true } },
  'PROPOSAL_CREATED_DEX': { event_type: 'proposal.created_by_dex',  severity: 'warn', channels: { app: true, telegram: true } },
  'PROPOSAL_APPROVED':   { event_type: 'proposal.approved',         severity: 'info', channels: { app: true } },
  'PROPOSAL_REJECTED':   { event_type: 'proposal.rejected',         severity: 'info', channels: { app: true } },

  // §5.5 Validation
  'TASK_VALIDATION_FAILED':  { event_type: 'validation.failed',  severity: 'error', channels: { app: true, telegram: true } },
  'TASK_VALIDATION_BLOCKED': { event_type: 'validation.blocked', severity: 'warn',  channels: { app: true } },
  'TASK_VALIDATION_PASSED':  { event_type: 'validation.passed',  severity: 'info',  channels: {} }, // audit-only

  // §5.6 Budget (from budgetGateService EventEmitter)
  'BUDGET_WARN':         { event_type: 'budget.warn_70',     severity: 'info',     channels: { app: true } },
  'BUDGET_THROTTLE':     { event_type: 'budget.throttle_85', severity: 'warn',     channels: { app: true, telegram: true } },
  'BUDGET_STOP':         { event_type: 'budget.stop_95',     severity: 'critical', channels: { app: true, telegram: true, chat: true } },
  'BUDGET_GATE_EDITED':  { event_type: 'budget.gate_edited', severity: 'info',     channels: { app: true } },

  // §5.7 Dex
  'DEX_ESCALATION_HARD':     { event_type: 'dex.escalation_hard',     severity: 'critical', channels: { app: true, telegram: true, chat: true } },
  'DEX_ESCALATION_SOFT':     { event_type: 'dex.escalation_soft',     severity: 'warn',     channels: { app: true } },
  'DEX_PLAN_READY':          { event_type: 'dex.plan_ready_for_review', severity: 'warn',   channels: { app: true, telegram: true } },
  'DEX_PLAN_APPLIED':        { event_type: 'dex.plan_applied',        severity: 'info',     channels: { app: true } },
  'DEX_CLARIFYING_QUESTION': { event_type: 'dex.clarifying_question', severity: 'warn',     channels: { app: true, telegram: true, chat: true } },
  'DEX_REACHED_OUT':         { event_type: 'dex.reached_out',         severity: 'info',     channels: { app: true } },
  'DEX_ACTION_REVERTED':     { event_type: 'dex.action_reverted',     severity: 'warn',     channels: { app: true } },
  'DEX_ASLEEP':              { event_type: 'dex.asleep',              severity: 'info',     channels: { app: true } },
  'DEX_RESUMED':             { event_type: 'dex.resumed',             severity: 'info',     channels: { app: true } },
  'DEX_TIER_DOWNGRADED':     { event_type: 'dex.tier_downgraded',     severity: 'info',     channels: { app: true } },
  'DEX_SUBAGENT_FAILURES':   { event_type: 'dex.subagent_consecutive_failures', severity: 'warn', channels: { app: true, telegram: true } },
  'DEX_APPROVAL_EXPIRED':    { event_type: 'dex.approval_expired_stale', severity: 'warn',  channels: { app: true, telegram: true } },
  'DEX_APPROVAL_RESOLVED':   { event_type: 'dex.approval_resolved',  severity: 'info',     channels: { app: true } },

  // §5.8 Sessions & engines
  'SESSION_WINDOW_RESET':    { event_type: 'session.window_reset',    severity: 'info',  channels: { app: true } },
  'ENGINE_UNAVAILABLE':      { event_type: 'engine.unavailable',      severity: 'warn',  channels: { app: true } },

  // §5.9 Provider / credits
  'PROVIDER_AUTH_EXPIRED':   { event_type: 'provider.auth_expired',   severity: 'error', channels: { app: true, telegram: true } },
  'PROVIDER_FETCH_FAILED':   { event_type: 'provider.fetch_failed_persistent', severity: 'warn', channels: { app: true, telegram: true } },
  'PROVIDER_CREDITS_LOW':    { event_type: 'provider.credits_low',    severity: 'warn',  channels: { app: true, telegram: true } },

  // §5.10 Jobs
  'JOB_COMPLETED':           { event_type: 'job.completed',           severity: 'info',  channels: { app: true } },
  'JOB_FAILED':              { event_type: 'job.failed',              severity: 'error', channels: { app: true, telegram: true } },
  'JOB_SCHEDULE_CONFLICT':   { event_type: 'job.schedule_conflict',   severity: 'warn',  channels: { app: true } },

  // §5.11 System / OS
  'SYSTEM_JOB_COMPLETED':    { event_type: 'system.job_completed',    severity: 'info',  channels: { app: true } },
  'SYSTEM_JOB_FAILED':       { event_type: 'system.job_failed',       severity: 'error', channels: { app: true, telegram: true } },
  'SERVER_RESTARTED':        { event_type: 'system.server_restarted', severity: 'info',  channels: { app: true } },
  'DAILY_DIGEST':            { event_type: 'system.daily_digest',     severity: 'info',  channels: { app: true, telegram: true } },
  'OS_DEFINITION_REVERTED':  { event_type: 'os.definition_reverted',  severity: 'warn',  channels: { app: true, telegram: true } },
}
```

Only mapped event types produce notifications. Unmapped events (internal bookkeeping) are silently skipped. The `chat` channel means `toolbelt.invoke('post_message', ...)` into the relevant Dex session — see 09b §6.

## 5. All event source wiring

Beyond the audit-log hook, these services emit events the dispatcher subscribes to via EventEmitter:

| Service | Event | Maps to |
|---|---|---|
| `budgetGateService` | `budget_gate_state_changed` | budget.warn_70 / throttle_85 / stop_95 |
| `heartbeatService` | (already writes via audit_log) | task.stalled, dex.* |
| `creditsSnapshotWriter` | fetch_ok=0 rows | provider.fetch_failed_persistent (when >1h) |
| `taskRunnerService` | SSE `task_started/completed/failed` | task.started/completed/failed |
| `pipelineExecutor` | stage advance + gate events | pipeline.stage_advanced, pipeline.gate_pending |
| `gateService` | `logAudit('GATE_*')` | pipeline.gate_pending/rejected |
| `schedulerService` | job completion/failure | job.completed, job.failed |
| `osPublishService` | definition published/reverted | os.definition_reverted |
| `approvalsService` | approval expired/resolved | dex.approval_expired_stale, dex.approval_resolved |

Most of these already call `logAudit()` — the audit-log hook catches them. The EventEmitter path is only for events that DON'T go through `logAudit()` (budget gate transitions, credits fetch failures).

## 6. Legacy buffer bridge

During transition, `emitNotification()` in `server/utils/notifications.js` continues to work. The dispatcher also calls `emitNotification()` so the old bell dropdown sees events. After the frontend migrates to the new polling hook, the bridge is removed.

## 6. Backwards compatibility

- Existing `GET /api/notifications` route (legacy buffer) stays alive until the frontend is fully migrated.
- New routes live at the same path but with different query params (`?since=`, `?severity=`, etc.) — the presence of these params routes to the new handler; absence falls back to legacy.
- After migration: remove legacy route + buffer + bridge.

## 7. Testing

- Unit: each NOTIFICATION_RULES mapping produces the right notification shape.
- Integration: call `logAudit('TASK_FAILED', ...)` → verify a notification row exists with severity=error + telegram channel attempted.
- Budget event: emit `budget_gate_state_changed` → verify notification row.
- Preference override: set project subscription_level='muted' → verify no notification created for that project's events.
