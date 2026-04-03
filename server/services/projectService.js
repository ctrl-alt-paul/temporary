/**
 * @module server/services/projectService
 * Project Studio service — projects CRUD, DevOps, lifecycle, doc generation.
 * Dashboard, analytics, file browser, git, and index functions have been
 * extracted to dedicated modules and are re-exported for backward compat.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { exec as execChild } from 'node:child_process'
import { mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { VALID_ENGINES } from '../constants/engines.js'

// ─── Re-exports from extracted modules (backward compat) ───────────────

export { resolveProjectPath, getProjectFileTree, getProjectFileContent, BINARY_EXTENSIONS, SKIP_DIRS } from './fileBrowserService.js'
export { gitInit, gitCommitTask, gitTagTask, gitRevertLast, gitRevertTaskCommit, gitCommitGate, gitResetToGate } from '../utils/git.js'
export { updateProjectIndex, SKIP_DIRS_INDEX } from './indexService.js'
export { getProjectAnalytics } from './analyticsService.js'
export { getDashboardStats, getPendingApprovals, getRecentActivity } from './dashboardService.js'

// Import resolveProjectPath for local use
import { resolveProjectPath } from './fileBrowserService.js'
import { updateProjectIndex } from './indexService.js'

// ─── Inline imports for local use ──────────────────────────────────────

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, relative } from 'node:path'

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

// ─── Project With Details ──────────────────────────────────────────────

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

// ─── Project Directory ─────────────────────────────────────────────────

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

// ─── Phase Docs ────────────────────────────────────────────────────────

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

// ─── Cleanup helper (shared by returnToIdeas & deleteProject) ──────────

/**
 * Clean up systemd services and optionally remove the project directory.
 * @param {object} project - The project DB row
 * @param {{ removeDir?: boolean }} options
 */
function cleanupProject(project, options = {}) {
  const { removeDir = true } = options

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
  if (removeDir && project.path) {
    const projectPath = resolveProjectPath(project.path)
    if (projectPath && existsSync(projectPath)) {
      try {
        rmSync(projectPath, { recursive: true, force: true })
      } catch (e) {
        console.error('[Project] Failed to remove project directory:', e.message)
      }
    }
  }
}

/**
 * Delete project-related DB records in a transaction.
 * @param {object} db - Database instance
 * @param {string} projectId
 * @param {string|null} ideaId - Linked idea id (if any)
 * @param {{ unlinkIdea?: boolean }} options
 */
function deleteProjectRecords(db, projectId, ideaId, options = {}) {
  const { unlinkIdea = true } = options

  db.transaction(() => {
    // Delete task deliverables
    db.prepare('DELETE FROM task_deliverables WHERE project_id = ?').run(projectId)
    // Delete tasks
    db.prepare('DELETE FROM tasks WHERE project_id = ?').run(projectId)
    // Delete stage settings
    db.prepare('DELETE FROM project_stage_settings WHERE project_id = ?').run(projectId)
    // Delete briefs linked to the idea
    if (ideaId) {
      db.prepare('DELETE FROM briefs WHERE idea_id = ?').run(ideaId)
    }
    // Clean up audit log
    db.prepare('DELETE FROM audit_log WHERE project_id = ?').run(projectId)
    // Unlink idea and set back to exploring
    if (unlinkIdea && ideaId) {
      db.prepare("UPDATE ideas SET project_id = NULL, status = 'exploring', updated_at = datetime('now') WHERE id = ?").run(ideaId)
    }
    // Delete the project
    db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
  })()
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

  cleanupProject(project, { removeDir: true })
  deleteProjectRecords(db, projectId, idea?.id, { unlinkIdea: true })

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

  // Find linked idea
  const idea = db.prepare('SELECT id FROM ideas WHERE project_id = ?').get(projectId)

  cleanupProject(project, { removeDir: true })
  deleteProjectRecords(db, projectId, idea?.id, { unlinkIdea: true })

  return { ok: true, projectName: project.name }
}

// ─── Dex Reviews ───────────────────────────────────────────────────────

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

// ─── Build Engine & Execution Settings (moved from stageSettingsService) ─

/**
 * Get the build engine and default model for a project.
 * Returns { build_engine, default_model }.
 */
export function getBuildEngine(projectId) {
  const db = getDb()
  const row = db.prepare('SELECT build_engine, default_model FROM projects WHERE id = ?').get(projectId)
  const engine = row?.build_engine || 'openclaw'
  return {
    build_engine: VALID_ENGINES.includes(engine) ? engine : 'openclaw',
    default_model: row?.default_model || null,
  }
}

/**
 * Set the build engine and/or default model for a project.
 * Accepts { engine?, default_model? } — updates only provided fields.
 */
export function setBuildEngine(projectId, { engine, default_model } = {}) {
  const db = getDb()
  const updates = []
  const params = []

  if (engine !== undefined) {
    if (!VALID_ENGINES.includes(engine)) throw new Error(`Invalid engine: ${engine}`)
    updates.push('build_engine = ?')
    params.push(engine)
  }

  if (default_model !== undefined) {
    updates.push('default_model = ?')
    params.push(default_model || null)
  }

  if (updates.length === 0) throw new Error('No fields to update')

  updates.push("updated_at = datetime('now')")
  params.push(projectId)

  db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params)
  return getBuildEngine(projectId)
}

/**
 * Get execution settings for a project (timeout + auto-retry).
 */
export function getExecutionSettings(projectId) {
  const db = getDb()
  const row = db.prepare(
    'SELECT timeout_enabled, timeout_minutes, auto_retry_enabled, auto_retry_max FROM projects WHERE id = ?'
  ).get(projectId)
  return {
    timeout_enabled: !!row?.timeout_enabled,
    timeout_minutes: row?.timeout_minutes ?? 15,
    auto_retry_enabled: !!row?.auto_retry_enabled,
    auto_retry_max: row?.auto_retry_max ?? 2,
  }
}

/**
 * Update execution settings for a project.
 */
export function updateExecutionSettings(projectId, settings) {
  const db = getDb()
  const current = getExecutionSettings(projectId)

  const timeoutEnabled = settings.timeout_enabled !== undefined ? (settings.timeout_enabled ? 1 : 0) : (current.timeout_enabled ? 1 : 0)
  // Enforce minimum 5 minutes
  let timeoutMinutes = settings.timeout_minutes !== undefined ? settings.timeout_minutes : current.timeout_minutes
  if (timeoutMinutes < 5) timeoutMinutes = 5
  if (timeoutMinutes > 120) timeoutMinutes = 120

  const autoRetryEnabled = settings.auto_retry_enabled !== undefined ? (settings.auto_retry_enabled ? 1 : 0) : (current.auto_retry_enabled ? 1 : 0)
  let autoRetryMax = settings.auto_retry_max !== undefined ? settings.auto_retry_max : current.auto_retry_max
  if (autoRetryMax < 1) autoRetryMax = 1
  if (autoRetryMax > 5) autoRetryMax = 5

  db.prepare(`
    UPDATE projects SET
      timeout_enabled = ?, timeout_minutes = ?,
      auto_retry_enabled = ?, auto_retry_max = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(timeoutEnabled, timeoutMinutes, autoRetryEnabled, autoRetryMax, projectId)

  return getExecutionSettings(projectId)
}
