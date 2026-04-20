/**
 * Engineering task post-completion pipeline — runs validation, git commit
 * on pass, retry-with-feedback on soft fail, block on exhausted retries.
 * Also exports the CEO approve/reject handlers and scaffolding setup used
 * at project bootstrap.
 *
 * Extracted from orchestratorService.js as part of M2 refactor (2026-04-20).
 * @module server/services/orchestrator/engineeringCompletion
 */
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import { validateTaskCompletion, getFileManifest, formatValidationFeedback } from '../validationService.js'
import { gitCommitTask, gitTagTask, gitRevertLast, gitInit, createProjectDirectory, resolveProjectPath } from '../projectService.js'
import { MAX_VALIDATION_ATTEMPTS } from '../../config.js'
import { NotFoundError } from '../../utils/errors.js'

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
