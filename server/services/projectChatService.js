/**
 * Project Chat service — canvas CRUD, message storage, prompt builder, apply execution.
 * Mirrors ideasService.js pattern for project-level chat with change canvas.
 */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { VALID_SECTIONS, SECTION_LABELS, buildProjectChatSystemPrompt } from './projectChatExtractor.js'
import { getProject, PROJECT_STAGES } from './projectService.js'
import * as taskService from './taskService.js'

// ─── Messages ───────────────────────────────────────────────────────────────

export function getMessages(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_messages
    WHERE project_id = ?
    ORDER BY created_at ASC
  `).all(projectId)
}

export function addMessage(projectId, role, content, metaJson = null) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO project_chat_messages (id, project_id, role, content, created_at, meta_json)
    VALUES (?, ?, ?, ?, datetime('now'), ?)
  `).run(id, projectId, role, content, metaJson ? JSON.stringify(metaJson) : null)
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
      briefContent = parts.join('\n') || JSON.stringify(parsed).slice(0, 500)
    } catch { /* ignore parse errors */ }
  }

  const tasksText = buildTasksTextForPrompt(projectId)
  const canvasText = buildCanvasTextForPrompt(projectId)

  const systemPrompt = buildProjectChatSystemPrompt({
    projectName: project.name,
    projectStage: project.stage,
    projectStatus: project.status,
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

  const result = {
    tasksCreated: [],
    tasksModified: [],
    tasksRemoved: [],
    briefChanges: [],
    stageRegressed: false,
    newStage: null,
  }

  const stageKeys = PROJECT_STAGES.map(s => s.key)
  const currentStageIdx = stageKeys.indexOf(project.stage)
  let lowestStageIdx = currentStageIdx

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
          // Phase A: recorded as decisions, not applied to briefs table
          result.briefChanges.push({ content: item.content })
          break
        }

        // decisions and questions are informational — not applied
      }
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

// ─── Data for Frontend ──────────────────────────────────────────────────────

/** Get all data needed for the project chat page */
export function getProjectChatData(projectId) {
  const messages = getMessages(projectId)
  const canvas = getCanvasState(projectId)
  return { messages, canvas }
}

export { VALID_SECTIONS, SECTION_LABELS }
