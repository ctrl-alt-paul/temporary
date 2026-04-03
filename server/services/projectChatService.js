/**
 * Project Chat service — canvas CRUD, message storage, prompt builder, apply execution,
 * brief versioning, and code analysis orchestration.
 * Mirrors ideasService.js pattern for project-level chat with change canvas.
 */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS } from './projectChatExtractor.js'
import { getProject, PROJECT_STAGES } from './projectService.js'
import * as taskService from './taskService.js'

// CLI operation validation — priorities allowed in projectChatSchema / createTask
const VALID_CHAT_PRIORITIES = new Set(['low', 'medium', 'high', 'critical'])
import { spawnCliEngine, getHeadHash } from './cliEngineService.js'

// ─── Sessions ────────────────────────────────────────────────────────────────

/** List sessions for a project, newest first */
export function listSessions(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_sessions
    WHERE project_id = ?
    ORDER BY created_at DESC
  `).all(projectId)
}

/** Get a single session by ID */
export function getSession(sessionId) {
  const db = getDb()
  return db.prepare('SELECT * FROM project_chat_sessions WHERE id = ?').get(sessionId)
}

/** Create a new session — returns the created row */
export function createSession(projectId, { title = null, modelUsed = null, cliSessionId = null } = {}) {
  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO project_chat_sessions (id, project_id, title, status, model_used, cli_session_id, created_at, updated_at)
    VALUES (?, ?, ?, 'active', ?, ?, datetime('now'), datetime('now'))
  `).run(id, projectId, title, modelUsed, cliSessionId)
  return db.prepare('SELECT * FROM project_chat_sessions WHERE id = ?').get(id)
}

/** Update session fields (title, summary, status, model_used, cli_session_id) */
export function updateSession(sessionId, updates) {
  const db = getDb()
  const allowed = ['title', 'summary', 'status', 'model_used', 'cli_session_id']
  const sets = []
  const values = []
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      sets.push(`${key} = ?`)
      values.push(updates[key])
    }
  }
  if (sets.length === 0) return getSession(sessionId)
  sets.push("updated_at = datetime('now')")
  values.push(sessionId)
  db.prepare(`UPDATE project_chat_sessions SET ${sets.join(', ')} WHERE id = ?`).run(...values)
  return getSession(sessionId)
}

/** Archive a session — sets status to 'archived' */
export function archiveSession(sessionId) {
  return updateSession(sessionId, { status: 'archived' })
}

/** Delete a session and all its messages permanently */
export function deleteSession(sessionId) {
  const db = getDb()
  const session = getSession(sessionId)
  if (!session) throw new Error('Session not found')
  // Cannot delete the currently active session
  if (session.status === 'active') {
    throw new Error('Cannot delete the active session. Start a new session first.')
  }
  db.prepare('DELETE FROM project_chat_messages WHERE session_id = ?').run(sessionId)
  db.prepare('DELETE FROM project_chat_sessions WHERE id = ?').run(sessionId)
}

/** Get the currently active session for a project (if any) */
export function getActiveSession(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_sessions
    WHERE project_id = ? AND status = 'active'
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId)
}

/** Ensure a project has an active session — creates one if none exists */
export function ensureActiveSession(projectId) {
  const existing = getActiveSession(projectId)
  if (existing) return existing
  return createSession(projectId)
}

// ─── Messages ───────────────────────────────────────────────────────────────

/** Get messages, optionally filtered by session */
export function getMessages(projectId, sessionId = null) {
  const db = getDb()
  if (sessionId) {
    return db.prepare(`
      SELECT * FROM project_chat_messages
      WHERE project_id = ? AND session_id = ?
      ORDER BY created_at ASC
    `).all(projectId, sessionId)
  }
  return db.prepare(`
    SELECT * FROM project_chat_messages
    WHERE project_id = ?
    ORDER BY created_at ASC
  `).all(projectId)
}

/** Get messages for a specific session (read-only history view) */
export function getSessionHistory(projectId, sessionId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_messages
    WHERE project_id = ? AND session_id = ?
    ORDER BY created_at ASC
  `).all(projectId, sessionId)
}

export function addMessage(projectId, role, content, metaJson = null, sessionId = null) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO project_chat_messages (id, project_id, session_id, role, content, created_at, meta_json)
    VALUES (?, ?, ?, ?, ?, datetime('now'), ?)
  `).run(id, projectId, sessionId, role, content, metaJson ? JSON.stringify(metaJson) : null)

  // Auto-set session title from first user message
  if (role === 'user' && sessionId) {
    const session = getSession(sessionId)
    if (session && !session.title) {
      const title = content.slice(0, 80).replace(/\n/g, ' ').trim()
      updateSession(sessionId, { title })
    }
  }

  return db.prepare('SELECT * FROM project_chat_messages WHERE id = ?').get(id)
}

// ─── Canvas Items ───────────────────────────────────────────────────────────

export function getCanvasItems(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_canvas
    WHERE project_id = ? AND applied_at IS NULL
    ORDER BY section, sort_order ASC
  `).all(projectId)
}

/** Get applied (historical) canvas items for a project, newest first */
export function getAppliedCanvasItems(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM project_chat_canvas
    WHERE project_id = ? AND applied_at IS NOT NULL
    ORDER BY applied_at DESC
  `).all(projectId)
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

export function addCanvasItem(projectId, { section, content, sourceMessageId }) {
  if (!VALID_PROJECT_CHAT_SECTIONS.includes(section)) {
    throw new Error(`Invalid section: ${section}. Must be one of: ${VALID_PROJECT_CHAT_SECTIONS.join(', ')}`)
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

/** Mark specific canvas items as applied (used after apply — preserves history) */
function clearCanvasItems(ids) {
  const db = getDb()
  for (const id of ids) {
    db.prepare(`UPDATE project_chat_canvas SET applied_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(id)
  }
}

// ─── Brief Versioning ───────────────────────────────────────────────────────

/** Get all brief versions for a project, latest first */
export function getBriefVersions(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT id, idea_id, project_id, version, status, content_json, created_at, approved_at, approved_by
    FROM briefs WHERE project_id = ?
    ORDER BY version DESC
  `).all(projectId)
}

/**
 * Create a new brief version for a project.
 * Builds a complete brief document with changes_from_previous summary.
 */
export function createBriefVersion(projectId, { contentJson, changesFromPrevious = null }) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const db = getDb()
  const id = randomUUID()

  // Get max version for this project's briefs
  const maxRow = db.prepare(
    'SELECT COALESCE(MAX(version), 0) as max_version FROM briefs WHERE project_id = ?'
  ).get(projectId)
  const newVersion = (maxRow?.max_version ?? 0) + 1

  // Merge changes_from_previous into content JSON
  let content = typeof contentJson === 'string' ? JSON.parse(contentJson) : contentJson
  if (changesFromPrevious) {
    content.changes_from_previous = changesFromPrevious
  }

  db.prepare(`
    INSERT INTO briefs (id, idea_id, project_id, version, status, content_json, created_at, approved_at, approved_by)
    VALUES (?, NULL, ?, ?, 'approved', ?, datetime('now'), datetime('now'), 'CEO')
  `).run(id, projectId, newVersion, JSON.stringify(content))

  return db.prepare('SELECT * FROM briefs WHERE id = ?').get(id)
}

/**
 * Build a new brief from applied brief_changes canvas items.
 * Merges changes into the previous brief (if any) to produce a complete document.
 * For v1.0 (no prior brief), changes_from_previous is omitted — it's the initial brief.
 */
function buildBriefFromChanges(projectId, changeContents) {
  const db = getDb()
  // Get latest brief as base
  const latestBrief = db.prepare(
    'SELECT content_json, version FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1'
  ).get(projectId)

  let base = {}
  if (latestBrief) {
    try { base = JSON.parse(latestBrief.content_json) } catch { /* start fresh */ }
  }

  const newVersion = (latestBrief?.version ?? 0) + 1
  const updated = { ...base }

  // Only add changes_from_previous for v1.1+ (v1.0 is the initial brief, no "previous")
  if (latestBrief) {
    updated.changes_from_previous = `v${newVersion}: ${changeContents.join('. ')}`
  }

  return updated
}

// ─── Code Analysis ──────────────────────────────────────────────────────────

const ANALYSIS_CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour
const ANALYSIS_TIMEOUT_MS = 120_000            // 120s hard timeout

/**
 * Run code analysis via Claude Code --mode plan (read-only).
 * Checks cache first; stores result on completion. Reports partial on timeout.
 */
export async function analyseProject(projectId, { query, scope = null }) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')
  if (!project.path) throw new Error('No codebase path set — nothing to analyse.')

  const db = getDb()

  // Normalise scope for cache key (null → '__full__')
  const cacheScope = scope || '__full__'

  // Check cache — same scope within TTL and same commit hash
  let currentHash = null
  try { currentHash = getHeadHash(project.path) } catch { /* no git or no path */ }

  const cached = db.prepare(`
    SELECT * FROM project_analysis_cache
    WHERE project_id = ? AND scope = ?
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId, cacheScope)

  if (cached) {
    const cacheAge = Date.now() - new Date(cached.created_at).getTime()
    const hashMatch = !currentHash || cached.commit_hash === currentHash
    if (cacheAge < ANALYSIS_CACHE_TTL_MS && hashMatch) {
      return { result: cached.result, cached: true, cost_usd: cached.cost_usd, timedOut: false }
    }
  }

  // Build analysis prompt
  const analysisPrompt = scope
    ? `Analyse this codebase. Focus on: ${scope}\n\nQuery: ${query}\n\nProvide a structured analysis covering: architecture, patterns, potential issues, and recommendations.`
    : `Analyse this codebase. Query: ${query}\n\nProvide a structured analysis covering: architecture, patterns, potential issues, and recommendations.`

  // Run Claude Code in plan mode (read-only) with restricted tools
  const abortController = new AbortController()
  const result = await spawnCliEngine('claude-code', {
    projectPath: project.path,
    prompt: analysisPrompt,
    model: null,
    timeout: ANALYSIS_TIMEOUT_MS,
    abortController,
    mode: 'plan',
    allowedTools: 'Read,Bash(find *),Bash(cat *),Bash(grep *)',
  })

  // Handle timeout — report partial findings rather than failing
  const timedOut = !!result.timedOut
  if (result.error && result.error !== 'Aborted' && !timedOut) {
    throw new Error(`Analysis failed: ${result.error}`)
  }

  let analysisResult = result.result || '(no analysis output)'
  if (timedOut && analysisResult !== '(no analysis output)') {
    analysisResult = `(partial — analysis timed out after ${ANALYSIS_TIMEOUT_MS / 1000}s)\n\n${analysisResult}`
  } else if (timedOut) {
    analysisResult = `Analysis timed out after ${ANALYSIS_TIMEOUT_MS / 1000}s with no output. Try a narrower scope.`
  }

  const costUsd = result.cost || null

  // Store in cache (even partial results are useful within the TTL window)
  const cacheId = randomUUID()
  db.prepare(`
    INSERT INTO project_analysis_cache (id, project_id, scope, result, commit_hash, cost_usd, created_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(cacheId, projectId, cacheScope, analysisResult, currentHash, costUsd)

  return { result: analysisResult, cached: false, cost_usd: costUsd, timedOut }
}

// ─── Prompt State ───────────────────────────────────────────────────────────

/** Single source of truth for sort_order rules (Project Chat prompts + sync refresh). */
const TASK_SORT_PLACEMENT_RULES = `### Task sort_order (execution order)
- Tasks run in ascending sort_order. The table lists **queued and completed** rows — read **status** before any add_task, edit_task, remove_task, or reorder.
- **Default for new work:** \`sort_order\` MUST be **strictly greater** than the current maximum \`sort_order\` among **all** tasks (use \`next_recommended_sort_order\` below), unless the CEO explicitly asked to insert in the middle.
- **Do not** place new **queued** work with a \`sort_order\` **less than** any row with \`status: done\`, unless the CEO explicitly confirmed a **reorder** (then use \`reorder\` ops with clear intent).
- **Reconcile before mutating:** Compare the CEO request to every row (titles/descriptions). Prefer \`edit_task\` to adjust an existing task; use \`remove_task\` + \`add_task\` only when splitting or replacing a row is intentional. **"Replace" scope** means: prefer \`edit_task\`; do not add a duplicate for the same feature.`

/** Max numeric sort_order for a project (null if no tasks have sort_order set). */
function getMaxTaskSortOrder(projectId) {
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
function buildTasksTextForPrompt(projectId) {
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
function buildCompactTaskList(projectId) {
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
function buildCanvasTextForPrompt(projectId) {
  const { sections, totalItems } = getCanvasState(projectId)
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
function buildBriefSummary(projectId) {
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
function buildCliSystemPrompt(project, briefContent, briefVersion, tasksText, canvasText) {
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

### Available Stages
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

/** Get full prompt state — builds system prompt for Claude CLI (written to temp file) */
export function getPromptState(projectId) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const { briefContent, briefVersion } = buildBriefSummary(projectId)
  const tasksText = buildTasksTextForPrompt(projectId)
  const canvasText = buildCanvasTextForPrompt(projectId)

  const systemPrompt = buildCliSystemPrompt(project, briefContent, briefVersion, tasksText, canvasText)
  return { systemPrompt, canvasText }
}

/** Write the system prompt to a temp file for --append-system-prompt-file (cleaned up after use) */
export function writeSystemPromptFile(projectId) {
  const { systemPrompt } = getPromptState(projectId)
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
  if (!project) throw new Error('Project not found')

  const { briefContent, briefVersion } = buildBriefSummary(projectId)
  const tasksText = buildTasksTextForPrompt(projectId)
  const canvasText = buildCanvasTextForPrompt(projectId)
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

/** Reject NaN / fractional sort_order when streaming bypasses JSON Schema */
function isValidIntegerSortOrder(value) {
  if (value == null) return false
  const n = Number(value)
  return Number.isFinite(n) && Math.trunc(n) === n
}

/** Validate and process operations from Claude CLI structured output */
export function processCliOperations(projectId, operations) {
  if (!Array.isArray(operations) || operations.length === 0) return { valid: [], rejected: [], needsRetry: false }

  const db = getDb()
  const allTasks = db.prepare('SELECT id, title, status FROM tasks WHERE project_id = ?').all(projectId)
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

// ─── Import Assessment ──────────────────────────────────────────────────────

/** Clear the needs_assessment flag after auto-assessment completes */
export function clearNeedsAssessment(projectId) {
  const db = getDb()
  db.prepare("UPDATE projects SET needs_assessment = 0, updated_at = datetime('now') WHERE id = ?").run(projectId)
}

/** Set the needs_assessment flag on a project */
export function setNeedsAssessment(projectId) {
  const db = getDb()
  db.prepare("UPDATE projects SET needs_assessment = 1, updated_at = datetime('now') WHERE id = ?").run(projectId)
}

// ─── Data for Frontend ──────────────────────────────────────────────────────

/** Get all data needed for the project chat page, scoped to the active session */
export function getProjectChatData(projectId, sessionId = null) {
  // If sessionId given, return messages for that session; otherwise all messages
  const messages = getMessages(projectId, sessionId)
  const canvas = getCanvasState(projectId)
  const sessions = listSessions(projectId)
  const activeSession = getActiveSession(projectId)
  return { messages, canvas, sessions, activeSessionId: activeSession?.id || null }
}

export { VALID_PROJECT_CHAT_SECTIONS, SECTION_LABELS }
