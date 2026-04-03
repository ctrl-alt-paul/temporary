/**
 * Project Chat service — canvas CRUD, message storage, prompt orchestration,
 * and re-exports from extracted modules (prompt builder, brief, code analysis, canvas apply).
 * Mirrors ideasService.js pattern for project-level chat with change canvas.
 */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS } from './projectChatExtractor.js'
import { createCanvasCrud } from './canvasService.js'
import { getProject, PROJECT_STAGES } from './projectService.js'

// ─── Re-exports from extracted modules (backward compat) ───────────────────

import {
  getNextRecommendedSortOrder,
  normalizeSortOrderForNewTask,
  buildTasksTextForPrompt,
  buildCompactTaskList,
  buildCanvasTextForPrompt,
  buildBriefSummary,
  buildCliSystemPrompt,
} from '../prompts/projectChatPromptBuilder.js'

export { getNextRecommendedSortOrder, normalizeSortOrderForNewTask }

import { getBriefVersions, createBriefVersion } from './briefService.js'
export { getBriefVersions, createBriefVersion }

import { analyseProject } from './codeAnalysisService.js'
export { analyseProject }

import { applyCanvasItems, clearCanvasItems, VALID_CHAT_PRIORITIES } from './canvasApplyService.js'
export { applyCanvasItems, clearCanvasItems, VALID_CHAT_PRIORITIES }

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
export function createSession(projectId, { title = null, modelUsed = null, cliSessionId = null } = {}) {
  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO project_chat_sessions (id, project_id, title, status, model_used, cli_session_id, created_at, updated_at)
    VALUES (?, ?, ?, 'active', ?, ?, datetime('now'), datetime('now'))
  `).run(id, projectId, title, modelUsed, cliSessionId)
  return db.prepare('SELECT * FROM project_chat_sessions WHERE id = ?').get(id)
}

/** Update session fields (title, summary, status, model_used, cli_session_id) */
export function updateSession(sessionId, updates) {
  const db = getDb()
  const allowed = ['title', 'summary', 'status', 'model_used', 'cli_session_id']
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

// ─── Canvas Items (via shared factory) ──────────────────────────────────────

const projectChatCanvas = createCanvasCrud({
  table: 'project_chat_canvas',
  foreignKey: 'project_id',
  validSections: VALID_PROJECT_CHAT_SECTIONS,
  extraInsertCols: [],
  extraUpdateCols: [],
  activeFilter: 'applied_at IS NULL',
})

export function getCanvasItems(projectId) {
  return projectChatCanvas.getItems(projectId)
}

/** Get applied (historical) canvas items for a project, newest first */
export function getAppliedCanvasItems(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_canvas
    WHERE project_id = ? AND applied_at IS NOT NULL
    ORDER BY applied_at DESC
  `).all(projectId)
}

/** Get canvas state grouped by section with counts */
export function getCanvasState(projectId) {
  const items = getCanvasItems(projectId)
  const appliedItems = getAppliedCanvasItems(projectId)
  const sections = {}
  for (const section of VALID_PROJECT_CHAT_SECTIONS) {
    sections[section] = items.filter(i => i.section === section)
  }
  const actionableCount = (sections.proposed_tasks?.length || 0)
    + (sections.task_changes?.length || 0)
    + (sections.removals?.length || 0)
    + (sections.brief_changes?.length || 0)
  return { sections, actionableCount, totalItems: items.length, appliedItems }
}

export function addCanvasItem(projectId, fields) {
  return projectChatCanvas.addItem(projectId, fields)
}

export function updateCanvasItem(id, updates) {
  return projectChatCanvas.updateItem(id, updates)
}

export function deleteCanvasItem(id) {
  return projectChatCanvas.deleteItem(id)
}

// ─── Prompt State ───────────────────────────────────────────────────────────

/** Get full prompt state — builds system prompt for Claude CLI (written to temp file) */
export function getPromptState(projectId) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const { briefContent, briefVersion } = buildBriefSummary(projectId)
  const tasksText = buildTasksTextForPrompt(projectId)
  const canvasText = buildCanvasTextForPrompt(projectId, getCanvasState)

  const systemPrompt = buildCliSystemPrompt(project, briefContent, briefVersion, tasksText, canvasText)
  return { systemPrompt, canvasText }
}

/** Write the system prompt to a temp file for --append-system-prompt-file (cleaned up after use) */
export function writeSystemPromptFile(projectId) {
  const { systemPrompt } = getPromptState(projectId)
  const filePath = join(tmpdir(), `ps-chat-prompt-${projectId}-${Date.now()}.md`)
  writeFileSync(filePath, systemPrompt, 'utf8')
  return filePath
}

/** Clean up a temp system prompt file */
export function cleanupPromptFile(filePath) {
  try { unlinkSync(filePath) } catch { /* already deleted or never existed */ }
}

/** Build the full project context for manual "Sync project context" button */
export function getProjectContextRefresh(projectId) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const { briefContent, briefVersion } = buildBriefSummary(projectId)
  const tasksText = buildTasksTextForPrompt(projectId)
  const canvasText = buildCanvasTextForPrompt(projectId, getCanvasState)
  const availableStages = PROJECT_STAGES.map(s => s.key).join(' → ')

  let briefSection = briefContent
    ? `Brief (v${briefVersion || '1.0'}):\n${briefContent}`
    : 'Brief: No brief set.'

  return `[System context refresh — no action required. This is a reminder of the current project state, not a user request. Do not generate operations from this message.]

Project: ${project.name}
Stage: ${project.stage} | Status: ${project.status}
Available Stages: ${availableStages}

${briefSection}

Current Tasks:
${tasksText}

Canvas State:
${canvasText}`
}

/** Build the auto-sync message prepended after canvas apply */
export function getPostApplyContext(projectId) {
  const tasksText = buildCompactTaskList(projectId)
  const nextRec = getNextRecommendedSortOrder(projectId)
  return `[System context refresh — no action required. Tasks were updated since your last response. Current state:]

next_recommended_sort_order: ${nextRec}

${tasksText}`
}

/** Validate and process operations from Claude CLI structured output */
export function processCliOperations(projectId, operations) {
  if (!Array.isArray(operations) || operations.length === 0) return { valid: [], rejected: [], needsRetry: false }

  const db = getDb()
  const allTasks = db.prepare('SELECT id, title, status FROM tasks WHERE project_id = ?').all(projectId)
  const taskIds = new Set(allTasks.map(t => t.id))
  const validStageKeys = new Set(PROJECT_STAGES.map(s => s.key))

  const valid = []
  const rejected = []

  for (const op of operations) {
    if (!op.op) {
      rejected.push({ op, reason: 'Missing op field' })
      continue
    }

    // Operations requiring task_id — validate the ID exists
    if (['remove_task', 'edit_task', 'reorder'].includes(op.op)) {
      if (!op.task_id || !taskIds.has(op.task_id)) {
        rejected.push({ op, reason: `Task ID "${op.task_id}" not found` })
        continue
      }
    }

    // add_task requires title, description, pipeline stage, and integer sort_order
    if (op.op === 'add_task') {
      if (!op.title || !op.description) {
        rejected.push({ op, reason: 'add_task requires title and description' })
        continue
      }
      if (!op.stage || !validStageKeys.has(op.stage)) {
        rejected.push({ op, reason: 'add_task requires a valid pipeline stage' })
        continue
      }
      if (op.priority != null && !VALID_CHAT_PRIORITIES.has(op.priority)) {
        rejected.push({ op, reason: 'add_task priority must be low, medium, high, or critical' })
        continue
      }
      if (!isValidIntegerSortOrder(op.sort_order)) {
        rejected.push({ op, reason: 'add_task requires integer sort_order' })
        continue
      }
    }

    // edit_task — validate updates object and constrained fields
    if (op.op === 'edit_task') {
      if (!op.updates || typeof op.updates !== 'object' || Array.isArray(op.updates)) {
        rejected.push({ op, reason: 'edit_task requires updates object' })
        continue
      }
      const u = op.updates
      if (u.stage !== undefined && !validStageKeys.has(u.stage)) {
        rejected.push({ op, reason: 'edit_task updates.stage must be a pipeline stage' })
        continue
      }
      if (u.priority !== undefined && !VALID_CHAT_PRIORITIES.has(u.priority)) {
        rejected.push({ op, reason: 'edit_task updates.priority must be low, medium, high, or critical' })
        continue
      }
    }

    // reorder — integer sort_order (task_id checked above)
    if (op.op === 'reorder') {
      if (!isValidIntegerSortOrder(op.sort_order)) {
        rejected.push({ op, reason: 'reorder requires integer sort_order' })
        continue
      }
    }

    valid.push(op)
  }

  return {
    valid,
    rejected,
    needsRetry: rejected.length > 0,
  }
}

/** Reject NaN / fractional sort_order when streaming bypasses JSON Schema */
function isValidIntegerSortOrder(value) {
  if (value == null) return false
  const n = Number(value)
  return Number.isFinite(n) && Math.trunc(n) === n
}

/** Build the auto-correction prompt when operations reference unknown task IDs */
export function buildTaskCorrectionPrompt(projectId, rejectedOps) {
  const tasksText = buildCompactTaskList(projectId)
  const nextRec = getNextRecommendedSortOrder(projectId)
  const rejectedSummary = rejectedOps.map(r =>
    `- op: ${r.op.op}, task_id: "${r.op.task_id || 'none'}", reason: ${r.reason}`
  ).join('\n')

  return `[System: Some operations referenced invalid task IDs and were rejected. Please retry with correct IDs.

Rejected operations:
${rejectedSummary}

next_recommended_sort_order: ${nextRec}

Current tasks (sort | id | title | stage | status | priority):
${tasksText}]`
}

// ─── Import Assessment ──────────────────────────────────────────────────────

// TODO: R37 — move to projectRepo or call projectService.updateProject()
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

// ─── Chat Model ─────────────────────────────────────────────────────────────

/** Get the chat model and default model for a project */
export function getChatModel(projectId) {
  const db = getDb()
  const row = db.prepare('SELECT chat_model, default_model FROM projects WHERE id = ?').get(projectId)
  return { chat_model: row?.chat_model || null, default_model: row?.default_model || null }
}

/** Set the chat model for a project */
export function setChatModel(projectId, model) {
  const db = getDb()
  db.prepare("UPDATE projects SET chat_model = ?, updated_at = datetime('now') WHERE id = ?")
    .run(model || null, projectId)
  return { chat_model: model || null }
}

export { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS }
