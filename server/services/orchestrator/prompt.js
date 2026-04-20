/**
 * Task-prompt construction — builds the full prompt for a department task
 * execution by delegating to the engineering or standard prompt builder
 * in ../../prompts/taskPromptBuilder.js.
 *
 * Extracted from orchestratorService.js as part of M2 refactor (2026-04-20).
 * @module server/services/orchestrator/prompt
 */
import { getDb } from '../../db/sqlite.js'
import { randomUUID } from 'crypto'
import {
  buildEngineeringPrompt,
  buildStandardPrompt,
} from '../../prompts/taskPromptBuilder.js'
import { NotFoundError } from '../../utils/errors.js'

/**
 * Build the full prompt for a department task execution.
 * Engineering tasks get a specialised prompt with project context + modular playbook.
 * Other departments get the standard playbook-based prompt.
 */
export function buildTaskPrompt(taskId) {
  const db = getDb()

  const task = db.prepare(`
    SELECT t.*, d.name as department_name, p.name as project_name, p.stage as project_stage,
           p.slug as project_slug, p.path as project_path, p.tech_stack as project_tech_stack,
           p.runtime_type as project_runtime_type, p.test_command as project_test_command,
           p.verify_command as project_verify_command
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.id = ?
  `).get(taskId)
  if (!task) throw new NotFoundError('Task', taskId)

  // Get department config
  const dept = task.department_id
    ? db.prepare('SELECT * FROM departments WHERE id = ?').get(task.department_id)
    : null

  // Session key — unique per run using short random suffix (avoids gateway collisions)
  const runId = randomUUID().slice(0, 8)
  const sessionKey = `agent:main:dept-${task.department_id || 'unassigned'}:proj-${task.project_id}:task-${taskId}:run-${runId}`

  // Engineering tasks get the specialised build system prompt (build + launch stages)
  if (task.department_id === 'engineering') {
    return buildEngineeringPrompt(task, dept, sessionKey)
  }

  // All other departments get the standard prompt
  return buildStandardPrompt(task, dept, sessionKey)
}
