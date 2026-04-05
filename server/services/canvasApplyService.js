/** @module server/services/canvasApplyService — canvas apply and clear operations for Project Chat */

import { getDb } from '../db/sqlite.js'
import { getProject, PROJECT_STAGES } from './projectService.js'
import * as taskService from './taskService.js'
import * as workQueueService from './workQueueService.js'
import { normalizeSortOrderForNewTask } from '../prompts/projectChatPromptBuilder.js'
import { buildBriefFromChanges, createBriefVersion } from './briefService.js'
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js'

// CLI operation validation — priorities allowed in projectChatSchema / createTask
export const VALID_CHAT_PRIORITIES = new Set(['low', 'medium', 'high', 'critical'])

/** Reject NaN / fractional sort_order when streaming bypasses JSON Schema */
function isValidIntegerSortOrder(value) {
  if (value == null) return false
  const n = Number(value)
  return Number.isFinite(n) && Math.trunc(n) === n
}

/** Mark specific canvas items as applied (used after apply — preserves history) */
export function clearCanvasItems(ids) {
  const db = getDb()
  for (const id of ids) {
    db.prepare(`UPDATE project_chat_canvas SET applied_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(id)
  }
}

/**
 * Apply selected canvas items — create/update/remove tasks in a single transaction.
 * Returns summary of what was applied.
 */
export function applyCanvasItems(projectId, selectedItemIds) {
  const db = getDb()
  const project = getProject(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  // Check pipeline status — block if running
  const activeTask = taskService.getActiveTask(projectId)
  if (activeTask) {
    throw new ConflictError(`Pipeline is running. Task "${activeTask.title}" is ${activeTask.status}. Stop the pipeline before applying.`)
  }

  // Get all selected canvas items
  const items = []
  for (const id of selectedItemIds) {
    const item = db.prepare('SELECT * FROM project_chat_canvas WHERE id = ? AND project_id = ?').get(id, projectId)
    if (item) items.push(item)
  }

  if (items.length === 0) throw new ValidationError('No valid items selected')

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

          // Prefer sort_order from proposed JSON (Dex); fall back to canvas row order; clamp for pipeline safety
          const proposedSo = taskData.sort_order != null ? taskData.sort_order : item.sort_order
          const { sortOrder, adjusted, warning } = normalizeSortOrderForNewTask(projectId, proposedSo)
          if (adjusted && warning) result.warnings.push(warning)

          const task = taskService.createTask({
            project_id: projectId,
            title: taskData.title,
            description: taskData.description || '',
            stage: taskData.stage || 'build',
            priority: taskData.priority || 'medium',
            sort_order: sortOrder,
          })
          result.tasksCreated.push({ id: task.id, title: task.title, stage: task.stage })

          // Phase 4: auto-schedule if canvas item has a schedule field
                    if (taskData.schedule) {
                      try {
                        workQueueService.create({ type: 'task', project_id: projectId, task_id: task.id, title: taskData.title, schedule_type: 'once', scheduled_at: taskData.schedule, notify_on_complete: taskData.notify || null })
            } catch (schedErr) { console.warn('[CanvasApply] Failed to auto-schedule task:', schedErr.message) }
          }

          // Track lowest stage for regression check
          const taskStageIdx = stageKeys.indexOf(taskData.stage)
          if (taskStageIdx >= 0 && taskStageIdx < lowestStageIdx) {
            lowestStageIdx = taskStageIdx
          }
          break
        }

        case 'task_changes': {
          // Persist edit_task / reorder payloads (same JSON shape as SSE canvas rows)
          let payload
          try {
            payload = JSON.parse(item.content)
          } catch {
            console.warn('[ProjectChat] Skipping task_changes with invalid JSON:', item.id)
            result.warnings.push('Skipped task_changes: invalid JSON')
            break
          }
          const tid = payload.task_id
          if (!tid) {
            result.warnings.push('Skipped task_changes: missing task_id')
            break
          }
          const taskRow = taskService.getTask(tid)
          if (!taskRow || taskRow.project_id !== projectId) {
            result.warnings.push(`Skipped task_changes: task not in this project`)
            break
          }
          if (taskRow.status !== 'queued') {
            result.warnings.push(
              `Skipped task_changes for "${taskRow.title}": only queued tasks can be edited or reordered (status is ${taskRow.status})`
            )
            break
          }

          const hasUpdates =
            payload.updates != null && typeof payload.updates === 'object' && !Array.isArray(payload.updates)

          if (hasUpdates) {
            const u = payload.updates
            const allowedKeys = ['title', 'description', 'stage', 'priority']
            const filtered = {}
            for (const k of allowedKeys) {
              if (u[k] !== undefined) filtered[k] = u[k]
            }
            if (payload.sort_order !== undefined && isValidIntegerSortOrder(payload.sort_order)) {
              filtered.sort_order = Number(payload.sort_order)
            }
            if (Object.keys(filtered).length === 0) {
              result.warnings.push('Skipped task_changes: no allowed fields in updates')
              break
            }
            if (filtered.stage != null && !stageKeys.includes(filtered.stage)) {
              result.warnings.push(`Skipped task_changes: invalid stage "${filtered.stage}"`)
              break
            }
            if (filtered.priority != null && !VALID_CHAT_PRIORITIES.has(filtered.priority)) {
              result.warnings.push('Skipped task_changes: invalid priority')
              break
            }
            taskService.updateTask(tid, filtered)
            result.tasksModified.push({
              content: item.content,
              id: tid,
              type: 'edit',
              updates: filtered,
            })
            break
          }

          if (payload.sort_order !== undefined) {
            if (!isValidIntegerSortOrder(payload.sort_order)) {
              result.warnings.push('Skipped reorder: sort_order must be an integer')
              break
            }
            const so = Number(payload.sort_order)
            taskService.updateTask(tid, { sort_order: so })
            result.tasksModified.push({
              content: item.content,
              id: tid,
              type: 'reorder',
              sort_order: so,
            })
            break
          }

          result.warnings.push('Skipped task_changes: expected { task_id, updates } or { task_id, sort_order }')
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
