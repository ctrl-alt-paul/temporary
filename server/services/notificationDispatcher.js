/**
 * Notification dispatcher — single chokepoint that projects source events into
 * persistent notification rows. Applies preference resolution (scope cascade),
 * quiet-hours hold, bundling, and routes to app (DB insert) + Telegram (OC CLI)
 * + chat (toolbelt post_message) channels.
 *
 * Two input paths:
 *   1. processFromAudit() — called from logAudit() post-insert hook
 *   2. process() — called directly by EventEmitter subscribers (budget gate, etc.)
 *
 * Spec: docs/dex/06-notifications-rebuild.md §2–8, docs/dex/09b-dispatcher.md
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { sendNotification as sendTelegram } from './telegramSender.js'
import { EventEmitter } from 'node:events'
import { applyTemplate } from './notifications/templates.js'
import { isInQuietHours as _isInQuietHours } from './notifications/quietHoursUtil.js'

export const events = new EventEmitter()
events.setMaxListeners(50)

// ─── Notification rules (spec 06 §5, exhaustive 45-type map) ───────────────

const SEVERITY_ORDER = { info: 0, warn: 1, error: 2, critical: 3 }

/** @type {Record<string, {event_type:string, severity:string, channels:{app?:boolean, telegram?:boolean, chat?:boolean}}>} */
const NOTIFICATION_RULES = {
  'TASK_STARTED':        { event_type: 'task.started',       severity: 'info',     channels: { app: true } },
  'TASK_COMPLETED':      { event_type: 'task.completed',     severity: 'info',     channels: { app: true } },
  'TASK_FAILED':         { event_type: 'task.failed',        severity: 'error',    channels: { app: true, telegram: true } },
  // NOTE (Phase E §05 §2, Gloworm fix): TASK_STATUS_CHANGED is split by
  // target status in processFromAudit() before hitting this map. The
  // unsplit fallback (metadata.to missing) used to fire as 'task.blocked'
  // severity=warn, which painted every queued→in_progress transition as a
  // block. Degrade to a generic low-severity label instead; real status
  // changes always provide metadata.to so they route to the split keys.
  'TASK_STATUS_CHANGED': { event_type: 'task.status_changed', severity: 'info',    channels: {} },
  // Synthetic keys produced by the TASK_STATUS_CHANGED splitter
  'TASK_STATUS_CHANGED:in_progress':        { event_type: 'task.started',         severity: 'info', channels: { app: true } },
  'TASK_STATUS_CHANGED:pending_review':     { event_type: 'task.review_pending',  severity: 'info', channels: { app: true } },
  'TASK_STATUS_CHANGED:review':             { event_type: 'task.review_pending',  severity: 'info', channels: { app: true } },
  'TASK_STATUS_CHANGED:done':               { event_type: 'task.completed',       severity: 'info', channels: { app: true, telegram: true } },
  'TASK_STATUS_CHANGED:blocked':            { event_type: 'task.blocked',         severity: 'warn', channels: { app: true, telegram: true, chat: true } },
  'TASK_STATUS_CHANGED:queued':             { event_type: 'task.reset',           severity: 'info', channels: { app: true } },
  'TASK_STATUS_CHANGED:paused_quality_floor': { event_type: 'task.quality_floor_pause', severity: 'warn', channels: { app: true, telegram: true, chat: true } },
  'TASK_STATUS_CHANGED:paused_credits':     { event_type: 'task.credits_pause',   severity: 'warn', channels: { app: true, telegram: true, chat: true } },
  'TASK_STALLED':        { event_type: 'task.stalled',       severity: 'warn',     channels: { app: true, telegram: true } },
  'TASK_RETRY_AUTO':     { event_type: 'task.retry_auto',    severity: 'info',     channels: { app: true } },
  'TASK_QUALITY_FLOOR_VETO': { event_type: 'task.quality_floor_pause', severity: 'warn', channels: { app: true, telegram: true, chat: true } },
  'TASK_CREDITS_PAUSE':  { event_type: 'task.credits_pause',  severity: 'warn',     channels: { app: true, telegram: true, chat: true } },
  // Phase E §05 §6 — plan lifecycle, stage standup, project completion
  'PLAN_PROPOSED':       { event_type: 'plan.proposed',       severity: 'info',     channels: { app: true } },
  'PLAN_APPROVED':       { event_type: 'plan.approved',       severity: 'info',     channels: { app: true, chat: true } },
  'PLAN_REJECTED':       { event_type: 'plan.rejected',       severity: 'info',     channels: { app: true } },
  'PLAN_MATERIALISED':   { event_type: 'plan.materialised',   severity: 'info',     channels: { app: true, chat: true } },
  'PLAN_RESCHEDULED':    { event_type: 'plan.rescheduled',    severity: 'info',     channels: { app: true, chat: true } },
  'PLAN_DRIFT':          { event_type: 'plan.drift',          severity: 'warn',     channels: { app: true, chat: true } },
  'PLAN_DELAYED':        { event_type: 'plan.delayed',        severity: 'warn',     channels: { app: true, chat: true } },
  'PLAN_PACKED':         { event_type: 'plan.packed',         severity: 'info',     channels: { app: true } },
  // chat channel intentionally omitted — chainFailureService.emitChainPaused
  // already posts a dex-role brief (alternatives table + 4 action buttons) via
  // sessionService.addMessage, which is the single chat surface for this event.
  // Leaving chat:true here would duplicate the message as an assistant-role
  // template with no actions. #019.
  'PLAN_CHAIN_PAUSED':   { event_type: 'plan.chain_paused',   severity: 'warn',     channels: { app: true, telegram: true } },
  'COST_DRIFT':          { event_type: 'cost.drift',          severity: 'warn',     channels: { app: true, chat: true } },
  'STAGE_STANDUP':       { event_type: 'stage.standup',       severity: 'info',     channels: { chat: true } },
  'STAGE_REPORT_POSTED': { event_type: 'stage.report_posted', severity: 'info',     channels: { chat: true } },
  'PROJECT_COMPLETED':   { event_type: 'project.completed',   severity: 'info',     channels: { app: true, telegram: true, chat: true } },
  // Additional specialist + validation events (§05 §6)
  'TASK_VETOED_SOFT':    { event_type: 'task.vetoed_soft',    severity: 'info',     channels: { app: true } },
  'PROPOSAL_VALIDATION_STARTED':   { event_type: 'proposal.validation_started',   severity: 'info', channels: { app: true } },
  'PROPOSAL_VALIDATION_COMPLETED': { event_type: 'proposal.validation_completed', severity: 'info', channels: { app: true, chat: true } },
  'AUTHORITY_ESCALATION_QUEUED':   { event_type: 'authority.escalation_queued',   severity: 'warn', channels: { app: true, telegram: true } },
  'STAGE_ADVANCED':      { event_type: 'pipeline.stage_advanced', severity: 'info', channels: { app: true } },
  'GATE_ADVANCE_REQUESTED': { event_type: 'pipeline.gate_pending', severity: 'warn', channels: { app: true, telegram: true } },
  'GATE_REJECTED':       { event_type: 'pipeline.gate_rejected', severity: 'warn',  channels: { app: true, telegram: true } },
  'PIPELINE_CANCELLED':  { event_type: 'pipeline.cancelled', severity: 'warn',     channels: { app: true, telegram: true } },
  'DELIVERABLE_CREATED': { event_type: 'deliverable.pending_review', severity: 'warn', channels: { app: true, telegram: true } },
  'DELIVERABLE_APPROVED':{ event_type: 'deliverable.approved', severity: 'info',    channels: { app: true } },
  'DELIVERABLE_REJECTED':{ event_type: 'deliverable.rejected', severity: 'warn',    channels: { app: true, telegram: true } },
  'PROPOSAL_CREATED_SCAN':{ event_type: 'proposal.created_by_scan', severity: 'info', channels: { app: true } },
  'PROPOSAL_CREATED_DEX': { event_type: 'proposal.created_by_dex', severity: 'warn', channels: { app: true, telegram: true } },
  'PROPOSAL_APPROVED':   { event_type: 'proposal.approved',  severity: 'info',     channels: { app: true } },
  'PROPOSAL_REJECTED':   { event_type: 'proposal.rejected',  severity: 'info',     channels: { app: true } },
  'TASK_VALIDATION_FAILED':  { event_type: 'validation.failed', severity: 'error',  channels: { app: true, telegram: true } },
  'TASK_VALIDATION_BLOCKED': { event_type: 'validation.blocked', severity: 'warn',  channels: { app: true } },
  'TASK_VALIDATION_PASSED':  { event_type: 'validation.passed', severity: 'info',   channels: {} },
  'BUDGET_WARN':         { event_type: 'budget.warn_70',     severity: 'info',     channels: { app: true } },
  'BUDGET_THROTTLE':     { event_type: 'budget.throttle_85', severity: 'warn',     channels: { app: true, telegram: true } },
  'BUDGET_STOP':         { event_type: 'budget.stop_95',     severity: 'critical', channels: { app: true, telegram: true, chat: true } },
  'BUDGET_GATE_EDITED':  { event_type: 'budget.gate_edited', severity: 'info',     channels: { app: true } },
  'DEX_ESCALATION_HARD': { event_type: 'dex.escalation_hard', severity: 'critical', channels: { app: true, telegram: true, chat: true } },
  'DEX_ESCALATION_SOFT': { event_type: 'dex.escalation_soft', severity: 'warn',    channels: { app: true } },
  'DEX_PLAN_READY':      { event_type: 'dex.plan_ready_for_review', severity: 'warn', channels: { app: true, telegram: true } },
  'DEX_PLAN_APPLIED':    { event_type: 'dex.plan_applied',   severity: 'info',     channels: { app: true } },
  'DEX_CLARIFYING_QUESTION': { event_type: 'dex.clarifying_question', severity: 'warn', channels: { app: true, telegram: true, chat: true } },
  'DEX_REACHED_OUT':     { event_type: 'dex.reached_out',    severity: 'info',     channels: { app: true } },
  'DEX_ACTION_REVERTED': { event_type: 'dex.action_reverted', severity: 'warn',    channels: { app: true } },
  'DEX_ASLEEP':          { event_type: 'dex.asleep',         severity: 'info',     channels: { app: true } },
  'DEX_RESUMED':         { event_type: 'dex.resumed',        severity: 'info',     channels: { app: true } },
  'DEX_TIER_DOWNGRADED': { event_type: 'dex.tier_downgraded', severity: 'info',    channels: { app: true } },
  'DEX_SUBAGENT_FAILURES': { event_type: 'dex.subagent_consecutive_failures', severity: 'warn', channels: { app: true, telegram: true } },
  'DEX_APPROVAL_EXPIRED':{ event_type: 'dex.approval_expired_stale', severity: 'warn', channels: { app: true, telegram: true } },
  'DEX_APPROVAL_RESOLVED':{ event_type: 'dex.approval_resolved', severity: 'info', channels: { app: true } },
  'SESSION_WINDOW_RESET':{ event_type: 'session.window_reset', severity: 'info',   channels: { app: true } },
  'ENGINE_UNAVAILABLE':  { event_type: 'engine.unavailable',  severity: 'warn',    channels: { app: true } },
  'PROVIDER_AUTH_EXPIRED':{ event_type: 'provider.auth_expired', severity: 'error', channels: { app: true, telegram: true } },
  'PROVIDER_FETCH_FAILED':{ event_type: 'provider.fetch_failed_persistent', severity: 'warn', channels: { app: true, telegram: true } },
  'PROVIDER_CREDITS_LOW':{ event_type: 'provider.credits_low', severity: 'warn',   channels: { app: true, telegram: true } },
  'JOB_COMPLETED':       { event_type: 'job.completed',      severity: 'info',     channels: { app: true } },
  'JOB_FAILED':          { event_type: 'job.failed',         severity: 'error',    channels: { app: true, telegram: true } },
  'JOB_SCHEDULE_CONFLICT': { event_type: 'job.schedule_conflict', severity: 'warn', channels: { app: true } },
  'SYSTEM_JOB_COMPLETED':{ event_type: 'system.job_completed', severity: 'info',   channels: { app: true } },
  'SYSTEM_JOB_FAILED':   { event_type: 'system.job_failed',  severity: 'error',    channels: { app: true, telegram: true } },
  'SERVER_RESTARTED':    { event_type: 'system.server_restarted', severity: 'info', channels: { app: true } },
  'DAILY_DIGEST':        { event_type: 'system.daily_digest', severity: 'info',    channels: { app: true, telegram: true } },
  'OS_DEFINITION_REVERTED': { event_type: 'os.definition_reverted', severity: 'warn', channels: { app: true, telegram: true } },
  // L10 — orphan task detector (heartbeat reconcile tick).
  'ORPHAN_TASKS_DETECTED': { event_type: 'orphan.tasks_detected',   severity: 'warn', channels: { app: true, telegram: true } },
  'ORPHAN_RECONCILE_FAILED': { event_type: 'orphan.reconcile_failed', severity: 'warn', channels: { app: true } },
}

// ─── Deep-link templates ───────────────────────────────────────────────────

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

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Process an event into a notification. Called directly by EventEmitter
 * subscribers or by processFromAudit().
 * @param {Object} evt
 * @param {string} evt.event_type      NOTIFICATION_RULES key (e.g. 'TASK_FAILED')
 * @param {string} evt.title
 * @param {string} [evt.body]
 * @param {string} [evt.severity]      override; falls back to rule default
 * @param {string} [evt.project_id]
 * @param {string} [evt.entity_type]
 * @param {string} [evt.entity_id]
 * @param {string} [evt.audit_log_id]
 * @param {Array}  [evt.actions]
 * @param {string} [evt.deep_link]     override; falls back to template
 */
export function process(evt) {
  const rule = NOTIFICATION_RULES[evt.event_type]
  if (!rule) return null

  const severity = evt.severity || rule.severity
  // §05 §5 — task-scoped preferences win when the event is about a specific task
  const taskId = evt.entity_type === 'task' ? evt.entity_id : null
  const pref = resolvePreference(evt.project_id || null, rule.event_type, taskId)

  // Muted check
  if (pref?.muted) return null

  // Severity floor check
  if (pref?.severity_floor && (SEVERITY_ORDER[severity] || 0) < (SEVERITY_ORDER[pref.severity_floor] || 0)) return null

  // Resolve channels — rule defaults overridden by preference
  const prefChannels = safeParse(pref?.channels_json) || {}
  const channels = {
    app: prefChannels.app ?? rule.channels.app ?? false,
    telegram: prefChannels.telegram ?? rule.channels.telegram ?? false,
    chat: rule.channels.chat ?? false,
  }

  // Subscription level override
  if (pref?.subscription_level) {
    if (pref.subscription_level === 'muted') return null
    if (pref.subscription_level === 'silent') channels.telegram = false
    if (pref.subscription_level === 'loud') channels.telegram = true
    // 'normal' uses the defaults above
  }

  // Deep-link
  const deep_link = evt.deep_link || resolveDeepLink(evt)

  // Bundling check. §05 §4: task-scoped collapse — all events on the same
  // task within a 5-minute window become a single app-surface row; other
  // events keep the legacy (event_type, project) key.
  const window = Math.floor(Date.now() / 300000)
  const bundleKey = taskId
    ? `task-activity:${taskId}:${window}`
    : `${rule.event_type}:${evt.project_id || 'global'}:${window}`
  const existingBundle = channels.app ? findExistingBundle(bundleKey) : null

  const id = randomUUID()
  const now = new Date().toISOString()

  // Channel delivery state
  const channelsState = {}
  if (channels.app) channelsState.app = 'delivered'
  if (channels.telegram) channelsState.telegram = 'pending'
  if (channels.chat) channelsState.chat = 'pending'

  // Insert notification row (app channel)
  if (channels.app) {
    getDb().prepare(`
      INSERT INTO notifications (id, event_type, severity, title, body, project_id, entity_type, entity_id,
        audit_log_id, actions_json, channels_json, deep_link, created_at,
        bundled_into, bundle_key, bundle_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, rule.event_type, severity, evt.title, evt.body || null,
      evt.project_id || null, evt.entity_type || null, evt.entity_id || null,
      evt.audit_log_id || null, evt.actions ? JSON.stringify(evt.actions) : null,
      JSON.stringify(channelsState), deep_link, now,
      existingBundle?.id || null, bundleKey, existingBundle ? 0 : 1,
    )

    // Update bundle parent count
    if (existingBundle) {
      getDb().prepare(`UPDATE notifications SET bundle_count = bundle_count + 1 WHERE id = ?`).run(existingBundle.id)
    }
  }

  // Emit for toast (real-time frontend)
  events.emit('notification_created', { id, event_type: rule.event_type, severity, title: evt.title, body: evt.body, deep_link, actions: evt.actions })

  // Legacy bridge — keep old in-memory buffer fed during transition
  import('../utils/notifications.js').then(m => {
    m.emitNotification({ type: rule.event_type, severity, title: evt.title, message: evt.body || evt.title, project_id: evt.project_id })
  }).catch(() => {})

  // Telegram (async, non-blocking)
  if (channels.telegram) {
    deliverTelegram(id, evt, rule, severity, deep_link).catch(err => {
      console.warn('[Dispatcher] Telegram delivery failed:', err.message)
    })
  }

  // Chat channel — post into relevant Dex/project session
  if (channels.chat) {
    deliverChat(id, evt).catch(() => {})
  }

  return id
}

/**
 * Hook called from logAudit() after every audit_log INSERT. Maps audit
 * event_type to notification rules; skips unmapped events silently.
 *
 * Phase E §05 §2 — TASK_STATUS_CHANGED is split by target status so the
 * same underlying audit event surfaces with a tailored label (started /
 * review_pending / completed / blocked / reset / paused_quality_floor /
 * paused_credits). Phase E §05 §3 — a template is applied to populate the
 * body field that was previously hardcoded to null.
 */
export function processFromAudit({ eventType, entityType, entityId, projectId, message, metadata }) {
  // Split TASK_STATUS_CHANGED by target status when metadata.to is present
  let ruleKey = eventType
  if (eventType === 'TASK_STATUS_CHANGED' && metadata?.to) {
    const split = `TASK_STATUS_CHANGED:${metadata.to}`
    if (NOTIFICATION_RULES[split]) ruleKey = split
  }

  if (!NOTIFICATION_RULES[ruleKey]) return null

  const rule = NOTIFICATION_RULES[ruleKey]
  const templated = applyTemplate(rule.event_type, { project_id: projectId, entity_id: entityId, message, metadata })

  // process() looks up by its rules-map key (audit-event-type). ruleKey may be
  // a synthetic 'TASK_STATUS_CHANGED:done' — pass that through so the rule is
  // findable; process() emits rule.event_type (internal notification type) as
  // the stored column value.
  return process({
    event_type: ruleKey,
    title: templated?.title || message || rule.event_type,
    body: templated?.body ?? null,
    project_id: projectId || null,
    entity_type: entityType || null,
    entity_id: entityId || null,
    actions: null,
  })
}

/** Expose rules for testing + introspection. */
export function getRules() { return { ...NOTIFICATION_RULES } }

// ─── Preference resolution ─────────────────────────────────────────────────

/**
 * Phase E §05 §5.2 — resolution cascade extended with task scope:
 *   compound_task (project + task + event)
 *     > task (task + event)
 *       > compound (project + event)
 *         > project
 *           > event_type
 *             > global
 *
 * task_id is passed only when the source event is tied to a specific task
 * (entity_type='task' — see process()). For non-task events, the cascade
 * behaves exactly like the pre-Phase-E version.
 */
function resolvePreference(projectId, eventType, taskId = null) {
  const db = getDb()
  let pref = null

  if (taskId && eventType) {
    pref = db.prepare(
      `SELECT * FROM notification_preferences WHERE scope='compound_task' AND task_id=? AND event_type=?`
    ).get(taskId, eventType)
    if (pref) return pref
  }
  if (taskId) {
    pref = db.prepare(
      `SELECT * FROM notification_preferences WHERE scope='task' AND task_id=?`
    ).get(taskId)
    if (pref) return pref
  }
  if (projectId && eventType) {
    pref = db.prepare(
      `SELECT * FROM notification_preferences WHERE scope='compound' AND project_id=? AND event_type=?`
    ).get(projectId, eventType)
    if (pref) return pref
  }
  if (projectId) {
    pref = db.prepare(
      `SELECT * FROM notification_preferences WHERE scope='project' AND project_id=?`
    ).get(projectId)
    if (pref) return pref
  }
  if (eventType) {
    pref = db.prepare(
      `SELECT * FROM notification_preferences WHERE scope='event_type' AND event_type=?`
    ).get(eventType)
    if (pref) return pref
  }
  return db.prepare(`SELECT * FROM notification_preferences WHERE scope='global' LIMIT 1`).get() || null
}

// ─── Channel delivery ──────────────────────────────────────────────────────

async function deliverTelegram(notifId, evt, rule, severity, deepLink) {
  // Quiet hours check
  const globalPref = getDb().prepare(`SELECT quiet_hours_json FROM notification_preferences WHERE scope='global'`).get()
  const qh = safeParse(globalPref?.quiet_hours_json)
  if (qh && isInQuietHours(qh) && severity !== 'critical') {
    getDb().prepare(`UPDATE notifications SET channels_json = json_set(channels_json, '$.telegram', 'quiet_hours') WHERE id = ?`).run(notifId)
    return
  }

  // Build buttons for actionable notifications (URL-only in Phase C.1)
  let buttons = null
  if (evt.actions && evt.actions.length > 0 && deepLink) {
    const psUrl = (await import('./dex/settingsService.js')).get('ps_public_url', 'https://openclaw-linux-gui.tail14d082.ts.net:9090')
    buttons = [[{ text: '👁 View in PS', url: `${psUrl}${deepLink}` }]]
  }

  const projectName = evt.project_id ? lookupProjectName(evt.project_id) : null
  const result = await sendTelegram({ title: evt.title, body: evt.body, severity, deep_link: deepLink, project_name: projectName, buttons })

  const status = result.ok ? 'delivered' : 'failed'
  getDb().prepare(`UPDATE notifications SET channels_json = json_set(channels_json, '$.telegram', ?) WHERE id = ?`).run(status, notifId)
}

/**
 * Deliver a chat-channel notification via the toolbelt post_message tool and
 * persist the delivery status back onto the notifications row. Mirrors
 * deliverTelegram's pattern so audit can see which chat messages went out.
 *
 * @param {string|null} notifId   notifications.id; null for chat-only rules
 *                                 (e.g. STAGE_STANDUP) that have no row.
 * @param {object} evt            Dispatcher event (title, body, project_id).
 * @param {Function} [invokeFn]   Test seam; defaults to the real toolbelt
 *                                 invoke. Production call site omits this.
 */
export async function deliverChat(notifId, evt, invokeFn = null) {
  let status = 'failed'
  try {
    const invoke = invokeFn || (await import('./dex/toolbelt.js')).invoke
    const result = await invoke('post_message', {
      project_id: evt.project_id || null,
      role: 'assistant',
      content: `${evt.title}\n\n${evt.body || ''}`.trim(),
    }, { actor: 'dex', mode: 'manual', _bypass_gates: true })
    status = result.ok ? 'delivered' : 'failed'
    if (!result.ok) console.warn('[Dispatcher] chat delivery failed:', result.reason, result.error)
  } catch (err) {
    console.warn('[Dispatcher] chat delivery threw:', err.message)
  }
  if (notifId) {
    getDb()
      .prepare(`UPDATE notifications SET channels_json = json_set(channels_json, '$.chat', ?) WHERE id = ?`)
      .run(status, notifId)
  }
}

// ─── Bundling ──────────────────────────────────────────────────────────────

function findExistingBundle(bundleKey) {
  return getDb().prepare(`
    SELECT id, bundle_count FROM notifications
    WHERE bundle_key = ? AND bundled_into IS NULL AND read_at IS NULL
    ORDER BY created_at DESC LIMIT 1
  `).get(bundleKey) || null
}

// ─── Quiet hours ───────────────────────────────────────────────────────────

// Delegated to the shared util (server/services/notifications/quietHoursUtil)
// so telegramSender's last-line-of-defence check evaluates the same way.
const isInQuietHours = _isInQuietHours

/**
 * Release held quiet-hours notifications. Called from heartbeat tick when
 * quiet hours end.
 */
export function releaseQuietHoursHeld() {
  const held = getDb().prepare(`
    SELECT id, title, body, severity, deep_link, project_id, actions_json
    FROM notifications
    WHERE json_extract(channels_json, '$.telegram') = 'quiet_hours'
    LIMIT 50
  `).all()

  if (held.length === 0) return 0

  // Batch into one Telegram message
  const summary = held.map(n => `• ${n.title}`).join('\n')
  sendTelegram({
    title: `${held.length} notification(s) held during quiet hours`,
    body: summary,
    severity: 'info',
  }).then(result => {
    const status = result.ok ? 'delivered' : 'failed'
    for (const n of held) {
      getDb().prepare(`UPDATE notifications SET channels_json = json_set(channels_json, '$.telegram', ?) WHERE id = ?`).run(status, n.id)
    }
  }).catch(() => {})

  return held.length
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function resolveDeepLink(evt) {
  const fn = DEEP_LINKS[evt.entity_type]
  return fn ? fn(evt) : null
}

function lookupProjectName(projectId) {
  try {
    return getDb().prepare('SELECT name FROM projects WHERE id = ?').get(projectId)?.name || null
  } catch { return null }
}

function safeParse(s) { if (!s) return null; try { return JSON.parse(s) } catch { return null } }
