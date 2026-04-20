/**
 * Dex HQ session + message CRUD backed by dex_sessions + dex_messages tables.
 * Manages session lifecycle: create, list, update, archive, delete.
 * Messages: add, list (paginated), query plans.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §3, docs/dex/10f-left-rail.md §5
 *
 * @module dex/sessionService
 */
import { getDb } from '../../db/sqlite.js'
import { randomUUID } from 'node:crypto'

const VALID_TYPES = ['global', 'project', 'adhoc', 'system']
const VALID_ROLES = ['ceo', 'dex', 'system']

// ─── Sessions ────────────────────────────────────────────────────────────────

/**
 * List non-archived, non-system sessions.
 * @param {{ project_id?: string, type?: string, include_archived?: boolean }} filters
 */
export function listSessions(filters = {}) {
  let sql = 'SELECT * FROM dex_sessions WHERE type != ?'
  const params = ['system']

  if (!filters.include_archived) {
    sql += ' AND archived = 0'
  }
  if (filters.project_id) {
    sql += ' AND project_id = ?'
    params.push(filters.project_id)
  }
  if (filters.type) {
    sql += ' AND type = ?'
    params.push(filters.type)
  }
  sql += ' ORDER BY last_active_at DESC, started_at DESC'
  return getDb().prepare(sql).all(...params)
}

/** Get a single session by id. */
export function getSession(id) {
  return getDb().prepare('SELECT * FROM dex_sessions WHERE id = ?').get(id) || null
}

/**
 * Ensure the global session exists. Creates if missing. Returns the session.
 */
export function ensureGlobalSession() {
  const existing = getDb().prepare(
    "SELECT * FROM dex_sessions WHERE type = 'global' AND archived = 0 LIMIT 1"
  ).get()
  if (existing) return existing
  return createSession({ type: 'global', title: 'Global' })
}

/**
 * Ensure at least one per-project session exists. Creates if missing.
 * Returns the most recently active session for that project.
 * @param {string} projectId
 * @param {string} [title]
 */
export function ensureProjectSession(projectId, title) {
  const existing = getDb().prepare(
    "SELECT * FROM dex_sessions WHERE type = 'project' AND project_id = ? AND archived = 0 ORDER BY last_active_at DESC, started_at DESC LIMIT 1"
  ).get(projectId)
  if (existing) return existing
  // Auto-title with project name
  const autoTitle = title || resolveProjectTitle(projectId, 1)
  return createSession({ type: 'project', project_id: projectId, title: autoTitle })
}

/**
 * Create a new session for a project (even if one already exists).
 * Auto-titles with project name + sequence number.
 * @param {string} projectId
 */
export function createProjectSession(projectId) {
  const count = getDb().prepare(
    "SELECT COUNT(*) as n FROM dex_sessions WHERE type = 'project' AND project_id = ?"
  ).get(projectId)?.n || 0
  const title = resolveProjectTitle(projectId, count + 1)
  return createSession({ type: 'project', project_id: projectId, title })
}

/** Resolve a project name from ID, build a session title like "Gloworm #2". */
function resolveProjectTitle(projectId, num) {
  try {
    const proj = getDb().prepare('SELECT name FROM projects WHERE id = ?').get(projectId)
    const name = proj?.name || 'Project'
    return num > 1 ? `${name} #${num}` : name
  } catch {
    return num > 1 ? `Project #${num}` : 'Project'
  }
}

/**
 * Create a new session.
 * @param {{ type: string, project_id?: string, title?: string, engine?: string, model?: string }} opts
 */
export function createSession(opts) {
  const { type = 'adhoc', project_id = null, title = null, engine = null, model = null } = opts
  if (!VALID_TYPES.includes(type)) throw new Error(`invalid session type: ${type}`)
  if (type === 'project' && !project_id) throw new Error('project_id required for project sessions')

  const id = randomUUID()
  const now = new Date().toISOString()
  getDb().prepare(`
    INSERT INTO dex_sessions (id, type, project_id, title, engine, model, started_at, last_active_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, type, project_id, title, engine, model, now, now)
  return getSession(id)
}

/**
 * Update session fields.
 * @param {string} id
 * @param {Partial<{ title: string, archived: number, engine: string, model: string, cli_session_id: string, summary: string, last_active_at: string }>} patch
 */
export function updateSession(id, patch) {
  const allowed = ['title', 'archived', 'engine', 'model', 'cli_session_id', 'summary', 'last_active_at', 'token_in', 'token_out', 'cost_usd']
  const sets = []
  const params = []
  for (const key of allowed) {
    if (key in patch) {
      sets.push(`${key} = ?`)
      params.push(patch[key])
    }
  }
  if (sets.length === 0) return getSession(id)
  params.push(id)
  getDb().prepare(`UPDATE dex_sessions SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  return getSession(id)
}

/** Hard-delete a session and its messages. Ad-hoc only. */
export function deleteSession(id) {
  const session = getSession(id)
  if (!session) throw new Error('session_not_found')
  if (session.type !== 'adhoc') throw new Error('only adhoc sessions can be deleted')
  getDb().prepare('DELETE FROM dex_messages WHERE session_id = ?').run(id)
  getDb().prepare('DELETE FROM dex_sessions WHERE id = ?').run(id)
}

// ─── Messages ────────────────────────────────────────────────────────────────

/**
 * List messages for a session (paginated, chronological).
 * @param {string} sessionId
 * @param {{ limit?: number, offset?: number, has_plan?: boolean }} opts
 */
export function listMessages(sessionId, opts = {}) {
  const limit = Math.min(opts.limit || 100, 500)
  const offset = opts.offset || 0

  if (opts.has_plan) {
    return getDb().prepare(`
      SELECT * FROM dex_messages
      WHERE session_id = ? AND plan_json IS NOT NULL
      ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(sessionId, limit, offset)
  }

  return getDb().prepare(`
    SELECT * FROM dex_messages
    WHERE session_id = ? ORDER BY created_at ASC LIMIT ? OFFSET ?
  `).all(sessionId, limit, offset)
}

/**
 * Add a message to a session. Updates session last_active_at.
 * @param {string} sessionId
 * @param {{ role: string, body: string, plan_json?: string, operation_json?: string, meta_json?: string, plan_id?: string }} msg
 */
export function addMessage(sessionId, msg) {
  const { role, body, plan_json = null, operation_json = null, meta_json = null, plan_id = null } = msg
  if (!VALID_ROLES.includes(role)) throw new Error(`invalid role: ${role}`)
  if (!body) throw new Error('body is required')

  const id = randomUUID()
  const now = new Date().toISOString()
  getDb().prepare(`
    INSERT INTO dex_messages (id, session_id, role, body, plan_json, operation_json, meta_json, plan_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, sessionId, role, body, plan_json, operation_json, meta_json, plan_id, now)

  // Touch session last_active_at
  getDb().prepare('UPDATE dex_sessions SET last_active_at = ? WHERE id = ?').run(now, sessionId)

  return { id, session_id: sessionId, role, body, plan_json, operation_json, meta_json, plan_id, created_at: now }
}

/** Count messages in a session. */
export function countMessages(sessionId) {
  const row = getDb().prepare('SELECT COUNT(*) as n FROM dex_messages WHERE session_id = ?').get(sessionId)
  return row?.n || 0
}

/**
 * Count unread messages per session (messages since session's last_active_at).
 * Used for unread badges in the sidebar.
 * @param {string[]} sessionIds
 */
export function getUnreadCounts(sessionIds) {
  if (!sessionIds.length) return {}
  const placeholders = sessionIds.map(() => '?').join(',')
  const rows = getDb().prepare(`
    SELECT s.id, COUNT(m.id) as unread
    FROM dex_sessions s
    LEFT JOIN dex_messages m ON m.session_id = s.id
      AND m.created_at > COALESCE(s.last_active_at, '1970-01-01')
      AND m.role != 'ceo'
    WHERE s.id IN (${placeholders})
    GROUP BY s.id
  `).all(...sessionIds)
  const map = {}
  for (const r of rows) map[r.id] = r.unread
  return map
}
