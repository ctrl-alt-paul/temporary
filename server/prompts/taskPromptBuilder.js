/** @module server/prompts/taskPromptBuilder */

/**
 * Prompt construction for department task execution.
 *
 * Extracted from orchestratorService (R32).
 * - buildEngineeringPrompt — full engineering task prompt with project context
 * - buildStandardPrompt — standard playbook-based prompt for non-engineering departments
 * - buildCliTaskPrompt — CLI-specific variant (no session key, no side effects)
 */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { readFileSync, existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { resolveModel } from '../services/stageSettingsService.js'
import { createProjectDirectory, resolveProjectPath } from '../services/projectService.js'
import { buildTestingInstructions } from '../services/serviceConfigService.js'
import { assemblePlaybook } from '../services/orchestratorService.js'

// ─── Shared Helpers ────────────────────────────────────────────────────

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

// ─── Engineering Prompt (Build System) ──────────────────────────────────

export function buildEngineeringPrompt(task, dept, sessionKey) {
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
  // (Same injection that QA/Ops receive via buildTestingInstructions;
  // engineering needs this context too for end-to-end verification in feature tasks.)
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
    model: resolveModel({ projectId: task.project_id, stage: task.stage, taskOverride: task.model_override }),
    isEngineering: true,
    taskType,
    projectPath: resolvedPath || task.project_path,
  }
}

// ─── Standard Prompt (Non-Engineering) ──────────────────────────────────

export function buildStandardPrompt(task, dept, sessionKey) {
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
    model: resolveModel({ projectId: task.project_id, stage: task.stage, taskOverride: task.model_override }),
    isEngineering: false,
  }
}

// ─── CLI Engine Prompt (No Side Effects) ────────────────────────────────

/**
 * Build a prompt for CLI engine execution.
 * Same query + playbook assembly as buildTaskPrompt, but:
 * - NO validation_attempts increment
 * - NO session key generation
 * - Returns raw prompt content for system prompt file
 *
 * CLI engines (Claude Code, Codex, Cursor) complete via exit code, not the OC
 * marker protocol. The playbook's TASK_COMPLETE requirement applies only to OC
 * gateway runs. After playbook assembly, this function strips the marker and
 * related instructions so they don't confuse the CLI engine.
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

  // Strip OC-specific TASK_COMPLETE marker instructions for CLI execution.
  // CLI engines complete via exit code; they do not use the OC marker protocol.
  // Stripping removes: the marker itself, the CRITICAL instruction about ending
  // with the marker, and any "Remember: ... TASK_COMPLETE" lines from playbooks.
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
