/**
 * Dex Settings routes — read/update the dex_settings KV store.
 * Drives the /dex/settings page (10 tabs, ~37 configurable values).
 * All settings validated against a schema before write.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §9, docs/dex/10b-settings-backend.md
 *
 * @module server/routes/dexSettings
 */
import { randomUUID } from 'node:crypto'
import * as settingsService from '../services/dex/settingsService.js'
import { getDb } from '../db/sqlite.js'

// ─── Schema: defines type + constraints per settings key ─────────────────

const SETTINGS_SCHEMA = {
  // General
  default_autonomy_mode: { type: 'string', enum: ['manual', 'supervised', 'autonomous', 'continuous'] },
  global_concurrency_cap: { type: 'integer', min: 1, max: 20 },
  default_timezone: { type: 'string' },
  // Agents / Dex HQ chat
  dex_chat_engine: { type: 'string', enum: ['openclaw', 'claude-code', 'codex', 'cursor'] },
  dex_chat_model: { type: 'string_or_null' },
  dex_global_project_path: { type: 'string_or_null' },
  // Notifications
  notification_bundle_window_min: { type: 'integer', min: 1, max: 60 },
  notification_poll_unread_sec: { type: 'integer', min: 1, max: 300 },
  notification_poll_full_sec: { type: 'integer', min: 5, max: 600 },
  notification_poll_active_sec: { type: 'integer', min: 1, max: 60 },
  // Escalation
  escalation_routing: { type: 'object' },
  // Heartbeat
  heartbeat_event_poll_sec: { type: 'integer', min: 1, max: 300 },
  heartbeat_stall_scan_min: { type: 'integer', min: 5, max: 1440 },
  heartbeat_reconcile_min: { type: 'integer', min: 1, max: 60 },
  // L10 — orphan reconcile tick knobs
  orphan_reconcile_supervised_cooldown_min: { type: 'integer', min: 1, max: 1440 },
  orphan_reconcile_resurface_h: { type: 'integer', min: 1, max: 168 },
  // Memory
  session_summarisation_threshold: { type: 'integer', min: 1000, max: 200000 },
  notes_compaction_cadence_hours: { type: 'integer', min: 1, max: 168 },
  ledger_retention_days: { type: 'integer', min: 1, max: 365 },
  // Budget
  credits_snapshot_cadence_min: { type: 'integer', min: 1, max: 60 },
  budget_warn_pct: { type: 'integer', min: 1, max: 100 },
  budget_throttle_pct: { type: 'integer', min: 1, max: 100 },
  budget_stop_pct: { type: 'integer', min: 1, max: 100 },
  budget_gate_bootstrap_days: { type: 'integer', min: 1, max: 90 },
  // Personality
  personality_tone: { type: 'string', enum: ['formal', 'casual', 'neutral'] },
  personality_verbosity: { type: 'string', enum: ['terse', 'normal', 'detailed'] },
  personality_proactive: { type: 'string', enum: ['quiet', 'normal', 'chatty'] },
  // Persona
  persona_prompt: { type: 'string_or_null' },
  persona_prompt_history: { type: 'array' },
  // Quiet hours
  quiet_hours_json: { type: 'object_or_null' },
  quiet_hours_critical_override: { type: 'boolean' },
  // Stale credits
  stale_credits_scale_30m: { type: 'integer', min: 1, max: 1440 },
  stale_credits_scale_2h: { type: 'integer', min: 1, max: 1440 },
  // Daily digest
  daily_digest_time: { type: 'string' },
  daily_digest_timezone: { type: 'string' },
  // Runtime (read-only or special)
  dex_state: { type: 'string_or_null' },
  dex_sleep_until: { type: 'string_or_null' },
  toolbelt_shadow: { type: 'boolean' },
  danger_zone_allowlist: { type: 'object' },
  telegram_chat_id: { type: 'string' },
  ps_public_url: { type: 'string' },
}

/**
 * Validate a value against its schema entry.
 * @returns {{ ok: boolean, error?: string }}
 */
function validateValue(key, value) {
  const schema = SETTINGS_SCHEMA[key]
  if (!schema) return { ok: false, error: `unknown setting key: ${key}` }

  const { type } = schema
  if (type === 'string' && typeof value !== 'string') return { ok: false, error: `${key} must be a string` }
  if (type === 'string_or_null' && value !== null && typeof value !== 'string') return { ok: false, error: `${key} must be a string or null` }
  if (type === 'boolean' && typeof value !== 'boolean') return { ok: false, error: `${key} must be a boolean` }
  if (type === 'object' && (value === null || typeof value !== 'object' || Array.isArray(value))) return { ok: false, error: `${key} must be an object` }
  if (type === 'object_or_null' && value !== null && (typeof value !== 'object' || Array.isArray(value))) return { ok: false, error: `${key} must be an object or null` }
  if (type === 'array' && !Array.isArray(value)) return { ok: false, error: `${key} must be an array` }

  if (type === 'integer') {
    if (!Number.isInteger(value)) return { ok: false, error: `${key} must be an integer` }
    if (schema.min != null && value < schema.min) return { ok: false, error: `${key} must be >= ${schema.min}` }
    if (schema.max != null && value > schema.max) return { ok: false, error: `${key} must be <= ${schema.max}` }
  }

  if (schema.enum && !schema.enum.includes(value)) {
    return { ok: false, error: `${key} must be one of: ${schema.enum.join(', ')}` }
  }

  return { ok: true }
}

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // List all settings with schema metadata
  router.get('/api/dex/settings', (_req, res) => {
    const all = settingsService.listAll()
    const withSchema = all.map(item => ({
      ...item,
      schema: SETTINGS_SCHEMA[item.key] || null,
    }))
    res.json(200, { settings: withSchema })
  })

  // Get a single setting
  router.get('/api/dex/settings/:key', (req, res) => {
    const { key } = req.params
    if (!SETTINGS_SCHEMA[key]) return res.json(404, { error: `unknown setting: ${key}` })
    res.json(200, { key, value: settingsService.get(key), schema: SETTINGS_SCHEMA[key] })
  })

  // Update a single setting
  router.put('/api/dex/settings/:key', (req, res) => {
    const { key } = req.params
    const { value } = req.body || {}
    if (value === undefined) return res.json(400, { error: 'value is required in body' })

    const validation = validateValue(key, value)
    if (!validation.ok) return res.json(400, { error: validation.error })

    settingsService.set(key, value)
    res.json(200, { key, value })
  })

  // Bulk update multiple settings
  router.put('/api/dex/settings', (req, res) => {
    const { settings } = req.body || {}
    if (!settings || typeof settings !== 'object') {
      return res.json(400, { error: 'body must contain { settings: { key: value, ... } }' })
    }

    const errors = []
    for (const [key, value] of Object.entries(settings)) {
      const validation = validateValue(key, value)
      if (!validation.ok) errors.push(validation.error)
    }
    if (errors.length > 0) return res.json(400, { error: 'validation_failed', errors })

    for (const [key, value] of Object.entries(settings)) {
      settingsService.set(key, value)
    }
    res.json(200, { ok: true, updated: Object.keys(settings).length })
  })

  // ── Notification event type routing (backed by notification_preferences) ──

  /** List all event-type scoped preferences (per-event channel routing). */
  router.get('/api/dex/notification-routing', (_req, res) => {
    const rows = getDb().prepare(
      "SELECT * FROM notification_preferences WHERE scope = 'event_type' ORDER BY event_type"
    ).all()
    res.json(200, { preferences: rows })
  })

  /** Upsert a per-event-type channel routing preference. */
  router.put('/api/dex/notification-routing/:eventType', (req, res) => {
    const { eventType } = req.params
    const { channels_json, muted } = req.body || {}
    if (!channels_json) return res.json(400, { error: 'channels_json required' })

    const existing = getDb().prepare(
      "SELECT id FROM notification_preferences WHERE scope = 'event_type' AND event_type = ?"
    ).get(eventType)

    if (existing) {
      getDb().prepare(
        "UPDATE notification_preferences SET channels_json = ?, muted = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(JSON.stringify(channels_json), muted ? 1 : 0, existing.id)
    } else {
      const id = randomUUID()
      getDb().prepare(
        "INSERT INTO notification_preferences (id, scope, event_type, channels_json, muted, updated_at) VALUES (?, 'event_type', ?, ?, ?, datetime('now'))"
      ).run(id, eventType, JSON.stringify(channels_json), muted ? 1 : 0)
    }

    res.json(200, { ok: true })
  })

  // ── Notification project-scope preferences (Phase 2 Notifications pill) ──
  //
  // Writes notification_preferences rows with scope='project'. Existing
  // `resolvePreference` cascade at notificationDispatcher.js:321-325 already
  // consults these rows; P2a adds only the write path (Decision A2).
  //
  // Mode selectors in the UI map to channels_json bundles via
  // src/services/NotificationPreferencesService.ts#modeToChannels.

  /** Read the single per-project preference row (or null). */
  router.get('/api/dex/notification-preferences/project/:projectId', (req, res) => {
    const row = getDb().prepare(
      "SELECT * FROM notification_preferences WHERE scope = 'project' AND project_id = ?"
    ).get(req.params.projectId)
    if (!row) return res.json(200, { preference: null })
    let channels
    try { channels = JSON.parse(row.channels_json) } catch { channels = {} }
    res.json(200, { preference: { ...row, channels_json: channels } })
  })

  /** Idempotent upsert of the per-project preference row. */
  router.put('/api/dex/notification-preferences/project/:projectId', (req, res) => {
    const { projectId } = req.params
    const { channels_json, muted, severity_floor, subscription_level, quiet_hours_json } = req.body || {}
    if (!channels_json || typeof channels_json !== 'object') {
      return res.json(400, { error: 'channels_json required (object)' })
    }

    const existing = getDb().prepare(
      "SELECT id FROM notification_preferences WHERE scope = 'project' AND project_id = ?"
    ).get(projectId)

    const channelsStr = JSON.stringify(channels_json)
    const mutedFlag = muted ? 1 : 0
    const severity = severity_floor ?? null
    const subscription = subscription_level ?? null
    const quietHours = quiet_hours_json ? JSON.stringify(quiet_hours_json) : null

    if (existing) {
      getDb().prepare(
        "UPDATE notification_preferences SET channels_json = ?, muted = ?, severity_floor = ?, subscription_level = ?, quiet_hours_json = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(channelsStr, mutedFlag, severity, subscription, quietHours, existing.id)
    } else {
      getDb().prepare(
        "INSERT INTO notification_preferences (id, scope, project_id, channels_json, muted, severity_floor, subscription_level, quiet_hours_json, updated_at) VALUES (?, 'project', ?, ?, ?, ?, ?, ?, datetime('now'))"
      ).run(randomUUID(), projectId, channelsStr, mutedFlag, severity, subscription, quietHours)
    }

    res.json(200, { ok: true })
  })
}
