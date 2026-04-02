/**
 * Orchestrator service — Dex's brain for department work.
 *
 * Reads playbooks, constructs prompts, manages deliverables, calculates costs.
 * Does NOT directly call the gateway — that's done by the frontend/gateway layer.
 * This service provides prompt construction, deliverable storage, and cost calculation.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { readFileSync, existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { homedir } from 'os'
import { validateTaskCompletion, getFileManifest, formatValidationFeedback } from './validationService.js'
import { gitCommitTask, gitTagTask, gitRevertLast, gitInit, createProjectDirectory, resolveProjectPath, saveDeliverableAsDoc, saveDesignDoc, updateProjectIndex } from './projectService.js'
import { resolveStageModel, isAutoApproval, getWireframeMode } from './stageSettingsService.js'
import { directAdvance } from './gateService.js'
import { configureProjectServices, buildTestingInstructions } from './serviceConfigService.js'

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
  if (!task) throw new Error('Task not found')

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

// ─── Engineering Prompt (Build System) ──────────────────────────────────

function buildEngineeringPrompt(task, dept, sessionKey) {
  const db = getDb()
  const sections = []

  const taskType = task.task_type || 'feature'
  const runtimeType = task.project_runtime_type || 'static'
  const techStack = safeParseTechStack(task.project_tech_stack)

  // Resolve project path
  let resolvedPath = task.project_path ? task.project_path.replace(/^~/, homedir()) : null
  if (taskType === 'scaffolding' && !resolvedPath) {
    try {
      const dirResult = createProjectDirectory(task.project_id)
      resolvedPath = dirResult.path
    } catch (e) { /* dir may already exist */ }
  }
  if (!resolvedPath && task.project_slug) {
    resolvedPath = join(homedir(), '.openclaw', 'workspace', 'projects', task.project_slug)
  }

  // Header
  sections.push(`## Engineering Task Execution\n`)
  sections.push(`You are the **Engineering** department of Project Studio.`)
  sections.push(`Project: **${task.project_name}**`)
  sections.push(`Task type: **${taskType}**\n`)

  // Project directory
  if (resolvedPath) {
    sections.push(`**PROJECT_DIRECTORY:** \`${resolvedPath}\``)
  } else if (task.project_slug) {
    const defaultPath = join(homedir(), '.openclaw', 'workspace', 'projects', task.project_slug)
    sections.push(`**PROJECT_DIRECTORY:** \`${defaultPath}\``)
  }
  sections.push('')

  // Tech stack
  if (techStack.length > 0) {
    sections.push(`**Tech Stack:** ${techStack.join(', ')}`)
  }

  // Runtime & testing context
  sections.push(`**RUNTIME_TYPE:** ${runtimeType}`)
  sections.push(`**PROJECT_ID:** ${task.project_id}`)
  if (task.project_test_command) sections.push(`**TEST_COMMAND:** \`${task.project_test_command}\``)
  if (task.project_verify_command) sections.push(`**VERIFY_COMMAND:** \`${task.project_verify_command}\``)

  // Service project details
  const projectRow = db.prepare('SELECT service_name, port FROM projects WHERE id = ?').get(task.project_id)
  if (runtimeType === 'service' && projectRow) {
    if (projectRow.service_name) sections.push(`**SERVICE_NAME:** ${projectRow.service_name}`)
    if (projectRow.port) sections.push(`**PORT:** ${projectRow.port}`)
  }
  sections.push('')

  // Playbook — assembled from task-specific modules
  const playbook = assemblePlaybook('engineering', taskType, runtimeType)
  if (playbook) {
    sections.push(`## Your Playbook\n`)
    sections.push(playbook)
    sections.push('')
  }

  // Project Index (lightweight file map — replaces inlined content)
  if (resolvedPath) {
    const indexPath = join(resolvedPath, 'docs', 'INDEX.md')
    if (existsSync(indexPath)) {
      try {
        sections.push(`## Project Index\n`)
        sections.push(readFileSync(indexPath, 'utf8'))
        sections.push('')
      } catch { /* ignore */ }
    }
  }

  // Phase summaries (concise prior stage context)
  if (resolvedPath) {
    const phaseDir = join(resolvedPath, 'docs', 'phase_docs')
    if (existsSync(phaseDir)) {
      try {
        const phaseDocs = readdirSync(phaseDir).filter(f => f.endsWith('.md')).sort()
        if (phaseDocs.length > 0) {
          sections.push(`## Prior Stage Summaries\n`)
          for (const pd of phaseDocs) {
            try {
              sections.push(readFileSync(join(phaseDir, pd), 'utf8'))
              sections.push('')
            } catch { /* ignore */ }
          }
        }
      } catch { /* ignore */ }
    }
  }

  // Prior completed tasks in this stage (titles only — not full content)
  const priorTasks = db.prepare(`
    SELECT t.title, t.status FROM tasks t
    WHERE t.project_id = ? AND t.stage = ? AND t.status = 'done'
    ORDER BY t.sort_order ASC
  `).all(task.project_id, task.stage)

  if (priorTasks.length > 0) {
    sections.push(`## Completed Tasks in This Stage\n`)
    for (const pt of priorTasks) {
      sections.push(`- \u2705 ${pt.title}`)
    }
    sections.push('')
  }


  // Testing instructions — concrete service names/ports/preview URLs for this project
  if (projectRow) {
    const testingInstr = buildTestingInstructions(projectRow, task)
    if (testingInstr) {
      sections.push(testingInstr)
      sections.push('')
    }
  }
  // Task instruction
  sections.push(`## Your Task\n`)
  sections.push(`**Title:** ${task.title}`)
  if (task.description) sections.push(`\n${task.description}`)
  sections.push(`\n**Priority:** ${task.priority}`)
  sections.push(`**Task Type:** ${taskType}\n`)

  // Scope reinforcement — bounds the agent to the task spec
  sections.push(`## Scope Boundaries\n`)
  sections.push(`- **Primary files** listed above are your starting point. You MAY touch additional files if your implementation requires it — but note every unexpected file change in your completion summary with a clear reason.`)
  sections.push(`- **Out of scope** defines features and behaviours you must NOT implement — not file restrictions.`)
  sections.push(`- Complete THIS task only. Do not implement work belonging to other tasks in the pipeline.\n`)

  // Rules, report format, testing instructions, and TASK_COMPLETE marker
  // are ALL in the modular playbook files — no hardcoded duplication here.

  return {
    prompt: sections.join('\n'),
    sessionKey,
    task,
    department: dept,
    model: resolveStageModel(task.project_id, task.stage, task.model_override),
    isEngineering: true,
    taskType,
    projectPath: resolvedPath || task.project_path,
  }
}

// ─── Standard Prompt (Non-Engineering) ──────────────────────────────────

function buildStandardPrompt(task, dept, sessionKey) {
  const db = getDb()
  const sections = []

  const runtimeType = task.project_runtime_type || 'static'
  let taskType = task.task_type || 'feature'
  // Wireframe title fallback: if design task has 'wireframe' in title, treat as wireframe
  if (taskType !== 'wireframe' && task.stage === 'design' && task.title?.toLowerCase().includes('wireframe')) {
    taskType = 'wireframe'
  }

  // Resolve project path
  const resolvedPath = task.project_path ? task.project_path.replace(/^~/, homedir()) : (
    task.project_slug ? join(homedir(), '.openclaw', 'workspace', 'projects', task.project_slug) : null
  )

  // System context
  sections.push(`## Department Task Execution\n`)
  sections.push(`You are the **${task.department_name || 'Unassigned'}** department of Project Studio.`)
  sections.push(`Project: **${task.project_name}** (currently at ${task.project_stage} stage)\n`)

  // Playbook — assembled from task-specific modules
  const playbook = task.department_id ? assemblePlaybook(task.department_id, taskType, runtimeType) : null
  if (playbook) {
    sections.push(`## Your Playbook\n`)
    sections.push(playbook)
    sections.push('')
  }

  // Project Index (lightweight file map)
  if (resolvedPath) {
    const indexPath = join(resolvedPath, 'docs', 'INDEX.md')
    if (existsSync(indexPath)) {
      try {
        sections.push(`## Project Index\n`)
        sections.push(readFileSync(indexPath, 'utf8'))
        sections.push('')
      } catch { /* ignore */ }
    }
  }

  // Phase summaries (concise prior stage context)
  if (resolvedPath) {
    const phaseDir = join(resolvedPath, 'docs', 'phase_docs')
    if (existsSync(phaseDir)) {
      try {
        const phaseDocs = readdirSync(phaseDir).filter(f => f.endsWith('.md')).sort()
        if (phaseDocs.length > 0) {
          sections.push(`## Prior Stage Summaries\n`)
          for (const pd of phaseDocs) {
            try {
              sections.push(readFileSync(join(phaseDir, pd), 'utf8'))
              sections.push('')
            } catch { /* ignore */ }
          }
        }
      } catch { /* ignore */ }
    }
  }

  // Task instruction
  sections.push(`## Your Task\n`)
  sections.push(`**Title:** ${task.title}`)
  if (task.description) sections.push(`**Details:** ${task.description}`)
  sections.push(`**Priority:** ${task.priority}`)
  sections.push(`**Stage:** ${task.stage}\n`)

  // Scope reinforcement
  sections.push(`## Scope Boundaries\n`)
  sections.push(`- **Primary files** listed above are your starting point. You MAY touch additional files if needed — but note every unexpected change in your completion summary.`)
  sections.push(`- **Out of scope** defines deliverables and behaviours you must NOT produce — not file restrictions.`)
  sections.push(`- Complete THIS task only. Do not implement work belonging to other tasks in the pipeline.\n`)

  // Project directory for file writing
  if (resolvedPath) {
    sections.push(`## Project Directory\n`)
    sections.push(`**PROJECT_DIRECTORY:** \`${resolvedPath}\``)
    sections.push(`The \`docs/\` directory exists. Create subdirectories as needed (\`docs/qa/\`, \`docs/ops/\`, \`docs/marketing/\`).\n`)
  }


  // Testing instructions for QA and Ops — concrete service/preview info
  if (task.department_id === 'qa' || task.department_id === 'ops') {
    // QA round context — helps agent write round-specific report filename
    if (task.department_id === 'qa' && task.qa_round) {
      sections.push(`## QA Round\n`)
      sections.push(`This is **round ${task.qa_round}** of testing.`)
      if (task.qa_round === 1) {
        sections.push(`This is the initial full QA pass.`)
      } else {
        sections.push(`This is a re-test after engineering fixed bugs found in previous rounds.`)
        sections.push(`**Reference the previous QA reports** to verify all previously-found bugs are fixed.`)
        sections.push(`Test any newly fixed areas thoroughly.`)
      }
      sections.push(`\n`)
    }

    const stdProject = db.prepare('SELECT id, runtime_type, runtime_config, service_name, port FROM projects WHERE id = ?').get(task.project_id)
    if (stdProject) {
      const testingInstr = buildTestingInstructions(stdProject, task)
      if (testingInstr) {
        sections.push(testingInstr)
        sections.push('')
      }
    }
  }
  // Output requirements and TASK_COMPLETE marker are in the playbook modules.
  // Only add minimal reinforcement if no playbook was loaded (safety fallback).
  if (!playbook) {
    sections.push(`## Output Requirements\n`)
    sections.push(`**Write your deliverable to a file on disk.**`)
    sections.push(`Your response must be a SHORT SUMMARY only (under 500 words) — not the full deliverable.`)
    sections.push(`\n**CRITICAL: Your response MUST end with \`<!--TASK_COMPLETE-->\` on its own line.**`)
  }

  return {
    prompt: sections.join('\n'),
    sessionKey,
    task,
    department: dept,
    model: resolveStageModel(task.project_id, task.stage, task.model_override),
    isEngineering: false,
  }
}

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

function safeParseTechStack(val) {
  if (!val) return []
  if (Array.isArray(val)) return val
  try {
    const parsed = JSON.parse(val)
    if (Array.isArray(parsed)) return parsed
    if (typeof parsed === 'string') return [parsed]
    return []
  } catch {
    // Plain string, not JSON — wrap it
    return [val]
  }
}

// ─── Task Generation ────────────────────────────────────────────────────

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
  if (existing) throw new Error('Task already has a deliverable')

  // Remove any archived (soft-deleted) deliverables for this task — task_id has UNIQUE constraint
  db.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NOT NULL').run(task_id)

  // Check task exists and is in a valid state for deliverable creation
  const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get(task_id)
  if (!task) throw new Error('Task not found')
  if (task.status === 'done') throw new Error('Task is already done')
  if (task.status === 'queued') throw new Error('Task has not been started yet')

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
    { task_id, department_id, model_used, tokens_input, tokens_output, cost_usd }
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


  // Auto-approve: wireframe tasks use wireframe_mode (authoritative), all others use stage approval
  const shouldAutoApprove = taskFull && (
    taskFull.task_type === 'wireframe'
      ? getWireframeMode(project_id) === 'auto'
      : isAutoApproval(project_id, taskFull.stage)
  )
  if (shouldAutoApprove) {
    logAudit(db, 'AUTO_APPROVED', 'task_deliverable', id, project_id,
      `Deliverable auto-approved for task: ${params.title || task_id}`,
      { task_id, stage: taskFull.stage }
    )
    reviewDeliverable(id, 'approved', 'Auto-approved per stage settings')

    // Check if all tasks in this stage are now done — if so, auto-advance the gate.
    // EXCEPTION: QA (test stage) tasks must NOT auto-advance here.
    // The pipeline runner calls processQaCompletion() AFTER this returns,
    // which handles routing (fix tasks, pause, or continue to next stage).
    // If we advance here, the gate fires before bugs are routed — critical race condition.
    const isQaTask = taskFull.department_id === 'qa'
    if (!isQaTask) {
      const stageTasks = db.prepare(
        'SELECT status FROM tasks WHERE project_id = ? AND stage = ?'
      ).all(project_id, taskFull.stage)
      const allDone = stageTasks.length > 0 && stageTasks.every(t => t.status === 'done')
      if (allDone) {
        directAdvance(project_id, 'Auto-advanced: all stage tasks complete')
          .then(advResult => {
            if (advResult.ok) {
              updateProjectIndex(project_id)
              logAudit(db, 'AUTO_ADVANCED', 'project', project_id, project_id,
                `Stage auto-advanced: ${advResult.fromStage} -> ${advResult.toStage}`,
                { fromStage: advResult.fromStage, toStage: advResult.toStage }
              )
            }
          })
          .catch(e => console.error('[Orchestrator] Auto-advance failed:', e.message))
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
      { task_id: del.task_id, decision, notes }
    )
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

export function calculateCost(model, tokensInput, tokensOutput) {
  const pricing = getModelPricing(model)
  if (!pricing) return 0
  return (tokensInput / 1_000_000) * pricing.input + (tokensOutput / 1_000_000) * pricing.output
}

export function getModelPricing(model) {
  if (!model) return null
  try {
    const configPath = join(process.env.HOME || '', '.openclaw', 'openclaw.json')
    if (!existsSync(configPath)) return null
    const config = JSON.parse(readFileSync(configPath, 'utf8'))
    const providers = config?.models?.providers || {}

    const parts = model.split('/')
    if (parts.length === 2) {
      const prov = providers[parts[0]]
      if (prov) {
        const m = prov.models?.find(m => m.id === parts[1])
        if (m?.cost) return { input: m.cost.input || 0, output: m.cost.output || 0 }
      }
    }

    for (const prov of Object.values(providers)) {
      const m = prov.models?.find(m => m.id === model || m.id === parts[parts.length - 1])
      if (m?.cost) return { input: m.cost.input || 0, output: m.cost.output || 0 }
    }

    return null
  } catch {
    return null
  }
}

export function getProjectCostSummary(projectId) {
  const db = getDb()

  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(tokens_input), 0) as total_input,
      COALESCE(SUM(tokens_output), 0) as total_output,
      COALESCE(SUM(cost_usd), 0) as total_cost,
      COUNT(*) as deliverable_count
    FROM task_deliverables WHERE project_id = ? AND archived_at IS NULL
  `).get(projectId)

  const byDepartment = db.prepare(`
    SELECT d.name as department,
      COALESCE(SUM(td.tokens_input), 0) as tokens_input,
      COALESCE(SUM(td.tokens_output), 0) as tokens_output,
      COALESCE(SUM(td.cost_usd), 0) as cost_usd,
      COUNT(*) as deliverable_count
    FROM task_deliverables td
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.project_id = ? AND td.archived_at IS NULL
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
  const validTaskTypes = new Set(['scaffolding', 'feature', 'integration', 'wireframe', 'assessment', 'readme'])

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
    const taskType = validTaskTypes.has(t.task_type) ? t.task_type : 'feature'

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

// ─── Helpers ────────────────────────────────────────────────────────────


// ─── Task Plan Parser (from Spec deliverable) ───────────────────────────

/**
 * Parse the structured task plan from a spec deliverable's content.
 * Looks for the <!--TASK_PLAN ... TASK_PLAN--> block.
 * Returns null if no task plan found.
 */
/**
 * Parse PROJECT_META block from assessment task deliverable.
 * Updates the project record with extracted metadata.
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
    console.error('[Orchestrator] Failed to parse PROJECT_META:', e.message)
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
    console.log(`[Orchestrator] Applied PROJECT_META to project ${projectId}: ${updates.length - 1} fields updated`)
  }
}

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
    console.error('[Orchestrator] Failed to parse task plan:', e.message)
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
  const validTaskTypes = new Set(['scaffolding', 'feature', 'integration', 'wireframe', 'assessment', 'readme'])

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
      console.error('[Orchestrator] Service config failed:', e.message)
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
    const taskType = validTaskTypes.has(t.type) ? t.type : 'feature'
    const stage = validStages.has(t.stage) ? t.stage : 'build'
    const deptId = validDepts.has(t.department_id) ? t.department_id : null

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
        warnings.push(`⚠️ No tasks for '${stage}' stage — was this intentional?`)
      }
    }
  }
  // ── Wireframe task validation ──────────────────────────────────────────
  // If project has UI (design tasks exist) and wireframe_mode != 'off',
  // ensure a wireframe task exists. Auto-create if spec agent missed it.
  const hasDesignTasks = created.some(t => t.stage === 'design')
  const hasWireframeTask = created.some(t => t.task_type === 'wireframe')
  if (hasDesignTasks && !hasWireframeTask) {
    const wireframeMode = getWireframeMode(projectId)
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
      warnings.push('⚠️ Wireframe task was missing — auto-created (wireframe_mode is active)')
      logAudit(db, 'WIREFRAME_AUTO_CREATED', 'task', wireframeId, projectId,
        'Wireframe task auto-created: spec agent did not include one despite UI project with wireframe_mode active',
        { wireframe_mode: wireframeMode }
      )
    }
  }

  return { created, warnings, total: taskPlan.tasks.length }
}

function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null)
}

// ─── Validation Loop & Git Integration ──────────────────────────────────

const MAX_VALIDATION_ATTEMPTS = 3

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
  if (!task) throw new Error('Task not found')

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) throw new Error('Project not found')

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
  if (!task) throw new Error('Task not found')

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
  if (!task) throw new Error('Task not found')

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
  if (!task) throw new Error('Task not found')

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

/**
 * Build a prompt for CLI engine execution.
 * Same query + playbook assembly as buildTaskPrompt, but:
 * - NO validation_attempts increment
 * - NO session key generation
 * - Returns raw prompt content for system prompt file
 *
 * @param {string} taskId
 * @returns {{ prompt: string, model: string, projectPath: string, taskType: string, runtimeType: string }}
 */
export function buildCliTaskPrompt(taskId) {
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
  if (!task) throw new Error('Task not found')

  const dept = task.department_id
    ? db.prepare('SELECT * FROM departments WHERE id = ?').get(task.department_id)
    : null

  let result
  if (task.department_id === 'engineering') {
    // Engineering tasks use the specialised build prompt
    result = buildEngineeringPrompt(task, dept, '__cli_unused__')
  } else {
    // All other departments use the standard prompt, stripped of OC-specific markers
    result = buildStandardPrompt(task, dept, '__cli_unused__')
  }

  // Strip OC-specific TASK_COMPLETE marker instructions for CLI execution
  let prompt = result.prompt
  prompt = prompt.replace(/<!--TASK_COMPLETE-->/g, '')
  prompt = prompt.replace(/\*\*CRITICAL: Your response MUST end with.*?\n/g, '')
  prompt = prompt.replace(/Remember:.*?<!--TASK_COMPLETE-->.*?\n/g, '')

  return {
    prompt,
    model: result.model,
    projectPath: result.projectPath || (task.project_slug
      ? join(homedir(), '.openclaw', 'workspace', 'projects', task.project_slug)
      : null),
    taskType: result.taskType || task.task_type || 'feature',
    runtimeType: task.project_runtime_type || 'static',
    taskTitle: task.title,
    taskId: task.id,
    projectId: task.project_id,
    department: task.department_id,
    stage: task.stage,
  }
}
