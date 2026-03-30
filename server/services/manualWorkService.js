/**
 * Manual Work Service — detect non-PS commits, parse .ps-manual-work.md, create retrospective tasks.
 * Also handles "I'll Do This" task claiming and completion.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { resolveProjectPath, getProject } from './projectService.js'

const execAsync = promisify(execChild)
const EXEC_TIMEOUT = 15_000

// Commit message prefixes used by PS — anything without these is "manual" work
const PS_COMMIT_PREFIXES = /^\[(task|gate|system|manual)\]/

// ─── Auto-Detect Manual Commits ─────────────────────────────────────────

/**
 * Detect commits on the default branch that weren't made by PS.
 * Looks for commits since the last gate tag (or all commits if no tags).
 * Returns array of { hash, subject, author, date }.
 */
export async function detectManualCommits(projectId) {
  const project = getProject(projectId)
  if (!project?.path) return []
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return []

  const defaultBranch = project.default_branch || 'main'

  try {
    // Ensure we're on the default branch
    const { stdout: currentBranch } = await execAsync('git branch --show-current', { cwd, timeout: EXEC_TIMEOUT })
    if (currentBranch.trim() !== defaultBranch) {
      // If on a PS branch, manual work detection is for main only
      return []
    }

    // Find the last gate tag
    let range = 'HEAD'
    try {
      const { stdout: lastTag } = await execAsync(
        'git describe --tags --match "gate/*" --abbrev=0 2>/dev/null',
        { cwd, timeout: EXEC_TIMEOUT }
      )
      if (lastTag.trim()) {
        range = `${lastTag.trim()}..HEAD`
      }
    } catch {
      // No gate tags — check all commits
      try {
        const { stdout: firstCommit } = await execAsync(
          'git rev-list --max-parents=0 HEAD',
          { cwd, timeout: EXEC_TIMEOUT }
        )
        if (firstCommit.trim()) {
          range = `${firstCommit.trim()}..HEAD`
        }
      } catch { /* empty repo */ }
    }

    const { stdout } = await execAsync(
      `git log --oneline --no-merges --format="%H|%s|%an|%ai" ${range}`,
      { cwd, timeout: EXEC_TIMEOUT }
    )

    if (!stdout.trim()) return []

    const commits = stdout.trim().split('\n')
      .filter(Boolean)
      .map(line => {
        const parts = line.split('|')
        return {
          hash: parts[0],
          subject: parts[1],
          author: parts[2],
          date: parts[3],
        }
      })
      .filter(c => !PS_COMMIT_PREFIXES.test(c.subject))

    return commits
  } catch (err) {
    console.warn(`[ManualWork] Detection failed: ${err.message}`)
    return []
  }
}

/**
 * Get a diff summary for manual commits.
 */
export async function getManualCommitsDiff(projectId, commits) {
  if (!commits.length) return null
  const project = getProject(projectId)
  if (!project?.path) return null
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return null

  try {
    const firstHash = commits[commits.length - 1].hash
    const lastHash = commits[0].hash
    const { stdout } = await execAsync(
      `git diff ${firstHash}~1..${lastHash} --stat`,
      { cwd, timeout: EXEC_TIMEOUT }
    )
    return stdout.trim()
  } catch (err) {
    console.warn(`[ManualWork] Diff failed: ${err.message}`)
    return null
  }
}

/**
 * Create retrospective tasks from detected manual commits.
 * Tasks are created with status='done', engine_override='manual'.
 */
export function createRetroactiveTasks(projectId, commits, stage = 'build') {
  const db = getDb()
  const tasks = []

  // Group related commits by proximity (simple: one task per commit for now)
  for (const commit of commits) {
    const id = randomUUID()
    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, description, stage, status,
        priority, task_type, engine_override, completed_at, created_at, updated_at)
      VALUES (?, ?, 'engineering', ?, ?, ?, 'done', 'medium', 'feature', 'manual',
        datetime('now'), datetime('now'), datetime('now'))
    `).run(
      id, projectId,
      `[manual] ${commit.subject}`,
      `Retroactive task for manual commit ${commit.hash.slice(0, 7)} by ${commit.author} on ${commit.date}`,
      stage,
    )
    tasks.push({ id, title: commit.subject, hash: commit.hash })
  }

  return tasks
}

// ─── .ps-manual-work.md Ingestion ───────────────────────────────────────

/**
 * Check for and parse .ps-manual-work.md in the project root.
 * Returns parsed tasks or null if file doesn't exist.
 *
 * Expected format:
 * ```
 * # Manual Work Summary
 * ## Tasks
 * - title: Added CDR webhook endpoint
 *   files: backend/webhooks.js, backend/routes.js
 *   description: Implemented CDR data notification webhook
 * ```
 */
export function parseManualWorkFile(projectId) {
  const project = getProject(projectId)
  if (!project?.path) return null
  const cwd = resolveProjectPath(project.path)
  if (!cwd) return null

  const filePath = join(cwd, '.ps-manual-work.md')
  if (!existsSync(filePath)) return null

  try {
    const content = readFileSync(filePath, 'utf-8')
    const tasks = []
    const warnings = []

    // Parse YAML-like task entries
    const taskBlocks = content.split(/^- title:/m).slice(1) // Split on "- title:" lines
    for (const block of taskBlocks) {
      const lines = block.split('\n')
      const title = lines[0]?.trim()
      if (!title) {
        warnings.push('Empty title found')
        continue
      }

      let files = []
      let description = ''

      for (const line of lines.slice(1)) {
        const trimmed = line.trim()
        if (trimmed.startsWith('files:')) {
          files = trimmed.replace('files:', '').trim().split(',').map(f => f.trim()).filter(Boolean)
        } else if (trimmed.startsWith('description:')) {
          description = trimmed.replace('description:', '').trim()
        } else if (trimmed.startsWith('- title:')) {
          break // Start of next task
        }
      }

      // Validate files exist in git
      const validFiles = []
      const invalidFiles = []
      for (const f of files) {
        if (existsSync(join(cwd, f))) {
          validFiles.push(f)
        } else {
          invalidFiles.push(f)
        }
      }

      if (invalidFiles.length > 0) {
        warnings.push(`Files not found for "${title}": ${invalidFiles.join(', ')}`)
      }

      tasks.push({ title, files: validFiles, description })
    }

    return { tasks, warnings, filePath }
  } catch (err) {
    console.warn(`[ManualWork] Failed to parse .ps-manual-work.md: ${err.message}`)
    return null
  }
}

/**
 * Ingest .ps-manual-work.md: create tasks, delete file, commit deletion.
 * Called as a pre-flight step before creating a stage branch.
 */
export async function ingestManualWorkFile(projectId) {
  const parsed = parseManualWorkFile(projectId)
  if (!parsed) return { ingested: false }

  const db = getDb()
  const project = getProject(projectId)
  const cwd = resolveProjectPath(project.path)
  const createdTasks = []

  // Create retrospective tasks
  for (const task of parsed.tasks) {
    const id = randomUUID()
    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, description, stage, status,
        priority, task_type, engine_override, completed_at, created_at, updated_at)
      VALUES (?, ?, 'engineering', ?, ?, ?, 'done', 'medium', 'feature', 'manual',
        datetime('now'), datetime('now'), datetime('now'))
    `).run(
      id, projectId,
      `[manual] ${task.title}`,
      task.description || `Manual work: ${task.title}`,
      project.stage || 'build',
    )
    createdTasks.push({ id, title: task.title })
  }

  // Delete file and commit deletion on main
  try {
    unlinkSync(parsed.filePath)
    await execAsync('git add -A', { cwd, timeout: EXEC_TIMEOUT })
    await execAsync(
      'git commit -m "[system] Ingested manual work log"',
      { cwd, timeout: EXEC_TIMEOUT }
    )
  } catch (err) {
    console.warn(`[ManualWork] File deletion commit failed: ${err.message}`)
  }

  return {
    ingested: true,
    tasks: createdTasks,
    warnings: parsed.warnings,
  }
}

// ─── "I'll Do This" Task Mode ───────────────────────────────────────────

/**
 * Claim a task for manual work (CEO does it themselves).
 * Transitions task to manual_in_progress.
 */
export function claimTask(taskId) {
  const db = getDb()
  const task = db.prepare(`
    SELECT t.*, d.name as department_name
    FROM tasks t LEFT JOIN departments d ON d.id = t.department_id
    WHERE t.id = ?
  `).get(taskId)

  if (!task) throw new Error('Task not found')
  if (task.status !== 'queued') throw new Error(`Cannot claim task in '${task.status}' status — must be queued`)

  db.prepare(`
    UPDATE tasks SET status = 'manual_in_progress', engine_override = 'manual',
      status_reason = NULL, updated_at = datetime('now')
    WHERE id = ?
  `).run(taskId)

  return db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
}

/**
 * Cancel manual claim — return task to queued.
 */
export function unclaimTask(taskId) {
  const db = getDb()
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) throw new Error('Task not found')
  if (task.status !== 'manual_in_progress') {
    throw new Error(`Cannot unclaim task in '${task.status}' status`)
  }

  db.prepare(`
    UPDATE tasks SET status = 'queued', engine_override = NULL,
      status_reason = NULL, updated_at = datetime('now')
    WHERE id = ?
  `).run(taskId)

  return db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
}

/**
 * Mark a manually claimed task as complete.
 * Runs basic validation (checks for file changes since claim).
 */
export async function completeManualTask(taskId) {
  const db = getDb()
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) throw new Error('Task not found')
  if (task.status !== 'manual_in_progress') {
    throw new Error(`Cannot complete task in '${task.status}' status`)
  }

  const project = getProject(task.project_id)
  if (!project?.path) {
    // No project path — just mark done (no validation possible)
    db.prepare(`
      UPDATE tasks SET status = 'done', completed_at = datetime('now'),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(taskId)
    return { ok: true, validated: false }
  }

  const cwd = resolveProjectPath(project.path)

  // Check for file changes (uncommitted or committed since task was claimed)
  try {
    const { stdout: status } = await execAsync('git status --porcelain', { cwd, timeout: EXEC_TIMEOUT })
    const hasChanges = status.trim().length > 0

    if (hasChanges) {
      // Auto-commit the changes
      await execAsync('git add -A', { cwd, timeout: EXEC_TIMEOUT })
      await execAsync(
        `git commit -m "[manual] ${task.title}"`,
        { cwd, timeout: EXEC_TIMEOUT }
      )
    }

    // Create a minimal deliverable record
    const delivId = randomUUID()
    db.prepare(`
      INSERT INTO task_deliverables (id, task_id, project_id, department_id,
        content, summary, model_used, session_key, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'manual', 'manual', 'approved',
        datetime('now'), datetime('now'))
    `).run(
      delivId, taskId, task.project_id, task.department_id,
      `Manual work completed by CEO`,
      `Manual: ${task.title}`,
    )

    db.prepare(`
      UPDATE tasks SET status = 'done', completed_at = datetime('now'),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(taskId)

    return { ok: true, validated: true, hasChanges }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

// ─── Uncommitted Changes Detection ──────────────────────────────────────

/**
 * Check for uncommitted changes in a project directory.
 * Used before pipeline start to warn about manual work.
 */
export async function checkUncommittedChanges(projectId) {
  const project = getProject(projectId)
  if (!project?.path) return { hasChanges: false }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { hasChanges: false }

  try {
    const { stdout } = await execAsync('git status --porcelain', { cwd, timeout: EXEC_TIMEOUT })
    if (!stdout.trim()) return { hasChanges: false }

    const files = stdout.trim().split('\n').length
    return { hasChanges: true, fileCount: files }
  } catch {
    return { hasChanges: false }
  }
}
