/**
 * Project Chat service — canvas CRUD, message storage, prompt builder, apply execution,
 * brief versioning, and code analysis orchestration.
 * Mirrors ideasService.js pattern for project-level chat with change canvas.
 */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { VALID_SECTIONS, SECTION_LABELS, buildProjectChatSystemPrompt } from './projectChatExtractor.js'
import { getProject, PROJECT_STAGES } from './projectService.js'
import * as taskService from './taskService.js'
import { spawnCliEngine, getHeadHash } from './cliEngineService.js'

// ─── Sessions ────────────────────────────────────────────────────────────────

/** List sessions for a project, newest first */
export function listSessions(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_sessions
    WHERE project_id = ?
    ORDER BY created_at DESC
  `).all(projectId)
}

/** Get a single session by ID */
export function getSession(sessionId) {
  const db = getDb()
  return db.prepare('SELECT * FROM project_chat_sessions WHERE id = ?').get(sessionId)
}

/** Create a new session — returns the created row */
export function createSession(projectId, { title = null, modelUsed = null } = {}) {
  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO project_chat_sessions (id, project_id, title, status, model_used, created_at, updated_at)
    VALUES (?, ?, ?, 'active', ?, datetime('now'), datetime('now'))
  `).run(id, projectId, title, modelUsed)
  return db.prepare('SELECT * FROM project_chat_sessions WHERE id = ?').get(id)
}

/** Update session fields (title, summary, status, model_used) */
export function updateSession(sessionId, updates) {
  const db = getDb()
  const allowed = ['title', 'summary', 'status', 'model_used']
  const sets = []
  const values = []
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      sets.push(`${key} = ?`)
      values.push(updates[key])
    }
  }
  if (sets.length === 0) return getSession(sessionId)
  sets.push("updated_at = datetime('now')")
  values.push(sessionId)
  db.prepare(`UPDATE project_chat_sessions SET ${sets.join(', ')} WHERE id = ?`).run(...values)
  return getSession(sessionId)
}

/** Archive a session — sets status to 'archived' */
export function archiveSession(sessionId) {
  return updateSession(sessionId, { status: 'archived' })
}

/** Delete a session and all its messages permanently */
export function deleteSession(sessionId) {
  const db = getDb()
  const session = getSession(sessionId)
  if (!session) throw new Error('Session not found')
  // Cannot delete the currently active session
  if (session.status === 'active') {
    throw new Error('Cannot delete the active session. Start a new session first.')
  }
  db.prepare('DELETE FROM project_chat_messages WHERE session_id = ?').run(sessionId)
  db.prepare('DELETE FROM project_chat_sessions WHERE id = ?').run(sessionId)
}

/** Get the currently active session for a project (if any) */
export function getActiveSession(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_sessions
    WHERE project_id = ? AND status = 'active'
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId)
}

/** Ensure a project has an active session — creates one if none exists */
export function ensureActiveSession(projectId) {
  const existing = getActiveSession(projectId)
  if (existing) return existing
  return createSession(projectId)
}

// ─── Messages ───────────────────────────────────────────────────────────────

/** Get messages, optionally filtered by session */
export function getMessages(projectId, sessionId = null) {
  const db = getDb()
  if (sessionId) {
    return db.prepare(`
      SELECT * FROM project_chat_messages
      WHERE project_id = ? AND session_id = ?
      ORDER BY created_at ASC
    `).all(projectId, sessionId)
  }
  return db.prepare(`
    SELECT * FROM project_chat_messages
    WHERE project_id = ?
    ORDER BY created_at ASC
  `).all(projectId)
}

/** Get messages for a specific session (read-only history view) */
export function getSessionHistory(projectId, sessionId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_messages
    WHERE project_id = ? AND session_id = ?
    ORDER BY created_at ASC
  `).all(projectId, sessionId)
}

export function addMessage(projectId, role, content, metaJson = null, sessionId = null) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO project_chat_messages (id, project_id, session_id, role, content, created_at, meta_json)
    VALUES (?, ?, ?, ?, ?, datetime('now'), ?)
  `).run(id, projectId, sessionId, role, content, metaJson ? JSON.stringify(metaJson) : null)

  // Auto-set session title from first user message
  if (role === 'user' && sessionId) {
    const session = getSession(sessionId)
    if (session && !session.title) {
      const title = content.slice(0, 80).replace(/\n/g, ' ').trim()
      updateSession(sessionId, { title })
    }
  }

  return db.prepare('SELECT * FROM project_chat_messages WHERE id = ?').get(id)
}

// ─── Canvas Items ───────────────────────────────────────────────────────────

export function getCanvasItems(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_canvas
    WHERE project_id = ?
    ORDER BY section, sort_order ASC
  `).all(projectId)
}

/** Get canvas state grouped by section with counts */
export function getCanvasState(projectId) {
  const items = getCanvasItems(projectId)
  const sections = {}
  for (const section of VALID_SECTIONS) {
    sections[section] = items.filter(i => i.section === section)
  }
  const actionableCount = (sections.proposed_tasks?.length || 0)
    + (sections.task_changes?.length || 0)
    + (sections.removals?.length || 0)
    + (sections.brief_changes?.length || 0)
  return { sections, actionableCount, totalItems: items.length }
}

export function addCanvasItem(projectId, { section, content, sourceMessageId }) {
  if (!VALID_SECTIONS.includes(section)) {
    throw new Error(`Invalid section: ${section}. Must be one of: ${VALID_SECTIONS.join(', ')}`)
  }
  const db = getDb()
  const id = randomUUID()
  // Get next sort order for this section
  const maxOrder = db.prepare(
    'SELECT COALESCE(MAX(sort_order), -1) as max_order FROM project_chat_canvas WHERE project_id = ? AND section = ?'
  ).get(projectId, section)
  const sortOrder = (maxOrder?.max_order ?? -1) + 1

  db.prepare(`
    INSERT INTO project_chat_canvas (id, project_id, section, content, sort_order, source_message_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `).run(id, projectId, section, content, sortOrder, sourceMessageId || null)

  return db.prepare('SELECT * FROM project_chat_canvas WHERE id = ?').get(id)
}

export function updateCanvasItem(id, updates) {
  const db = getDb()
  const allowed = ['content', 'section', 'sort_order']
  const sets = []
  const values = []
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      sets.push(`${key} = ?`)
      values.push(updates[key])
    }
  }
  if (sets.length === 0) return db.prepare('SELECT * FROM project_chat_canvas WHERE id = ?').get(id)
  sets.push("updated_at = datetime('now')")
  values.push(id)
  db.prepare(`UPDATE project_chat_canvas SET ${sets.join(', ')} WHERE id = ?`).run(...values)
  return db.prepare('SELECT * FROM project_chat_canvas WHERE id = ?').get(id)
}

export function deleteCanvasItem(id) {
  const db = getDb()
  db.prepare('DELETE FROM project_chat_canvas WHERE id = ?').run(id)
}

/** Clear specific canvas items by IDs (used after apply) */
function clearCanvasItems(ids) {
  const db = getDb()
  for (const id of ids) {
    db.prepare('DELETE FROM project_chat_canvas WHERE id = ?').run(id)
  }
}

// ─── Brief Versioning ───────────────────────────────────────────────────────

/** Get all brief versions for a project, latest first */
export function getBriefVersions(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT id, idea_id, project_id, version, status, content_json, created_at, approved_at, approved_by
    FROM briefs WHERE project_id = ?
    ORDER BY version DESC
  `).all(projectId)
}

/**
 * Create a new brief version for a project.
 * Builds a complete brief document with changes_from_previous summary.
 */
export function createBriefVersion(projectId, { contentJson, changesFromPrevious = null }) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const db = getDb()
  const id = randomUUID()

  // Get max version for this project's briefs
  const maxRow = db.prepare(
    'SELECT COALESCE(MAX(version), 0) as max_version FROM briefs WHERE project_id = ?'
  ).get(projectId)
  const newVersion = (maxRow?.max_version ?? 0) + 1

  // Merge changes_from_previous into content JSON
  let content = typeof contentJson === 'string' ? JSON.parse(contentJson) : contentJson
  if (changesFromPrevious) {
    content.changes_from_previous = changesFromPrevious
  }

  db.prepare(`
    INSERT INTO briefs (id, idea_id, project_id, version, status, content_json, created_at, approved_at, approved_by)
    VALUES (?, NULL, ?, ?, 'approved', ?, datetime('now'), datetime('now'), 'CEO')
  `).run(id, projectId, newVersion, JSON.stringify(content))

  return db.prepare('SELECT * FROM briefs WHERE id = ?').get(id)
}

/**
 * Build a new brief from applied brief_changes canvas items.
 * Merges changes into the previous brief (if any) to produce a complete document.
 * For v1.0 (no prior brief), changes_from_previous is omitted — it's the initial brief.
 */
function buildBriefFromChanges(projectId, changeContents) {
  const db = getDb()
  // Get latest brief as base
  const latestBrief = db.prepare(
    'SELECT content_json, version FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1'
  ).get(projectId)

  let base = {}
  if (latestBrief) {
    try { base = JSON.parse(latestBrief.content_json) } catch { /* start fresh */ }
  }

  const newVersion = (latestBrief?.version ?? 0) + 1
  const updated = { ...base }

  // Only add changes_from_previous for v1.1+ (v1.0 is the initial brief, no "previous")
  if (latestBrief) {
    updated.changes_from_previous = `v${newVersion}: ${changeContents.join('. ')}`
  }

  return updated
}

// ─── Code Analysis ──────────────────────────────────────────────────────────

const ANALYSIS_CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour
const ANALYSIS_TIMEOUT_MS = 120_000            // 120s hard timeout

/**
 * Run code analysis via Claude Code --mode plan (read-only).
 * Checks cache first; stores result on completion. Reports partial on timeout.
 */
export async function analyseProject(projectId, { query, scope = null }) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')
  if (!project.path) throw new Error('No codebase path set — nothing to analyse.')

  const db = getDb()

  // Normalise scope for cache key (null → '__full__')
  const cacheScope = scope || '__full__'

  // Check cache — same scope within TTL and same commit hash
  let currentHash = null
  try { currentHash = getHeadHash(project.path) } catch { /* no git or no path */ }

  const cached = db.prepare(`
    SELECT * FROM project_analysis_cache
    WHERE project_id = ? AND scope = ?
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId, cacheScope)

  if (cached) {
    const cacheAge = Date.now() - new Date(cached.created_at).getTime()
    const hashMatch = !currentHash || cached.commit_hash === currentHash
    if (cacheAge < ANALYSIS_CACHE_TTL_MS && hashMatch) {
      return { result: cached.result, cached: true, cost_usd: cached.cost_usd, timedOut: false }
    }
  }

  // Build analysis prompt
  const analysisPrompt = scope
    ? `Analyse this codebase. Focus on: ${scope}\n\nQuery: ${query}\n\nProvide a structured analysis covering: architecture, patterns, potential issues, and recommendations.`
    : `Analyse this codebase. Query: ${query}\n\nProvide a structured analysis covering: architecture, patterns, potential issues, and recommendations.`

  // Run Claude Code in plan mode (read-only) with restricted tools
  const abortController = new AbortController()
  const result = await spawnCliEngine('claude-code', {
    projectPath: project.path,
    prompt: analysisPrompt,
    model: null,
    timeout: ANALYSIS_TIMEOUT_MS,
    abortController,
    mode: 'plan',
    allowedTools: 'Read,Bash(find *),Bash(cat *),Bash(grep *)',
  })

  // Handle timeout — report partial findings rather than failing
  const timedOut = !!result.timedOut
  if (result.error && result.error !== 'Aborted' && !timedOut) {
    throw new Error(`Analysis failed: ${result.error}`)
  }

  let analysisResult = result.result || '(no analysis output)'
  if (timedOut && analysisResult !== '(no analysis output)') {
    analysisResult = `(partial — analysis timed out after ${ANALYSIS_TIMEOUT_MS / 1000}s)\n\n${analysisResult}`
  } else if (timedOut) {
    analysisResult = `Analysis timed out after ${ANALYSIS_TIMEOUT_MS / 1000}s with no output. Try a narrower scope.`
  }

  const costUsd = result.cost || null

  // Store in cache (even partial results are useful within the TTL window)
  const cacheId = randomUUID()
  db.prepare(`
    INSERT INTO project_analysis_cache (id, project_id, scope, result, commit_hash, cost_usd, created_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(cacheId, projectId, cacheScope, analysisResult, currentHash, costUsd)

  return { result: analysisResult, cached: false, cost_usd: costUsd, timedOut }
}

// ─── Prompt State ───────────────────────────────────────────────────────────

/** Build compact text of all tasks for system prompt injection (title + status + stage + priority only) */
function buildTasksTextForPrompt(projectId) {
  const db = getDb()
  const tasks = db.prepare(`
    SELECT title, status, stage, priority FROM tasks
    WHERE project_id = ?
    ORDER BY stage, COALESCE(sort_order, 999) ASC
  `).all(projectId)

  if (tasks.length === 0) return '(no tasks yet)'

  // Group by stage
  const byStage = {}
  for (const t of tasks) {
    if (!byStage[t.stage]) byStage[t.stage] = []
    byStage[t.stage].push(t)
  }

  const lines = []
  for (const stage of Object.keys(byStage)) {
    lines.push(`[${stage}]`)
    for (const t of byStage[stage]) {
      lines.push(`  - ${t.title} (${t.status}, ${t.priority})`)
    }
  }
  return lines.join('\n')
}

/** Build compact canvas text for prompt injection */
function buildCanvasTextForPrompt(projectId) {
  const { sections, totalItems } = getCanvasState(projectId)
  if (totalItems === 0) return '(empty — no pending changes)'

  const lines = [`Pending canvas items: ${totalItems}\n`]
  for (const section of VALID_SECTIONS) {
    const items = sections[section]
    if (items.length === 0) continue
    lines.push(`${SECTION_LABELS[section]}:`)
    for (const item of items) {
      // For proposed tasks, show parsed title; for others show raw content
      if (section === 'proposed_tasks') {
        try {
          const parsed = JSON.parse(item.content)
          lines.push(`  - [${parsed.stage}] ${parsed.title} (${parsed.priority})`)
        } catch {
          lines.push(`  - ${item.content.slice(0, 80)}`)
        }
      } else {
        lines.push(`  - ${item.content.slice(0, 120)}`)
      }
    }
  }
  return lines.join('\n')
}

/** Get full prompt state for the frontend to prepend to user messages */
export function getPromptState(projectId) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const db = getDb()
  // Get brief if exists
  const brief = db.prepare(`
    SELECT content_json, version FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1
  `).get(projectId)

  let briefContent = null
  let briefVersion = null
  if (brief) {
    try {
      const parsed = JSON.parse(brief.content_json)
      briefVersion = brief.version
      // Build a compact summary from brief fields
      const parts = []
      if (parsed.description) parts.push(parsed.description)
      if (parsed.problem) parts.push(`Problem: ${parsed.problem}`)
      if (parsed.targetUsers) parts.push(`Users: ${parsed.targetUsers}`)
      if (parsed.techStack) parts.push(`Tech: ${parsed.techStack}`)
      if (parsed.features?.must?.length) parts.push(`Must-have features: ${parsed.features.must.join(', ')}`)
      if (parsed.changes_from_previous) parts.push(`Latest changes: ${parsed.changes_from_previous}`)
      briefContent = parts.join('\n') || JSON.stringify(parsed).slice(0, 500)
    } catch { /* ignore parse errors */ }
  }

  const tasksText = buildTasksTextForPrompt(projectId)
  const canvasText = buildCanvasTextForPrompt(projectId)

  const systemPrompt = buildProjectChatSystemPrompt({
    projectName: project.name,
    projectStage: project.stage,
    projectStatus: project.status,
    projectPath: project.path || null,
    briefContent,
    briefVersion,
    tasksText,
    canvasText,
  })

  return { systemPrompt, canvasText }
}

// ─── Apply Flow ─────────────────────────────────────────────────────────────

/**
 * Apply selected canvas items — create/update/remove tasks in a single transaction.
 * Returns summary of what was applied.
 */
export function applyCanvasItems(projectId, selectedItemIds) {
  const db = getDb()
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  // Check pipeline status — block if running
  const activeTask = taskService.getActiveTask(projectId)
  if (activeTask) {
    throw new Error(`Pipeline is running. Task "${activeTask.title}" is ${activeTask.status}. Stop the pipeline before applying.`)
  }

  // Get all selected canvas items
  const items = []
  for (const id of selectedItemIds) {
    const item = db.prepare('SELECT * FROM project_chat_canvas WHERE id = ? AND project_id = ?').get(id, projectId)
    if (item) items.push(item)
  }

  if (items.length === 0) throw new Error('No valid items selected')

  const stageKeys = PROJECT_STAGES.map(s => s.key)
  const currentStageIdx = stageKeys.indexOf(project.stage)
  let lowestStageIdx = currentStageIdx

  const result = {
    tasksCreated: [],
    tasksModified: [],
    tasksRemoved: [],
    briefChanges: [],
    warnings: [],
    stageRegressed: false,
    newStage: null,
  }

  // Check for completed stages that proposed tasks target — warn if reopening
  const proposedItems = items.filter(i => i.section === 'proposed_tasks')
  for (const item of proposedItems) {
    try {
      const data = JSON.parse(item.content)
      const targetStageIdx = stageKeys.indexOf(data.stage)
      if (targetStageIdx >= 0 && targetStageIdx < currentStageIdx) {
        result.warnings.push(`Applying will regress the project from "${project.stage}" to "${data.stage}" because new tasks target that stage.`)
        break
      }
    } catch { /* skip */ }
  }

  // Execute in transaction
  const applyTxn = db.transaction(() => {
    for (const item of items) {
      switch (item.section) {
        case 'proposed_tasks': {
          // Parse task JSON and create real task
          let taskData
          try {
            taskData = JSON.parse(item.content)
          } catch {
            console.warn('[ProjectChat] Skipping proposed task with invalid JSON:', item.id)
            continue
          }

          const task = taskService.createTask({
            project_id: projectId,
            title: taskData.title,
            description: taskData.description || '',
            stage: taskData.stage || 'build',
            priority: taskData.priority || 'medium',
            sort_order: item.sort_order,
          })
          result.tasksCreated.push({ id: task.id, title: task.title, stage: task.stage })

          // Track lowest stage for regression check
          const taskStageIdx = stageKeys.indexOf(taskData.stage)
          if (taskStageIdx >= 0 && taskStageIdx < lowestStageIdx) {
            lowestStageIdx = taskStageIdx
          }
          break
        }

        case 'task_changes': {
          // Content describes the change — for Phase A, record as decision
          result.tasksModified.push({ content: item.content })
          break
        }

        case 'removals': {
          // Try to match task by title and delete if queued or blocked
          const removalText = item.content.toLowerCase()
          const allTasks = db.prepare(
            "SELECT id, title, status FROM tasks WHERE project_id = ?"
          ).all(projectId)
          const matchedTask = allTasks.find(t =>
            removalText.includes(t.title.toLowerCase()) || t.title.toLowerCase().includes(removalText.slice(0, 40))
          )
          if (matchedTask && (matchedTask.status === 'queued' || matchedTask.status === 'blocked')) {
            // Delete directly — taskService.deleteTask only allows 'queued', but spec permits 'blocked' too
            db.prepare('DELETE FROM tasks WHERE id = ?').run(matchedTask.id)
            result.tasksRemoved.push({ id: matchedTask.id, title: matchedTask.title, deleted: true })
          } else if (matchedTask) {
            result.tasksRemoved.push({ content: item.content, deleted: false, reason: `Task "${matchedTask.title}" is ${matchedTask.status} — only queued or blocked tasks can be removed` })
          } else {
            result.tasksRemoved.push({ content: item.content, deleted: false, reason: 'No matching task found' })
          }
          break
        }

        case 'brief_changes': {
          // Phase B: collect brief changes for versioned brief creation
          result.briefChanges.push({ content: item.content })
          break
        }

        // decisions and questions are informational — not applied
      }
    }

    // Brief versioning — create new brief version from accumulated brief_changes
    if (result.briefChanges.length > 0) {
      const changeContents = result.briefChanges.map(c => c.content)
      const updatedBrief = buildBriefFromChanges(projectId, changeContents)
      const brief = createBriefVersion(projectId, {
        contentJson: updatedBrief,
        changesFromPrevious: updatedBrief.changes_from_previous,
      })
      result.briefVersion = { id: brief.id, version: brief.version }
    }

    // Stage regression — if new tasks target a stage before current project stage
    if (lowestStageIdx < currentStageIdx) {
      const newStage = stageKeys[lowestStageIdx]
      db.prepare("UPDATE projects SET stage = ?, updated_at = datetime('now') WHERE id = ?").run(newStage, projectId)
      result.stageRegressed = true
      result.newStage = newStage
    }

    // Clear applied items from canvas
    clearCanvasItems(selectedItemIds)
  })

  applyTxn()
  return result
}

// ─── Import Assessment ──────────────────────────────────────────────────────

/** Clear the needs_assessment flag after auto-assessment completes */
export function clearNeedsAssessment(projectId) {
  const db = getDb()
  db.prepare("UPDATE projects SET needs_assessment = 0, updated_at = datetime('now') WHERE id = ?").run(projectId)
}

/** Set the needs_assessment flag on a project */
export function setNeedsAssessment(projectId) {
  const db = getDb()
  db.prepare("UPDATE projects SET needs_assessment = 1, updated_at = datetime('now') WHERE id = ?").run(projectId)
}

// ─── Data for Frontend ──────────────────────────────────────────────────────

/** Get all data needed for the project chat page, scoped to the active session */
export function getProjectChatData(projectId, sessionId = null) {
  // If sessionId given, return messages for that session; otherwise all messages
  const messages = getMessages(projectId, sessionId)
  const canvas = getCanvasState(projectId)
  const sessions = listSessions(projectId)
  const activeSession = getActiveSession(projectId)
  return { messages, canvas, sessions, activeSessionId: activeSession?.id || null }
}

export { VALID_SECTIONS, SECTION_LABELS }
