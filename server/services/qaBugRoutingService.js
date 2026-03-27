/**
 * QA Bug Routing Service
 *
 * After a QA task completes, parses the test report to determine:
 * 1. What is the recommendation? (Ship / Fix Required / Block)
 * 2. Are there BUG_FIXES tasks defined?
 * 3. What should the pipeline do next?
 *
 * If the recommendation is NOT "Ship ✅", this service creates:
 * - One engineering fix task per bug (from the BUG_FIXES block in the report)
 * - One new QA re-test task (round N+1), so history of the failing run is preserved
 *
 * The pipeline then either pauses for CEO review or auto-resumes,
 * depending on the project's qa_bug_routing setting.
 *
 * Edge cases handled:
 * - No QA report on disk → Block
 * - Multiple report files → use most recent
 * - BUG_FIXES block missing on Fix Required → Block (QA didn't follow playbook)
 * - BUG_FIXES empty array → treat as Ship (no actual bugs)
 * - BUG_FIXES JSON malformed → Block
 * - Invalid task fields in BUG_FIXES → sanitize; skip unsalvageable
 * - Block recommendation → always pause (ignore routing setting)
 * - Unknown recommendation → Block (fail-safe)
 * - Max 3 QA rounds → force pause regardless of routing
 * - Manual task run (no pipeline) → bug routing never fires (checked by caller)
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const MAX_QA_ROUNDS = 3

// Recommendation patterns — match the QA report's Recommendation line
// Patterns handle optional markdown bold (**Recommendation:**), headings (## Recommendation),
// or plain text (Recommendation:)
const SHIP_PATTERN = /\*{0,2}Recommendation:\*{0,2}\s*Ship\s*✅/i
const FIX_PATTERN = /\*{0,2}Recommendation:\*{0,2}\s*Fix Required\s*🟡/i
const BLOCK_PATTERN = /\*{0,2}Recommendation:\*{0,2}\s*Block\s*🔴/i

/**
 * Parse the recommendation from a QA report file's content.
 * Returns: 'ship' | 'fix_required' | 'block' | 'unknown'
 */
export function parseQaRecommendation(reportContent) {
  if (!reportContent) return 'unknown'
  if (SHIP_PATTERN.test(reportContent)) return 'ship'
  if (FIX_PATTERN.test(reportContent)) return 'fix_required'
  if (BLOCK_PATTERN.test(reportContent)) return 'block'
  return 'unknown'
}

/**
 * Parse the BUG_FIXES block from a QA report file's content.
 * Returns array of raw task objects, or null if block is absent/malformed.
 */
export function parseBugFixes(reportContent) {
  if (!reportContent) return null
  const match = reportContent.match(/<!--BUG_FIXES\s*([\s\S]*?)\s*BUG_FIXES-->/)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[1].trim())
    if (!Array.isArray(parsed)) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Find and read the most recent QA report from docs/qa/ in the project directory.
 * Returns { content, filePath } or null.
 */
function findLatestQaReport(projectPath) {
  if (!projectPath || !existsSync(projectPath)) return null
  const qaDir = join(projectPath, 'docs', 'qa')
  if (!existsSync(qaDir)) return null
  try {
    const files = readdirSync(qaDir)
      .filter(f => f.endsWith('.md'))
      .map(f => ({ name: f, mtime: statSync(join(qaDir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime) // newest first
    if (files.length === 0) return null
    const filePath = join(qaDir, files[0].name)
    const content = readFileSync(filePath, 'utf8')
    return { content, filePath }
  } catch {
    return null
  }
}

/**
 * Determine the current QA round for a project (1-based).
 * Counts existing QA tasks in the test stage.
 */
function getCurrentQaRound(db, projectId) {
  const result = db.prepare(
    "SELECT MAX(qa_round) as max_round FROM tasks WHERE project_id = ? AND stage = 'test' AND department_id = 'qa'"
  ).get(projectId)
  return (result?.max_round || 1)
}

/**
 * Get the qa_bug_routing setting for a project.
 * Returns 'pause' | 'auto'. Defaults to 'pause' if not set.
 */
export function getQaBugRouting(projectId) {
  const db = getDb()
  // qa_bug_routing is stored on any stage row — we use 'test' stage as canonical
  const row = db.prepare(
    "SELECT qa_bug_routing FROM project_stage_settings WHERE project_id = ? AND stage = 'test'"
  ).get(projectId)
  const val = row?.qa_bug_routing
  return val === 'auto' ? 'auto' : 'pause'
}

/**
 * Set the qa_bug_routing setting for a project.
 */
export function setQaBugRouting(projectId, routing) {
  const db = getDb()
  if (!['pause', 'auto'].includes(routing)) throw new Error(`Invalid qa_bug_routing: ${routing}`)
  db.prepare(`
    INSERT INTO project_stage_settings (id, project_id, stage, qa_bug_routing, approval_mode)
    VALUES (?, ?, 'test', ?, 'manual')
    ON CONFLICT(project_id, stage) DO UPDATE SET
      qa_bug_routing = excluded.qa_bug_routing,
      updated_at = datetime('now')
  `).run(randomUUID(), projectId, routing)
}

/**
 * Sanitize and validate a raw bug fix task from the BUG_FIXES block.
 * Returns a clean task object or null if unsalvageable.
 */
function sanitizeBugFixTask(raw, index) {
  if (!raw || typeof raw !== 'object') return null
  if (!raw.title || typeof raw.title !== 'string' || !raw.title.trim()) return null

  const validDepts = new Set(['engineering', 'design', 'qa', 'ops', 'marketing', 'product'])
  const validPriorities = new Set(['critical', 'high', 'medium', 'low'])

  // Bug fix tasks must go to build stage — override anything QA writes
  const stage = 'build'
  const dept = validDepts.has(raw.department_id) ? raw.department_id : 'engineering'
  const priority = validPriorities.has(raw.priority) ? raw.priority : 'high'
  const description = typeof raw.description === 'string' ? raw.description.trim() : `Fix bug #${index + 1}: ${raw.title}`

  return {
    title: raw.title.trim(),
    department_id: dept,
    stage,
    priority,
    description,
    task_type: 'feature',
  }
}

/**
 * Create bug fix tasks and a QA re-test task in the DB.
 * Returns { fixTaskIds, qaTaskId, round }.
 */
function createBugFixTasksAndRetest(db, projectId, bugFixes, currentRound, qaTaskTitle) {
  const nextRound = currentRound + 1

  // Find max sort_order across all tasks for this project (to append after)
  const maxSortRow = db.prepare(
    'SELECT MAX(sort_order) as max_sort FROM tasks WHERE project_id = ?'
  ).get(projectId)
  let sortOrder = (maxSortRow?.max_sort ?? 0) + 1

  const fixTaskIds = []
  const createTask = db.prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, priority, task_type, sort_order, qa_round, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, datetime('now'), datetime('now'))
  `)

  // Create one fix task per bug
  for (const fix of bugFixes) {
    const id = randomUUID()
    createTask.run(
      id, projectId, fix.department_id, fix.title, fix.description,
      fix.stage, fix.priority, fix.task_type, sortOrder, currentRound
    )
    fixTaskIds.push(id)
    sortOrder++
  }

  // Create QA re-test task
  const qaTaskId = randomUUID()
  createTask.run(
    qaTaskId, projectId, 'qa',
    `Re-test after bug fixes (round ${nextRound})`,
    `Re-run full QA pass after engineering fixed the bugs found in round ${currentRound}. ` +
    `Reference the original QA report for the bugs that were fixed. ` +
    `Previous QA task: "${qaTaskTitle}".`,
    'test', 'high', 'feature', sortOrder, nextRound
  )

  return { fixTaskIds, qaTaskId, round: nextRound }
}

/**
 * Main entry point: process QA task completion.
 *
 * Called by taskRunnerService after a QA task finishes in pipeline mode.
 * Reads the QA report, determines recommendation, and either:
 * - Returns { action: 'continue' } → pipeline proceeds to next stage
 * - Returns { action: 'pause', reason, bugCount, round } → pipeline pauses
 * - Returns { action: 'auto_resume', fixTaskIds, qaTaskId, round } → tasks created, pipeline re-enters build
 *
 * @param {string} projectId
 * @param {string} taskId - the completed QA task
 * @param {string} projectPath - resolved project directory
 * @returns {Promise<QaBugRoutingResult>}
 */
export async function processQaCompletion(projectId, taskId, projectPath) {
  const db = getDb()

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) return { action: 'continue', reason: 'QA task not found — advancing' }

  // Only process QA/test department tasks
  if (task.department_id !== 'qa' || task.stage !== 'test') {
    return { action: 'continue' }
  }

  const currentRound = task.qa_round || 1

  // ── Read QA report from disk ──────────────────────────────────────────
  const resolvedPath = projectPath ? projectPath.replace(/^~/, homedir()) : null
  const report = findLatestQaReport(resolvedPath)

  if (!report) {
    return {
      action: 'pause',
      reason: 'QA report not found on disk — manual review required',
      recommendation: 'block',
      bugCount: 0,
      round: currentRound,
    }
  }

  const recommendation = parseQaRecommendation(report.content)

  // ── Ship → continue normally ──────────────────────────────────────────
  if (recommendation === 'ship') {
    return { action: 'continue', recommendation: 'ship' }
  }

  // ── Unknown recommendation → safe fallback = pause ────────────────────
  if (recommendation === 'unknown') {
    return {
      action: 'pause',
      reason: 'QA recommendation unclear — manual review required',
      recommendation: 'unknown',
      bugCount: 0,
      round: currentRound,
    }
  }

  // ── Block → always pause regardless of routing setting ────────────────
  if (recommendation === 'block') {
    return {
      action: 'pause',
      reason: 'QA recommends Block 🔴 — critical issues must be resolved before continuing',
      recommendation: 'block',
      bugCount: 0,
      round: currentRound,
    }
  }

  // ── Fix Required → parse BUG_FIXES ───────────────────────────────────
  const rawFixes = parseBugFixes(report.content)

  // BUG_FIXES block missing → QA didn't follow playbook → pause
  if (rawFixes === null) {
    return {
      action: 'pause',
      reason: 'QA says Fix Required but no BUG_FIXES block found in report — manual review required',
      recommendation: 'fix_required',
      bugCount: 0,
      round: currentRound,
    }
  }

  // BUG_FIXES is an empty array → no actual bugs, treat as ship
  if (rawFixes.length === 0) {
    return { action: 'continue', recommendation: 'ship', reason: 'BUG_FIXES empty — treating as Ship' }
  }

  // Max QA rounds reached → force pause regardless of routing setting
  if (currentRound >= MAX_QA_ROUNDS) {
    return {
      action: 'pause',
      reason: `Max QA rounds (${MAX_QA_ROUNDS}) reached — CEO must review before continuing`,
      recommendation: 'fix_required',
      bugCount: rawFixes.length,
      round: currentRound,
    }
  }

  // Sanitize fix tasks — skip unsalvageable entries
  const cleanFixes = rawFixes
    .map((f, i) => sanitizeBugFixTask(f, i))
    .filter(Boolean)

  // All fixes invalid → pause
  if (cleanFixes.length === 0) {
    return {
      action: 'pause',
      reason: 'BUG_FIXES block found but all entries are invalid — manual review required',
      recommendation: 'fix_required',
      bugCount: rawFixes.length,
      round: currentRound,
    }
  }

  // Create fix tasks + re-test task in DB
  const { fixTaskIds, qaTaskId, round: nextRound } = createBugFixTasksAndRetest(
    db, projectId, cleanFixes, currentRound, task.title
  )

  // Check routing setting
  const routing = getQaBugRouting(projectId)

  if (routing === 'auto') {
    return {
      action: 'auto_resume',
      recommendation: 'fix_required',
      fixTaskIds,
      qaTaskId,
      bugCount: cleanFixes.length,
      round: nextRound,
    }
  }

  // Default: pause for CEO review
  return {
    action: 'pause',
    reason: `QA found ${cleanFixes.length} bug(s) — ${cleanFixes.length} fix task(s) and 1 re-test task created. Approve to run them.`,
    recommendation: 'fix_required',
    fixTaskIds,
    qaTaskId,
    bugCount: cleanFixes.length,
    round: nextRound,
  }
}
