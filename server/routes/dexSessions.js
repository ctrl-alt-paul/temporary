/**
 * Dex HQ Sessions routes — CRUD for sessions and messages.
 * Drives the left rail session sidebar and chat message persistence.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §3, docs/dex/10f-left-rail.md §5
 *
 * @module server/routes/dexSessions
 */
import * as sessionService from '../services/dex/sessionService.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // ── Sessions ─────────────────────────────────────────────────────────────

  /** List non-archived, non-system sessions. */
  router.get('/api/dex/sessions', (req, res) => {
    const sessions = sessionService.listSessions({
      project_id: req.query.project_id || undefined,
      type: req.query.type || undefined,
      include_archived: req.query.include_archived === 'true',
    })
    // Attach unread counts
    const ids = sessions.map(s => s.id)
    const unread = sessionService.getUnreadCounts(ids)
    const enriched = sessions.map(s => ({ ...s, unread: unread[s.id] || 0 }))
    res.json(200, { sessions: enriched })
  })

  /** Ensure global session exists and return it. */
  router.post('/api/dex/sessions/ensure-global', (_req, res) => {
    const session = sessionService.ensureGlobalSession()
    res.json(200, { session })
  })

  /** Ensure per-project session exists and return it. */
  router.post('/api/dex/sessions/ensure-project', (req, res) => {
    const { project_id, title } = req.body || {}
    if (!project_id) return res.json(400, { error: 'project_id required' })
    const session = sessionService.ensureProjectSession(project_id, title)
    res.json(200, { session })
  })

  /** Create a new session for a project (allows multiple per project). */
  router.post('/api/dex/sessions/new-project', (req, res) => {
    const { project_id } = req.body || {}
    if (!project_id) return res.json(400, { error: 'project_id required' })
    try {
      const session = sessionService.createProjectSession(project_id)
      res.json(201, { session })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  /** Create a new session (adhoc or system). */
  router.post('/api/dex/sessions', (req, res) => {
    const { type, project_id, title, engine, model } = req.body || {}
    if (!type) return res.json(400, { error: 'type required' })
    try {
      const session = sessionService.createSession({ type, project_id, title, engine, model })
      res.json(201, { session })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  /** Get a single session. */
  router.get('/api/dex/sessions/:id', (req, res) => {
    const session = sessionService.getSession(req.params.id)
    if (!session) return res.json(404, { error: 'session_not_found' })
    res.json(200, { session })
  })

  /** Update a session (title, archived, engine, model, cli_session_id, summary). */
  router.patch('/api/dex/sessions/:id', (req, res) => {
    const session = sessionService.getSession(req.params.id)
    if (!session) return res.json(404, { error: 'session_not_found' })
    const updated = sessionService.updateSession(req.params.id, req.body || {})
    res.json(200, { session: updated })
  })

  /** Hard-delete a session (adhoc only). */
  router.delete('/api/dex/sessions/:id', (req, res) => {
    try {
      sessionService.deleteSession(req.params.id)
      res.json(200, { ok: true })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })

  // ── Messages ─────────────────────────────────────────────────────────────

  /** List messages for a session (paginated). */
  router.get('/api/dex/sessions/:id/messages', (req, res) => {
    const session = sessionService.getSession(req.params.id)
    if (!session) return res.json(404, { error: 'session_not_found' })
    const messages = sessionService.listMessages(req.params.id, {
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      offset: req.query.offset ? Number(req.query.offset) : undefined,
      has_plan: req.query.has_plan === 'true',
    })
    res.json(200, { messages })
  })

  /** Add a message to a session. */
  router.post('/api/dex/sessions/:id/messages', (req, res) => {
    const session = sessionService.getSession(req.params.id)
    if (!session) return res.json(404, { error: 'session_not_found' })
    try {
      const msg = sessionService.addMessage(req.params.id, req.body || {})
      res.json(201, { message: msg })
    } catch (err) {
      res.json(400, { error: err.message })
    }
  })
}
