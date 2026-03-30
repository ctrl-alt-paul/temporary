/**
 * Task Reset Service
 *
 * Resets a task to queued status, archives its deliverable (soft-delete),
 * and reverts git changes for engineering tasks.
 */
import { getDb } from '../db/sqlite.js'
import { gitRevertTaskCommit, resolveProjectPath } from './projectService.js'
import { randomUUID } from 'crypto'
import { existsSync, renameSync, readdirSync } from 'fs'
import { join } from 'path'

function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null)
}

const BLOCKED_STATUSES = ['in_progress', 'validating']

/**
 * Reset a single task:
 * 1. Archive deliverable (soft-delete — preserves history in DB)
 * 2. Reset task: status=queued, completed_at=null (validation_attempts preserved for unique session keys)
 * 3. Engineering: git revert the task's specific commit (if hash known)
 * 4. Non-engineering: rename existing output files with timestamp suffix
 *
 * @returns {{ ok, reason, gitReverted, filesRenamed }}
 */
export async function resetTask(taskId) {
  const db = getDb()
  const task = db.prepare(`
    SELECT t.*, p.path as project_path
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    WHERE t.id = ?
  `).get(taskId)

  if (!task) return { ok: false, reason: 'Task not found' }

  // Block if task is actively running
  if (BLOCKED_STATUSES.includes(task.status)) {
    return { ok: false, reason: `Cannot reset a task that is currently ${task.status}` }
  }

  // Block if another task in this project is running
  const running = db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status IN ('in_progress', 'validating') AND id != ?"
  ).get(task.project_id, taskId)
  if (running.count > 0) {
    return { ok: false, reason: 'Cannot reset while another task is running in this project' }
  }

  let gitReverted = false
  let filesRenamed = false
  let gitSkipReason = null

  // ── Engineering tasks: git revert specific commit ──────────────────────
  if (task.department_id === 'engineering' && task.project_path) {
    const commitHashRow = db.prepare(`
      SELECT metadata_json FROM audit_log
      WHERE event_type = 'TASK_VALIDATION_PASSED' AND entity_id = ?
      ORDER BY created_at DESC LIMIT 1
    `).get(taskId)

    if (commitHashRow?.metadata_json) {
      try {
        const meta = JSON.parse(commitHashRow.metadata_json)
        if (meta.commitHash) {
          const result = await gitRevertTaskCommit(task.project_id, meta.commitHash)
          gitReverted = result.ok && !result.skipped
          if (result.skipped) {
            console.info(`[TaskReset] Git revert skipped for ${taskId}: ${result.message}`)
            gitSkipReason = result.message
          } else if (!result.ok) {
            console.warn(`[TaskReset] Git revert failed for ${taskId}: ${result.error}`)
            // Non-fatal — DB reset proceeds
          }
        }
        // If no commitHash (e.g. "Nothing to commit") — skip git, files unchanged
      } catch (e) {
        console.warn(`[TaskReset] Could not read commit hash for ${taskId}: ${e.message}`)
      }
    }
  }

  // ── Non-engineering: rename output files to preserve history ──────────
  if (task.department_id !== 'engineering' && task.project_path) {
    const resolvedPath = resolveProjectPath(task.project_path)
    if (resolvedPath && existsSync(resolvedPath)) {
      filesRenamed = renameTaskOutputFiles(task, resolvedPath)
    }
  }

  // ── Archive deliverable (soft-delete, not hard-delete) ─────────────────
  const now = new Date().toISOString()
  db.prepare(
    "UPDATE task_deliverables SET archived_at = ? WHERE task_id = ? AND archived_at IS NULL"
  ).run(now, taskId)

  // ── Delete old task_run_attempts so session key starts fresh ─────────────
  // Without this, the session button and getPipelineStatus would show stale old sessions.
  db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(taskId)

  // ── Reset task ─────────────────────────────────────────────────────────
  // Keep validation_attempts — used to generate unique gateway session keys across runs
  db.prepare(`
    UPDATE tasks
    SET status = 'queued', completed_at = NULL, status_reason = NULL, updated_at = datetime('now')
    WHERE id = ?
  `).run(taskId)

  logAudit(db, 'TASK_RESET', 'task', taskId, task.project_id,
    `Task reset to queued: ${task.title}`,
    { taskId, stage: task.stage, department: task.department_id, gitReverted, filesRenamed, gitSkipReason }
  )

  return { ok: true, gitReverted, filesRenamed, gitSkipReason }
}

/**
 * Rename non-engineering output files with a timestamp suffix.
 * This preserves history on disk while letting the next run write fresh files.
 *
 * QA:     docs/qa/*.md         → docs/qa/*.md.archived-YYYY-MM-DDTHH-MM-SS
 * Spec:   docs/spec.md         → docs/spec.md.archived-YYYY-MM-DDTHH-MM-SS
 * Design: docs/design/*.md     → docs/design/*.md.archived-YYYY-MM-DDTHH-MM-SS
 */
function renameTaskOutputFiles(task, projectPath) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const suffix = `.archived-${timestamp}`
  let renamed = false

  try {
    const targets = getOutputFilePaths(task, projectPath)
    for (const filePath of targets) {
      if (existsSync(filePath)) {
        renameSync(filePath, filePath + suffix)
        renamed = true
      }
    }
  } catch (e) {
    console.warn(`[TaskReset] File rename failed: ${e.message}`)
  }

  return renamed
}

/**
 * Determine which files on disk belong to a given task type.
 */
function getOutputFilePaths(task, projectPath) {
  const paths = []

  if (task.stage === 'spec' || task.department_id === 'product') {
    // Spec writes docs/spec.md
    paths.push(join(projectPath, 'docs', 'spec.md'))
  } else if (task.stage === 'design' || task.department_id === 'design') {
    // Design writes docs/design/*.md files (not wireframes dir — agent handles those)
    const designDir = join(projectPath, 'docs', 'design')
    if (existsSync(designDir)) {
      try {
        const mdFiles = readdirSync(designDir)
          .filter(f => f.endsWith('.md'))
          .map(f => join(designDir, f))
        paths.push(...mdFiles)
      } catch { /* skip */ }
    }
    // Wireframe files
    const wireDir = join(projectPath, 'docs', 'design', 'wireframes')
    if (existsSync(wireDir)) {
      try {
        const wireFiles = readdirSync(wireDir)
          .filter(f => f.endsWith('.html') || f.endsWith('.css') || f.endsWith('.js'))
          .map(f => join(wireDir, f))
        paths.push(...wireFiles)
      } catch { /* skip */ }
    }
  } else if (task.stage === 'test' || task.department_id === 'qa') {
    // QA writes docs/qa/*.md — rename ALL md files in that dir
    const qaDir = join(projectPath, 'docs', 'qa')
    if (existsSync(qaDir)) {
      try {
        const mdFiles = readdirSync(qaDir)
          .filter(f => f.endsWith('.md') && !f.includes('.archived-'))
          .map(f => join(qaDir, f))
        paths.push(...mdFiles)
      } catch { /* skip */ }
    }
  } else if (task.stage === 'launch' || task.department_id === 'ops') {
    // Ops writes docs/ops/ or docs/launch/
    for (const dir of ['ops', 'launch']) {
      const opsDir = join(projectPath, 'docs', dir)
      if (existsSync(opsDir)) {
        try {
          const mdFiles = readdirSync(opsDir)
            .filter(f => f.endsWith('.md') && !f.includes('.archived-'))
            .map(f => join(opsDir, f))
          paths.push(...mdFiles)
        } catch { /* skip */ }
      }
    }
  }

  return paths
}
