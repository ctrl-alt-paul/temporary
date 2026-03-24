/**
 * Project Studio service — projects, pipeline, approvals, activity feed, DevOps.
 * Queries the SQLite DB for CEO dashboard data.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'

// Stage definitions matching project-lifecycle.md
export const PROJECT_STAGES = [
  { key: 'idea',     emoji: '💡', label: 'Idea' },
  { key: 'brief',    emoji: '📋', label: 'Brief' },
  { key: 'spec',     emoji: '📐', label: 'Spec' },
  { key: 'design',   emoji: '🎨', label: 'Design' },
  { key: 'build',    emoji: '🔨', label: 'Build' },
  { key: 'test',     emoji: '🧪', label: 'Test' },
  { key: 'launch',   emoji: '🚀', label: 'Launch' },
  { key: 'maintain', emoji: '🔧', label: 'Maintain' },
  { key: 'grow',     emoji: '📈', label: 'Grow' },
]

export const PROJECT_STATUSES = ['active', 'awaiting_approval', 'blocked', 'paused', 'archived']

// ─── Slug helpers ───────────────────────────────────────────────────────

/** Generate a URL-safe slug from a project name */
export function generateSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

/** Ensure slug is unique by appending a numeric suffix if needed */
export function ensureUniqueSlug(slug) {
  const db = getDb()
  const existing = db.prepare('SELECT slug FROM projects WHERE slug = ?').get(slug)
  if (!existing) return slug

  let i = 2
  while (db.prepare('SELECT slug FROM projects WHERE slug = ?').get(`${slug}-${i}`)) {
    i++
  }
  return `${slug}-${i}`
}

// ─── Projects CRUD ──────────────────────────────────────────────────────

export function listProjects(filters = {}) {
  const db = getDb()
  let sql = 'SELECT * FROM projects WHERE 1=1'
  const params = []

  if (filters.status && filters.status !== 'all') {
    sql += ' AND status = ?'
    params.push(filters.status)
  }
  if (filters.stage && filters.stage !== 'all') {
    sql += ' AND stage = ?'
    params.push(filters.stage)
  }
  if (!filters.includeArchived) {
    sql += " AND status != 'archived'"
  }

  sql += ' ORDER BY updated_at DESC'
  return db.prepare(sql).all(...params)
}

export function getProject(id) {
  const db = getDb()
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
}

export function createProjectFromBrief(briefId) {
  const db = getDb()
  const brief = db.prepare('SELECT * FROM briefs WHERE id = ?').get(briefId)
  if (!brief) throw new Error('Brief not found')

  const content = JSON.parse(brief.content_json)
  const id = randomUUID()
  const slug = ensureUniqueSlug(generateSlug(content.name))

  // Extract tech stack and description from brief content if available
  const techStack = content.techStack || content.tech_stack || []
  const description = content.description || content.summary || ''

  db.prepare(`
    INSERT INTO projects (id, name, slug, description, tech_stack, stage, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'brief', 'active', datetime('now'), datetime('now'))
  `).run(id, content.name, slug, description, JSON.stringify(techStack))

  // Link brief to project
  db.prepare('UPDATE briefs SET project_id = ? WHERE id = ?').run(id, briefId)

  // Link idea to project
  db.prepare('UPDATE ideas SET project_id = ?, status = \'approved\' WHERE id = ?').run(id, brief.idea_id)

  return getProject(id)
}

export function updateProject(id, updates) {
  const db = getDb()
  const sets = []
  const params = []

  const allowedFields = [
    'name', 'stage', 'status', 'token_budget', 'token_spent',
    'slug', 'path', 'runtime_type', 'service_name', 'port',
    'github_repo', 'tech_stack', 'ports', 'description',
  ]

  for (const [key, value] of Object.entries(updates)) {
    if (allowedFields.includes(key)) {
      sets.push(`${key} = ?`)
      // JSON-encode arrays/objects for tech_stack
      params.push((key === 'tech_stack' || key === 'ports') && Array.isArray(value) ? JSON.stringify(value) : value)
    }
  }

  if (sets.length === 0) return getProject(id)

  sets.push("updated_at = datetime('now')")
  params.push(id)

  db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  return getProject(id)
}

// ─── DevOps ─────────────────────────────────────────────────────────────

/** List all projects for the DevOps page (all projects, including non-pipeline ones) */
export function listDevOpsProjects() {
  const db = getDb()
  const rows = db.prepare(`
    SELECT id, name, slug, description, path, runtime_type, service_name,
           port, ports, github_repo, tech_stack, stage, status, created_at, updated_at
    FROM projects
    WHERE status != 'archived'
    ORDER BY updated_at DESC
  `).all()

  return rows.map(row => ({
    ...row,
    tech_stack: safeParseTechStack(row.tech_stack),
    ports: safeParseJson(row.ports, []),
  }))
}

/** Get a single project's DevOps data by id */
export function getDevOpsProject(id) {
  const db = getDb()
  const row = db.prepare(`
    SELECT id, name, slug, description, path, runtime_type, service_name,
           port, ports, github_repo, tech_stack, stage, status, created_at, updated_at
    FROM projects WHERE id = ?
  `).get(id)
  if (!row) return null
  return { ...row, tech_stack: safeParseTechStack(row.tech_stack), ports: safeParseJson(row.ports, []) }
}

function safeParseJson(val, fallback = []) {
  if (!val) return fallback
  if (typeof val === "object") return val
  try { return JSON.parse(val) } catch { return fallback }
}

function safeParseTechStack(val) {
  if (!val) return []
  if (Array.isArray(val)) return val
  try { return JSON.parse(val) } catch { return [] }
}

// ─── Dashboard Aggregates ──────────────────────────────────────────────

export function getDashboardStats() {
  const db = getDb()

  const projects = db.prepare("SELECT COUNT(*) as count FROM projects WHERE status != 'archived'").get()
  const activeProjects = db.prepare("SELECT COUNT(*) as count FROM projects WHERE status = 'active'").get()

  // Pending approvals = briefs in draft + pending gate advances
  const pendingBriefs = db.prepare("SELECT COUNT(*) as count FROM briefs WHERE status = 'draft'").get()
  const pendingGates = db.prepare('SELECT COUNT(*) as count FROM audit_log WHERE event_type = ? AND metadata_json LIKE ?').get('GATE_ADVANCE_REQUESTED', '%"pending":true%')

  // Ideas being explored
  const exploringIdeas = db.prepare("SELECT COUNT(*) as count FROM ideas WHERE status = 'exploring'").get()

  // Total spend
  const totalSpend = db.prepare('SELECT COALESCE(SUM(token_spent), 0) as total FROM projects').get()
  const totalBudget = db.prepare('SELECT COALESCE(SUM(token_budget), 0) as total FROM projects WHERE token_budget IS NOT NULL').get()

  return {
    totalProjects: projects.count,
    activeProjects: activeProjects.count,
    pendingApprovals: pendingBriefs.count + (pendingGates?.count ?? 0),
    exploringIdeas: exploringIdeas.count,
    tokenSpent: totalSpend.total,
    tokenBudget: totalBudget.total,
  }
}

export function getPendingApprovals() {
  const db = getDb()

  // Draft briefs awaiting CEO approval
  const briefs = db.prepare(`
    SELECT b.id, b.idea_id, b.version, b.status, b.created_at, b.content_json,
           i.name as idea_name
    FROM briefs b
    JOIN ideas i ON i.id = b.idea_id
    WHERE b.status = 'draft'
    ORDER BY b.created_at ASC
  `).all()

  return briefs.map(b => ({
    id: b.id,
    type: 'brief',
    ideaId: b.idea_id,
    ideaName: b.idea_name,
    version: b.version,
    createdAt: b.created_at,
    content: JSON.parse(b.content_json),
  }))
}

export function getRecentActivity(limit = 20) {
  const db = getDb()

  // Combine idea messages, brief events, and project updates into a timeline
  const activities = []

  // Recent idea conversations
  const recentMessages = db.prepare(`
    SELECT im.id, im.idea_id, im.role, im.content, im.created_at, i.name as idea_name
    FROM idea_messages im
    JOIN ideas i ON i.id = im.idea_id
    ORDER BY im.created_at DESC
    LIMIT ?
  `).all(limit)

  for (const msg of recentMessages) {
    activities.push({
      id: msg.id,
      type: 'idea_message',
      ideaId: msg.idea_id,
      ideaName: msg.idea_name,
      role: msg.role,
      content: msg.content.length > 120 ? msg.content.slice(0, 120) + '…' : msg.content,
      createdAt: msg.created_at,
    })
  }

  // Recent briefs
  const recentBriefs = db.prepare(`
    SELECT b.id, b.idea_id, b.status, b.created_at, b.approved_at, i.name as idea_name
    FROM briefs b
    JOIN ideas i ON i.id = b.idea_id
    ORDER BY b.created_at DESC
    LIMIT ?
  `).all(limit)

  for (const b of recentBriefs) {
    activities.push({
      id: b.id,
      type: 'brief',
      ideaId: b.idea_id,
      ideaName: b.idea_name,
      status: b.status,
      content: b.status === 'approved' ? 'Brief approved' : 'Brief generated',
      createdAt: b.approved_at || b.created_at,
    })
  }

  // Sort by date descending and take limit
  activities.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  return activities.slice(0, limit)
}

export function getProjectWithDetails(projectId) {
  const db = getDb()
  const project = getProject(projectId)
  if (!project) return null

  const brief = db.prepare(`
    SELECT * FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1
  `).get(projectId)

  const tasks = db.prepare(`
    SELECT t.*, d.name as department_name
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    WHERE t.project_id = ?
    ORDER BY t.created_at DESC
  `).all(projectId)

  // Find linked idea
  const idea = db.prepare('SELECT id, name FROM ideas WHERE project_id = ?').get(projectId)

  return {
    ...project,
    brief: brief ? { ...brief, content: JSON.parse(brief.content_json) } : null,
    tasks,
    ideaId: idea?.id ?? null,
    stageIndex: PROJECT_STAGES.findIndex(s => s.key === project.stage),
  }
}
