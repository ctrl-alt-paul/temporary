/**
 * Project-scheduling route — CEO-facing update for the three per-project
 * scheduling knobs surfaced in the Dex HQ Projects tab: reschedule buffer,
 * max reschedule attempts, and slot minutes. Changes here shape the cascade
 * rescheduler's behaviour (slice-1 invariant) and are ledgered so we can
 * audit when scheduling got looser/tighter on a project.
 * Spec: docs/dex/phase-e/slice-02-ui-visibility.md §5 row 4.
 *
 * @module server/routes/projectScheduling
 */
import { getDb } from '../db/sqlite.js'
import { logAudit } from '../repos/auditRepo.js'

const RANGE = {
  reschedule_buffer_min: { min: 1, max: 1440 },
  max_reschedule_attempts: { min: 0, max: 10 },
  // scheduling_slot_min is nullable (null = inherit global dex_settings default)
  scheduling_slot_min: { min: 5, max: 1440, nullable: true },
}

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  router.put('/api/projects/:id/scheduling', (req, res) => {
    const { id } = req.params
    const body = req.body || {}

    const patch = {}
    for (const field of Object.keys(RANGE)) {
      if (!(field in body)) continue
      const result = validateField(field, body[field])
      if (!result.ok) return res.json(400, { error: result.error })
      patch[field] = result.value
    }

    if (Object.keys(patch).length === 0) {
      return res.json(400, { error: 'at least one of reschedule_buffer_min, max_reschedule_attempts, scheduling_slot_min required' })
    }

    const db = getDb()
    const before = db.prepare(
      'SELECT reschedule_buffer_min, max_reschedule_attempts, scheduling_slot_min FROM projects WHERE id = ?',
    ).get(id)
    if (!before) return res.json(404, { error: `project not found: ${id}` })

    const setClauses = Object.keys(patch).map(k => `${k} = ?`).join(', ')
    const values = Object.values(patch)
    db.prepare(`UPDATE projects SET ${setClauses}, updated_at = datetime('now') WHERE id = ?`).run(...values, id)

    const after = db.prepare(
      'SELECT reschedule_buffer_min, max_reschedule_attempts, scheduling_slot_min FROM projects WHERE id = ?',
    ).get(id)

    logAudit(
      'PROJECT_SCHEDULING_UPDATED',
      'project',
      id,
      id,
      `Project scheduling updated: ${Object.keys(patch).join(', ')}`,
      { changed_fields: Object.keys(patch), before, after },
    )

    res.json(200, { scheduling: after })
  })
}

function validateField(field, raw) {
  const spec = RANGE[field]
  if (raw === null) {
    if (!spec.nullable) return { ok: false, error: `${field} cannot be null` }
    return { ok: true, value: null }
  }
  if (!Number.isInteger(raw)) return { ok: false, error: `${field} must be an integer` }
  if (raw < spec.min) return { ok: false, error: `${field} must be >= ${spec.min}` }
  if (raw > spec.max) return { ok: false, error: `${field} must be <= ${spec.max}` }
  return { ok: true, value: raw }
}
