/**
 * Project Chat service — canvas CRUD, message storage, prompt orchestration,
 * and re-exports from extracted modules (prompt builder, brief, code analysis, canvas apply).
 * Mirrors ideasService.js pattern for project-level chat with change canvas.
 */

import { randomUUID } from 'node:crypto'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS } from './projectChatExtractor.js'
import { createCanvasCrud } from './canvasService.js'
import { getProject, PROJECT_STAGES } from './projectService.js'
import * as sessionRepo from '../repos/sessionRepo.js'
import * as projectRepo from '../repos/projectRepo.js'
import * as taskRepo from '../repos/taskRepo.js'
import * as canvasRepo from '../repos/canvasRepo.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'
import * as validationReportRepo from '../repos/validationReportRepo.js'

// ─── Re-exports from extracted modules (backward compat) ───────────────────

import {
  getNextRecommendedSortOrder,
  normalizeSortOrderForNewTask,
  buildTasksTextForPrompt,
  buildCompactTaskList,
  buildCanvasTextForPrompt,
  buildBriefSummary,
  buildCliSystemPrompt,
  buildReviewSystemPrompt,
  buildTaskReviewContext,
  buildProposalContextSection,
} from '../prompts/projectChatPromptBuilder.js'

export { getNextRecommendedSortOrder, normalizeSortOrderForNewTask }

import { getBriefVersions, createBriefVersion } from './briefService.js'
export { getBriefVersions, createBriefVersion }

import { analyseProject } from './codeAnalysisService.js'
export { analyseProject }

import { applyCanvasItems, clearCanvasItems, VALID_CHAT_PRIORITIES } from './canvasApplyService.js'
export { applyCanvasItems, clearCanvasItems, VALID_CHAT_PRIORITIES }

// ─── Sessions ────────────────────────────────────────────────────────────────

/** List sessions for a project, newest first. Optional sessionType filter. */
export function listSessions(projectId, sessionType = null) {
  return sessionRepo.findByProjectId(projectId, sessionType)
}

/** Get a single session by ID */
export function getSession(sessionId) {
  return sessionRepo.findById(sessionId)
}

/** Create a new session — returns the created row */
export function createSession(projectId, { title = null, modelUsed = null, cliSessionId = null, sessionType = 'chat', taskId = null, reviewType = null } = {}) {
  const id = randomUUID()
  const now = new Date().toISOString()
  sessionRepo.createSession({
    id, project_id: projectId, title, status: 'active',
    model_used: modelUsed, cli_session_id: cliSessionId,
    session_type: sessionType, task_id: taskId,
    review_type: reviewType || (sessionType !== 'chat' ? 'full' : null),
    created_at: now, updated_at: now,
  })
  return sessionRepo.findById(id)
}

/** Update session fields (title, summary, status, model_used, cli_session_id) */
export function updateSession(sessionId, updates) {
  const allowed = ['title', 'summary', 'status', 'model_used', 'cli_session_id']
  const filtered = {}
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      filtered[key] = updates[key]
    }
  }
  if (Object.keys(filtered).length === 0) return getSession(sessionId)
  sessionRepo.updateSession(sessionId, filtered)
  return getSession(sessionId)
}

/** Archive a session — sets status to 'archived' */
export function archiveSession(sessionId) {
  return updateSession(sessionId, { status: 'archived' })
}

/** Delete a session and all its messages permanently */
export function deleteSession(sessionId) {
  const session = getSession(sessionId)
  if (!session) throw new NotFoundError('Session', sessionId)
  // Cannot delete the currently active session
  if (session.status === 'active') {
    throw new ValidationError('Cannot delete the active session. Start a new session first.')
  }
  sessionRepo.deleteSession(sessionId)
}

/** Get the currently active session for a project (if any) */
export function getActiveSession(projectId, sessionType = 'chat') {
  return sessionRepo.findActiveByProjectId(projectId, sessionType)
}

/** Ensure a project has an active session — creates one if none exists */
export function ensureActiveSession(projectId, { sessionType = 'chat', taskId = null, title = null, reviewType = null } = {}) {
  const existing = getActiveSession(projectId, sessionType)
  if (existing) return existing
  return createSession(projectId, { sessionType, taskId, title, reviewType })
}

// ─── Messages ───────────────────────────────────────────────────────────────

/** Get messages, optionally filtered by session */
export function getMessages(projectId, sessionId = null) {
  if (sessionId) {
    return sessionRepo.findMessagesBySession(projectId, sessionId)
  }
  return sessionRepo.findMessagesByProject(projectId)
}

/** Get messages for a specific session (read-only history view) */
export function getSessionHistory(projectId, sessionId) {
  return sessionRepo.findMessagesBySession(projectId, sessionId)
}

export function addMessage(projectId, role, content, metaJson = null, sessionId = null, sourceProposalId = null) {
  const project = getProject(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const id = randomUUID()
  const now = new Date().toISOString()
  const fields = {
    id, project_id: projectId, session_id: sessionId, role, content,
    created_at: now, meta_json: metaJson ? JSON.stringify(metaJson) : null,
  }
  if (sourceProposalId) fields.source_proposal_id = sourceProposalId
  sessionRepo.addMessage(fields)

  // Auto-set session title from first user message
  if (role === 'user' && sessionId) {
    const session = getSession(sessionId)
    if (session && !session.title) {
      const title = content.slice(0, 80).replace(/\n/g, ' ').trim()
      updateSession(sessionId, { title })
    }
  }

  return sessionRepo.findMessageById(id)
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
  return canvasRepo.findAppliedByProjectId(projectId)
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
export function getPromptState(projectId, sessionId = null) {
  const project = getProject(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const { briefContent, briefVersion } = buildBriefSummary(projectId)
  const tasksText = buildTasksTextForPrompt(projectId)
  const canvasText = buildCanvasTextForPrompt(projectId, getCanvasState)
  const validationSummary = buildValidationSummary(projectId)
  // Slice 05.6 follow-up: when the session was opened from an approved
  // proposal, inject proposal context into the system prompt so Dex
  // responds in the context of that proposal specifically. Empty string
  // for normal chat sessions.
  const proposalContext = sessionId ? buildProposalContextSection(sessionId) : ''

  const systemPrompt = buildCliSystemPrompt(project, briefContent, briefVersion, tasksText, canvasText, validationSummary, proposalContext)
  return { systemPrompt, canvasText }
}

/** Get review prompt state — builds system prompt for review sessions (no canvas) */
export function getReviewPromptState(projectId, { sessionType = 'review_project', taskId = null, reviewType = 'full' } = {}) {
  const project = getProject(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const { briefContent, briefVersion } = buildBriefSummary(projectId)
  const tasksText = buildTasksTextForPrompt(projectId)
  const taskContext = (sessionType === 'review_task' && taskId) ? buildTaskReviewContext(taskId) : null

  const systemPrompt = buildReviewSystemPrompt(project, briefContent, briefVersion, tasksText, sessionType, taskContext, reviewType)
  return { systemPrompt }
}

/** Write the system prompt to a temp file for --append-system-prompt-file (cleaned up after use) */
export function writeSystemPromptFile(projectId, sessionId = null) {
  let systemPrompt
  if (sessionId) {
    const session = getSession(sessionId)
    if (session?.session_type === 'review_project' || session?.session_type === 'review_task') {
      const state = getReviewPromptState(projectId, { sessionType: session.session_type, taskId: session.task_id })
      systemPrompt = state.systemPrompt
    }
  }
  if (!systemPrompt) {
    const state = getPromptState(projectId)
    systemPrompt = state.systemPrompt
  }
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
  if (!project) throw new NotFoundError('Project', projectId)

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

  const allTasks = taskRepo.listIdsAndStatus(projectId)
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
  projectRepo.updateField(projectId, 'needs_assessment', 0)
}

/** Set the needs_assessment flag on a project */
export function setNeedsAssessment(projectId) {
  projectRepo.updateField(projectId, 'needs_assessment', 1)
}

// ─── Data for Frontend ──────────────────────────────────────────────────────

/** Get all data needed for the project chat page, scoped to the active session */
export function getProjectChatData(projectId, sessionId = null, sessionType = 'chat') {
  const messages = getMessages(projectId, sessionId)
  const canvas = getCanvasState(projectId)
  // Return ALL sessions regardless of type so the history dropdown can
  // surface proposal-approval + review sessions alongside normal chats.
  // Messages are still scoped to `sessionId`; the "active" fallback
  // (used when no sessionId is passed) remains type-scoped.
  const sessions = listSessions(projectId, null)
  const activeSession = getActiveSession(projectId, sessionType)
  return { messages, canvas, sessions, activeSessionId: activeSession?.id || null }
}

// ─── Chat Model ─────────────────────────────────────────────────────────────

/** Get the chat model and default model for a project */
export function getChatModel(projectId) {
  const row = projectRepo.findChatModel(projectId)
  return { chat_model: row?.chat_model || null, default_model: row?.default_model || null }
}

/** Set the chat model for a project */
export function setChatModel(projectId, model) {
  projectRepo.updateField(projectId, 'chat_model', model || null)
  return { chat_model: model || null }
}

/** Get the review model for a project */
export function getReviewModel(projectId) {
  const row = projectRepo.findById(projectId)
  return { review_model: row?.review_model || null, default_model: row?.default_model || null }
}

/** Set the review model for a project */
export function setReviewModel(projectId, model) {
  projectRepo.updateField(projectId, 'review_model', model || null)
  return { review_model: model || null }
}

/** Get the chat engine for a project */
export function getChatEngine(projectId) {
  const row = projectRepo.findById(projectId)
  return { chat_engine: row?.chat_engine || 'claude-code' }
}

/** Set the chat engine for a project */
export function setChatEngine(projectId, engine) {
  projectRepo.updateField(projectId, 'chat_engine', engine || 'claude-code')
  return { chat_engine: engine || 'claude-code' }
}

/** Get the review engine for a project */
export function getReviewEngine(projectId) {
  const row = projectRepo.findById(projectId)
  return { review_engine: row?.review_engine || 'claude-code' }
}

/** Set the review engine for a project */
export function setReviewEngine(projectId, engine) {
  projectRepo.updateField(projectId, 'review_engine', engine || 'claude-code')
  return { review_engine: engine || 'claude-code' }
}

// ─── Validation Context ────────────────────────────────────────────────────

/** Build a concise validation summary for the system prompt (under 500 chars). */
function buildValidationSummary(projectId) {
  const report = validationReportRepo.findByProjectId(projectId)
  if (!report || report.status !== 'completed' || !report.report_json) return null

  try {
    const data = JSON.parse(report.report_json)
    const parts = [`Recommendation: ${report.recommendation} (${report.confidence} confidence)`]

    if (data.competitors?.entries?.length > 0) {
      const top = data.competitors.entries.slice(0, 3).map(c =>
        `${c.name}${c.pricing ? ` (${c.pricing})` : ''}`
      ).join(', ')
      parts.push(`Top competitors: ${top}`)
    }

    if (data.monetisation?.recommended_strategy) {
      parts.push(`Monetisation: ${data.monetisation.recommended_strategy}`)
    }

    if (data.risks) {
      const allRisks = [
        ...(data.risks.market || []),
        ...(data.risks.execution || []),
      ].slice(0, 2)
      if (allRisks.length) parts.push(`Key risks: ${allRisks.join('; ')}`)
    }

    return parts.join('\n').slice(0, 500)
  } catch {
    return null
  }
}

export { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS }
