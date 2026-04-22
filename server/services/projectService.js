/**
 * @module server/services/projectService
 * Project Studio service — projects CRUD, DevOps, lifecycle, doc generation.
 * Dashboard, analytics, file browser, git, and index functions have been
 * extracted to dedicated modules and are re-exported for backward compat.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import * as projectRepo from '../repos/projectRepo.js'
import * as taskRepo from '../repos/taskRepo.js'
import * as briefRepo from '../repos/briefRepo.js'
import * as deliverableRepo from '../repos/deliverableRepo.js'
import * as stageSettingsRepo from '../repos/stageSettingsRepo.js'
import * as auditRepo from '../repos/auditRepo.js'
import * as reviewRepo from '../repos/reviewRepo.js'
import * as ideaRepo from '../repos/ideaRepo.js'
import { exec as execChild } from 'node:child_process'
import { mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { VALID_ENGINES } from '../constants/engines.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

// ─── Re-exports from extracted modules (backward compat) ───────────────

export { resolveProjectPath, getProjectFileTree, getProjectFileContent, listProjectDocsFolder, BINARY_EXTENSIONS, SKIP_DIRS } from './fileBrowserService.js'
export { gitInit, gitCommitTask, gitTagTask, gitRevertLast, gitRevertTaskCommit, gitCommitGate, gitResetToGate } from '../utils/git.js'
export { updateProjectIndex, SKIP_DIRS_INDEX } from './indexService.js'
export { getProjectAnalytics } from './analyticsService.js'
export { getDashboardStats, getPendingApprovals, getPendingProposals, getRecentActivity } from './dashboardService.js'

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
  const existing = projectRepo.findSlug(slug)
  if (!existing) return slug

  let i = 2
  while (projectRepo.findSlug(`${slug}-${i}`)) {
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
  return projectRepo.findById(id)
}

export function createProjectFromBrief(briefId) {
  const brief = briefRepo.findById(briefId)
  if (!brief) throw new NotFoundError('Brief', briefId)

  const content = JSON.parse(brief.content_json)
  const id = randomUUID()
  const slug = ensureUniqueSlug(generateSlug(content.name))

  // Extract tech stack and description from brief content if available
  const techStack = content.techStack || content.tech_stack || []
  const description = content.description || content.summary || ''

  const now = new Date().toISOString().replace('T', ' ').slice(0, 19)
  projectRepo.create({
    id, name: content.name, slug, description,
    tech_stack: JSON.stringify(techStack),
    stage: 'spec', status: 'active',
    created_at: now, updated_at: now,
  })

  // Link brief to project (no repo function for setting project_id on briefs)
  getDb().prepare('UPDATE briefs SET project_id = ? WHERE id = ?').run(id, briefId)

  // Link idea to project
  ideaRepo.linkToProject(brief.idea_id, id)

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
  projectRepo.updateField(id, 'path', dbPath)

  // Create initial INDEX.md
  updateProjectIndex(id)

  // Auto-create the spec task (every project needs one)
  const specTaskId = randomUUID()
  taskRepo.create({
    id: specTaskId, project_id: id, department_id: 'product',
    title: 'Write product spec',
    description: 'Analyse the approved brief and produce a detailed product spec with structured task plan.',
    stage: 'spec', status: 'queued', priority: 'critical',
    task_type: 'feature', sort_order: 0,
    created_at: now, updated_at: now,
  })

  return getProject(id)
}

/**
 * Scaffold/repair an existing project — ensures directory, brief doc, and spec
 * task exist. Follows the same pattern as createProjectFromBrief but for a
 * project that already exists in the DB (e.g. sent back to spec with tasks deleted).
 * Returns { scaffolded: string[], project } listing what was created.
 */
export function scaffoldProject(projectId) {
  const project = getProject(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const scaffolded = []
  const db = getDb()

  // 1. Resolve or create project directory
  let projectPath = project.path?.replace(/^~/, homedir())
  if (!projectPath) {
    const slug = ensureUniqueSlug(generateSlug(project.name))
    projectPath = join(homedir(), '.openclaw', 'workspace', 'projects', slug)
    const dbPath = `~/.openclaw/workspace/projects/${slug}`
    projectRepo.updateField(projectId, 'path', dbPath)
    scaffolded.push(`Set project path: ${dbPath}`)
  }

  if (!existsSync(projectPath)) {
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
      writeFileSync(join(projectPath, 'README.md'), `# ${project.name}\n\n${project.description || ''}\n`)
    }
    if (!existsSync(join(projectPath, '.gitignore'))) {
      writeFileSync(join(projectPath, '.gitignore'), `node_modules/\ndist/\n.env\n*.log\n.DS_Store\n`)
    }
    scaffolded.push(`Created project directory: ${projectPath}`)
  }

  // 2. Write brief doc if brief exists but docs/brief.md doesn't
  const brief = db.prepare(
    "SELECT content_json FROM briefs WHERE project_id = ? AND status = 'approved' ORDER BY version DESC LIMIT 1"
  ).get(projectId)
  if (brief?.content_json && !existsSync(join(projectPath, 'docs', 'brief.md'))) {
    const content = JSON.parse(brief.content_json)
    const briefMd = formatBriefAsMarkdown(content)
    mkdirSync(join(projectPath, 'docs'), { recursive: true })
    writeFileSync(join(projectPath, 'docs', 'brief.md'), briefMd)
    scaffolded.push('Wrote docs/brief.md')
  }

  // 3. Create spec task if at spec stage with no tasks
  const stage = project.stage || 'spec'
  const stageTasks = db.prepare(
    'SELECT id FROM tasks WHERE project_id = ? AND stage = ?'
  ).all(projectId, stage)

  if (stageTasks.length === 0 && stage === 'spec' && brief) {
    const specTaskId = randomUUID()
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19)
    taskRepo.create({
      id: specTaskId, project_id: projectId, department_id: 'product',
      title: 'Write product spec',
      description: 'Analyse the approved brief and produce a detailed product spec with structured task plan.',
      stage: 'spec', status: 'queued', priority: 'critical',
      task_type: 'feature', sort_order: 0,
      created_at: now, updated_at: now,
    })
    scaffolded.push('Created spec task: Write product spec')
  }

  // 4. Update project index
  try { updateProjectIndex(projectId) } catch { /* non-critical */ }

  return { scaffolded, project: getProject(projectId) }
}

export function updateProject(id, updates) {
  const allowedFields = [
    'name', 'stage', 'status', 'token_budget', 'token_spent',
    'slug', 'path', 'runtime_type', 'service_name', 'port',
    'github_repo', 'github_push_enabled', 'github_push_pending', 'default_branch', 'tech_stack', 'ports', 'description', 'published_url', 'runtime_config',
    // Phase 2 P2a — per-project mode columns (reports, QA block). NULL preserves
    // current behaviour; resolvers wire in Phase 3 (#012, #001b residual).
    'reports_mode', 'qa_block_mode',
  ]

  const filtered = {}
  for (const [key, value] of Object.entries(updates)) {
    if (allowedFields.includes(key)) {
      // JSON-encode arrays/objects for tech_stack
      filtered[key] = (key === 'tech_stack' || key === 'ports') && Array.isArray(value) ? JSON.stringify(value) : (key === 'runtime_config' && typeof value === 'object' && value !== null) ? JSON.stringify(value) : value
    }
  }

  if (Object.keys(filtered).length === 0) return getProject(id)

  projectRepo.updateFields(id, filtered)
  return getProject(id)
}

// ─── DevOps ─────────────────────────────────────────────────────────────

/** List all projects for the DevOps page (all projects, including non-pipeline ones) */
export function listDevOpsProjects() {
  const rows = projectRepo.listForDevOps()

  return rows.map(row => ({
    ...row,
    tech_stack: safeParseTechStack(row.tech_stack),
    ports: safeParseJson(row.ports, []), runtime_config: safeParseJson(row.runtime_config, null),
  }))
}

/** Get a single project's DevOps data by id */
export function getDevOpsProject(id) {
  const row = projectRepo.findForDevOps(id)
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
  projectRepo.updateField(projectId, 'published_url', url || null)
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
  const project = getProject(projectId)
  if (!project) return null

  const brief = briefRepo.findLatestByProjectId(projectId)

  // Tasks query includes extra subqueries (last_attempt, started_at) not in taskRepo.findByProjectId
  const tasks = getDb().prepare(`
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
  const idea = ideaRepo.findByProjectId(projectId)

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
  const project = projectRepo.findById(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const slug = project.slug
  if (!slug) throw new ValidationError('Project has no slug')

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
  projectRepo.updateField(projectId, 'path', dbPath)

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
  const project = projectRepo.findById(projectId)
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
  const pathVal = projectRepo.findPathById(projectId)
  const project = pathVal ? { path: pathVal } : null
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
  const project = projectRepo.findById(projectId)
  if (!project?.path) return false

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return false

  // Get approved deliverables for this stage (complex join, no repo match)
  const deliverables = getDb().prepare(`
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
    // Delete task deliverables (CASCADE would handle this but we keep it
    // explicit for clarity + to survive future schema churn).
    deliverableRepo.deleteByProjectId(projectId, db)
    // Delete tasks (CASCADEs task_run_attempts, impact_assessment_items)
    taskRepo.deleteByProjectId(projectId, db)
    // Delete stage settings (CASCADE)
    stageSettingsRepo.deleteByProjectId(projectId, db)

    // ── NO ACTION FK cleanup — must delete explicitly before the project ──
    // These tables have FK → projects with ON DELETE NO ACTION, so they
    // block project deletion unless cleared first. Missing ones caused
    // the "500 FOREIGN KEY constraint failed" error on delete.
    db.prepare('DELETE FROM authority_rules WHERE project_id = ?').run(projectId)
    db.prepare('DELETE FROM dex_budget_gates WHERE project_id = ?').run(projectId)
    db.prepare('DELETE FROM dex_monitors WHERE project_id = ?').run(projectId)
    db.prepare('DELETE FROM dex_project_notes WHERE project_id = ?').run(projectId)
    db.prepare('DELETE FROM notification_preferences WHERE project_id = ?').run(projectId)
    db.prepare('DELETE FROM notifications WHERE project_id = ?').run(projectId)

    // dex_sessions has NO ACTION FK → projects, and its children
    // (dex_messages, audit_log rows scoped to a session) also have NO
    // ACTION FK → dex_sessions. Clean grandchildren → children → sessions.
    db.prepare(
      `DELETE FROM dex_messages WHERE session_id IN (
         SELECT id FROM dex_sessions WHERE project_id = ?
       )`,
    ).run(projectId)
    db.prepare(
      `DELETE FROM audit_log WHERE session_id IN (
         SELECT id FROM dex_sessions WHERE project_id = ?
       )`,
    ).run(projectId)
    db.prepare('DELETE FROM dex_sessions WHERE project_id = ?').run(projectId)

    // Delete briefs linked to the idea (no repo function for deleteByIdeaId)
    if (ideaId) {
      db.prepare('DELETE FROM briefs WHERE idea_id = ?').run(ideaId)
    }
    // Clean up project-scoped audit_log rows (separate from session-scoped above)
    auditRepo.deleteByProjectId(projectId, db)
    // Unlink idea and set back to exploring
    if (unlinkIdea && ideaId) {
      ideaRepo.updateFields(ideaId, { project_id: null, status: 'exploring' }, db)
    }
    // Delete the project (CASCADE fires for remaining CASCADE children:
    // tasks, task_deliverables, impact_assessments, pipeline_runs,
    // project_analysis_cache, project_chat_canvas, project_chat_messages,
    // project_chat_sessions, project_reviews, project_stage_settings,
    // work_queue. SET NULL fires for: briefs, ideas, proposals,
    // validation_reports.)
    projectRepo.deleteById(projectId, db)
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
  const project = projectRepo.findById(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  // Find linked idea
  const idea = ideaRepo.findByProjectId(projectId)

  cleanupProject(project, { removeDir: true })
  deleteProjectRecords(db, projectId, idea?.id, { unlinkIdea: true })

  return { ok: true, ideaId: idea?.id || null, projectName: project.name }
}

/**
 * Archive a project — hides from active list, preserves all data.
 * Stops running services if any.
 */
export function archiveProject(projectId) {
  const project = projectRepo.findById(projectId)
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

  // Check for in_progress tasks — block archive if any are running (complex status IN, no exact repo match)
  const running = getDb().prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status IN ('in_progress', 'validating')"
  ).get(projectId)
  if (running.count > 0) {
    return { ok: false, reason: `Cannot archive: ${running.count} task(s) still running. Stop them first.` }
  }

  projectRepo.updateField(projectId, 'status', 'archived')

  return { ok: true, projectName: project.name }
}

/**
 * Unarchive a project — restore to active status.
 */
export function unarchiveProject(projectId) {
  const project = projectRepo.findById(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }
  if (project.status !== 'archived') return { ok: false, reason: 'Project is not archived' }

  projectRepo.updateField(projectId, 'status', 'active')

  return { ok: true, projectName: project.name }
}

/**
 * Permanently delete a project — removes DB records and (optionally) the
 * project directory. Destructive and irreversible.
 *
 * @param {string} projectId
 * @param {object} [options]
 * @param {boolean} [options.keepFolder=false] - skip `rm -rf <project.path>`; DB-only delete.
 * @param {boolean} [options.force=false] - bypass the running-task block (extra CEO confirmation required in UI).
 * @returns {{ ok: boolean, projectName?: string, reason?: string, runningTasks?: number }}
 */
export function deleteProject(projectId, options = {}) {
  const { keepFolder = false, force = false } = options
  const db = getDb()
  const project = projectRepo.findById(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  // Block if tasks are running, unless caller forces through. The UI uses
  // the runningTasks field to offer a "force delete anyway" second step.
  const running = db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status IN ('in_progress', 'validating')"
  ).get(projectId)
  if (running.count > 0 && !force) {
    return {
      ok: false,
      reason: `Cannot delete: ${running.count} task(s) still running.`,
      runningTasks: running.count,
    }
  }

  const idea = ideaRepo.findByProjectId(projectId)

  cleanupProject(project, { removeDir: !keepFolder })
  deleteProjectRecords(db, projectId, idea?.id, { unlinkIdea: true })

  return { ok: true, projectName: project.name, folderRemoved: !keepFolder, forced: force }
}

// ─── Dex Reviews ───────────────────────────────────────────────────────

/**
 * Get or create a Dex review for a project.
 */
export function getProjectReview(projectId) {
  const review = reviewRepo.findLatestByProjectId(projectId)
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
  // Delete existing review if any
  reviewRepo.deleteByProjectId(projectId)

  const id = randomUUID()
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19)
  reviewRepo.create({
    id, project_id: projectId,
    scorecard_json: JSON.stringify(scorecard),
    summary_json: JSON.stringify(summary),
    assessment, created_at: now,
  })

  return getProjectReview(projectId)
}

// ─── Build Engine & Execution Settings (moved from stageSettingsService) ─

/**
 * Get the build engine and default model for a project.
 * Returns { build_engine, default_model }.
 */
export function getBuildEngine(projectId) {
  // Need both build_engine and default_model — no single repo function for this combo
  const row = getDb().prepare('SELECT build_engine, default_model FROM projects WHERE id = ?').get(projectId)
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
  const fields = {}

  if (engine !== undefined) {
    if (!VALID_ENGINES.includes(engine)) throw new ValidationError(`Invalid engine: ${engine}`)
    fields.build_engine = engine
  }

  if (default_model !== undefined) {
    fields.default_model = default_model || null
  }

  if (Object.keys(fields).length === 0) throw new ValidationError('No fields to update')

  projectRepo.updateFields(projectId, fields)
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
  const current = getExecutionSettings(projectId)

  const timeoutEnabled = settings.timeout_enabled !== undefined ? (settings.timeout_enabled ? 1 : 0) : (current.timeout_enabled ? 1 : 0)
  // Enforce minimum 5 minutes
  let timeoutMinutes = settings.timeout_minutes !== undefined ? settings.timeout_minutes : current.timeout_minutes
  if (timeoutMinutes < 5) timeoutMinutes = 5
  if (timeoutMinutes > 480) timeoutMinutes = 480

  const autoRetryEnabled = settings.auto_retry_enabled !== undefined ? (settings.auto_retry_enabled ? 1 : 0) : (current.auto_retry_enabled ? 1 : 0)
  let autoRetryMax = settings.auto_retry_max !== undefined ? settings.auto_retry_max : current.auto_retry_max
  if (autoRetryMax < 1) autoRetryMax = 1
  if (autoRetryMax > 5) autoRetryMax = 5

  projectRepo.updateFields(projectId, {
    timeout_enabled: timeoutEnabled,
    timeout_minutes: timeoutMinutes,
    auto_retry_enabled: autoRetryEnabled,
    auto_retry_max: autoRetryMax,
  })

  return getExecutionSettings(projectId)
}
