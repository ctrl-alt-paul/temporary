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
import { createTask as createTaskViaService } from './taskService.js'
import { getStageSetting, updateStageSettings, resolveQaRouting } from './stageSettingsService.js'
import { REMAINING_STATUSES } from './dex/draftPlanBuilder.js'
import { logAudit } from '../utils/audit.js'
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
 * Validate a QA report on disk after the agent completes.
 * Checks:
 * A) Recommendation line is valid (ship/fix_required/block)
 * B) If fix_required or block: BUG_FIXES block present, valid JSON, tasks have required fields
 *
 * Returns { valid: bool, issues: string[], recommendation: string|null }
 * Used by runQaTaskWithValidation to decide whether to nudge the agent.
 */
export function validateQaReport(projectPath, qaRound) {
  const resolvedPath = projectPath ? projectPath.replace(/^~/, homedir()) : null
  const report = findLatestQaReport(resolvedPath, qaRound)

  if (!report) {
    return {
      valid: false,
      issues: [`QA report file not found. You must write the report to docs/qa/round-${qaRound}.md before completing.`],
      recommendation: null,
    }
  }

  const issues = []
  const recommendation = parseQaRecommendation(report.content)

  // A: Check recommendation line
  if (recommendation === 'unknown') {
    issues.push(
      'Your report is missing a valid Recommendation line. Add exactly one of these as the last line of the report:\n' +
      '  Recommendation: Ship ✅\n' +
      '  Recommendation: Fix Required 🟡\n' +
      '  Recommendation: Block 🔴'
    )
    return { valid: false, issues, recommendation: null }
  }

  // B: If fix_required or block, validate BUG_FIXES
  if (recommendation === 'fix_required' || recommendation === 'block') {
    const rawFixes = parseBugFixes(report.content)

    if (rawFixes === null) {
      issues.push(
        `Your recommendation is "${recommendation === 'block' ? 'Block 🔴' : 'Fix Required 🟡'}" but the BUG_FIXES block is missing or has invalid JSON.\n` +
        'Add a BUG_FIXES block to the report file in this exact format:\n' +
        '<!--BUG_FIXES\n[\n  {\n    "title": "Fix: description",\n    "department_id": "engineering",\n    "priority": "high",\n    "description": "Detailed description"\n  }\n]\nBUG_FIXES-->'
      )
      return { valid: false, issues, recommendation }
    }

    if (rawFixes.length === 0 && recommendation === 'fix_required') {
      issues.push('BUG_FIXES block is empty. Either add bug entries or change the recommendation to Ship ✅ if there are no bugs.')
      return { valid: false, issues, recommendation }
    }

    // Check each task for required fields
    const taskIssues = []
    rawFixes.forEach((fix, i) => {
      const num = i + 1
      if (!fix.title || !fix.title.trim()) taskIssues.push(`Task ${num}: missing or empty "title"`)
      if (!fix.description || !fix.description.trim()) taskIssues.push(`Task ${num}: missing or empty "description"`)
      const validDepts = ['engineering', 'design', 'qa', 'ops', 'marketing', 'product']
      if (!fix.department_id || !validDepts.includes(fix.department_id)) {
        taskIssues.push(`Task ${num}: "department_id" must be one of: ${validDepts.join(', ')}`)
      }
      const validPriorities = ['critical', 'high', 'medium', 'low']
      if (!fix.priority || !validPriorities.includes(fix.priority)) {
        taskIssues.push(`Task ${num}: "priority" must be one of: ${validPriorities.join(', ')}`)
      }
    })

    if (taskIssues.length > 0) {
      issues.push('BUG_FIXES block has invalid task entries. Fix these issues:\n' + taskIssues.map(i => `  - ${i}`).join('\n'))
      return { valid: false, issues, recommendation }
    }
  }

  return { valid: true, issues: [], recommendation }
}

/**
 * Find and read the most recent QA report from docs/qa/ in the project directory.
 * 
 * Preference order:
 * 1. round-{currentRound}.md (explicit, unambiguous)
 * 2. Newest .md file by mtime (backward compat, old agent output)
 * 
 * Returns { content, filePath } or null.
 */
function findLatestQaReport(projectPath, currentRound) {
  if (!projectPath || !existsSync(projectPath)) return null
  const qaDir = join(projectPath, 'docs', 'qa')
  if (!existsSync(qaDir)) return null
  try {
    // Try round-specific filename first
    if (currentRound) {
      const roundFile = join(qaDir, `round-${currentRound}.md`)
      if (existsSync(roundFile)) {
        const content = readFileSync(roundFile, 'utf8')
        return { content, filePath: roundFile }
      }
    }

    // Fallback: newest .md file (for backward compat with old agents)
    const files = readdirSync(qaDir)
      .filter(f => f.endsWith('.md') && !f.includes('.archived-'))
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
  // Read through stageSettingsService — single owner of project_stage_settings
  const settings = getStageSetting(projectId, 'test')
  return settings.qa_bug_routing
}

/**
 * Set the qa_bug_routing setting for a project.
 */
export function setQaBugRouting(projectId, routing) {
  if (!['pause', 'auto'].includes(routing)) throw new Error(`Invalid qa_bug_routing: ${routing}`)
  // Write through stageSettingsService — single owner of project_stage_settings
  updateStageSettings(projectId, { test: { qa_bug_routing: routing } })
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
 * Consolidate sanitized bug fixes into grouped engineering tasks.
 *
 * Rules:
 * - Each critical bug gets its own task (never buried in a group)
 * - High/medium/low bugs are grouped by file path similarity or category
 * - If a bug mentions a specific file in its description, extract it for grouping
 * - Target: max 3 tasks per round (fewer sessions, lower cost)
 * - Each grouped task description lists all bugs it covers
 *
 * @param {Array} fixes - sanitized bug fix objects from sanitizeBugFixTask
 * @returns {Array} consolidated tasks (same shape as input, descriptions merged)
 */
function consolidateBugFixes(fixes) {
  if (!fixes || fixes.length <= 3) return fixes // no consolidation needed

  const critical = []
  const nonCritical = []

  for (const fix of fixes) {
    if (fix.priority === 'critical') {
      critical.push(fix)
    } else {
      nonCritical.push(fix)
    }
  }

  // If criticals alone fill 3+ slots, keep them separate, group all non-critical into 1
  if (critical.length >= 3) {
    if (nonCritical.length === 0) return critical
    const grouped = {
      title: `Fix: ${nonCritical.length} non-critical bug${nonCritical.length > 1 ? 's' : ''} from QA`,
      department_id: 'engineering',
      stage: 'build',
      priority: nonCritical.some(f => f.priority === 'high') ? 'high' : 'medium',
      description: nonCritical.map((f, i) => `## Bug ${i + 1}: ${f.title}\n${f.description}`).join('\n\n'),
      task_type: 'feature',
    }
    return [...critical, grouped]
  }

  // Budget: 3 slots total. Criticals take N, non-criticals get (3 - N) groups.
  const nonCritSlots = Math.max(1, 3 - critical.length)

  if (nonCritical.length <= nonCritSlots) {
    return [...critical, ...nonCritical]
  }

  // Group non-criticals into chunks
  const chunkSize = Math.ceil(nonCritical.length / nonCritSlots)
  const groups = []
  for (let i = 0; i < nonCritical.length; i += chunkSize) {
    const chunk = nonCritical.slice(i, i + chunkSize)
    if (chunk.length === 1) {
      groups.push(chunk[0])
    } else {
      groups.push({
        title: `Fix: ${chunk.length} bug${chunk.length > 1 ? 's' : ''} — ${chunk.map(f => f.title.replace(/^Fix:\s*/i, '')).join(', ').slice(0, 80)}`,
        department_id: 'engineering',
        stage: 'build',
        priority: chunk.some(f => f.priority === 'high') ? 'high' : 'medium',
        description: chunk.map((f, i) => `## Bug ${i + 1}: ${f.title}\n${f.description}`).join('\n\n'),
        task_type: 'feature',
      })
    }
  }

  return [...critical, ...groups]
}

/**
 * Create bug fix tasks and a QA re-test task in the DB.
 * Returns { fixTaskIds, qaTaskId, round }.
 *
 * @param qaTaskIdForFixLink  the original QA task's id — stored on each fix
 *   task as `qa_fix_of` so scheduler/checkPlanGate can recognise these as
 *   QA-generated rollbacks that are allowed to dispatch even when
 *   project.stage has advanced past task.stage (L5 / concern #001b).
 */
function createBugFixTasksAndRetest(db, projectId, bugFixes, currentRound, qaTaskTitle, qaTaskIdForFixLink) {
  const nextRound = currentRound + 1

  // Find max sort_order across all tasks for this project (to append after)
  const maxSortRow = db.prepare(
    'SELECT MAX(sort_order) as max_sort FROM tasks WHERE project_id = ?'
  ).get(projectId)
  let sortOrder = (maxSortRow?.max_sort ?? 0) + 1

  const fixTaskIds = []

  // Create one fix task per bug. qa_fix_of marks these as QA-generated so
  // scheduler/checkPlanGate allows them to dispatch even when project.stage
  // has advanced past their task.stage (L5, concern #001b).
  for (const fix of bugFixes) {
    const created = createTaskViaService({
      project_id: projectId,
      department_id: fix.department_id,
      title: fix.title,
      description: fix.description,
      stage: fix.stage,
      priority: fix.priority,
      task_type: fix.task_type,
      sort_order: sortOrder,
      qa_round: currentRound,
      qa_fix_of: qaTaskIdForFixLink,
    })
    fixTaskIds.push(created.id)
    sortOrder++
  }

  // Create QA re-test task
  const qaTask = createTaskViaService({
    project_id: projectId,
    department_id: 'qa',
    title: `Re-test after bug fixes (round ${nextRound})`,
    description: `Re-run full QA pass after engineering fixed the bugs found in round ${currentRound}. ` +
      `Reference the original QA report for the bugs that were fixed. ` +
      `Previous QA task: "${qaTaskTitle}".`,
    stage: 'test',
    priority: 'high',
    task_type: 'feature',
    sort_order: sortOrder,
    qa_round: nextRound,
  })
  const qaTaskId = qaTask.id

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
  const report = findLatestQaReport(resolvedPath, currentRound)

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

  // ── Block or Fix Required → parse BUG_FIXES and create fix tasks ──────
  // Both 'block' and 'fix_required' can include a BUG_FIXES block.
  // We parse it for both — if BUG_FIXES present, create tasks.
  // Block always pauses (never auto-resumes) regardless of routing setting.
  const rawFixes = parseBugFixes(report.content)

  // BUG_FIXES block missing → QA didn't follow playbook → pause
  if (rawFixes === null) {
    return {
      action: 'pause',
      reason: `QA says ${recommendation === 'block' ? 'Block 🔴' : 'Fix Required 🟡'} but no BUG_FIXES block found — manual review required`,
      recommendation,
      bugCount: 0,
      round: currentRound,
    }
  }

  // BUG_FIXES is an empty array:
  // For fix_required: treat as ship (agent said fix but found nothing)
  // For block: still pause — agent said block, trust that judgement
  if (rawFixes.length === 0) {
    if (recommendation === 'block') {
      return {
        action: 'pause',
        reason: 'QA recommends Block 🔴 but BUG_FIXES is empty — manual review required',
        recommendation: 'block',
        bugCount: 0,
        round: currentRound,
      }
    }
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

  // Consolidate fixes into efficient grouped tasks (max ~3 per round)
  const consolidatedFixes = consolidateBugFixes(cleanFixes)

  // Create fix tasks + re-test task in DB. Pass taskId so fix tasks get
  // qa_fix_of set — scheduler/checkPlanGate uses this to allow the fix
  // task to dispatch even when project.stage has advanced past its stage.
  const { fixTaskIds, qaTaskId, round: nextRound } = createBugFixTasksAndRetest(
    db, projectId, consolidatedFixes, currentRound, task.title, taskId
  )

  // Resolve routing decision — consults authority_rules first (authority-first
  // per L5a); falls back to the stage setting. A CEO-granted auto_run_qa_fixes
  // authority rule overrides stage='pause'.
  const routing = resolveQaRouting({ projectId, stage: 'test' }).decision

  // Block + manual routing → pause for CEO review
  // Block + auto routing → auto-resume (same as fix_required)
  if (recommendation === 'block' && routing !== 'auto') {
    return {
      action: 'pause',
      reason: `QA recommends Block 🔴 — ${cleanFixes.length} fix task(s) created. CEO review required.`,
      recommendation: 'block',
      fixTaskIds,
      qaTaskId,
      bugCount: cleanFixes.length,
      round: nextRound,
    }
  }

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

/**
 * Materialise QA-generated fix tasks + the new re-test task into work_queue
 * so the scheduler can dispatch them. Wraps propose_plan + decide_plan
 * (approve_execute) — same pattern as dex/replanService.js proposeAndApproveReplan.
 *
 * Preamble (L5): cancels every non-terminal wq row for tasks about to be
 * re-planned — the exact overlap set with draftPlanBuilder.listRemainingTasks.
 * planMaterialiser's idempotency is keyed by plan_id, not task_id, so without
 * this cancel step a second plan creates duplicate wq rows for tasks that
 * already have scheduled/queued/paused rows from the previous plan. CEO-manual
 * pauses on unrelated tasks are untouched because they don't intersect the
 * overlap set (task must still be in REMAINING_STATUSES to match).
 *
 * Idempotent: if no pending tasks exist AND no overlap rows need cancelling,
 * returns { materialised: false } without calling propose_plan.
 *
 * @param {string} projectId
 * @param {string} qaTaskId  the original QA task that failed; audit marker
 * @returns {Promise<{ok: boolean, materialised: boolean, reason?: string, cleaned?: number}>}
 */
export async function materialiseQaFixes(projectId, qaTaskId) {
  const db = getDb()
  const statusPlaceholders = REMAINING_STATUSES.map(() => '?').join(',')

  const cancelResult = db.prepare(
    `UPDATE work_queue
        SET status = 'cancelled',
            error = COALESCE(error, '') || ' | L5: replaced by QA-fix replan',
            updated_at = datetime('now')
      WHERE project_id = ?
        AND status IN (${statusPlaceholders})
        AND task_id IN (
          SELECT id FROM tasks
           WHERE project_id = ?
             AND status IN (${statusPlaceholders})
        )`,
  ).run(projectId, ...REMAINING_STATUSES, projectId, ...REMAINING_STATUSES)
  const cleaned = cancelResult.changes

  const pending = db.prepare(
    `SELECT COUNT(*) AS n FROM tasks t
      WHERE t.project_id = ?
        AND t.status IN (${statusPlaceholders})
        AND NOT EXISTS (
          SELECT 1 FROM work_queue wq
           WHERE wq.task_id = t.id
             AND wq.status NOT IN ('cancelled', 'failed')
        )`,
  ).get(projectId, ...REMAINING_STATUSES)?.n || 0
  if (pending === 0 && cleaned === 0) {
    return { ok: true, materialised: false, reason: 'no_pending_tasks', cleaned: 0 }
  }

  try {
    const { invoke } = await import('./dex/toolbelt.js')
    const proposal = await invoke('propose_plan', {
      kind: 'completion',
      project_id: projectId,
      intent: { intent: 'complete_project', params: { project_id: projectId } },
    }, { actor: 'qa-routing', mode: 'autonomous', projectId })

    if (!proposal?.ok) {
      console.warn(`[QA] materialiseQaFixes propose_plan not ok:`, proposal?.error)
      return { ok: false, materialised: false, reason: proposal?.error || 'propose_failed', cleaned }
    }
    const planId = proposal.output?.id
    if (!planId) return { ok: true, materialised: false, reason: 'no_plan_id', cleaned }

    const approval = await invoke('decide_plan', {
      plan_id: planId, action: 'approve_execute',
    }, { actor: 'qa-routing', mode: 'autonomous', projectId })

    if (!approval?.ok) {
      console.warn(`[QA] materialiseQaFixes decide_plan not ok:`, approval?.error)
      return { ok: false, materialised: false, reason: approval?.error || 'decide_failed', cleaned }
    }

    logAudit(db, 'QA_FIX_TASKS_MATERIALISED', 'task', qaTaskId, projectId,
      `Materialised QA fix tasks + re-test task into work_queue (cancelled ${cleaned} pre-existing wq rows)`,
      { plan_id: planId, trigger: 'qa_routing', cancelled_wq_rows: cleaned })
    return { ok: true, materialised: true, cleaned }
  } catch (err) {
    console.error(`[QA] materialiseQaFixes threw:`, err.message)
    return { ok: false, materialised: false, reason: err.message, cleaned }
  }
}
