/**
 * Workflow presets — 4 CEO-locked bundles (Production / Smoke / Background /
 * Off-hours). Values live in `dex_settings.workflow_presets` (seeded via
 * migration 095); `PRESET_DEFAULTS` below is the hardcoded fallback for
 * fresh DBs or tests.
 *
 * Engine pins deliberately excluded — workflow mode and engine choice are
 * orthogonal per-project decisions.
 *
 * `applyPreset(projectId, name)` is a best-effort orchestrator: each step
 * runs independently; a failure logs the partial state in `PRESET_PARTIAL`
 * but preceding successful writes stay committed. Idempotent — every inner
 * call is an upsert, so re-applying yields the same final state. The ledger
 * event is the rollback anchor.
 *
 * Spec: docs/dex/phase-2-projects-settings/04-presets.md.
 * @module server/services/dex/workflowPresets
 */
import { randomUUID } from 'node:crypto'
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../repos/auditRepo.js'
import * as settingsService from './settingsService.js'
import * as projectService from '../projectService.js'
import { updateStageSettings } from '../stageSettingsService.js'
import { upsertByCompositeKey } from './authorityService.js'

const SETTABLE_STAGES = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
export const VALID_PRESETS = ['production', 'smoke', 'background', 'off-hours']

/**
 * Channel bundles matching src/services/NotificationPreferencesService.ts#modeToChannels.
 * Kept in sync with that file — both encode the Decision A2 contract.
 */
const CHANNELS = {
  notify_auto_proceed:  { app: true, telegram: true,  chat: true  },
  pause_on_issue:       { app: true, telegram: false, chat: true  },
  silent_auto_proceed:  { app: true, telegram: false, chat: false },
}

/**
 * Hardcoded fallback used when `dex_settings.workflow_presets` is missing
 * (fresh DB, tests without migration 095 applied, or CEO deletion). The
 * seeded JSON matches these values exactly — keep in sync on future edits.
 */
export const PRESET_DEFAULTS = {
  production: {
    autonomy: 'manual',
    stage_approval: 'manual',
    qa_routing_test: 'pause',
    wireframe_design: 'manual',
    auto_run_qa_fixes: 'escalate',
    timeout: { enabled: true, minutes: 60 },
    auto_retry: { enabled: true, max: 2 },
    notification_mode: 'notify_auto_proceed',
    reports_mode: 'final_only',
    qa_block_mode: 'pause_until_authority',
  },
  smoke: {
    autonomy: 'autonomous',
    stage_approval: 'auto',
    qa_routing_test: 'auto',
    wireframe_design: 'auto',
    auto_run_qa_fixes: 'auto',
    timeout: { enabled: true, minutes: 45 },
    auto_retry: { enabled: true, max: 2 },
    notification_mode: 'silent_auto_proceed',
    reports_mode: 'every_stage',
    qa_block_mode: 'auto_fix',
  },
  background: {
    autonomy: 'autonomous',
    stage_approval: 'auto',
    qa_routing_all: 'auto',
    timeout: { enabled: true, minutes: 240 },
    auto_retry: { enabled: true, max: 3 },
    notification_mode: 'pause_on_issue',
    reports_mode: 'final_only',
    qa_block_mode: 'auto_fix',
  },
  'off-hours': {
    autonomy: 'continuous',
    stage_approval: 'auto',
    qa_routing_all: 'auto',
    timeout: { enabled: true, minutes: 480 },
    auto_retry: { enabled: true, max: 3 },
    notification_mode: 'pause_on_issue',
    reports_mode: 'final_only',
    qa_block_mode: 'auto_fix',
  },
}

/** Read the 4 bundles from dex_settings, falling back to PRESET_DEFAULTS. */
export function getPresets() {
  return settingsService.get('workflow_presets') ?? PRESET_DEFAULTS
}

/** Read a single bundle by name, or null if not present. */
export function getPreset(name) {
  const all = getPresets()
  return all[name] ?? null
}

/**
 * Apply a preset to a project. Returns a result object describing which steps
 * succeeded + which failed; ledgers `PRESET_APPLIED` (no failures) or
 * `PRESET_PARTIAL` (any failure).
 *
 * @param {string} projectId
 * @param {'production'|'smoke'|'background'|'off-hours'} name
 * @returns {{ok: boolean, partial: boolean, audit_id: string|null, applied: string[], failed: {step: string, error: string}[]}}
 */
export function applyPreset(projectId, name) {
  if (!VALID_PRESETS.includes(name)) {
    throw new Error(`Unknown preset: ${name}. Valid: ${VALID_PRESETS.join(', ')}`)
  }
  const preset = getPreset(name)
  if (!preset) throw new Error(`Preset "${name}" not found in dex_settings or defaults`)

  const applied = []
  const failed = []

  // 1. Stage settings — single upsert covering every stage the preset
  //    touches. updateStageSettings already handles partial + multi-stage input.
  try {
    const stageUpdates = {}
    for (const stage of SETTABLE_STAGES) {
      const patch = {}
      if (preset.stage_approval) patch.approval_mode = preset.stage_approval
      if (preset.qa_routing_all) patch.qa_bug_routing = preset.qa_routing_all
      else if (preset.qa_routing_test && stage === 'test') patch.qa_bug_routing = preset.qa_routing_test
      if (preset.wireframe_design && stage === 'design') patch.wireframe_mode = preset.wireframe_design
      if (Object.keys(patch).length > 0) stageUpdates[stage] = patch
    }
    if (Object.keys(stageUpdates).length > 0) {
      updateStageSettings(projectId, stageUpdates)
      applied.push('stage_settings')
    }
  } catch (err) {
    failed.push({ step: 'stage_settings', error: err.message })
  }

  // 2. Project row — mode columns + autonomy + execution settings.
  //    set_autonomy_mode tool is a pure UPDATE (verified Ultraplan
  //    2026-04-22) so direct SQL is safe; keeps the preset ledger the
  //    single source of truth for this change.
  try {
    const patch = {}
    if (preset.reports_mode) patch.reports_mode = preset.reports_mode
    if (preset.qa_block_mode) patch.qa_block_mode = preset.qa_block_mode
    if (Object.keys(patch).length > 0) {
      projectService.updateProject(projectId, patch)
    }
    if (preset.autonomy) {
      getDb().prepare(
        "UPDATE projects SET dex_autonomy_mode = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(preset.autonomy, projectId)
    }
    if (preset.timeout || preset.auto_retry) {
      const execPatch = {}
      if (preset.timeout) {
        execPatch.timeout_enabled = preset.timeout.enabled
        execPatch.timeout_minutes = preset.timeout.minutes
      }
      if (preset.auto_retry) {
        execPatch.auto_retry_enabled = preset.auto_retry.enabled
        execPatch.auto_retry_max = preset.auto_retry.max
      }
      projectService.updateExecutionSettings(projectId, execPatch)
    }
    applied.push('project_patch')
  } catch (err) {
    failed.push({ step: 'project_patch', error: err.message })
  }

  // 3. Authority rule — auto_run_qa_fixes (only when preset specifies it).
  //    Background + Off-hours leave this untouched per the locked design.
  if (preset.auto_run_qa_fixes) {
    try {
      upsertByCompositeKey({
        scope: 'project',
        project_id: projectId,
        role: 'dex',
        action: 'auto_run_qa_fixes',
        resolution: preset.auto_run_qa_fixes,
        created_by: 'ceo',
        rationale: `Preset: ${name}`,
      })
      applied.push('authority_rule')
    } catch (err) {
      failed.push({ step: 'authority_rule', error: err.message })
    }
  }

  // 4. Notification preferences — scope='project' upsert. Mirrors the
  //    pattern in server/routes/dexSettings.js:206-234 (same write path
  //    the P2a Notifications pill uses).
  if (preset.notification_mode) {
    try {
      const channels = CHANNELS[preset.notification_mode]
      if (!channels) throw new Error(`Unknown notification_mode: ${preset.notification_mode}`)
      const db = getDb()
      const existing = db.prepare(
        "SELECT id FROM notification_preferences WHERE scope='project' AND project_id=?"
      ).get(projectId)
      const channelsStr = JSON.stringify(channels)
      if (existing) {
        db.prepare(
          "UPDATE notification_preferences SET channels_json=?, muted=0, updated_at=datetime('now') WHERE id=?"
        ).run(channelsStr, existing.id)
      } else {
        db.prepare(
          "INSERT INTO notification_preferences (id, scope, project_id, channels_json, muted, updated_at) VALUES (?, 'project', ?, ?, 0, datetime('now'))"
        ).run(randomUUID(), projectId, channelsStr)
      }
      applied.push('notification_preferences')
    } catch (err) {
      failed.push({ step: 'notification_preferences', error: err.message })
    }
  }

  // 5. Ledger. auditRepo.logAudit handles the INSERT uniformly. We then
  //    re-read the latest row so the client can reference the audit id
  //    from the banner. PRESET_APPLIED / PRESET_PARTIAL are ledger-only
  //    (no NOTIFICATION_RULES entry — matches AUTHORITY_RULE_UPSERTED).
  const partial = failed.length > 0
  const eventType = partial ? 'PRESET_PARTIAL' : 'PRESET_APPLIED'
  const message = `Preset ${name} ${partial ? 'partially applied' : 'applied'} — ${applied.length} step(s) succeeded, ${failed.length} failed`
  logAudit(eventType, 'project', projectId, projectId, message, { preset: name, applied, failed })

  const auditRow = getDb().prepare(
    "SELECT id FROM audit_log WHERE project_id = ? AND event_type = ? ORDER BY created_at DESC, id DESC LIMIT 1"
  ).get(projectId, eventType)

  return { ok: !partial, partial, audit_id: auditRow?.id ?? null, applied, failed }
}
