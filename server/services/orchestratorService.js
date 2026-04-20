/**
 * Orchestrator service — Dex's brain for department work.
 *
 * Reads playbooks, constructs prompts, manages deliverables, calculates costs.
 * Does NOT directly call the gateway — that's done by the frontend/gateway layer.
 * This service provides prompt construction, deliverable storage, and cost calculation.
 *
 * NOTE: Prompt builders (R32) moved to ../prompts/taskPromptBuilder.js
 * NOTE: Plan/task creation (R32) moved to ./planService.js
 * NOTE: Cost calculation (R32) moved to ./costCalcService.js
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { readFileSync, existsSync, readdirSync } from 'fs'
import { logAudit } from '../utils/audit.js'
import { join } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { homedir } from 'os'
import { validateTaskCompletion, getFileManifest, formatValidationFeedback } from './validationService.js'
import { gitCommitTask, gitTagTask, gitRevertLast, gitInit, createProjectDirectory, resolveProjectPath, saveDeliverableAsDoc, saveDesignDoc, updateProjectIndex } from './projectService.js'
import { resolveStageModel, isAutoApproval, getWireframeMode, resolveStageApproval } from './stageSettingsService.js'
import { directAdvance } from './gateService.js'
import * as authorityService from './dex/authorityService.js'
import { configureProjectServices, buildTestingInstructions } from './serviceConfigService.js'
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js'

// ─── Re-exports from extracted modules (backward compatibility) ─────────

import {
  buildEngineeringPrompt as _buildEngineeringPrompt,
  buildStandardPrompt as _buildStandardPrompt,
  buildCliTaskPrompt as _buildCliTaskPrompt,
} from '../prompts/taskPromptBuilder.js'

import {
  createTasksFromGeneration as _createTasksFromGeneration,
  parseProjectMeta as _parseProjectMeta,
  applyProjectMeta as _applyProjectMeta,
  parseTaskPlan as _parseTaskPlan,
  createTasksFromPlan as _createTasksFromPlan,
} from './planService.js'

import {
  calculateCost as _calculateCost,
  getModelPricing as _getModelPricing,
  getProjectCostSummary as _getProjectCostSummary,
} from './costCalcService.js'

// @deprecated — import from ../prompts/taskPromptBuilder.js instead
export const buildCliTaskPrompt = _buildCliTaskPrompt

// @deprecated — import from ./planService.js instead
export const createTasksFromGeneration = _createTasksFromGeneration
// @deprecated — import from ./planService.js instead
export const parseProjectMeta = _parseProjectMeta
// @deprecated — import from ./planService.js instead
export const applyProjectMeta = _applyProjectMeta
// @deprecated — import from ./planService.js instead
export const parseTaskPlan = _parseTaskPlan
// @deprecated — import from ./planService.js instead
export const createTasksFromPlan = _createTasksFromPlan

// @deprecated — import from ./costCalcService.js instead
export const calculateCost = _calculateCost
// @deprecated — import from ./costCalcService.js instead
export const getModelPricing = _getModelPricing
// @deprecated — import from ./costCalcService.js instead
export const getProjectCostSummary = _getProjectCostSummary

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const PLAYBOOKS_DIR = join(__dirname, '..', '..', 'docs', 'project-studio', 'playbooks')

// ─── Playbook Reading ───────────────────────────────────────────────────

// Module file cache (playbook files don't change between tasks)
const _moduleCache = new Map()
function readModule(path) {
  if (_moduleCache.has(path)) return _moduleCache.get(path)
  try {
    const content = readFileSync(path, 'utf8')
    _moduleCache.set(path, content)
    return content
  } catch { return null }
}

/**
 * Assemble a task-specific playbook from modules.
 * department: 'engineering' | 'product' | 'design' | 'qa' | 'ops' | 'marketing'
 * taskType: 'scaffolding' | 'feature' | 'integration' | 'launch' | null
 * runtimeType: 'static' | 'service' | 'node' | 'python' | 'none' | null
 */
export function assemblePlaybook(department, taskType, runtimeType) {
  const dirPath = join(PLAYBOOKS_DIR, department)

  // If directory exists, use modular playbooks
  if (existsSync(dirPath)) {
    const modules = []

    // Always include common
    const common = readModule(join(dirPath, 'common.md'))
    if (common) modules.push(common)

    // Department-specific module selection
    if (department === 'engineering') {
      // Task type module
      const typeMap = { scaffolding: 'scaffolding.md', feature: 'feature.md', integration: 'integration.md', launch: 'launch.md', assessment: 'assessment.md', readme: 'readme.md' }
      const typeFile = typeMap[taskType] || 'feature.md'
      const typeModule = readModule(join(dirPath, typeFile))
      if (typeModule) modules.push(typeModule)

      // Runtime testing module (skip for assessment/readme — they don't produce code)
      if (taskType !== 'assessment' && taskType !== 'readme') {
        const rt = (runtimeType === 'service' || runtimeType === 'node' || runtimeType === 'python') ? 'testing-service.md' : 'testing-static.md'
        const testModule = readModule(join(dirPath, rt))
        if (testModule) modules.push(testModule)
      }
    } else if (department === 'product') {
      const spec = readModule(join(dirPath, 'spec.md'))
      if (spec) modules.push(spec)
      const sizing = readModule(join(dirPath, 'task-sizing.md'))
      if (sizing) modules.push(sizing)
    } else if (department === 'design') {
      if (taskType === 'wireframe') {
        const wf = readModule(join(dirPath, 'wireframe.md'))
        if (wf) modules.push(wf)
      } else {
        const vs = readModule(join(dirPath, 'visual-system.md'))
        if (vs) modules.push(vs)
      }
    } else if (department === 'qa') {
      const tr = readModule(join(dirPath, 'test-report.md'))
      if (tr) modules.push(tr)
    } else if (department === 'ops') {
      const deploy = readModule(join(dirPath, 'deploy.md'))
      if (deploy) modules.push(deploy)
    } else if (department === 'marketing') {
      const lc = readModule(join(dirPath, 'launch-copy.md'))
      if (lc) modules.push(lc)
    }

    return modules.length > 0 ? modules.join('\n\n') : null
  }

  // Fallback: read single-file playbook (backwards compatibility)
  const singleFile = join(PLAYBOOKS_DIR, `${department}.md`)
  if (existsSync(singleFile)) return readFileSync(singleFile, 'utf8')
  return null
}

// Legacy wrapper for API compatibility
export function getPlaybook(departmentId) {
  return assemblePlaybook(departmentId, null, null)
}

export function listPlaybooks() {
  const depts = ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']
  return depts.map(id => ({
    id,
    exists: existsSync(join(PLAYBOOKS_DIR, id)) || existsSync(join(PLAYBOOKS_DIR, `${id}.md`)),
    path: join(PLAYBOOKS_DIR, id),
  }))
}


// ─── Prompt Construction ────────────────────────────────────────────────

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
    return _buildEngineeringPrompt(task, dept, sessionKey)
  }

  // All other departments get the standard prompt
  return _buildStandardPrompt(task, dept, sessionKey)
}

// ─── Engineering Prompt (Build System) ──────────────────────────────────
// Moved to ../prompts/taskPromptBuilder.js (R32)

// ─── Standard Prompt (Non-Engineering) ──────────────────────────────────
// Moved to ../prompts/taskPromptBuilder.js (R32)

// ─── Shared Brief Helpers ───────────────────────────────────────────────

function getBriefContent(db, projectId) {
  const brief = db.prepare(`
    SELECT content_json FROM briefs
    WHERE project_id = ? AND status = 'approved'
    ORDER BY version DESC LIMIT 1
  `).get(projectId)
  return brief ? JSON.parse(brief.content_json) : null
}

function appendBriefSections(sections, briefContent) {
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

// ─── Task Generation ────────────────────────────────────────────────────

/**
 * Build prompt for generating tasks from a brief.
 * Used when CEO hits "Generate Tasks" on a project.
 */
export function buildTaskGenerationPrompt(projectId) {
  const db = getDb()

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const brief = db.prepare(`
    SELECT content_json FROM briefs
    WHERE project_id = ? AND status = 'approved'
    ORDER BY version DESC LIMIT 1
  `).get(projectId)
  if (!brief) throw new NotFoundError('Brief', projectId)

  const briefContent = JSON.parse(brief.content_json)

  // Read all playbooks to understand what each department does
  const deptSummaries = []
  for (const deptId of ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']) {
    const pb = getPlaybook(deptId)
    if (pb) {
      const roleMatch = pb.match(/## Role\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() || ''
      const outputsMatch = pb.match(/## Outputs?\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() || ''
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
5. **Engineering build tasks must be vertical slices** — each task produces end-to-end functionality
6. **First engineering task must be "scaffolding"** — project setup, structure, tooling, architecture doc
7. **Last engineering task should be "integration"** — verify everything works together
8. For engineering tasks, use this structured description format:
   **What to build:** / **Acceptance criteria:** (bullet, testable) / **Primary files:** / **Out of scope:** / **Dependencies:**
9. Not every department needs tasks — skip departments that aren't relevant to this project
10. Be practical — this is a ${briefContent.description?.length > 100 ? 'complex' : 'simple'} project

Respond with ONLY a JSON array. No markdown, no explanation. Each task:
\`\`\`json
[
  {
    "title": "Task title",
    "description": "**What to build:**\nDetail.\n\n**Acceptance criteria:**\n- Criterion\n\n**Primary files:**\n- path/file.js\n\n**Out of scope:**\n- Not this feature\n\n**Dependencies:**\n- Requires: prior task",
    "department_id": "product|design|engineering|qa|ops|marketing",
    "stage": "spec|design|build|test|launch",
    "priority": "critical|high|medium|low",
    "task_type": "scaffolding|feature|integration"
  }
]
\`\`\`

task_type is required for engineering build tasks. Use "scaffolding" for the first, "integration" for the last, "feature" for all others. Non-engineering tasks can omit task_type.

After the JSON array, end your response with the completion marker (TASK_COMPLETE wrapped in HTML comment tags) on its own line.
`

  return { prompt, sessionKey, project, briefContent }
}

// ─── Deliverables ───────────────────────────────────────────────────────

export function createDeliverable(params) {
  const db = getDb()
  const { task_id, project_id, department_id, content, summary, model_used, session_key, tokens_input, tokens_output, cost_usd, files_json, validation_json } = params

  // Check for existing active deliverable
  const existing = db.prepare('SELECT id FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').get(task_id)
  if (existing) throw new ConflictError('Task already has a deliverable')

  // Remove any archived (soft-deleted) deliverables for this task — task_id has UNIQUE constraint
  db.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NOT NULL').run(task_id)

  // Check task exists and is in a valid state for deliverable creation
  const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get(task_id)
  if (!task) throw new NotFoundError('Task', task_id)
  if (task.status === 'done') throw new ValidationError('Task is already done')
  if (task.status === 'queued') throw new ValidationError('Task has not been started yet')

  const id = randomUUID()
  db.prepare(`
    INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, summary, model_used, session_key, tokens_input, tokens_output, cost_usd, files_json, validation_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', datetime('now'))
  `).run(id, task_id, project_id, department_id || null, content, summary || null, model_used || null, session_key || null, tokens_input || 0, tokens_output || 0, cost_usd || 0, files_json || null, validation_json || null)

  // Move task to pending_review (for engineering with validation) or review (for others)
  const taskFull = db.prepare('SELECT department_id, stage, task_type FROM tasks WHERE id = ?').get(task_id)
  const isEngineeringBuild = taskFull?.department_id === 'engineering' && taskFull?.stage === 'build'
  const newStatus = isEngineeringBuild ? 'pending_review' : 'review'
  db.prepare(`UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(newStatus, task_id)

  logAudit(db, 'DELIVERABLE_CREATED', 'task_deliverable', id, project_id,
    `Deliverable created for task: ${params.title || task_id}`,
    { task_id, task_title: params.title || null, stage: taskFull?.stage || null, department_id, model_used, tokens_input, tokens_output, cost_usd }
  )

  // Extract published URL from launch-stage deliverables
  if (taskFull?.stage === 'launch' && content) {
    const urlMatch = content.match(/https?:\/\/[\w-]+\.here\.now\/[^\s)"]*/)
    if (urlMatch) {
      // Strip trailing non-URL chars (backticks, periods from markdown formatting)
      const cleanUrl = urlMatch[0].replace(/[`.,;:!?]+$/, '').replace(/\/+$/, '')
      db.prepare("UPDATE projects SET published_url = ?, updated_at = datetime('now') WHERE id = ?").run(cleanUrl, project_id)
      logAudit(db, 'PUBLISHED_URL_SET', 'project', project_id, project_id,
        `Published URL set: ${cleanUrl}`,
        { url: cleanUrl, task_id, source: 'deliverable' }
      )
    }
  }


  // Auto-approve decision (phase-e/01 §2 + spec 08 §6.2):
  //   wireframe tasks: wireframe_mode ('auto' = auto-approve)
  //   all others: resolveStageApproval consults authority_rules first —
  //     if CEO has granted Dex `approve_deliverable_when_stage_manual`
  //     for this project, stage=manual is overridden. Otherwise stage
  //     setting wins (auto → auto-approve, manual → queue CEO).
  const stageApproval = taskFull
    ? resolveStageApproval({
        projectId: project_id,
        stage: taskFull.stage,
        action: 'approve_deliverable_when_stage_manual',
      })
    : null
  const shouldAutoApprove = taskFull && (
    taskFull.task_type === 'wireframe'
      ? getWireframeMode(project_id) === 'auto'
      : stageApproval?.decision === 'auto'
  )
  if (shouldAutoApprove) {
    logAudit(db, 'AUTO_APPROVED', 'task_deliverable', id, project_id,
      `Deliverable auto-approved for task: ${params.title || task_id}`,
      { task_id, task_title: params.title || null, stage: taskFull.stage, approved_by: 'dex', auto_approved: true }
    )
    reviewDeliverable(id, 'approved', `Auto-approved (stage: ${taskFull.stage})`, { approvedBy: 'dex', autoApproved: true, stage: taskFull.stage, taskTitle: params.title || null })

    // Check if all tasks in this stage are now done — if so, auto-advance the gate.
    // EXCEPTION: QA (test stage) tasks must NOT auto-advance here.
    // The pipeline runner calls processQaCompletion() AFTER this returns,
    // which handles routing (fix tasks, pause, or continue to next stage).
    // If we advance here, the gate fires before bugs are routed — critical race condition.
    const isQaTask = taskFull.department_id === 'qa'
    if (!isQaTask) {
      // Only advance when the task's stage matches the project's current
      // stage — guards against late/duplicate approvals triggering a
      // second stage jump (Gloworm 2.3 safety fix).
      const project = db.prepare('SELECT stage FROM projects WHERE id = ?').get(project_id)
      if (project?.stage === taskFull.stage) {
        const stageTasks = db.prepare(
          'SELECT status FROM tasks WHERE project_id = ? AND stage = ?'
        ).all(project_id, taskFull.stage)
        const allDone = stageTasks.length > 0 && stageTasks.every(t => t.status === 'done')
        if (allDone) {
          // Gate advance is a separate authority from deliverable approve.
          // Stage-auto implicitly allows advance (coupled by convention).
          // Stage-manual requires `approve_gate` authority for the project.
          const gateAuth = authorityService.resolve({
            action: 'approve_gate', projectId: project_id, role: 'dex',
          })
          const gateAllowed = isAutoApproval(project_id, taskFull.stage) || gateAuth.resolution === 'auto'
          if (!gateAllowed) {
            console.log(`[Orchestrator] All stage tasks done, but approve_gate authority=${gateAuth.resolution} — queueing CEO instead of auto-advance`)
          } else {
            directAdvance(project_id, 'Auto-advanced: all stage tasks complete')
              .then(advResult => {
                if (advResult.ok) {
                  updateProjectIndex(project_id)
                  logAudit(db, 'AUTO_ADVANCED', 'project', project_id, project_id,
                    `Stage auto-advanced: ${advResult.fromStage} -> ${advResult.toStage}`,
                    { fromStage: advResult.fromStage, toStage: advResult.toStage, authority: gateAuth.matched_via }
                  )
                }
              })
              .catch(e => console.error('[Orchestrator] Auto-advance failed:', e.message))
          }
        }
      } else {
        console.log(`[Orchestrator] captureDeliverable auto-advance skipped: task stage "${taskFull.stage}" ≠ project stage "${project?.stage}"`)
      }
    }
    return getDeliverable(id)
  }
  return getDeliverable(id)
}

export function getDeliverable(id) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.id = ? AND td.archived_at IS NULL
  `).get(id)
}

export function getTaskDeliverable(taskId) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.task_id = ? AND td.archived_at IS NULL
    ORDER BY td.created_at DESC LIMIT 1
  `).get(taskId)
}

export function getProjectDeliverables(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT td.*, t.title as task_title, t.stage as task_stage, d.name as department_name
    FROM task_deliverables td
    LEFT JOIN tasks t ON t.id = td.task_id
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.project_id = ? AND td.archived_at IS NULL
    ORDER BY td.created_at DESC
  `).all(projectId)
}

export function reviewDeliverable(id, decision, notes = '', opts = {}) {
  const db = getDb()
  const valid = ['approved', 'rejected', 'revision_requested']
  if (!valid.includes(decision)) throw new ValidationError(`Invalid decision: ${decision}`)

  // Idempotency guard: if the deliverable already has the target decision,
  // short-circuit before doing ANY of the heavy side effects (task-plan
  // parse, task status flip, TASK_COMPLETED audit, gate advance). Gloworm
  // 2.3: CEO clicked approve AND the heartbeat auto-approved the same
  // deliverable 10s later. The duplicate call re-parsed the spec, cleared
  // + recreated all 7 downstream tasks, and advanced the gate a SECOND
  // step (spec→design→build) on a single spec approval. The second advance
  // was driven by project.stage being already 'design' at the moment the
  // second call ran. Make the whole function a no-op on repeat.
  const existing = db.prepare('SELECT status, task_id, project_id FROM task_deliverables WHERE id = ?').get(id)
  if (existing?.status === decision) {
    console.log(`[Orchestrator] reviewDeliverable: deliverable ${id} already ${decision} — no-op`)
    return getDeliverable(id)
  }

  db.prepare(`
    UPDATE task_deliverables SET status = ?, ceo_notes = ?, reviewed_at = datetime('now')
    WHERE id = ?
  `).run(decision, notes || null, id)

  const del = db.prepare('SELECT task_id, project_id FROM task_deliverables WHERE id = ?').get(id)
  // Pull task title + stage once so every audit in this function can include
  // them in metadata. Notification templates use these to render real
  // labels instead of the UUID/empty-title fallback from the Gloworm test.
  const taskMeta = del ? (db.prepare('SELECT title, stage FROM tasks WHERE id = ?').get(del.task_id) || {}) : {}
  if (del) {
    if (decision === 'approved') {
      db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(del.task_id)

      // Log task completion so heartbeat detects it and can resume pipeline
      logAudit(db, 'TASK_COMPLETED', 'task', del.task_id, del.project_id,
        `Task completed (deliverable approved)`,
        {
          deliverable_id: id,
          approved_by: opts.approvedBy ?? 'ceo',
          task_title: opts.taskTitle ?? taskMeta.title ?? null,
          stage: opts.stage ?? taskMeta.stage ?? null,
        }
      )

      // TODO: R39 — extract to dedicated handler
      // If this is a spec-stage deliverable, parse and create tasks from the task plan
      const task = db.prepare('SELECT stage, department_id, task_type FROM tasks WHERE id = ?').get(del.task_id)
      if (task && task.stage === 'spec' && task.department_id === 'product') {
        let taskPlan = null
        // Primary: read docs/spec.md from disk (agents write deliverables to files)
        const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(del.project_id)
        if (project?.path) {
          const specPath = join(resolveProjectPath(project.path), 'docs', 'spec.md')
          try {
            const specContent = readFileSync(specPath, 'utf8')
            taskPlan = parseTaskPlan(specContent)
          } catch { /* file may not exist */ }
        }
        // Fallback: try deliverable content in DB (legacy or if agent wrote inline)
        if (!taskPlan) {
          const fullDel = db.prepare('SELECT content FROM task_deliverables WHERE id = ?').get(id)
          if (fullDel?.content) {
            taskPlan = parseTaskPlan(fullDel.content)
          }
        }
        if (taskPlan) {
          const result = createTasksFromPlan(del.project_id, taskPlan)
          logAudit(db, 'TASK_PLAN_PARSED', 'project', del.project_id, del.project_id,
            `Parsed task plan from spec: ${result.created.length} tasks created`,
            { created: result.created.length, warnings: result.warnings }
          )
        }
      }

      // TODO: R39 — extract to dedicated handler
      // If this is an assessment task, extract PROJECT_META and update project record
      if (task && task.task_type === 'assessment') {
        let meta = null
        // Try reading from docs/architecture/CURRENT.md first
        const assessProject = db.prepare('SELECT path FROM projects WHERE id = ?').get(del.project_id)
        if (assessProject?.path) {
          try {
            const archPath = join(resolveProjectPath(assessProject.path), 'docs', 'architecture', 'CURRENT.md')
            const archContent = readFileSync(archPath, 'utf8')
            meta = parseProjectMeta(archContent)
          } catch { /* file may not exist */ }
        }
        // Fallback: try deliverable content
        if (!meta) {
          const assessDel = db.prepare('SELECT content FROM task_deliverables WHERE id = ?').get(id)
          if (assessDel?.content) meta = parseProjectMeta(assessDel.content)
        }
        if (meta) {
          applyProjectMeta(del.project_id, meta)
          logAudit(db, 'PROJECT_META_APPLIED', 'project', del.project_id, del.project_id,
            `Assessment metadata applied: ${meta.tech_stack?.join(', ') || 'no tech stack'}`,
            { meta }
          )
        }
      }

      // Save spec from DB only if agent wrote inline (new agents write to disk directly)
      const fullDelForDoc = db.prepare('SELECT content FROM task_deliverables WHERE id = ?').get(id)
      if (fullDelForDoc?.content && task) {
        if (task.stage === 'spec') {
          // Only save from DB if agent did NOT write the full spec to disk
          const project = del.project_id ? db.prepare('SELECT path FROM projects WHERE id = ?').get(del.project_id) : null
          let diskSpecExists = false
          if (project?.path) {
            try {
              const specPath = join(resolveProjectPath(project.path), 'docs', 'spec.md')
              const diskContent = readFileSync(specPath, 'utf8')
              // If disk file is larger than DB content, agent wrote the real spec — do NOT overwrite
              diskSpecExists = diskContent.length > fullDelForDoc.content.length
            } catch { /* file does not exist */ }
          }
          if (!diskSpecExists) {
            saveDeliverableAsDoc(del.project_id, 'spec.md', fullDelForDoc.content)
          }
        }
        // Design files are written directly by the agent — no need to save from response
      }
    } else if (decision === 'rejected' || decision === 'revision_requested') {
      db.prepare("UPDATE tasks SET status = 'queued', updated_at = datetime('now') WHERE id = ?").run(del.task_id)
      // Delete deliverable so task can be re-run
      db.prepare('DELETE FROM task_deliverables WHERE id = ?').run(id)
    }

    logAudit(db, `DELIVERABLE_${decision.toUpperCase()}`, 'task_deliverable', id, del.project_id,
      `Deliverable ${decision}: ${notes || 'no notes'}`,
      {
        task_id: del.task_id,
        task_title: opts.taskTitle ?? taskMeta.title ?? null,
        stage: opts.stage ?? taskMeta.stage ?? null,
        decision,
        notes,
        approved_by: opts.approvedBy ?? 'ceo',
        auto_approved: opts.autoApproved === true,
      },
    )

    // Auto-advance the project stage when CEO (or Dex) approves the final
    // task in a stage. Previously this only ran inside the pipeline's
    // captureDeliverable path (i.e. when stage approval_mode='auto'), so a
    // CEO manually approving the last task of a spec stage left the project
    // stuck in spec — Gloworm 2.1 retest hit exactly that. QA stage is
    // excluded because processQaCompletion owns that transition.
    //
    // Guard (Gloworm 2.3): we ONLY advance when the task's stage matches the
    // project's current stage. Otherwise a late approval of a spec task
    // after the project had already progressed would re-trigger
    // directAdvance, which reads project.stage and moves to the NEXT stage —
    // not correct. The symptom on Gloworm 2.3 was spec→design→build in two
    // steps from a single spec approval (coupled with the idempotency bug
    // now also fixed above).
    if (decision === 'approved' && taskMeta.stage && taskMeta.stage !== 'test') {
      try {
        const project = db.prepare('SELECT stage FROM projects WHERE id = ?').get(del.project_id)
        if (project?.stage !== taskMeta.stage) {
          console.log(`[Orchestrator] Auto-advance skipped: task stage "${taskMeta.stage}" ≠ project stage "${project?.stage}" — not advancing.`)
        } else {
          const stageTasks = db.prepare(
            'SELECT status FROM tasks WHERE project_id = ? AND stage = ?'
          ).all(del.project_id, taskMeta.stage)
          const allDone = stageTasks.length > 0 && stageTasks.every(t => t.status === 'done')
          if (allDone) {
            // Gate advance authority — CEO-approved deliverable → advance
            // only when stage is auto OR authority grants approve_gate.
            const gateAuth = authorityService.resolve({
              action: 'approve_gate', projectId: del.project_id, role: 'dex',
            })
            const gateAllowed = isAutoApproval(del.project_id, taskMeta.stage) || gateAuth.resolution === 'auto'
            if (!gateAllowed) {
              console.log(`[Orchestrator] Review-path auto-advance skipped: approve_gate authority=${gateAuth.resolution}`)
            } else {
              directAdvance(del.project_id, `Auto-advanced: all ${taskMeta.stage} tasks complete`)
                .then(advResult => {
                  if (advResult?.ok) {
                    updateProjectIndex(del.project_id)
                    logAudit(db, 'AUTO_ADVANCED', 'project', del.project_id, del.project_id,
                      `Stage auto-advanced: ${advResult.fromStage} -> ${advResult.toStage}`,
                      { fromStage: advResult.fromStage, toStage: advResult.toStage, trigger: 'deliverable_approved', authority: gateAuth.matched_via }
                    )
                  }
                })
                .catch(e => console.error('[Orchestrator] Auto-advance on review failed:', e.message))
            }
          }
        }
      } catch (e) {
        console.error('[Orchestrator] Auto-advance check failed:', e.message)
      }
    }
  }

  return decision === 'rejected' || decision === 'revision_requested' ? null : getDeliverable(id)
}

/**
 * Update deliverable with validation results and file manifest.
 */
export function updateDeliverableValidation(taskId, filesJson, validationJson) {
  const db = getDb()
  db.prepare(`
    UPDATE task_deliverables SET files_json = ?, validation_json = ? WHERE task_id = ?
  `).run(
    typeof filesJson === 'string' ? filesJson : JSON.stringify(filesJson),
    typeof validationJson === 'string' ? validationJson : JSON.stringify(validationJson),
    taskId
  )
}

// ─── Cost Calculation ───────────────────────────────────────────────────
// Moved to ./costCalcService.js (R32)

// ─── Task Generation / Plan Creation ────────────────────────────────────
// Moved to ./planService.js (R32)


// ─── Validation Loop & Git Integration ──────────────────────────────────

import { MAX_VALIDATION_ATTEMPTS } from '../config.js'

/**
 * Process a completed engineering task: run validation, commit or retry.
 *
 * This is the core build system execution loop:
 * 1. Run validation checks
 * 2. If pass → git commit, store file manifest + validation results, mark pending_review
 * 3. If fail (< max retries) → return failure feedback for agent to fix
 * 4. If fail (max retries) → mark task as blocked
 *
 * Returns: { passed, feedback, blocked, validationResult, commitResult }
 */
export async function processEngineeringCompletion(projectId, taskId) {
  const db = getDb()

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) throw new NotFoundError('Task', taskId)

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  // Update status to validating (validation_attempts synced by the validation loop)
  const attempts = task.validation_attempts || 1
  if (task.status !== 'done') {
    db.prepare("UPDATE tasks SET status = 'validating', updated_at = datetime('now') WHERE id = ?")
      .run(taskId)
  }

  // Run validation
  const validationResult = await validateTaskCompletion(projectId, taskId)

  if (validationResult.passed) {
    // Validation passed — git commit + store results
    const projectPath = resolveProjectPath(project.path)

    // Git commit
    let commitResult = { ok: true, hash: null, message: 'No git' }
    if (projectPath) {
      commitResult = await gitCommitTask(projectId, taskId, task.title)
    }

    // Get file manifest from git
    const fileManifest = projectPath ? await getFileManifest(project.path) : []

    // Store validation results and file manifest on deliverable
    const deliverable = db.prepare('SELECT id FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').get(taskId)
    if (deliverable) {
      db.prepare('UPDATE task_deliverables SET files_json = ?, validation_json = ? WHERE id = ?')
        .run(JSON.stringify(fileManifest), JSON.stringify(validationResult), deliverable.id)
    }

    // Move to pending_review — but only if not already done (auto-approve may have advanced it)
    const currentTask = db.prepare('SELECT status FROM tasks WHERE id = ?').get(taskId)
    if (currentTask?.status !== 'done') {
      db.prepare("UPDATE tasks SET status = 'pending_review', updated_at = datetime('now') WHERE id = ?").run(taskId)
    }

    logAudit(db, 'TASK_VALIDATION_PASSED', 'task', taskId, projectId,
      `Validation passed (attempt ${attempts}): ${validationResult.checks.filter(c => c.passed).length}/${validationResult.checks.length} checks`,
      { attempts, commitHash: commitResult.hash }
    )

    return { passed: true, blocked: false, validationResult, commitResult, feedback: null }
  }

  // Validation failed
  if (attempts >= MAX_VALIDATION_ATTEMPTS) {
    // Max retries — block the task
    db.prepare("UPDATE tasks SET status = 'blocked', updated_at = datetime('now') WHERE id = ?").run(taskId)

    const feedback = formatValidationFeedback(validationResult)

    logAudit(db, 'TASK_VALIDATION_BLOCKED', 'task', taskId, projectId,
      `Validation failed ${attempts} times — task blocked`,
      { attempts, checks: validationResult.checks.map(c => ({ name: c.name, passed: c.passed })) }
    )

    return { passed: false, blocked: true, validationResult, commitResult: null, feedback }
  }

  // Retry — send feedback to agent
  db.prepare("UPDATE tasks SET status = 'queued', updated_at = datetime('now') WHERE id = ?").run(taskId)

  const feedback = formatValidationFeedback(validationResult)

  logAudit(db, 'TASK_VALIDATION_FAILED', 'task', taskId, projectId,
    `Validation failed (attempt ${attempts}/${MAX_VALIDATION_ATTEMPTS})`,
    { attempts, checks: validationResult.checks.map(c => ({ name: c.name, passed: c.passed })) }
  )

  return { passed: false, blocked: false, validationResult, commitResult: null, feedback }
}

/**
 * Handle CEO approval of an engineering task.
 * Git tags the commit.
 */
export async function approveEngineeringTask(taskId) {
  const db = getDb()
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) throw new NotFoundError('Task', taskId)

  // Git tag
  let tagResult = { ok: true, tag: null }
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(task.project_id)
  if (project?.path) {
    tagResult = await gitTagTask(task.project_id, taskId)
  }

  // Mark task done
  db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(taskId)

  logAudit(db, 'TASK_APPROVED', 'task', taskId, task.project_id,
    `Engineering task approved: ${task.title}`,
    { tag: tagResult.tag }
  )

  return { ok: true, tagResult }
}

/**
 * Handle CEO rejection of an engineering task with revert.
 * Git reverts the commit, task goes back to queued.
 */
export async function rejectEngineeringTaskWithRevert(taskId, notes) {
  const db = getDb()
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) throw new NotFoundError('Task', taskId)

  // Git revert
  let revertResult = { ok: true }
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(task.project_id)
  if (project?.path) {
    revertResult = await gitRevertLast(task.project_id)
  }

  // Reset task
  db.prepare("UPDATE tasks SET status = 'queued', updated_at = datetime('now') WHERE id = ?").run(taskId)

  // Delete deliverable
  db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(taskId)

  logAudit(db, 'TASK_REJECTED_REVERTED', 'task', taskId, task.project_id,
    `Engineering task rejected (with revert): ${notes || 'no notes'}`,
    { notes, revertResult }
  )

  return { ok: true, revertResult }
}

/**
 * Handle CEO rejection with notes (keep code, agent fixes).
 */
export async function rejectEngineeringTaskWithNotes(taskId, notes) {
  const db = getDb()
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) throw new NotFoundError('Task', taskId)

  // Task goes back to queued so CEO can re-run. Code stays on disk (not reverted).
  db.prepare("UPDATE tasks SET status = 'queued', updated_at = datetime('now') WHERE id = ?").run(taskId)

  // Delete deliverable so agent can resubmit
  db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(taskId)

  logAudit(db, 'TASK_REJECTED_NOTES', 'task', taskId, task.project_id,
    `Engineering task rejected (with notes): ${notes || 'no notes'}`,
    { notes }
  )

  return { ok: true, notes }
}

/**
 * Setup scaffolding for a project — create dir, init git.
 * Called when the scaffolding task starts.
 */
export async function setupProjectScaffolding(projectId) {
  const dirResult = createProjectDirectory(projectId)
  const gitResult = await gitInit(projectId)
  return { dirResult, gitResult }
}

// ─── CLI Engine Prompt (No Side Effects) ────────────────────────────────
// Moved to ../prompts/taskPromptBuilder.js (R32)
