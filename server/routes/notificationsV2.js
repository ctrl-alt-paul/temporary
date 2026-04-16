/**
 * Notification routes v2 — persistent DB-backed notifications replacing the
 * 50-item in-memory buffer. Adaptive polling: 5s unread-count + 30s full list.
 * The legacy route file (notifications.js) stays alive during frontend migration.
 *
 * Spec: docs/dex/09d-api-routes.md
 * @module server/routes/notificationsV2
 */
import { getDb } from '../db/sqlite.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // ── List (paginated, filtered) ────────────────────────────────────────
  router.get('/api/v2/notifications', (req, res) => {
    const db = getDb()
    const where = []
    const params = []

    if (req.query.severity) { where.push('severity = ?'); params.push(req.query.severity) }
    if (req.query.project_id) { where.push('project_id = ?'); params.push(req.query.project_id) }
    if (req.query.type) { where.push('event_type LIKE ?'); params.push(`${req.query.type}%`) }
    if (req.query.unread === 'true') { where.push('read_at IS NULL') }
    if (req.query.since) { where.push('created_at > ?'); params.push(req.query.since) }
    if (req.query.search) {
      where.push('(title LIKE ? OR body LIKE ?)')
      params.push(`%${req.query.search}%`, `%${req.query.search}%`)
    }
    if (req.query.archived !== 'true') { where.push('archived_at IS NULL') }
    where.push('bundled_into IS NULL')

    const limit = Math.min(Number(req.query.limit) || 50, 200)
    const sql = `SELECT * FROM notifications ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT ?`
    const rows = db.prepare(sql).all(...params, limit)
    res.json(200, { notifications: rows })
  })

  // ── Unread count (tiny payload, polled at 5s) ─────────────────────────
  router.get('/api/v2/notifications/unread-count', (_req, res) => {
    const db = getDb()
    const counts = db.prepare(`
      SELECT severity, COUNT(*) as n FROM notifications
      WHERE read_at IS NULL AND archived_at IS NULL AND bundled_into IS NULL
        AND (snooze_until IS NULL OR snooze_until < datetime('now'))
      GROUP BY severity
    `).all()
    const by_severity = { info: 0, warn: 0, error: 0, critical: 0 }
    let total = 0
    for (const c of counts) {
      if (by_severity[c.severity] !== undefined) by_severity[c.severity] = c.n
      total += c.n
    }
    res.json(200, { total, by_severity })
  })

  // ── Single notification ───────────────────────────────────────────────
  router.get('/api/v2/notifications/:id', (req, res) => {
    const row = getDb().prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id)
    if (!row) return res.json(404, { error: 'not_found' })
    res.json(200, { notification: row })
  })

  // ── Mark read ─────────────────────────────────────────────────────────
  router.post('/api/v2/notifications/:id/read', (req, res) => {
    getDb().prepare(`UPDATE notifications SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL`).run(req.params.id)
    res.json(200, { ok: true })
  })

  // ── Archive ───────────────────────────────────────────────────────────
  router.post('/api/v2/notifications/:id/archive', (req, res) => {
    getDb().prepare(`UPDATE notifications SET archived_at = datetime('now') WHERE id = ?`).run(req.params.id)
    res.json(200, { ok: true })
  })

  // ── Pin ───────────────────────────────────────────────────────────────
  router.post('/api/v2/notifications/:id/pin', (req, res) => {
    const pinned = req.body?.pinned === true ? 1 : 0
    getDb().prepare('UPDATE notifications SET pinned = ? WHERE id = ?').run(pinned, req.params.id)
    res.json(200, { ok: true, pinned: !!pinned })
  })

  // ── Snooze ────────────────────────────────────────────────────────────
  router.post('/api/v2/notifications/:id/snooze', (req, res) => {
    const minutes = Number(req.body?.duration_minutes) || 60
    const until = new Date(Date.now() + minutes * 60 * 1000).toISOString()
    getDb().prepare('UPDATE notifications SET snooze_until = ? WHERE id = ?').run(until, req.params.id)
    res.json(200, { ok: true, snooze_until: until })
  })

  // ── Action handler ────────────────────────────────────────────────────
  router.post('/api/v2/notifications/:id/action', async (req, res) => {
    const { key, payload } = req.body || {}
    if (!key) return res.json(400, { error: 'action key required' })

    const notif = getDb().prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id)
    if (!notif) return res.json(404, { error: 'not_found' })

    let actions = []
    try { actions = JSON.parse(notif.actions_json || '[]') } catch { actions = [] }
    const action = actions.find(a => a.key === key)
    if (!action) return res.json(400, { error: `action "${key}" not found on this notification` })

    if (key === 'approve' || key === 'reject' || key === 'defer_1h') {
      const approvals = await import('../services/dex/approvalsService.js')
      const approvalId = action.payload?.approval_id || payload?.approval_id
      if (!approvalId) return res.json(400, { error: 'approval_id required' })
      let result
      if (key === 'approve') result = await approvals.approve(approvalId)
      else if (key === 'reject') result = approvals.reject(approvalId)
      else result = approvals.defer(approvalId, { hours: 1 })
      getDb().prepare(`UPDATE notifications SET read_at = datetime('now') WHERE id = ?`).run(req.params.id)
      return res.json(200, result || { ok: true })
    }

    if (key === 'retry' && (action.payload?.task_id || payload?.task_id)) {
      const { invoke } = await import('../services/dex/toolbelt.js')
      const taskId = action.payload?.task_id || payload?.task_id
      const result = await invoke('retry_task_with_prompt', {
        id: taskId,
        prompt_suffix: payload?.prompt_suffix || 'Retry requested by CEO from notification.',
      }, { actor: 'ceo', mode: 'manual' })
      getDb().prepare(`UPDATE notifications SET read_at = datetime('now') WHERE id = ?`).run(req.params.id)
      return res.json(200, result)
    }

    if (key === 'view') {
      const deepLink = action.payload?.deep_link || notif.deep_link
      getDb().prepare(`UPDATE notifications SET read_at = datetime('now') WHERE id = ?`).run(req.params.id)
      return res.json(200, { redirect: deepLink })
    }

    return res.json(400, { error: `unhandled action key "${key}"` })
  })

  // ── Bulk operations ───────────────────────────────────────────────────
  router.post('/api/v2/notifications/mark-all-read', (req, res) => {
    const projectId = req.body?.project_id
    const sql = projectId
      ? `UPDATE notifications SET read_at = datetime('now') WHERE read_at IS NULL AND project_id = ?`
      : `UPDATE notifications SET read_at = datetime('now') WHERE read_at IS NULL`
    const result = projectId ? getDb().prepare(sql).run(projectId) : getDb().prepare(sql).run()
    res.json(200, { ok: true, marked: result.changes })
  })

  router.post('/api/v2/notifications/bulk-archive', (req, res) => {
    const ids = req.body?.ids
    if (!Array.isArray(ids) || ids.length === 0) return res.json(400, { error: 'ids array required' })
    const placeholders = ids.map(() => '?').join(',')
    const result = getDb().prepare(`UPDATE notifications SET archived_at = datetime('now') WHERE id IN (${placeholders})`).run(...ids)
    res.json(200, { ok: true, archived: result.changes })
  })

  router.post('/api/v2/notifications/bulk-pin', (req, res) => {
    const ids = req.body?.ids
    const pinned = req.body?.pinned === true ? 1 : 0
    if (!Array.isArray(ids) || ids.length === 0) return res.json(400, { error: 'ids array required' })
    const placeholders = ids.map(() => '?').join(',')
    const result = getDb().prepare(`UPDATE notifications SET pinned = ? WHERE id IN (${placeholders})`).run(pinned, ...ids)
    res.json(200, { ok: true, updated: result.changes })
  })

  // ── Deep-link redirect (for Telegram URL buttons) ─────────────────────
  router.get('/api/v2/notifications/redirect/:id', (req, res) => {
    const notif = getDb().prepare('SELECT deep_link FROM notifications WHERE id = ?').get(req.params.id)
    if (!notif?.deep_link) return res.json(404, { error: 'not_found' })
    getDb().prepare(`UPDATE notifications SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL`).run(req.params.id)
    res.writeHead(302, { Location: notif.deep_link })
    res.end()
  })
}
