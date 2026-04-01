/**
 * Project Studio service — projects, pipeline, approvals, activity feed, DevOps.
 * Queries the SQLite DB for CEO dashboard data.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs'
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

  // Create initial INDEX.md
  updateProjectIndex(id)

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
    'github_repo', 'github_push_enabled', 'github_push_pending', 'default_branch', 'tech_stack', 'ports', 'description', 'published_url', 'runtime_config',
  ]

  for (const [key, value] of Object.entries(updates)) {
    if (allowedFields.includes(key)) {
      sets.push(`${key} = ?`)
      // JSON-encode arrays/objects for tech_stack
      params.push((key === 'tech_stack' || key === 'ports') && Array.isArray(value) ? JSON.stringify(value) : (key === 'runtime_config' && typeof value === 'object' && value !== null) ? JSON.stringify(value) : value)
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
           port, ports, github_repo, tech_stack, runtime_config, stage, status, published_url, created_at, updated_at
    FROM projects
    WHERE status != 'archived'
    ORDER BY updated_at DESC
  `).all()

  return rows.map(row => ({
    ...row,
    tech_stack: safeParseTechStack(row.tech_stack),
    ports: safeParseJson(row.ports, []), runtime_config: safeParseJson(row.runtime_config, null),
  }))
}

/** Get a single project's DevOps data by id */
export function getDevOpsProject(id) {
  const db = getDb()
  const row = db.prepare(`
    SELECT id, name, slug, description, path, runtime_type, service_name,
           port, ports, github_repo, tech_stack, runtime_config, stage, status, published_url, created_at, updated_at
    FROM projects WHERE id = ?
  `).get(id)
  if (!row) return null
  return { ...row, tech_stack: safeParseTechStack(row.tech_stack), ports: safeParseJson(row.ports, []), runtime_config: safeParseJson(row.runtime_config, null) }
}

function safeParseJson(val, fallback = []) {
  if (!val) return fallback
  if (typeof val === "object") return val
  try { return JSON.parse(val) } catch { return fallback }
}

/** Update the published URL for a project */
export function updatePublishedUrl(projectId, url) {
  const db = getDb()
  db.prepare("UPDATE projects SET published_url = ?, updated_at = datetime('now') WHERE id = ?").run(url || null, projectId)
  return getDevOpsProject(projectId)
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
    SELECT t.*, d.name as department_name,
      (SELECT tra.session_key FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_session_key,
      (SELECT tra.attempt FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as last_attempt,
      (SELECT tra.started_at FROM task_run_attempts tra WHERE tra.task_id = t.id ORDER BY tra.attempt DESC LIMIT 1) as started_at
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    WHERE t.project_id = ?
    ORDER BY t.sort_order ASC, t.created_at ASC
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

  const message = taskId ? `[task-${taskId}] ${taskTitle}\n\nDepartment: Engineering\nProject: ${project.name}` : `[system] ${taskTitle}\n\nProject: ${project.name}`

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

/**
 * Git revert a specific task commit by hash.
 * Creates a new revert commit (non-destructive).
 * If the hash is HEAD, uses simple HEAD revert.
 * If not HEAD, uses git revert <hash> which may fail if there are conflicts —
 * in that case we fall back to a warning (non-fatal, DB reset still proceeds).
 */
export async function gitRevertTaskCommit(projectId, commitHash) {
  if (!commitHash) return { ok: true, message: 'No commit hash — skip' }
  const project = getProject(projectId)
  if (!project?.path) return { ok: true, message: 'No project path' }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: true, message: 'No project directory' }

  try {
    // Check if this hash even exists in the repo
    await execAsync(`git cat-file -e ${commitHash}^{commit}`, { cwd, timeout: 5000 })

    // Check if it's HEAD — use simple reset
    const { stdout: headHash } = await execAsync('git rev-parse HEAD', { cwd, timeout: 5000 })
    const head = headHash.trim()
    const isHead = head.startsWith(commitHash) || commitHash.startsWith(head.slice(0, commitHash.length))

    if (isHead) {
      await execAsync('git revert HEAD --no-edit', { cwd, timeout: 10000 })
      return { ok: true, message: `Reverted HEAD commit ${commitHash}` }
    }

    // Not HEAD — revert the specific commit (creates a new inverse commit)
    // This works for any commit in history, not just HEAD
    await execAsync(`git revert ${commitHash} --no-edit`, { cwd, timeout: 15000 })
    return { ok: true, message: `Reverted non-HEAD commit ${commitHash}` }
  } catch (err) {
    // Revert may fail due to conflicts — abort and report
    try { await execAsync('git revert --abort', { cwd, timeout: 5000 }) } catch { /* already clean */ }
    return {
      ok: false,
      error: `Git revert failed (possible conflict): ${err.message}. Manual cleanup may be needed.`,
    }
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

// ─── Project Index System ────────────────────────────────────────────

const SKIP_DIRS_INDEX = new Set(['.git', 'node_modules', '.next', '.vite', 'dist', '.cache', '__pycache__', '.turbo'])

/**
 * Generate a one-line description from a file path.
 * Pure heuristic — no LLM needed.
 */
function describeFile(relPath, name) {
  const ext = extname(name).toLowerCase()
  const parent = relPath.split('/').slice(0, -1).join('/')

  // Docs — use parent folder as context
  if (parent.startsWith('docs/design')) return name.replace('.md', '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
  if (parent.startsWith('docs/phase_docs')) return name.replace('.md', '').replace(/-/g, ' ').replace(/^\d+-/, '')
  if (parent.startsWith('docs/architecture')) return 'Architecture decisions and patterns'
  if (parent.startsWith('docs/api')) return name.replace('.md', '').replace(/-/g, ' ') + ' API documentation'
  if (parent.startsWith('docs/backend')) return name.replace('.md', '').replace(/-/g, ' ') + ' backend documentation'
  if (parent.startsWith('docs/engine')) return name.replace('.md', '').replace(/-/g, ' ') + ' engine documentation'
  if (parent.startsWith('docs/services')) return name.replace('.md', '').replace(/-/g, ' ') + ' service documentation'
  if (parent.startsWith('docs/ui')) return name.replace('.md', '').replace(/-/g, ' ') + ' UI documentation'
  if (parent.startsWith('docs/shared')) return name.replace('.md', '').replace(/-/g, ' ') + ' shared documentation'
  if (parent.startsWith('docs/types')) return name.replace('.md', '').replace(/-/g, ' ') + ' type documentation'
  if (parent.startsWith('docs/dev_only')) return name.replace('.md', '').replace(/-/g, ' ') + ' dev documentation'
  if (parent === 'docs') {
    if (name === 'brief.md') return 'Product brief'
    if (name === 'spec.md') return 'Product spec'
    if (name === 'INDEX.md') return null // skip self
    return name.replace('.md', '').replace(/-/g, ' ')
  }

  // Source files — derive from path
  const stem = name.replace(/\.(ts|tsx|js|jsx|py|rb|go|rs|java|vue|svelte)$/, '')
  const humanName = stem.replace(/[-_]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')

  if (parent.startsWith('src/server/routes') || parent.startsWith('src/routes')) return `${humanName} routes`
  if (parent.startsWith('src/server/services') || parent.startsWith('src/services')) return `${humanName} service`
  if (parent.startsWith('src/server/db') || parent.startsWith('src/db')) return `${humanName} database`
  if (parent.startsWith('src/server/middleware')) return `${humanName} middleware`
  if (parent.startsWith('src/server')) return `${humanName} server module`
  if (parent.startsWith('src/ui/pages') || parent.startsWith('src/pages')) return `${humanName} page`
  if (parent.startsWith('src/ui/components') || parent.startsWith('src/components')) return `${humanName} component`
  if (parent.startsWith('src/ui')) return `${humanName} UI module`
  if (parent.startsWith('src/shared') || parent.startsWith('src/lib')) return `${humanName} shared module`
  if (parent.startsWith('src')) return `${humanName} source module`

  // Tests
  if (parent.startsWith('tests') || parent.startsWith('test')) return `${humanName} tests`

  // Scripts
  if (parent.startsWith('scripts')) return `${humanName} script`

  // Config files
  if (name === 'package.json') return 'Node.js package config'
  if (name === 'tsconfig.json') return 'TypeScript config'
  if (name === 'vite.config.ts' || name === 'vite.config.js') return 'Vite build config'
  if (name === '.gitignore') return null // skip
  if (name === 'README.md') return 'Project readme'

  // Root-level files
  if (ext === '.html') return `${humanName} HTML file`
  if (ext === '.css') return `${humanName} stylesheet`
  if (ext === '.js' || ext === '.ts') return `${humanName} script`

  return humanName || name
}

/**
 * Rebuild docs/INDEX.md from the project's file tree and DB config.
 */
export function updateProjectIndex(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return false

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return false

  const techStack = safeParseTechStack(project.tech_stack)

  // Walk file tree
  const categories = {
    context: [],    // docs/brief.md, docs/spec.md, docs/phase_docs/
    design: [],     // docs/design/
    architecture: [],// docs/architecture/
    docs: [],       // docs/{other}/
    source: [],     // src/
    tests: [],      // tests/
    scripts: [],    // scripts/
    root: [],       // root-level files
  }

  function walk(dir) {
    let items
    try { items = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const item of items) {
      if (SKIP_DIRS_INDEX.has(item.name)) continue
      if (item.name.startsWith('.')) continue

      const fullPath = join(dir, item.name)
      const relPath = relative(root, fullPath)

      if (item.isDirectory()) {
        walk(fullPath)
      } else {
        const desc = describeFile(relPath, item.name)
        if (!desc) continue // skip files like .gitignore, INDEX.md

        const parent = relPath.split('/').slice(0, -1).join('/')
        const size = (() => { try { return statSync(fullPath).size } catch { return 0 } })()
        const sizeStr = size > 1024 ? `${(size / 1024).toFixed(0)}KB` : `${size}B`
        const entry = `${relPath} — ${desc} (${sizeStr})`

        if (relPath === 'docs/brief.md' || relPath === 'docs/spec.md' || parent === 'docs/phase_docs') {
          categories.context.push(entry)
        } else if (parent.startsWith('docs/design')) {
          categories.design.push(entry)
        } else if (parent.startsWith('docs/architecture')) {
          categories.architecture.push(entry)
        } else if (parent.startsWith('docs/')) {
          categories.docs.push(entry)
        } else if (parent.startsWith('src') || parent.startsWith('lib')) {
          categories.source.push(entry)
        } else if (parent.startsWith('tests') || parent.startsWith('test')) {
          categories.tests.push(entry)
        } else if (parent.startsWith('scripts')) {
          categories.scripts.push(entry)
        } else {
          categories.root.push(entry)
        }
      }
    }
  }

  walk(root)

  // Build INDEX.md
  const lines = [`# Project Index — ${project.name}\n`]

  // Config
  lines.push('## Config')
  if (project.runtime_type) lines.push(`- Runtime: ${project.runtime_type}`)
  if (techStack.length) lines.push(`- Tech: ${techStack.join(', ')}`)
  if (project.service_name) lines.push(`- Service: ${project.service_name}`)
  if (project.port) lines.push(`- Port: ${project.port}`)
  lines.push('')

  const addSection = (title, entries) => {
    if (entries.length === 0) return
    lines.push(`## ${title}`)
    entries.sort().forEach(e => lines.push(e))
    lines.push('')
  }

  addSection('Project Context', categories.context)
  addSection('Design', categories.design)
  addSection('Architecture', categories.architecture)
  addSection('Documentation', categories.docs)
  addSection('Source', categories.source)
  addSection('Tests', categories.tests)
  addSection('Scripts', categories.scripts)
  addSection('Root Files', categories.root)

  // Write
  const indexPath = join(root, 'docs', 'INDEX.md')
  const docsDir = join(root, 'docs')
  if (!existsSync(docsDir)) mkdirSync(docsDir, { recursive: true })
  writeFileSync(indexPath, lines.join('\n'))

  return true
}

/**
 * Write a phase summary doc after stage gate approval.
 * Purely mechanical — uses deliverable summaries from DB.
 */
export function writePhaseDoc(projectId, stage) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return false

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return false

  // Get approved deliverables for this stage
  const deliverables = db.prepare(`
    SELECT t.title, td.summary, t.department_id, td.created_at
    FROM task_deliverables td
    JOIN tasks t ON t.id = td.task_id
    WHERE td.project_id = ? AND t.stage = ? AND td.status = 'approved'
    ORDER BY t.sort_order ASC, t.created_at ASC
  `).all(projectId, stage)

  if (deliverables.length === 0) return false

  // Determine sequence number
  const phaseDir = join(root, 'docs', 'phase_docs')
  if (!existsSync(phaseDir)) mkdirSync(phaseDir, { recursive: true })
  let existingDocs
  try { existingDocs = readdirSync(phaseDir).filter(f => f.endsWith('.md')) } catch { existingDocs = [] }
  const seqNum = String(existingDocs.length + 1).padStart(2, '0')

  // Build content
  const lines = [`# ${stage.charAt(0).toUpperCase() + stage.slice(1)} Stage — Complete\n`]
  lines.push(`Completed: ${new Date().toISOString().split('T')[0]}\n`)

  lines.push('## Deliverables')
  for (const del of deliverables) {
    // Use title only — summary may contain raw content/narration
    lines.push(`- **${del.title}** (${del.department_id})`)
  }
  lines.push('')

  // List files added/modified during this stage
  lines.push('## Files')
  lines.push('See docs/INDEX.md for current file listing.\n')

  lines.push('## Next')
  lines.push(`Read relevant files from INDEX.md for context on what this stage produced.`)

  const filename = `${seqNum}-${stage}-summary.md`
  writeFileSync(join(phaseDir, filename), lines.join('\n'))

  return true
}

// ─── Return to Ideas ────────────────────────────────────────────────────

/**
 * Dissolve a project back to the Ideas Lab.
 * Deletes project, tasks, deliverables, briefs, stage settings, audit log.
 * Unlinks idea and sets it back to 'exploring'. Canvas items are preserved.
 */
export function returnToIdeas(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  // Find linked idea
  const idea = db.prepare('SELECT id, name FROM ideas WHERE project_id = ?').get(projectId)

  // Clean up systemd services if configured
  if (project.runtime_config) {
    try {
      const config = JSON.parse(project.runtime_config)
      if (config?.services) {
        for (const svc of config.services) {
          try {
            execChild('systemctl --user stop ' + svc.name, () => {})
            execChild('systemctl --user disable ' + svc.name, () => {})
          } catch { /* best effort */ }
          // Remove unit file
          const unitPath = join(homedir(), '.config', 'systemd', 'user', svc.name + '.service')
          if (existsSync(unitPath)) {
            try { rmSync(unitPath) } catch { /* best effort */ }
          }
        }
        try { execChild('systemctl --user daemon-reload', () => {}) } catch { /* best effort */ }
      }
    } catch { /* malformed config, skip */ }
  }

  // Remove project directory from disk
  if (project.path) {
    const projectPath = resolveProjectPath(project.path)
    if (projectPath && existsSync(projectPath)) {
      try {
        rmSync(projectPath, { recursive: true, force: true })
      } catch (e) {
        console.error('[Project] Failed to remove project directory:', e.message)
      }
    }
  }

  db.transaction(() => {
    // Delete task deliverables
    db.prepare('DELETE FROM task_deliverables WHERE project_id = ?').run(projectId)
    // Delete tasks
    db.prepare('DELETE FROM tasks WHERE project_id = ?').run(projectId)
    // Delete stage settings
    db.prepare('DELETE FROM project_stage_settings WHERE project_id = ?').run(projectId)
    // Delete briefs linked to the idea (not the project — briefs are linked via idea_id)
    if (idea) {
      db.prepare('DELETE FROM briefs WHERE idea_id = ?').run(idea.id)
    }
    // Clean up audit log
    db.prepare('DELETE FROM audit_log WHERE project_id = ?').run(projectId)
    // Unlink idea and set back to exploring
    if (idea) {
      db.prepare("UPDATE ideas SET project_id = NULL, status = 'exploring', updated_at = datetime('now') WHERE id = ?").run(idea.id)
    }
    // Delete the project
    db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
  })()

  return { ok: true, ideaId: idea?.id || null, projectName: project.name }
}

/**
 * Archive a project — hides from active list, preserves all data.
 * Stops running services if any.
 */
export function archiveProject(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }
  if (project.status === 'archived') return { ok: true, already: true }

  // Stop services if running
  if (project.runtime_config) {
    try {
      const config = JSON.parse(project.runtime_config)
      if (config?.services) {
        for (const svc of config.services) {
          try { execChild('systemctl --user stop ' + svc.name, () => {}) } catch { /* best effort */ }
        }
      }
    } catch { /* malformed config */ }
  }

  // Check for in_progress tasks — block archive if any are running
  const running = db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status IN ('in_progress', 'validating')"
  ).get(projectId)
  if (running.count > 0) {
    return { ok: false, reason: `Cannot archive: ${running.count} task(s) still running. Stop them first.` }
  }

  db.prepare("UPDATE projects SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(projectId)

  return { ok: true, projectName: project.name }
}

/**
 * Unarchive a project — restore to active status.
 */
export function unarchiveProject(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }
  if (project.status !== 'archived') return { ok: false, reason: 'Project is not archived' }

  db.prepare("UPDATE projects SET status = 'active', updated_at = datetime('now') WHERE id = ?").run(projectId)

  return { ok: true, projectName: project.name }
}

/**
 * Permanently delete a project — removes DB records, project directory, and service config.
 * This is destructive and irreversible.
 */
export function deleteProject(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  // Block if tasks are running
  const running = db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status IN ('in_progress', 'validating')"
  ).get(projectId)
  if (running.count > 0) {
    return { ok: false, reason: `Cannot delete: ${running.count} task(s) still running.` }
  }

  // Clean up systemd services
  if (project.runtime_config) {
    try {
      const config = JSON.parse(project.runtime_config)
      if (config?.services) {
        for (const svc of config.services) {
          try {
            execChild('systemctl --user stop ' + svc.name, () => {})
            execChild('systemctl --user disable ' + svc.name, () => {})
          } catch { /* best effort */ }
          const unitPath = join(homedir(), '.config', 'systemd', 'user', svc.name + '.service')
          if (existsSync(unitPath)) {
            try { rmSync(unitPath) } catch { /* best effort */ }
          }
        }
        try { execChild('systemctl --user daemon-reload', () => {}) } catch { /* best effort */ }
      }
    } catch { /* malformed config */ }
  }

  // Remove project directory
  if (project.path) {
    const projectPath = resolveProjectPath(project.path)
    if (projectPath && existsSync(projectPath)) {
      try {
        rmSync(projectPath, { recursive: true, force: true })
      } catch (e) {
        console.error('[Project] Failed to remove project directory:', e.message)
      }
    }
  }

  // Find linked idea
  const idea = db.prepare('SELECT id FROM ideas WHERE project_id = ?').get(projectId)

  db.transaction(() => {
    db.prepare('DELETE FROM task_deliverables WHERE project_id = ?').run(projectId)
    db.prepare('DELETE FROM tasks WHERE project_id = ?').run(projectId)
    db.prepare('DELETE FROM project_stage_settings WHERE project_id = ?').run(projectId)
    if (idea) {
      db.prepare('DELETE FROM briefs WHERE idea_id = ?').run(idea.id)
    }
    db.prepare('DELETE FROM audit_log WHERE project_id = ?').run(projectId)
    if (idea) {
      db.prepare("UPDATE ideas SET project_id = NULL, status = 'exploring', updated_at = datetime('now') WHERE id = ?").run(idea.id)
    }
    db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
  })()

  return { ok: true, projectName: project.name }
}

/**
 * Git commit + tag at gate advance — captures ALL files at the end of a stage.
 * Tag format: gate/{stage}-complete
 * This allows sendBack to git reset --hard to the right point.
 */
export async function gitCommitGate(projectId, completedStage) {
  const project = getProject(projectId)
  if (!project?.path) return { ok: true, message: 'No project path', hash: null, tag: null }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: true, message: 'No project directory', hash: null, tag: null }

  try {
    await execAsync('git add -A', { cwd, timeout: 5000 })
    const { stdout: status } = await execAsync('git status --porcelain', { cwd, timeout: 5000 })
    let hash = null
    if (status.trim()) {
      const message = `[gate] ${completedStage} stage complete`
      const { stdout } = await execAsync(`git commit -m ${JSON.stringify(message)}`, { cwd, timeout: 10000 })
      const hashMatch = stdout.match(/\[[\w-]+\s+([a-f0-9]+)\]/)
      hash = hashMatch ? hashMatch[1] : null
    }

    // Tag this point — force-update if tag exists (re-run scenario)
    const tag = `gate/${completedStage}-complete`
    try {
      await execAsync(`git tag -f ${tag}`, { cwd, timeout: 5000 })
    } catch { /* tag may fail if no commits, non-fatal */ }

    return { ok: true, hash, tag }
  } catch (err) {
    console.error(`[Project] gitCommitGate failed for ${completedStage}:`, err.message)
    return { ok: false, error: err.message }
  }
}

/**
 * Git reset to a gate tag — used by sendBack to restore filesystem state.
 * Resets to gate/{stage}-complete tag.
 * If tag doesn't exist, resets to initial commit (first commit in repo).
 */
export async function gitResetToGate(projectId, targetStage) {
  const project = getProject(projectId)
  if (!project?.path) return { ok: true, message: 'No project path' }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: true, message: 'No project directory' }

  const tag = `gate/${targetStage}-complete`

  try {
    // Check if tag exists
    const { stdout: tagExists } = await execAsync(`git tag -l ${tag}`, { cwd, timeout: 5000 })

    if (tagExists.trim()) {
      // Tag exists — reset to it
      await execAsync(`git reset --hard ${tag}`, { cwd, timeout: 10000 })
      // Clean untracked files that might have been added after the tag
      await execAsync('git clean -fd', { cwd, timeout: 5000 })
      return { ok: true, resetTo: tag }
    }

    // No tag — check if we need to go all the way back to initial state
    // For spec stage: reset to the first commit (project creation)
    if (targetStage === 'spec' || targetStage === 'brief') {
      const { stdout: firstCommit } = await execAsync('git rev-list --max-parents=0 HEAD', { cwd, timeout: 5000 })
      if (firstCommit.trim()) {
        await execAsync(`git reset --hard ${firstCommit.trim()}`, { cwd, timeout: 10000 })
        await execAsync('git clean -fd', { cwd, timeout: 5000 })
        return { ok: true, resetTo: 'initial commit' }
      }
    }

    return { ok: true, message: `No gate tag for ${targetStage}, filesystem not changed` }
  } catch (err) {
    console.error(`[Project] gitResetToGate failed:`, err.message)
    return { ok: false, error: err.message }
  }
}

// ─── Analytics Queries ──────────────────────────────────────────────────

/**
 * Get project analytics data from DB. No LLM calls — pure SQL aggregation.
 */
export function getProjectAnalytics(projectId) {
  const db = getDb()

  // Summary metrics
  const summary = db.prepare(`
    SELECT
      COUNT(*) as total_tasks,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as done_tasks,
      SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) as blocked_tasks,
      SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) as queued_tasks
    FROM tasks WHERE project_id = ?
  `).get(projectId)

  // Cost + token totals from attempts
  const costs = db.prepare(`
    SELECT
      COALESCE(SUM(tra.cost_usd), 0) as total_cost,
      COALESCE(SUM(tra.tokens_input), 0) as total_tokens_input,
      COALESCE(SUM(tra.tokens_output), 0) as total_tokens_output,
      COUNT(*) as total_attempts
    FROM task_run_attempts tra
    JOIN tasks t ON t.id = tra.task_id
    WHERE t.project_id = ?
  `).get(projectId)

  // Duration: first started to last completed
  const duration = db.prepare(`
    SELECT
      MIN(tra.started_at) as first_started,
      MAX(tra.completed_at) as last_completed
    FROM task_run_attempts tra
    JOIN tasks t ON t.id = tra.task_id
    WHERE t.project_id = ?
  `).get(projectId)

  // First-pass rate: tasks where attempt 1 completed successfully (no retry needed)
  const firstPass = db.prepare(`
    SELECT COUNT(DISTINCT t.id) as first_pass_count
    FROM tasks t
    WHERE t.project_id = ? AND t.status = 'done'
    AND (SELECT MAX(attempt) FROM task_run_attempts WHERE task_id = t.id AND status = 'completed') = 1
  `).get(projectId)

  // Stage breakdown
  const stageBreakdown = db.prepare(`
    SELECT
      t.stage,
      COUNT(*) as task_count,
      SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END) as done_count,
      COALESCE(SUM(tra_agg.cost), 0) as stage_cost,
      COALESCE(SUM(tra_agg.tokens_out), 0) as stage_tokens,
      COALESCE(AVG(tra_agg.duration_s), 0) as avg_duration_s,
      SUM(CASE WHEN t.status = 'done' AND tra_agg.max_attempt = 1 THEN 1 ELSE 0 END) as first_pass_count
    FROM tasks t
    LEFT JOIN (
      SELECT task_id,
        SUM(cost_usd) as cost,
        SUM(tokens_output) as tokens_out,
        CAST((julianday(MAX(completed_at)) - julianday(MIN(started_at))) * 86400 AS INTEGER) as duration_s,
        MAX(attempt) as max_attempt
      FROM task_run_attempts GROUP BY task_id
    ) tra_agg ON tra_agg.task_id = t.id
    WHERE t.project_id = ?
    GROUP BY t.stage
    ORDER BY CASE t.stage
      WHEN 'spec' THEN 1 WHEN 'design' THEN 2 WHEN 'build' THEN 3
      WHEN 'test' THEN 4 WHEN 'launch' THEN 5 WHEN 'maintain' THEN 6 WHEN 'grow' THEN 7
    END
  `).all(projectId)

  // Engine breakdown (with first-pass rate)
  const engineBreakdown = db.prepare(`
    SELECT
      eng.engine,
      eng.task_count,
      eng.total_cost,
      eng.avg_cost,
      eng.avg_duration_s,
      eng.first_pass_count
    FROM (
      SELECT
        CASE
          WHEN tra.session_key LIKE 'cli:claude-code:%' THEN 'Claude Code'
          WHEN tra.session_key LIKE 'cli:cursor:%' THEN 'Cursor'
          ELSE 'OpenClaw'
        END as engine,
        COUNT(DISTINCT t.id) as task_count,
        COALESCE(SUM(tra.cost_usd), 0) as total_cost,
        COALESCE(AVG(tra.cost_usd), 0) as avg_cost,
        COALESCE(AVG(
          CAST((julianday(tra.completed_at) - julianday(tra.started_at)) * 86400 AS INTEGER)
        ), 0) as avg_duration_s,
        SUM(CASE WHEN tra.attempt = 1 AND tra.status = 'completed' AND t.status = 'done' THEN 1 ELSE 0 END) as first_pass_count
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ? AND tra.status = 'completed'
      GROUP BY engine
    ) eng
  `).all(projectId)

  // Task details with attempt info
  const taskDetails = db.prepare(`
    SELECT
      t.id, t.title, t.stage, t.status, t.department_id,
      t.engine_override, t.model_override,
      (SELECT COUNT(*) FROM task_run_attempts WHERE task_id = t.id) as attempt_count,
      (SELECT SUM(cost_usd) FROM task_run_attempts WHERE task_id = t.id) as task_cost,
      (SELECT SUM(tokens_output) FROM task_run_attempts WHERE task_id = t.id) as task_tokens,
      (SELECT MIN(started_at) FROM task_run_attempts WHERE task_id = t.id) as started_at,
      (SELECT MAX(completed_at) FROM task_run_attempts WHERE task_id = t.id) as completed_at,
      (SELECT session_key FROM task_run_attempts WHERE task_id = t.id ORDER BY attempt DESC LIMIT 1) as last_session_key
    FROM tasks t
    WHERE t.project_id = ? AND t.status != 'queued'
    ORDER BY t.sort_order ASC, t.created_at ASC
  `).all(projectId)

  // Quality score
  const qualityTasks = db.prepare(`
    SELECT t.id, t.status,
      (SELECT MAX(attempt) FROM task_run_attempts WHERE task_id = t.id AND status = 'completed') as max_attempt,
      (SELECT COUNT(*) FROM task_run_attempts WHERE task_id = t.id AND status = 'completed') as completed_attempts
    FROM tasks t
    WHERE t.project_id = ? AND t.status IN ('done', 'blocked')
  `).all(projectId)

  let qualityScoreSum = 0
  let qualityCount = 0
  for (const qt of qualityTasks) {
    if (qt.status === 'blocked') {
      qualityScoreSum += 1
    } else if (qt.max_attempt === 1) {
      qualityScoreSum += 5  // first pass
    } else if (qt.completed_attempts <= 2) {
      qualityScoreSum += 4  // resumed and fixed
    } else {
      qualityScoreSum += 3  // retried and passed
    }
    qualityCount++
  }

  const completionRate = summary.total_tasks > 0 ? summary.done_tasks / summary.total_tasks : 0
  const firstPassRate = summary.done_tasks > 0 ? (firstPass?.first_pass_count || 0) / summary.done_tasks : 0

  let totalDurationS = 0
  if (duration?.first_started && duration?.last_completed) {
    totalDurationS = Math.round(
      (new Date(duration.last_completed).getTime() - new Date(duration.first_started).getTime()) / 1000
    )
  }

  return {
    summary: {
      total_tasks: summary.total_tasks,
      done_tasks: summary.done_tasks,
      blocked_tasks: summary.blocked_tasks,
      queued_tasks: summary.queued_tasks,
      total_cost: costs.total_cost,
      total_tokens_input: costs.total_tokens_input,
      total_tokens_output: costs.total_tokens_output,
      total_attempts: costs.total_attempts,
      total_duration_s: totalDurationS,
      completion_rate: completionRate,
      first_pass_rate: firstPassRate,
      quality_score: qualityCount > 0 ? qualityScoreSum / qualityCount : 0,
    },
    stages: stageBreakdown,
    engines: engineBreakdown,
    tasks: taskDetails,
  }
}

/**
 * Get or create a Dex review for a project.
 */
export function getProjectReview(projectId) {
  const db = getDb()
  const review = db.prepare(
    'SELECT * FROM project_reviews WHERE project_id = ? ORDER BY created_at DESC LIMIT 1'
  ).get(projectId)
  if (!review) return null
  return {
    ...review,
    scorecard: JSON.parse(review.scorecard_json),
    summary: JSON.parse(review.summary_json),
  }
}

/**
 * Save a Dex review for a project (upsert — replaces existing).
 */
export function saveProjectReview(projectId, scorecard, summary, assessment) {
  const db = getDb()
  // Delete existing review if any
  db.prepare('DELETE FROM project_reviews WHERE project_id = ?').run(projectId)

  const id = randomUUID()
  db.prepare(`
    INSERT INTO project_reviews (id, project_id, scorecard_json, summary_json, assessment, created_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
  `).run(id, projectId, JSON.stringify(scorecard), JSON.stringify(summary), assessment)

  return getProjectReview(projectId)
}
