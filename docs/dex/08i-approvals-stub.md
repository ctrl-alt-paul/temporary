# 08i — Approvals Stub

**Scope:** Phase B needs a working approvals surface — somewhere for "Danger Zone action queued", "budget stop triggered", "sub-agent escalation" items to land so the CEO can see and resolve them. Spec 06 builds the full notifications-backed system; spec 02 builds the Dex HQ Approvals tab. Phase B ships a minimal bridge: a persistent approvals store that cleanly upgrades to spec 06's model when it arrives.

---

## 1. Approach: audit_log rows, not a new table

Rather than introduce `dex_approvals` as a distinct table, approvals are flagged rows in `audit_log` with:

- `event_type = 'dex_approval_queued'`
- `tool_name = <target tool>`
- `severity = 'warn' | 'danger' | 'critical'`
- `output_json = { status: 'pending', reason, target_tool_input, queued_by, queued_at, resolved_at?, resolution? }`
- `pinned = 1` (survives retention pruning while pending)

When resolved, the row's `output_json.status` flips to `'approved' | 'rejected' | 'expired'`, and a separate `dex_approval_resolved` ledger row is written whose `parent_action_id` points at the queued row. Resolving invokes the target tool via the toolbelt (approve path) or does nothing (reject path) — either way ledgered.

This matches spec 06's direction ("approvals are notifications with actions") without requiring the full `notifications` table.

## 2. Routes

`server/routes/dexApprovals.js`:

- `GET /api/dex/approvals?status=pending&project_id=` — lists queued/resolved
- `POST /api/dex/approvals/:id/approve` — resolves as approved, invokes target tool
- `POST /api/dex/approvals/:id/reject` — resolves as rejected, no tool invocation
- `POST /api/dex/approvals/:id/defer` — `{ hours }` — pushes `snooze_until` on the row; doesn't resolve

## 3. Enqueue flow

From toolbelt wrapper (08c §6):

```js
// when a gate blocks with approve-first action:
const approvalId = await approvals.enqueue({
  actor: ctx.actor,
  target_tool: toolName,
  target_input: input,
  project_id: ctx.projectId,
  session_id: ctx.sessionId,
  parent_action_id: ctx.parentActionId,
  reason,           // 'danger_zone' | 'budget_stop' | 'budget_throttle' | 'subagent_escalation' | 'send_back_stage'
  severity,         // 'warn' | 'danger' | 'critical'
  expires_at,       // now + 24h default; 'send_back_stage' gets 7 days
})
return { ok: false, reason, queued_approval_id: approvalId }
```

`approvals.enqueue()` writes the flagged audit_log row, returns its id. Also emits a `dex.escalation_*` event for notification dispatch (Phase B stub = writes a row in the legacy `server/utils/notifications.js` in-memory buffer for the bell icon; when spec 06 lands, swap to the dispatcher).

## 4. Resolution flow

```js
// POST /api/dex/approvals/:id/approve
const approval = await approvalsRepo.findPending(id)
if (!approval) return { ok: false, error: 'not_found_or_resolved' }
if (now > approval.expires_at) {
  await approvalsRepo.markExpired(id)
  return { ok: false, error: 'expired' }
}

// invoke the target tool, bypassing gates (approval IS the gate)
const result = await toolbelt.invoke(approval.target_tool, approval.target_input, {
  actor: 'ceo',                          // resolution always acts as CEO
  parentActionId: approval.id,           // link result back to approval
  sessionId: approval.session_id,
  projectId: approval.project_id,
  mode: 'manual',                        // disables gates
  _bypass_gates: true,
})

await approvalsRepo.markResolved(id, { status: 'approved', resolved_at: now, resolution_action_id: result.actionId })
return { ok: true, result }
```

`_bypass_gates: true` is a private flag the wrapper respects only when invoked via the approval-resolution path. Spec 04 §5 says approvals are the gate's output — re-gating the same call would loop forever.

Reject flow is simpler: just update status, write the resolve row, no toolbelt call.

## 5. Expiry escalation

Per spec 06 §5.7: approvals that sit past deadlines re-notify.

- At 1h unresolved: `dex.approval_expired_stale` notification (soft reminder)
- At 4h: same event at `warn` severity
- At 24h (or the approval's `expires_at`, whichever earlier): auto-`expired` with a final notification

Phase B implementation: a cron tick in `schedulerService` that runs every 15 min, queries pending approvals, emits reminder notifications at the boundaries, and marks expired ones.

## 6. UI surface (Phase B minimal)

`/dex/approvals` page — a plain list:

- Table: severity · target tool · reason · project · queued · expires · [Approve] [Reject] [Defer 1h]
- Click row → drawer showing target input JSON, entity context, links to related ledger rows

When Phase B.2 (Dex HQ) lands, this becomes the Approvals tab's backing data with richer rendering.

## 7. Notification emission (stub)

Until spec 06 lands, approval enqueue/resolve events call `server/utils/notifications.js` (existing 50-item buffer) with a hand-formatted message. The bell icon polls this buffer at 30s. Good enough for Phase B.

Telegram: not wired. Spec 06 §15 owns that. Phase B approvals are PS-UI-only.

When spec 06 ships, find-and-replace the `emitNotification` calls with `dispatcher.process()` calls — event-type mapping already aligned in spec 06 §5.7.

## 8. Repo shape

`server/repos/dexApprovalsRepo.js` — thin layer around audit_log queries:

```js
export function findPending(id)                // id + status='pending' + not expired
export function listPending(filter)            // with optional project_id, severity, reason
export function markResolved(id, patch)        // flips status, writes related resolve row
export function markExpired(id)
export function setSnoozeUntil(id, hours)
```

Service: `server/services/dex/approvalsService.js` — thin, mostly delegates.

## 9. Tests

- Enqueue flow: trigger a danger-zone tool in supervised mode, verify approval row written, verify toolbelt returned `queued_approval_id`.
- Approve path: resolve approval, verify target tool invoked, verify resolve row written with correct parent.
- Reject path: resolve with reject, verify no target-tool invocation, verify row status updated.
- Bypass gate: set `_bypass_gates: true` in ctx, verify danger-zone/budget gates skipped.
- Expiry: set expires_at to 1s ago, call approve, expect 'expired' error.
- Defer: snooze 1h, verify row not returned in `listPending({ status: 'pending' })` until time passes (requires `WHERE snooze_until < now` filter).

## 10. Upgrade to spec 06 (tracking)

When notifications rebuild (spec 06) lands, migration from this stub is straightforward:

1. `dispatcher.process()` replaces `emitNotification` calls.
2. Approval rows continue to live in audit_log with the same shape — no migration of stored data.
3. UI moves from `/dex/approvals` into the Dex HQ Approvals tab (spec 02), or a full notifications-center filter picks up `event_type = 'dex_approval_queued'` rows. Both read the same data.
4. Telegram delivery unblocks (spec 06 §15).

Nothing in Phase B's data model gets thrown away.

## 11. Out of scope

- Rich approval text rendering (diff views, cost estimates). Phase C.
- Multi-step approvals (one CEO resolves part, another resolves the rest). Deferred.
- Auto-approve rules ("auto-approve Knox's retries under $1"). Phase C.
