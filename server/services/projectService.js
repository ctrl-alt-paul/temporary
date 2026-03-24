/**
 * Project Studio service — projects, pipeline, approvals, activity feed, DevOps.
 * Queries the SQLite DB for CEO dashboard data.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, existsSync, writeFileSync } from 'node:fs'
import { join, resolve as resolvePath } from 'node:path'
import { homedir } from 'node:os'

const execAsync = promisify(execChild)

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
    VALUES (?, ?, ?, ?, ?, 'spec', 'active', datetime('now'), datetime('now'))
  `).run(id, content.name, slug, description, JSON.stringify(techStack))

  // Link brief to project
  db.prepare('UPDATE briefs SET project_id = ? WHERE id = ?').run(id, briefId)

  // Link idea to project
  db.prepare('UPDATE ideas SET project_id = ?, status = \'approved\' WHERE id = ?').run(id, brief.idea_id)

  // Create project directory, git init, and save brief as doc
  const projectPath = join(homedir(), '.openclaw', 'workspace', 'projects', slug)
  const dirs = [
    projectPath,
    join(projectPath, 'docs'),
    join(projectPath, 'docs', 'architecture'),
    join(projectPath, 'scripts'),
    join(projectPath, 'tests'),
  ]
  for (const dir of dirs) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }
  if (!existsSync(join(projectPath, 'README.md'))) {
    writeFileSync(join(projectPath, 'README.md'), `# ${content.name}\n\n${description}\n`)
  }
  if (!existsSync(join(projectPath, '.gitignore'))) {
    writeFileSync(join(projectPath, '.gitignore'), `node_modules/\ndist/\n.env\n*.log\n.DS_Store\n`)
  }

  // Save brief content as markdown doc
  const briefMd = formatBriefAsMarkdown(content)
  writeFileSync(join(projectPath, 'docs', 'brief.md'), briefMd)

  // Update project path in DB
  const dbPath = `~/.openclaw/workspace/projects/${slug}`
  db.prepare("UPDATE projects SET path = ?, updated_at = datetime('now') WHERE id = ?").run(dbPath, id)

  // Auto-create the spec task (every project needs one)
  const specTaskId = randomUUID()
  db.prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, task_type, sort_order, created_at, updated_at)
    VALUES (?, ?, 'product', 'Write product spec', 'Analyse the approved brief and produce a detailed product spec with structured task plan.', 'spec', 'queued', 'critical', 'feature', 0, datetime('now'), datetime('now'))
  `).run(specTaskId, id)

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
  try {
    const parsed = JSON.parse(val)
    if (Array.isArray(parsed)) return parsed
    if (typeof parsed === 'string') return [parsed]
    return []
  } catch {
    return [val]
  }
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

// ─── Project Directory & Git ────────────────────────────────────────────

/**
 * Resolve a project path (expand ~) to an absolute path.
 */
export function resolveProjectPath(p) {
  if (!p) return null
  return p.replace(/^~/, homedir())
}

/**
 * Create the project directory with mandatory structure.
 * Called when the scaffolding task begins.
 */
export function createProjectDirectory(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) throw new Error('Project not found')

  const slug = project.slug
  if (!slug) throw new Error('Project has no slug')

  const projectPath = join(homedir(), '.openclaw', 'workspace', 'projects', slug)

  // Create mandatory directories
  const dirs = [
    projectPath,
    join(projectPath, 'docs'),
    join(projectPath, 'docs', 'architecture'),
    join(projectPath, 'scripts'),
    join(projectPath, 'tests'),
  ]
  for (const dir of dirs) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }

  // Create README.md
  const readmePath = join(projectPath, 'README.md')
  if (!existsSync(readmePath)) {
    writeFileSync(readmePath, `# ${project.name}\n\n${project.description || ''}\n`)
  }

  // Create .gitignore
  const gitignorePath = join(projectPath, '.gitignore')
  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, `node_modules/\ndist/\n.env\n*.log\n.DS_Store\n`)
  }

  // Update project path in DB
  const dbPath = `~/.openclaw/workspace/projects/${slug}`
  db.prepare("UPDATE projects SET path = ?, updated_at = datetime('now') WHERE id = ?").run(dbPath, projectId)

  return { path: projectPath, dbPath }
}

/**
 * Initialise git in a project directory.
 * Called after scaffolding task completes successfully.
 */
export async function gitInit(projectId) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  // Only init if not already a git repo
  const gitDir = join(cwd, '.git')
  if (existsSync(gitDir)) return { ok: true, message: 'Already a git repo' }

  try {
    await execAsync('git init', { cwd, timeout: 5000 })
    await execAsync('git add -A', { cwd, timeout: 5000 })
    await execAsync('git commit -m "Initial scaffolding"', { cwd, timeout: 10000 })
    return { ok: true, message: 'Git initialised with initial commit' }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Git commit all changes in a project directory.
 * Called after a task passes validation.
 */
export async function gitCommitTask(projectId, taskId, taskTitle) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  const message = `[task-${taskId}] ${taskTitle}\n\nDepartment: Engineering\nProject: ${project.name}`

  try {
    await execAsync('git add -A', { cwd, timeout: 5000 })
    // Check if there's anything to commit
    const { stdout: status } = await execAsync('git status --porcelain', { cwd, timeout: 5000 })
    if (!status.trim()) return { ok: true, message: 'Nothing to commit', hash: null }

    const { stdout } = await execAsync(`git commit -m ${JSON.stringify(message)}`, { cwd, timeout: 10000 })
    // Extract commit hash
    const hashMatch = stdout.match(/\[[\w-]+\s+([a-f0-9]+)\]/)
    const hash = hashMatch ? hashMatch[1] : null
    return { ok: true, message: 'Committed', hash }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Git tag a commit (on CEO approval).
 */
export async function gitTagTask(projectId, taskId) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  const tag = `approved/task-${taskId}`
  try {
    await execAsync(`git tag ${tag}`, { cwd, timeout: 5000 })
    return { ok: true, tag }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Git revert the last commit (on CEO reject with revert).
 */
export async function gitRevertLast(projectId) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  try {
    await execAsync('git revert HEAD --no-edit', { cwd, timeout: 10000 })
    return { ok: true, message: 'Last commit reverted' }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

// ─── Deliverable → Doc Helpers ──────────────────────────────────────────

/**
 * Format brief content object as a markdown document.
 */
export function formatBriefAsMarkdown(content) {
  const lines = [`# ${content.name || 'Project Brief'}\n`]

  if (content.description) lines.push(`## Description\n${content.description}\n`)
  if (content.problem) lines.push(`## Problem\n${content.problem}\n`)
  if (content.targetUsers) lines.push(`## Target Users\n${content.targetUsers}\n`)

  if (content.features) {
    lines.push(`## Features\n`)
    if (content.features.must?.length) {
      lines.push(`### Must Have`)
      content.features.must.forEach(f => lines.push(`- ${f}`))
      lines.push('')
    }
    if (content.features.should?.length) {
      lines.push(`### Should Have`)
      content.features.should.forEach(f => lines.push(`- ${f}`))
      lines.push('')
    }
    if (content.features.could?.length) {
      lines.push(`### Could Have`)
      content.features.could.forEach(f => lines.push(`- ${f}`))
      lines.push('')
    }
  }

  if (content.techStack) lines.push(`## Tech Stack\n${content.techStack}\n`)
  if (content.constraints) lines.push(`## Constraints\n${content.constraints}\n`)
  if (content.successMetrics) lines.push(`## Success Metrics\n${content.successMetrics}\n`)

  if (content.risks?.length) {
    lines.push(`## Risks`)
    content.risks.forEach(r => lines.push(`- [${r.severity}] ${r.text}`))
    lines.push('')
  }

  if (content.decisions?.length) {
    lines.push(`## Decisions`)
    content.decisions.forEach(d => {
      lines.push(`- ${d.text}`)
      if (d.rationale) lines.push(`  _${d.rationale}_`)
    })
    lines.push('')
  }

  lines.push(`\n_Generated: ${content.generatedAt || new Date().toISOString()}_\n`)
  return lines.join('\n')
}

/**
 * Save a deliverable's content as a markdown file in the project docs folder.
 * Called when a spec or design deliverable is approved.
 */
export function saveDeliverableAsDoc(projectId, filename, content) {
  const db = getDb()
  const project = db.prepare('SELECT path, slug FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return false

  const projectPath = resolveProjectPath(project.path)
  if (!projectPath || !existsSync(projectPath)) return false

  const docsDir = join(projectPath, 'docs')
  if (!existsSync(docsDir)) mkdirSync(docsDir, { recursive: true })

  writeFileSync(join(docsDir, filename), content)
  return true
}

/**
 * Save design deliverables into docs/design/ folder.
 */
export function saveDesignDoc(projectId, taskTitle, content) {
  const db = getDb()
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return false

  const projectPath = resolveProjectPath(project.path)
  if (!projectPath || !existsSync(projectPath)) return false

  const designDir = join(projectPath, 'docs', 'design')
  if (!existsSync(designDir)) mkdirSync(designDir, { recursive: true })

  // Slugify the task title for filename
  const filename = taskTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) + '.md'
  writeFileSync(join(designDir, filename), content)
  return true
}

// ─── File Tree & Content ─────────────────────────────────────────────

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, relative } from 'node:path'

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot',
  '.zip', '.tar', '.gz', '.br',
  '.mp3', '.mp4', '.wav', '.ogg',
  '.pdf', '.exe', '.dll', '.so', '.dylib',
  '.db', '.sqlite', '.sqlite3',
])

const SKIP_DIRS = new Set(['.git', 'node_modules', '.next', '.vite', 'dist', '.cache', '__pycache__', '.turbo'])

/**
 * Build a hierarchical file tree for a project directory.
 * Returns { name, type: 'dir'|'file', children?, path (relative) }
 */
export function getProjectFileTree(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return null

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return null

  function walk(dir, depth = 0) {
    if (depth > 8) return [] // safety limit
    const entries = []
    let items
    try { items = readdirSync(dir, { withFileTypes: true }) } catch { return [] }

    // Sort: dirs first, then files, alphabetical within each group
    items.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1
      if (!a.isDirectory() && b.isDirectory()) return 1
      return a.name.localeCompare(b.name)
    })

    for (const item of items) {
      if (item.name.startsWith('.') && SKIP_DIRS.has(item.name)) continue
      if (SKIP_DIRS.has(item.name)) continue

      const fullPath = join(dir, item.name)
      const relPath = relative(root, fullPath)

      if (item.isDirectory()) {
        entries.push({
          name: item.name,
          type: 'dir',
          path: relPath,
          children: walk(fullPath, depth + 1),
        })
      } else {
        const ext = extname(item.name).toLowerCase()
        let size = 0
        try { size = statSync(fullPath).size } catch {}
        entries.push({
          name: item.name,
          type: 'file',
          path: relPath,
          size,
          binary: BINARY_EXTENSIONS.has(ext),
        })
      }
    }
    return entries
  }

  return { name: project.path.split('/').pop(), type: 'dir', path: '', children: walk(root) }
}

/**
 * Read a file's content from a project directory.
 * Returns { content, size, binary } or null.
 */
export function getProjectFileContent(projectId, filePath) {
  const db = getDb()
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return null

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return null

  // Security: resolve and ensure path is within project directory
  const abs = resolvePath(root, filePath)
  if (!abs.startsWith(root)) return null // path traversal attempt

  if (!existsSync(abs)) return null

  const ext = extname(filePath).toLowerCase()
  if (BINARY_EXTENSIONS.has(ext)) {
    return { content: null, binary: true, size: statSync(abs).size }
  }

  const size = statSync(abs).size
  if (size > 2 * 1024 * 1024) {
    return { content: '// File too large to display (> 2MB)', binary: false, size, truncated: true }
  }

  try {
    const content = readFileSync(abs, 'utf8')
    return { content, binary: false, size }
  } catch {
    return null
  }
}
