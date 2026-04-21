/** @module server/services/planService */

/**
 * Task plan creation and parsing — creates task records from LLM-generated plans.
 *
 * Extracted from orchestratorService (R32).
 * - createTasksFromGeneration — parses LLM-generated task list and creates records
 * - parseProjectMeta — parses PROJECT_META block from assessment output
 * - applyProjectMeta — applies parsed metadata to project record
 * - parseTaskPlan — parses TASK_PLAN block from spec deliverable
 * - createTasksFromPlan — creates tasks from structured plan/spec
 */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { logAudit } from '../utils/audit.js'
import { resolveWireframeMode } from './stageSettingsService.js'
import { configureProjectServices } from './serviceConfigService.js'

// Every task_type that the workflow registry knows about. Kept in sync with
// osWorkflowRegistry.TASK_WORKFLOWS — any new workflow adds to this set.
// Before this was expanded, unknown task_types silently collapsed to
// 'feature', which broke the (department, task_type) binding that powers
// both the Workflows page evidence badges and the definition-driven
// validation executor's binding_query.
const VALID_TASK_TYPES = new Set([
  // engineering
  'feature', 'integration', 'launch', 'scaffolding', 'assessment', 'readme',
  // product
  'spec', 'task-sizing',
  // design
  'visual-system', 'wireframe',
  // qa
  'test-report',
  // ops
  'deploy',
])

/**
 * Pick a sensible task_type default when the agent omits one, based on the
 * task's (department, stage) tuple. Falling back to 'feature' globally was
 * wrong for everything except engineering — a product/spec task defaulted
 * to 'feature' and then couldn't match the product-spec workflow binding.
 */
function defaultTaskTypeFor(department, stage) {
  if (department === 'product') {
    return stage === 'spec' ? 'spec' : 'task-sizing'
  }
  if (department === 'design') {
    // visual-system is the canonical first design task; the spec agent
    // explicitly names wireframe tasks, so they hit VALID_TASK_TYPES directly.
    return 'visual-system'
  }
  if (department === 'qa')  return 'test-report'
  if (department === 'ops') return 'deploy'
  if (department === 'engineering') {
    if (stage === 'launch') return 'launch'
    return 'feature'
  }
  return 'feature'
}

function pickTaskType(rawType, department, stage) {
  if (rawType && VALID_TASK_TYPES.has(rawType)) return rawType
  return defaultTaskTypeFor(department, stage)
}

// ─── Task Generation (parse LLM response) ───────────────────────────────

export function createTasksFromGeneration(projectId, llmResponse) {
  const db = getDb()

  let jsonStr = llmResponse.trim()
  const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (jsonMatch) jsonStr = jsonMatch[1].trim()

  const arrayMatch = jsonStr.match(/\[[\s\S]*\]/)
  if (arrayMatch) jsonStr = arrayMatch[0]

  let tasks
  try {
    tasks = JSON.parse(jsonStr)
  } catch (e) {
    throw new Error(`Failed to parse task list from LLM response: ${e.message}`)
  }

  if (!Array.isArray(tasks)) throw new Error('Expected a JSON array of tasks')

  const validDepts = new Set(['product', 'design', 'engineering', 'qa', 'ops', 'marketing'])
  const validStages = new Set(['spec', 'design', 'build', 'test', 'launch'])
  const validPriorities = new Set(['low', 'medium', 'high', 'critical'])

  const created = []
  const warnings = []

  for (const t of tasks) {
    if (!t.title || typeof t.title !== 'string') {
      warnings.push(`Skipped task with missing title`)
      continue
    }
    if (!validDepts.has(t.department_id)) {
      warnings.push(`Skipped "${t.title}": invalid department "${t.department_id}"`)
      continue
    }
    if (!validStages.has(t.stage)) {
      warnings.push(`Skipped "${t.title}": invalid stage "${t.stage}"`)
      continue
    }

    const id = randomUUID()
    const priority = validPriorities.has(t.priority) ? t.priority : 'medium'
    const taskType = pickTaskType(t.task_type, t.department_id, t.stage)

    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, task_type, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, datetime('now'), datetime('now'))
    `).run(id, projectId, t.department_id, t.title.trim(), t.description?.trim() || null, t.stage, priority, taskType)

    created.push({ id, title: t.title, department_id: t.department_id, stage: t.stage, priority, task_type: taskType })
  }

  logAudit(db, 'TASKS_GENERATED', 'project', projectId, projectId,
    `Generated ${created.length} tasks from brief (${warnings.length} warnings)`,
    { created: created.length, warnings }
  )

  return { created, warnings, total: tasks.length }
}

// ─── Project Meta Parser ────────────────────────────────────────────────

/**
 * Parse PROJECT_META block from assessment task deliverable.
 * Returns parsed metadata or null if no block found.
 */
export function parseProjectMeta(deliverableContent) {
  if (!deliverableContent) return null
  const match = deliverableContent.match(/<!--PROJECT_META\s*([\s\S]*?)\s*PROJECT_META-->/)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[1].trim())
    return {
      tech_stack: Array.isArray(parsed.tech_stack) ? parsed.tech_stack : null,
      runtime_type: parsed.runtime_type || null,
      description: parsed.description || null,
      entry_points: Array.isArray(parsed.entry_points) ? parsed.entry_points : null,
      test_command: parsed.test_command || null,
    }
  } catch (e) {
    console.error('[PlanService] Failed to parse PROJECT_META:', e.message)
    return null
  }
}

/**
 * Apply parsed project metadata to the project record.
 */
export function applyProjectMeta(projectId, meta) {
  if (!meta) return
  const db = getDb()
  const updates = []
  const params = []
  if (meta.tech_stack) { updates.push('tech_stack = ?'); params.push(JSON.stringify(meta.tech_stack)) }
  if (meta.runtime_type) { updates.push('runtime_type = ?'); params.push(meta.runtime_type) }
  if (meta.description) { updates.push('description = ?'); params.push(meta.description) }
  if (meta.test_command) {
    // Store test_command in runtime_config JSON
    const project = db.prepare('SELECT runtime_config FROM projects WHERE id = ?').get(projectId)
    let config = {}
    try { config = JSON.parse(project?.runtime_config || '{}') } catch {}
    config.test_command = meta.test_command
    updates.push('runtime_config = ?')
    params.push(JSON.stringify(config))
  }
  if (updates.length > 0) {
    updates.push("updated_at = datetime('now')")
    params.push(projectId)
    db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params)
    console.log(`[PlanService] Applied PROJECT_META to project ${projectId}: ${updates.length - 1} fields updated`)
  }
}

// ─── Task Plan Parser (from Spec deliverable) ───────────────────────────

/**
 * Parse the structured task plan from a spec deliverable's content.
 * Looks for the <!--TASK_PLAN ... TASK_PLAN--> block.
 * Returns null if no task plan found.
 */
export function parseTaskPlan(deliverableContent) {
  if (!deliverableContent) return null

  const match = deliverableContent.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
  if (!match) return null

  try {
    const parsed = JSON.parse(match[1].trim())
    if (!parsed.tasks || !Array.isArray(parsed.tasks)) return null
    return {
      runtime_type: parsed.runtime_type || 'none',
      test_approach: parsed.test_approach || null,
      skipped_stages: parsed.skipped_stages || {},
      services: Array.isArray(parsed.services) ? parsed.services : [],
      tasks: parsed.tasks,
    }
  } catch (e) {
    console.error('[PlanService] Failed to parse task plan:', e.message)
    return null
  }
}

/**
 * Create tasks from a parsed task plan (called on spec approval).
 * Assigns sort_order from array position.
 * Also updates project runtime_type.
 */
export function createTasksFromPlan(projectId, taskPlan) {
  const db = getDb()


  // Guard: delete any existing queued tasks that came from a prior task plan
  // (only delete queued tasks — in_progress/done tasks are preserved)
  const existingQueued = db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status = 'queued'"
  ).get(projectId)
  if (existingQueued.count > 0) {
    db.prepare("DELETE FROM tasks WHERE project_id = ? AND status = 'queued'").run(projectId)
    logAudit(db, 'TASKS_CLEARED_FOR_REPLAN', 'project', projectId, projectId,
      `Cleared ${existingQueued.count} queued tasks before creating new task plan`,
      { cleared: existingQueued.count }
    )
  }
  const validDepts = new Set(['product', 'design', 'engineering', 'qa', 'ops', 'marketing'])
  const validStages = new Set(['spec', 'design', 'build', 'test', 'launch'])
  const validPriorities = new Set(['low', 'medium', 'high', 'critical'])

  // Update project runtime type
  if (taskPlan.runtime_type && taskPlan.runtime_type !== 'none') {
    db.prepare("UPDATE projects SET runtime_type = ?, updated_at = datetime('now') WHERE id = ?")
      .run(taskPlan.runtime_type, projectId)
  }

  // Set recommended build engine from spec (only if project is still on default 'openclaw')
  const validEngines = ['openclaw', 'claude-code', 'cursor']
  if (taskPlan.recommended_engine && validEngines.includes(taskPlan.recommended_engine)) {
    const currentEngine = db.prepare("SELECT build_engine FROM projects WHERE id = ?").get(projectId)
    if (!currentEngine?.build_engine || currentEngine.build_engine === 'openclaw') {
      db.prepare("UPDATE projects SET build_engine = ?, updated_at = datetime('now') WHERE id = ?")
        .run(taskPlan.recommended_engine, projectId)
    }
  }

  // Auto-configure services for service projects (systemd units, port allocation)
  let serviceConfigResult = null
  if (taskPlan.runtime_type === 'service' || taskPlan.runtime_type === 'node' || taskPlan.runtime_type === 'python') {
    try {
      serviceConfigResult = configureProjectServices(projectId, taskPlan)
      if (serviceConfigResult.configured) {
        logAudit(db, 'SERVICE_CONFIG_CREATED', 'project', projectId, projectId,
          `Auto-configured ${serviceConfigResult.runtime_config?.services?.length || 0} service(s)`,
          { runtime_config: serviceConfigResult.runtime_config, warnings: serviceConfigResult.warnings }
        )
      }
    } catch (e) {
      console.error('[PlanService] Service config failed:', e.message)
      // Non-fatal — project still works, just no systemd auto-setup
    }
  }

  const created = []
  const warnings = []

  taskPlan.tasks.forEach((t, index) => {
    if (!t.title || typeof t.title !== 'string') {
      warnings.push(`Skipped task at index ${index}: missing title`)
      return
    }
    if (t.department_id && !validDepts.has(t.department_id)) {
      warnings.push(`Skipped "${t.title}": invalid department "${t.department_id}"`)
      return
    }
    if (t.stage && !validStages.has(t.stage)) {
      warnings.push(`Skipped "${t.title}": invalid stage "${t.stage}"`)
      return
    }

    const id = randomUUID()
    const priority = validPriorities.has(t.priority) ? t.priority : 'medium'
    const stage = validStages.has(t.stage) ? t.stage : 'build'
    const deptId = validDepts.has(t.department_id) ? t.department_id : null
    // Spec TASK_PLAN emits `type`, generation path emits `task_type` — accept both.
    const taskType = pickTaskType(t.type ?? t.task_type, deptId, stage)

    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, task_type, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, datetime('now'), datetime('now'))
    `).run(id, projectId, deptId, t.title.trim(), t.description?.trim() || null, stage, priority, taskType, index)

    created.push({ id, title: t.title, department_id: deptId, stage, priority, task_type: taskType, sort_order: index })
  })

  logAudit(db, 'TASKS_CREATED_FROM_PLAN', 'project', projectId, projectId,
    `Created ${created.length} tasks from spec task plan (${warnings.length} warnings)`,
    { created: created.length, warnings, runtime_type: taskPlan.runtime_type }
  )


  // Check stage coverage and warn about missing stages
  const stagesWithTasks = new Set(created.map(t => t.stage))
  const expectedStages = ['design', 'build', 'test', 'launch']
  const skippedStages = taskPlan.skipped_stages || {}
  for (const stage of expectedStages) {
    if (!stagesWithTasks.has(stage)) {
      const reason = skippedStages[stage]
      if (reason) {
        warnings.push(`Stage '${stage}' skipped: ${reason}`)
      } else {
        warnings.push(`\u26a0\ufe0f No tasks for '${stage}' stage — was this intentional?`)
      }
    }
  }
  // ── Wireframe task validation ──────────────────────────────────────────
  // If project has UI (design tasks exist) and wireframe_mode != 'off',
  // ensure a wireframe task exists. Auto-create if spec agent missed it.
  const hasDesignTasks = created.some(t => t.stage === 'design')
  const hasWireframeTask = created.some(t => t.task_type === 'wireframe')
  if (hasDesignTasks && !hasWireframeTask) {
    const wireframeMode = resolveWireframeMode({ projectId })
    if (wireframeMode !== 'off') {
      // Find the visual system task to set sort_order after it
      const designTasks = created.filter(t => t.stage === 'design')
      const lastDesignOrder = Math.max(...designTasks.map(t => t.sort_order ?? 0), 0)

      const wireframeId = randomUUID()
      db.prepare(`
        INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, task_type, sort_order, depends_on, created_at, updated_at)
        VALUES (?, ?, 'design', 'Interactive wireframe', 'Create an interactive HTML wireframe based on the visual system. Cover all screens and key user flows. Use semantic HTML with the design tokens from the visual system.', 'design', 'queued', 'high', 'wireframe', ?, ?, datetime('now'), datetime('now'))
      `).run(wireframeId, projectId, lastDesignOrder + 1, designTasks[designTasks.length - 1]?.id || null)

      created.push({
        id: wireframeId, title: 'Interactive wireframe', department_id: 'design',
        stage: 'design', priority: 'high', task_type: 'wireframe', sort_order: lastDesignOrder + 1,
      })
      warnings.push('\u26a0\ufe0f Wireframe task was missing — auto-created (wireframe_mode is active)')
      logAudit(db, 'WIREFRAME_AUTO_CREATED', 'task', wireframeId, projectId,
        'Wireframe task auto-created: spec agent did not include one despite UI project with wireframe_mode active',
        { wireframe_mode: wireframeMode }
      )
    }
  }

  return { created, warnings, total: taskPlan.tasks.length }
}
