/**
 * Orchestrator service — Dex's brain for department work.
 *
 * Reads playbooks, constructs prompts, manages deliverables, calculates costs.
 * Does NOT directly call the gateway — that's done by the frontend/gateway layer.
 * This service provides prompt construction, deliverable storage, and cost calculation.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const PLAYBOOKS_DIR = join(__dirname, '..', '..', 'docs', 'project-studio', 'playbooks')

// ─── Playbook Reading ───────────────────────────────────────────────────

export function getPlaybook(departmentId) {
  const filename = `${departmentId}.md`
  const filepath = join(PLAYBOOKS_DIR, filename)
  if (!existsSync(filepath)) return null
  return readFileSync(filepath, 'utf8')
}

export function listPlaybooks() {
  const depts = ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']
  return depts.map(id => ({
    id,
    exists: existsSync(join(PLAYBOOKS_DIR, `${id}.md`)),
    path: join(PLAYBOOKS_DIR, `${id}.md`),
  }))
}

// ─── Prompt Construction ────────────────────────────────────────────────

/**
 * Build the full prompt for a department task execution.
 * Includes: playbook as system context, brief as project context, task as specific instruction.
 */
export function buildTaskPrompt(taskId) {
  const db = getDb()

  const task = db.prepare(`
    SELECT t.*, d.name as department_name, p.name as project_name, p.stage as project_stage
    FROM tasks t
    LEFT JOIN departments d ON d.id = t.department_id
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.id = ?
  `).get(taskId)
  if (!task) throw new Error('Task not found')

  // Get brief
  const brief = db.prepare(`
    SELECT content_json FROM briefs
    WHERE project_id = ? AND status = 'approved'
    ORDER BY version DESC LIMIT 1
  `).get(task.project_id)

  const briefContent = brief ? JSON.parse(brief.content_json) : null

  // Get playbook
  const playbook = task.department_id ? getPlaybook(task.department_id) : null

  // Get department config
  const dept = task.department_id
    ? db.prepare('SELECT * FROM departments WHERE id = ?').get(task.department_id)
    : null

  // Build session key
  const sessionKey = `agent:main:dept-${task.department_id || 'unassigned'}:proj-${task.project_id}:task-${taskId}`

  // Build prompt
  const sections = []

  // System context
  sections.push(`## Department Task Execution\n`)
  sections.push(`You are the **${task.department_name || 'Unassigned'}** department of Project Studio.`)
  sections.push(`Project: **${task.project_name}** (currently at ${task.project_stage} stage)\n`)

  // Playbook
  if (playbook) {
    sections.push(`## Your Playbook\n`)
    sections.push(playbook)
    sections.push('')
  }

  // Brief context
  if (briefContent) {
    sections.push(`## Project Brief\n`)
    if (briefContent.description) sections.push(`**Description:** ${briefContent.description}\n`)
    if (briefContent.problem) sections.push(`**Problem:** ${briefContent.problem}\n`)
    if (briefContent.targetUsers) sections.push(`**Target Users:** ${briefContent.targetUsers}\n`)

    if (briefContent.features?.must?.length > 0) {
      sections.push(`**Must-Have Features:**`)
      briefContent.features.must.forEach(f => sections.push(`- ${f}`))
      sections.push('')
    }
    if (briefContent.features?.should?.length > 0) {
      sections.push(`**Should-Have Features:**`)
      briefContent.features.should.forEach(f => sections.push(`- ${f}`))
      sections.push('')
    }

    if (briefContent.techStack) sections.push(`**Tech Stack:** ${briefContent.techStack}\n`)
    if (briefContent.constraints) sections.push(`**Constraints:** ${briefContent.constraints}\n`)

    if (briefContent.risks?.length > 0) {
      sections.push(`**Risks:**`)
      briefContent.risks.forEach(r => sections.push(`- [${r.severity}] ${r.text}`))
      sections.push('')
    }

    if (briefContent.successMetrics) sections.push(`**Success Metrics:** ${briefContent.successMetrics}\n`)
  }

  // Prior stage deliverables (so each stage builds on the last)
  const priorDeliverables = db.prepare(`
    SELECT t.title, t.stage, t.department_id, td.content
    FROM task_deliverables td
    JOIN tasks t ON td.task_id = t.id
    WHERE td.project_id = ? AND td.status = 'approved'
    ORDER BY t.created_at ASC
  `).all(task.project_id)

  if (priorDeliverables.length > 0) {
    sections.push(`## Approved Deliverables from Prior Stages\n`)
    sections.push(`The following work has been completed and approved. Build on this — do not contradict or repeat it.\n`)
    for (const del of priorDeliverables) {
      sections.push(`### ${del.title} (${del.stage} stage)\n`)
      sections.push(del.content)
      sections.push('')
    }
  }

  // Task instruction
  sections.push(`## Your Task\n`)
  sections.push(`**Title:** ${task.title}`)
  if (task.description) sections.push(`**Details:** ${task.description}`)
  sections.push(`**Priority:** ${task.priority}`)
  sections.push(`**Stage:** ${task.stage}\n`)

  sections.push(`## Output Requirements\n`)
  sections.push(`Produce your deliverable following the Output section of your playbook.`)
  sections.push(`Be thorough but concise. Provide actionable, structured output.`)
  sections.push(`If you have questions or encounter blockers, state them clearly at the end.`)

  return {
    prompt: sections.join('\n'),
    sessionKey,
    task,
    department: dept,
    model: dept?.model_primary || null,
  }
}

/**
 * Build prompt for generating tasks from a brief.
 * Used when CEO hits "Generate Tasks" on a project.
 */
export function buildTaskGenerationPrompt(projectId) {
  const db = getDb()

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) throw new Error('Project not found')

  const brief = db.prepare(`
    SELECT content_json FROM briefs
    WHERE project_id = ? AND status = 'approved'
    ORDER BY version DESC LIMIT 1
  `).get(projectId)
  if (!brief) throw new Error('No approved brief found')

  const briefContent = JSON.parse(brief.content_json)

  // Read all playbooks to understand what each department does
  const deptSummaries = []
  for (const deptId of ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']) {
    const pb = getPlaybook(deptId)
    if (pb) {
      // Extract just the Role and Outputs sections
      const roleMatch = pb.match(/## Role\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() || ''
      const outputsMatch = pb.match(/## Outputs\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() || ''
      deptSummaries.push(`### ${deptId}\nRole: ${roleMatch}\nOutputs: ${outputsMatch}\n`)
    }
  }

  const sessionKey = `agent:main:orchestrator:proj-${projectId}:task-gen`

  const prompt = `## Task Generation for Project: ${project.name}

You are Dex, the Chief of Staff. Your job is to break this project brief into concrete, actionable tasks assigned to the right departments.

## Project Brief

**Name:** ${briefContent.name}
**Description:** ${briefContent.description || 'N/A'}
**Problem:** ${briefContent.problem || 'N/A'}
**Target Users:** ${briefContent.targetUsers || 'N/A'}

**Must-Have Features:**
${(briefContent.features?.must || []).map(f => `- ${f}`).join('\n') || '- None specified'}

**Should-Have Features:**
${(briefContent.features?.should || []).map(f => `- ${f}`).join('\n') || '- None'}

**Could-Have Features:**
${(briefContent.features?.could || []).map(f => `- ${f}`).join('\n') || '- None'}

**Tech Stack:** ${briefContent.techStack || 'N/A'}
**Constraints:** ${briefContent.constraints || 'N/A'}
**Success Metrics:** ${briefContent.successMetrics || 'N/A'}

## Available Departments
${deptSummaries.join('\n')}

## Instructions

Generate tasks for this project. Consider:
1. What does each stage need? (spec, design, build, test, launch)
2. Which department handles each task?
3. What's the priority? (critical, high, medium, low)
4. Keep tasks focused — one clear deliverable per task
5. For the build stage, break into milestones if the project is complex
6. Not every department needs tasks — skip departments that aren't relevant to this project
7. Be practical — this is a ${briefContent.description?.length > 100 ? 'complex' : 'simple'} project

Respond with ONLY a JSON array. No markdown, no explanation. Each task:
\`\`\`json
[
  {
    "title": "Task title",
    "description": "What needs to be done",
    "department_id": "product|design|engineering|qa|ops|marketing",
    "stage": "spec|design|build|test|launch",
    "priority": "critical|high|medium|low"
  }
]
\`\`\`
`

  return { prompt, sessionKey, project, briefContent }
}

// ─── Deliverables ───────────────────────────────────────────────────────

export function createDeliverable(params) {
  const db = getDb()
  const { task_id, project_id, department_id, content, summary, model_used, session_key, tokens_input, tokens_output, cost_usd } = params

  // Check for existing deliverable
  const existing = db.prepare('SELECT id FROM task_deliverables WHERE task_id = ?').get(task_id)
  if (existing) throw new Error('Task already has a deliverable')

  // Check task exists and is in a valid state for deliverable creation
  const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get(task_id)
  if (!task) throw new Error('Task not found')
  if (task.status === 'done') throw new Error('Task is already done')
  if (task.status === 'queued') throw new Error('Task has not been started yet')

  const id = randomUUID()
  db.prepare(`
    INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, summary, model_used, session_key, tokens_input, tokens_output, cost_usd, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', datetime('now'))
  `).run(id, task_id, project_id, department_id || null, content, summary || null, model_used || null, session_key || null, tokens_input || 0, tokens_output || 0, cost_usd || 0)

  // Move task to review
  db.prepare("UPDATE tasks SET status = 'review', updated_at = datetime('now') WHERE id = ?").run(task_id)

  logAudit(db, 'DELIVERABLE_CREATED', 'task_deliverable', id, project_id,
    `Deliverable created for task: ${params.title || task_id}`,
    { task_id, department_id, model_used, tokens_input, tokens_output, cost_usd }
  )

  return getDeliverable(id)
}

export function getDeliverable(id) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.id = ?
  `).get(id)
}

export function getTaskDeliverable(taskId) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.task_id = ?
  `).get(taskId)
}

export function getProjectDeliverables(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, t.stage as task_stage, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.project_id = ?
    ORDER BY td.created_at DESC
  `).all(projectId)
}

export function reviewDeliverable(id, decision, notes = '') {
  const db = getDb()
  const valid = ['approved', 'rejected', 'revision_requested']
  if (!valid.includes(decision)) throw new Error(`Invalid decision: ${decision}`)

  db.prepare(`
    UPDATE task_deliverables SET status = ?, ceo_notes = ?, reviewed_at = datetime('now')
    WHERE id = ?
  `).run(decision, notes || null, id)

  const del = db.prepare('SELECT task_id, project_id FROM task_deliverables WHERE id = ?').get(id)
  if (del) {
    if (decision === 'approved') {
      db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(del.task_id)
    } else if (decision === 'rejected' || decision === 'revision_requested') {
      db.prepare("UPDATE tasks SET status = 'queued', updated_at = datetime('now') WHERE id = ?").run(del.task_id)
      // Delete deliverable so task can be re-run
      db.prepare('DELETE FROM task_deliverables WHERE id = ?').run(id)
    }

    logAudit(db, `DELIVERABLE_${decision.toUpperCase()}`, 'task_deliverable', id, del.project_id,
      `Deliverable ${decision}: ${notes || 'no notes'}`,
      { task_id: del.task_id, decision, notes }
    )
  }

  return decision === 'rejected' || decision === 'revision_requested' ? null : getDeliverable(id)
}

// ─── Cost Calculation ───────────────────────────────────────────────────

/**
 * Calculate cost from token counts using openclaw.json pricing.
 * Returns cost in USD.
 */
export function calculateCost(model, tokensInput, tokensOutput) {
  const pricing = getModelPricing(model)
  if (!pricing) return 0
  return (tokensInput / 1_000_000) * pricing.input + (tokensOutput / 1_000_000) * pricing.output
}

/**
 * Read model pricing from openclaw.json.
 * Model format: "provider/model-id" (e.g. "anthropic/claude-sonnet-4-6")
 */
export function getModelPricing(model) {
  if (!model) return null
  try {
    const configPath = join(process.env.HOME || '', '.openclaw', 'openclaw.json')
    if (!existsSync(configPath)) return null
    const config = JSON.parse(readFileSync(configPath, 'utf8'))
    const providers = config?.models?.providers || {}

    // Try exact match: "anthropic/claude-sonnet-4-6"
    const parts = model.split('/')
    if (parts.length === 2) {
      const prov = providers[parts[0]]
      if (prov) {
        const m = prov.models?.find(m => m.id === parts[1])
        if (m?.cost) return { input: m.cost.input || 0, output: m.cost.output || 0 }
      }
    }

    // Fuzzy match: search all providers for the model id
    for (const prov of Object.values(providers)) {
      const m = prov.models?.find(m => m.id === model || m.id === parts[parts.length - 1])
      if (m?.cost) return { input: m.cost.input || 0, output: m.cost.output || 0 }
    }

    return null
  } catch {
    return null
  }
}

/**
 * Get cost summary for a project.
 */
export function getProjectCostSummary(projectId) {
  const db = getDb()

  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(tokens_input), 0) as total_input,
      COALESCE(SUM(tokens_output), 0) as total_output,
      COALESCE(SUM(cost_usd), 0) as total_cost,
      COUNT(*) as deliverable_count
    FROM task_deliverables WHERE project_id = ?
  `).get(projectId)

  const byDepartment = db.prepare(`
    SELECT d.name as department, 
      COALESCE(SUM(td.tokens_input), 0) as tokens_input,
      COALESCE(SUM(td.tokens_output), 0) as tokens_output,
      COALESCE(SUM(td.cost_usd), 0) as cost_usd,
      COUNT(*) as deliverable_count
    FROM task_deliverables td
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.project_id = ?
    GROUP BY td.department_id
  `).all(projectId)

  const project = db.prepare('SELECT token_budget FROM projects WHERE id = ?').get(projectId)

  return {
    ...totals,
    totalTokens: totals.total_input + totals.total_output,
    byDepartment,
    budget: project?.token_budget || null,
  }
}

// ─── Task Generation (parse LLM response) ───────────────────────────────

/**
 * Parse LLM response for task generation and create tasks.
 */
export function createTasksFromGeneration(projectId, llmResponse) {
  const db = getDb()

  // Extract JSON from response (may be wrapped in markdown code blocks)
  let jsonStr = llmResponse.trim()
  const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (jsonMatch) jsonStr = jsonMatch[1].trim()

  // Try to find a JSON array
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

    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, datetime('now'), datetime('now'))
    `).run(id, projectId, t.department_id, t.title.trim(), t.description?.trim() || null, t.stage, priority)

    created.push({ id, title: t.title, department_id: t.department_id, stage: t.stage, priority })
  }

  logAudit(db, 'TASKS_GENERATED', 'project', projectId, projectId,
    `Generated ${created.length} tasks from brief (${warnings.length} warnings)`,
    { created: created.length, warnings }
  )

  return { created, warnings, total: tasks.length }
}

// ─── Helpers ────────────────────────────────────────────────────────────

function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null)
}
