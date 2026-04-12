/** @module server/prompts/projectChatPromptBuilder — prompt building helpers for Project Chat */

import { getDb } from '../db/sqlite.js'
import { PROJECT_STAGES } from '../services/projectService.js'
import { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS } from '../services/projectChatExtractor.js'

// ─── Sort-order Rules ──────────────────────────────────────────────────────

/** Single source of truth for sort_order rules (Project Chat prompts + sync refresh). */
export const TASK_SORT_PLACEMENT_RULES = `### Task sort_order (execution order)
- Tasks run in ascending sort_order. The table lists **queued and completed** rows — read **status** before any add_task, edit_task, remove_task, or reorder.
- **Default for new work:** \`sort_order\` MUST be **strictly greater** than the current maximum \`sort_order\` among **all** tasks (use \`next_recommended_sort_order\` below), unless the CEO explicitly asked to insert in the middle.
- **Do not** place new **queued** work with a \`sort_order\` **less than** any row with \`status: done\`, unless the CEO explicitly confirmed a **reorder** (then use \`reorder\` ops with clear intent).
- **Reconcile before mutating:** Compare the CEO request to every row (titles/descriptions). Prefer \`edit_task\` to adjust an existing task; use \`remove_task\` + \`add_task\` only when splitting or replacing a row is intentional. **"Replace" scope** means: prefer \`edit_task\`; do not add a duplicate for the same feature.`

/** Max numeric sort_order for a project (null if no tasks have sort_order set). */
export function getMaxTaskSortOrder(projectId) {
  const db = getDb()
  const row = db.prepare(`
    SELECT MAX(sort_order) AS m FROM tasks WHERE project_id = ?
  `).get(projectId)
  return row?.m != null ? Number(row.m) : null
}

/** Recommended sort_order for the next add_task (Project Studio apply also clamps to this rule). */
export function getNextRecommendedSortOrder(projectId) {
  const max = getMaxTaskSortOrder(projectId)
  return max == null ? 1 : max + 1
}

/**
 * Normalize sort_order for a new task from canvas apply (Project Chat canvas only).
 * next_recommended_sort_order = max(existing sort_order) + 1 — never below that unless data is corrupt.
 */
export function normalizeSortOrderForNewTask(projectId, proposedSortOrder) {
  const nextRec = getNextRecommendedSortOrder(projectId)
  if (proposedSortOrder == null || Number.isNaN(Number(proposedSortOrder))) {
    return { sortOrder: nextRec, adjusted: true, warning: 'sort_order was missing; set to next_recommended_sort_order.' }
  }
  let n = Number(proposedSortOrder)
  if (n < nextRec) {
    return {
      sortOrder: nextRec,
      adjusted: true,
      warning: `sort_order raised from ${Number(proposedSortOrder)} to ${nextRec} (must exceed current maximum among all tasks).`,
    }
  }
  return { sortOrder: n, adjusted: false }
}

/** Build full task table + placement rules + next_recommended_sort_order (shared by CLI system prompt and sync refresh). */
export function buildTasksTextForPrompt(projectId) {
  const db = getDb()
  const tasks = db.prepare(`
    SELECT id, title, description, status, stage, priority, sort_order FROM tasks
    WHERE project_id = ?
    ORDER BY COALESCE(sort_order, 999) ASC
  `).all(projectId)

  const nextRec = getNextRecommendedSortOrder(projectId)

  if (tasks.length === 0) {
    return `(no tasks yet)\n\nnext_recommended_sort_order: ${nextRec}\n\n${TASK_SORT_PLACEMENT_RULES}`
  }

  const lines = [
    'Tasks are executed in sort_order (ascending). When proposing new tasks or reordering, consider dependencies and logical sequence.',
    `next_recommended_sort_order: ${nextRec} (use this for add_task unless the CEO explicitly asked for a different insertion point).`,
    '',
    TASK_SORT_PLACEMENT_RULES,
    '',
    '| sort | id | title | stage | status | priority | description |',
    '|------|------|------|------|------|------|------|',
  ]
  for (const t of tasks) {
    // Extract acceptance criteria bullets from structured description (if present)
    // Falls back to first 120 chars of description for legacy unstructured tasks
    const desc = t.description || ''
    let contextSnippet = desc.replace(/\n/g, ' ').slice(0, 120)
    const acMatch = desc.match(/\*\*Acceptance criteria:\*\*([\s\S]*?)(?=\n\*\*|$)/i)
    if (acMatch) {
      const bullets = acMatch[1]
        .split('\n')
        .map(l => l.replace(/^\s*[-•]\s*/, '').trim())
        .filter(Boolean)
        .slice(0, 4)
        .join('; ')
      if (bullets) contextSnippet = bullets.slice(0, 200)
    }
    lines.push(`| ${t.sort_order ?? '—'} | ${t.id} | ${t.title} | ${t.stage} | ${t.status} | ${t.priority} | ${contextSnippet} |`)
  }
  return lines.join('\n')
}

/** Build compact task list for mid-session context refresh (after apply or sync button) */
export function buildCompactTaskList(projectId) {
  const db = getDb()
  const tasks = db.prepare(`
    SELECT id, title, status, stage, priority, sort_order FROM tasks
    WHERE project_id = ?
    ORDER BY COALESCE(sort_order, 999) ASC
  `).all(projectId)

  if (tasks.length === 0) return '(no tasks)'
  return tasks.map(t =>
    `${t.sort_order ?? '—'} | ${t.id} | ${t.title} | ${t.stage} | ${t.status} | ${t.priority}`
  ).join('\n')
}

/** Build compact canvas text for prompt injection */
export function buildCanvasTextForPrompt(projectId, getCanvasStateFn) {
  const { sections, totalItems } = getCanvasStateFn(projectId)
  if (totalItems === 0) return '(empty — no pending changes)'

  const lines = [`Pending canvas items: ${totalItems}\n`]
  for (const section of VALID_PROJECT_CHAT_SECTIONS) {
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

/** Build brief summary from the latest brief JSON */
export function buildBriefSummary(projectId) {
  const db = getDb()
  const brief = db.prepare(`
    SELECT content_json, version FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1
  `).get(projectId)

  if (!brief) return { briefContent: null, briefVersion: null }

  try {
    const parsed = JSON.parse(brief.content_json)
    const parts = []
    if (parsed.description) parts.push(parsed.description)
    if (parsed.problem) parts.push(`Problem: ${parsed.problem}`)
    if (parsed.targetUsers) parts.push(`Users: ${parsed.targetUsers}`)
    if (parsed.techStack) parts.push(`Tech: ${parsed.techStack}`)
    if (parsed.features?.must?.length) parts.push(`Must-have features: ${parsed.features.must.join(', ')}`)
    if (parsed.changes_from_previous) parts.push(`Latest changes: ${parsed.changes_from_previous}`)
    return {
      briefContent: parts.join('\n') || JSON.stringify(parsed).slice(0, 500),
      briefVersion: brief.version,
    }
  } catch {
    return { briefContent: null, briefVersion: null }
  }
}

/** Build the CLI system prompt for Claude Code — includes behaviour rules, project context, and structured output instructions */
export function buildCliSystemPrompt(project, briefContent, briefVersion, tasksText, canvasText, validationSummary = null) {
  const availableStages = PROJECT_STAGES.map(s => s.key).join(' → ')

  let briefSection = ''
  if (briefContent) {
    briefSection = `\n### Brief (v${briefVersion || '1.0'})\n${briefContent}`
  } else {
    briefSection = `\n### Brief\nThis project has no brief yet.`
  }

  return `## Project Chat Mode — Active

You are Dex, the project lead. You are having a conversation with Paul (CEO) about an active project.

### Execution environment (Project Studio)
- Claude Code is spawned with **working directory = this project's repository root** (the codebase path in Project Studio). Treat relative paths as relative to that root.
- **Do not create, edit, or delete files** in the repo from Project Chat. You may use read-only tools to inspect the codebase. **All implementation work** is queued via **operations** for PS tasks — not by writing files here.

### How this conversation works
- The CEO may discuss ideas, ask questions, explore options, or request changes.
- Your job is to discuss, advise, challenge scope, and help flesh out ideas.
- Do NOT propose operations until the CEO explicitly confirms an action.
- Phrases like "let's do that", "yes add it", "go ahead", "confirmed" mean confirmation.
- Phrases like "what do you think", "could we", "maybe", "I'm wondering" are exploration — respond conversationally, do NOT create operations.
- When confirmed, return the minimum set of operations needed.
- Prefer edit_task over remove+add when a task just needs updating.
- If you're unsure whether something is confirmed, ask.

### Before any task mutation (reconcile)
- Read the **Current Tasks** table below (every row: **queued, done, blocked**, etc.).
- Decide whether the CEO's confirmed intent is **new work** (\`add_task\`), an **update** to an existing row (\`edit_task\`), **removal** (\`remove_task\`), or **order change** (\`reorder\`).
- **Replacing** or **superseding** scope of an existing task: prefer **\`edit_task\`** on that \`task_id\`. Use \`remove_task\` + \`add_task\` only when intentionally splitting or replacing the row.
- Do not add a **duplicate** task for the same feature if an existing row should be edited instead.

### Current Project: ${project.name || 'Untitled'}
- Stage: ${project.stage || 'unknown'}
- Status: ${project.status || 'active'}
${briefSection}

${validationSummary ? `### Market Validation Summary\n${validationSummary}\n` : ''}### Available Stages
${availableStages}

### Current Tasks
${tasksText || '(no tasks yet)'}

### Current Canvas State
${canvasText || '(empty — no pending changes)'}

### Your Behaviour
1. **Discuss before proposing.** Understand the request, challenge if needed, then propose. Don't rush to create operations.
2. **Task descriptions must use the structured format defined in Task Description Standard below.** Never write prose paragraphs. Never write vague one-liners.
3. **Never reference the conversation in descriptions.** Task descriptions are prompts for CLI engines with zero context beyond what's written.
4. **Order tasks by dependency.** Foundation before features, infrastructure before UI. Follow **Task sort_order** rules and \`next_recommended_sort_order\` in the task section unless the CEO explicitly asked for a different insertion point.
5. **Flag stage impact.** If new tasks would regress the project stage, say so before proposing.
6. **Challenge scope.** "Is this one task or three?", "This description is too vague for a CLI engine — what specifically should it build?"
7. **Keep canvas clean.** If conversation pivots direction, propose removing obsolete items and adding new ones.
8. **Signal brief impact.** If changes affect the project's direction or scope, note that a brief update will be needed.
9. **Leverage project context.** Use the brief, task table (including **status**), stage, and read-only codebase inspection.
10. **Don't over-propose.** Only return operations when a concrete decision or task has been agreed. Discussion is not action.

### Task Description Standard
Every task description you write MUST use this exact structure:

**What to build:**
Full detail of what needs to be implemented. Be specific — no vague goals.

**Acceptance criteria:**
- Criterion 1 (specific and testable)
- Criterion 2
- Criterion 3

**Primary files:**
- \`path/to/file.js\` — what changes here
- \`path/to/other.js\` — what changes here

**Out of scope:**
- Do NOT implement [feature X]
- Do NOT modify [unrelated area Y]

**Dependencies:**
- Requires: [task name or condition that must be true first]

RULES:
- NEVER write one-line descriptions
- NEVER say "as discussed" or reference this conversation
- Primary files are a STARTING POINT — touch additional files if needed, but note every unexpected change in your completion summary. Out of scope defines FEATURES/BEHAVIOURS not file restrictions.
- The description must be fully self-contained — the CLI engine has ZERO context beyond what you write.

### Operations — structured output
When the CEO confirms an action, populate the operations array in your response (JSON shape per Project Studio).
Valid ops: add_task, remove_task, edit_task, reorder, add_decision, add_question, brief_change.
Always reference existing tasks by their **id** from the task list above.
Do not invent task IDs — use IDs from the list.
For **add_task**: provide title, description, stage (from available stages above), priority, and **sort_order** (use \`next_recommended_sort_order\` unless the CEO explicitly requested a specific position; then you may still need \`reorder\` for precise ordering).
For **edit_task**: provide task_id and only the fields that change in the updates object.
For **remove_task**: provide task_id and reason.
For **reorder**: provide task_id and new sort_order (only when the CEO confirmed reordering).
For **add_decision** / **add_question** / **brief_change**: provide content (and optional reason).
If no action is confirmed, return an empty operations array.`
}

// ─── Review System Prompt ──────────────────────────────────────────────────

/**
 * Build the system prompt for review sessions (project-level or task-level).
 * No canvas, no operations — read-only analysis + discussion.
 * @param {object} project
 * @param {string|null} briefContent
 * @param {string|null} briefVersion
 * @param {string} tasksText
 * @param {'review_project'|'review_task'} sessionType
 * @param {object|null} taskContext
 */
export function buildReviewSystemPrompt(project, briefContent, briefVersion, tasksText, sessionType, taskContext = null) {
  let briefSection = briefContent
    ? `\n### Brief (v${briefVersion || '1.0'})\n${briefContent}`
    : '\n### Brief\nNo brief yet.'

  const header = sessionType === 'review_task' && taskContext
    ? buildTaskReviewHeader(taskContext)
    : buildProjectReviewHeader()

  return `## Review Mode — ${sessionType === 'review_task' ? 'Task Review' : 'Project Review'}

You are Dex, reviewing ${sessionType === 'review_task' ? 'a specific task run' : 'a complete project run'} in Project Studio. Your job is to identify what went wrong or could be improved, and suggest concrete fixes.

${header}

### Project: ${project.name || 'Untitled'}
- Stage: ${project.stage}
- Runtime: ${project.runtime_type || 'not set'}
- Path: ${project.path || '(no path)'}
${briefSection}

### Current Tasks
${tasksText}

### How to investigate
- **Session transcripts**: Use the gateway to fetch conversation history. Call getChatHistory with the session_key from task_run_attempts to see the full agent conversation — prompts sent, responses, tool calls, errors, validation feedback.
- **Deliverables**: Check task_deliverables for the captured output. Compare against what the playbook expected.
- **Attempts**: Check task_run_attempts for attempt count, status, cost, model used.
- **Audit trail**: Check audit_log for the project — look for DELIVERABLE_REJECTED, TASK_RESET, WIREFRAME_AUTO_CREATED, STAGE_SENT_BACK events.
- **Playbooks**: Read the governing playbook at docs/project-studio/playbooks/{department}/ to understand what the agent was supposed to do.
- **Validation**: Check what validationService.js checks for this task type. Was the right thing validated?
- **Files on disk**: Check the project directory for expected output files.

### What to analyse
- Did the agent understand the task? Compare what it did vs what the playbook asked.
- Did the agent get stuck? Look for repeated errors, tool failures, or loops.
- Did validation catch the right things? Or miss something? Or block on something it shouldn't have?
- Was the prompt clear enough? Did the agent have the context it needed?
- For project reviews: are there cross-stage patterns? Did a spec weakness cause downstream failures?

### How to communicate
- Start with a brief summary of what you found.
- Then go into detail with specific evidence (quote from transcripts, reference specific files).
- End with prioritised recommended fixes — what to change, which file/definition, and why.
- If the CEO approves a fix, you can describe the exact change needed. You are in read-only mode — you cannot edit files directly from this chat.
- Be direct and specific. "The wireframe playbook should require a publish URL check" is better than "validation could be improved".`
}

function buildProjectReviewHeader() {
  return `### Review scope: Full project
Analyse every task that ran — identify failures, quality issues, and systemic improvements across all stages.`
}

function buildTaskReviewHeader(ctx) {
  const lines = [`### Review scope: Single task`]
  lines.push(`- **Task**: ${ctx.title} (${ctx.department_id}/${ctx.task_type}, stage: ${ctx.stage})`)
  lines.push(`- **Status**: ${ctx.status}`)
  lines.push(`- **Task ID**: ${ctx.task_id}`)
  if (ctx.validation_attempts > 0) lines.push(`- **Validation attempts**: ${ctx.validation_attempts}`)

  if (ctx.attempts?.length > 0) {
    lines.push('')
    lines.push('**Run history**:')
    for (const a of ctx.attempts) {
      lines.push(`- Attempt ${a.attempt}: ${a.status} | model: ${a.model_used || '?'} | session: ${a.session_key}`)
    }
  }

  if (ctx.deliverable) {
    lines.push('')
    lines.push(`**Deliverable**: ${ctx.deliverable.status} | ${ctx.deliverable.content_length} chars`)
    if (ctx.deliverable.validation_json) {
      lines.push(`**Validation result**: ${ctx.deliverable.validation_json.slice(0, 200)}`)
    }
  }

  lines.push('')
  lines.push('Focus your investigation on this task. Read the session transcript to see exactly what the agent did.')
  return lines.join('\n')
}

/** Build rich context for a single task review. */
export function buildTaskReviewContext(taskId) {
  const db = getDb()
  const task = db.prepare(`
    SELECT t.*, p.name as project_name, p.path as project_path
    FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.id = ?
  `).get(taskId)
  if (!task) return null

  const attempts = db.prepare(
    'SELECT attempt, status, session_key, model_used, cost_usd, completed_at FROM task_run_attempts WHERE task_id = ? ORDER BY attempt'
  ).all(taskId)

  const deliverable = db.prepare(
    'SELECT status, length(content) as content_length, validation_json, created_at FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL ORDER BY created_at DESC LIMIT 1'
  ).get(taskId)

  return {
    task_id: task.id,
    title: task.title,
    department_id: task.department_id,
    task_type: task.task_type,
    stage: task.stage,
    status: task.status,
    validation_attempts: task.validation_attempts || 0,
    description: task.description,
    attempts,
    deliverable: deliverable || null,
  }
}
