/**
 * @module server/utils/git
 * Git operations for project repositories — init, commit, tag, revert.
 * Extracted from projectService.js (R31).
 */
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { getProject } from '../services/projectService.js'
import { resolveProjectPath } from '../services/fileBrowserService.js'

const execAsync = promisify(execChild)

/**
 * Initialise git in a project directory.
 * Called after scaffolding task completes successfully.
 */
export async function gitInit(projectId) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  // Only init if not already a git repo
  const gitDir = join(cwd, '.git')
  if (existsSync(gitDir)) return { ok: true, message: 'Already a git repo' }

  try {
    await execAsync('git init', { cwd, timeout: 5000 })
    await execAsync('git add -A', { cwd, timeout: 5000 })
    await execAsync('git commit -m "Initial scaffolding"', { cwd, timeout: 10000 })
    return { ok: true, message: 'Git initialised with initial commit' }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Git commit all changes in a project directory.
 * Called after a task passes validation.
 */
export async function gitCommitTask(projectId, taskId, taskTitle) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  const message = taskId ? `[task-${taskId}] ${taskTitle}\n\nDepartment: Engineering\nProject: ${project.name}` : `[system] ${taskTitle}\n\nProject: ${project.name}`

  try {
    await execAsync('git add -A', { cwd, timeout: 5000 })
    // Check if there's anything to commit
    const { stdout: status } = await execAsync('git status --porcelain', { cwd, timeout: 5000 })
    if (!status.trim()) return { ok: true, message: 'Nothing to commit', hash: null }

    const { stdout } = await execAsync(`git commit -m ${JSON.stringify(message)}`, { cwd, timeout: 10000 })
    // Extract commit hash
    const hashMatch = stdout.match(/\[[\w-]+\s+([a-f0-9]+)\]/)
    const hash = hashMatch ? hashMatch[1] : null
    return { ok: true, message: 'Committed', hash }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Git tag a commit (on CEO approval).
 */
export async function gitTagTask(projectId, taskId) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  const tag = `approved/task-${taskId}`
  try {
    await execAsync(`git tag ${tag}`, { cwd, timeout: 5000 })
    return { ok: true, tag }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Git revert the last commit (on CEO reject with revert).
 */
export async function gitRevertLast(projectId) {
  const project = getProject(projectId)
  if (!project?.path) throw new Error('Project has no path')
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory does not exist')

  try {
    await execAsync('git revert HEAD --no-edit', { cwd, timeout: 10000 })
    return { ok: true, message: 'Last commit reverted' }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Git revert a specific task commit by hash.
 * Creates a new revert commit (non-destructive).
 * If the hash is HEAD, uses simple HEAD revert.
 * If not HEAD, uses git revert <hash> which may fail if there are conflicts —
 * in that case we fall back to a warning (non-fatal, DB reset still proceeds).
 */
export async function gitRevertTaskCommit(projectId, commitHash) {
  if (!commitHash) return { ok: true, message: 'No commit hash — skip' }
  const project = getProject(projectId)
  if (!project?.path) return { ok: true, message: 'No project path' }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: true, message: 'No project directory' }

  try {
    // Check if this hash even exists in the repo
    await execAsync(`git cat-file -e ${commitHash}^{commit}`, { cwd, timeout: 5000 })

    // Check if it's HEAD — use simple reset
    const { stdout: headHash } = await execAsync('git rev-parse HEAD', { cwd, timeout: 5000 })
    const head = headHash.trim()
    const isHead = head.startsWith(commitHash) || commitHash.startsWith(head.slice(0, commitHash.length))

    if (isHead) {
      await execAsync('git revert HEAD --no-edit', { cwd, timeout: 10000 })
      return { ok: true, message: `Reverted HEAD commit ${commitHash}` }
    }

    // Not HEAD — revert the specific commit (creates a new inverse commit)
    // This works for any commit in history, not just HEAD
    await execAsync(`git revert ${commitHash} --no-edit`, { cwd, timeout: 15000 })
    return { ok: true, message: `Reverted non-HEAD commit ${commitHash}` }
  } catch (err) {
    // Revert may fail due to conflicts — abort and report
    try { await execAsync('git revert --abort', { cwd, timeout: 5000 }) } catch { /* already clean */ }
    return {
      ok: false,
      error: `Git revert failed (possible conflict): ${err.message}. Manual cleanup may be needed.`,
    }
  }
}

/**
 * Git commit + tag at gate advance — captures ALL files at the end of a stage.
 * Tag format: gate/{stage}-complete
 * This allows sendBack to git reset --hard to the right point.
 */
export async function gitCommitGate(projectId, completedStage) {
  const project = getProject(projectId)
  if (!project?.path) return { ok: true, message: 'No project path', hash: null, tag: null }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: true, message: 'No project directory', hash: null, tag: null }

  try {
    await execAsync('git add -A', { cwd, timeout: 5000 })
    const { stdout: status } = await execAsync('git status --porcelain', { cwd, timeout: 5000 })
    let hash = null
    if (status.trim()) {
      const message = `[gate] ${completedStage} stage complete`
      const { stdout } = await execAsync(`git commit -m ${JSON.stringify(message)}`, { cwd, timeout: 10000 })
      const hashMatch = stdout.match(/\[[\w-]+\s+([a-f0-9]+)\]/)
      hash = hashMatch ? hashMatch[1] : null
    }

    // Tag this point — force-update if tag exists (re-run scenario)
    const tag = `gate/${completedStage}-complete`
    try {
      await execAsync(`git tag -f ${tag}`, { cwd, timeout: 5000 })
    } catch { /* tag may fail if no commits, non-fatal */ }

    return { ok: true, hash, tag }
  } catch (err) {
    console.error(`[Project] gitCommitGate failed for ${completedStage}:`, err.message)
    return { ok: false, error: err.message }
  }
}

/**
 * Git reset to a gate tag — used by sendBack to restore filesystem state.
 * Resets to gate/{stage}-complete tag.
 * If tag doesn't exist, resets to initial commit (first commit in repo).
 */
export async function gitResetToGate(projectId, targetStage) {
  const project = getProject(projectId)
  if (!project?.path) return { ok: true, message: 'No project path' }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: true, message: 'No project directory' }

  const tag = `gate/${targetStage}-complete`

  try {
    // Check if tag exists
    const { stdout: tagExists } = await execAsync(`git tag -l ${tag}`, { cwd, timeout: 5000 })

    if (tagExists.trim()) {
      // Tag exists — reset to it
      await execAsync(`git reset --hard ${tag}`, { cwd, timeout: 10000 })
      // Clean untracked files that might have been added after the tag
      await execAsync('git clean -fd', { cwd, timeout: 5000 })
      return { ok: true, resetTo: tag }
    }

    // No tag — check if we need to go all the way back to initial state
    // For spec stage: reset to the first commit (project creation)
    if (targetStage === 'spec' || targetStage === 'brief') {
      const { stdout: firstCommit } = await execAsync('git rev-list --max-parents=0 HEAD', { cwd, timeout: 5000 })
      if (firstCommit.trim()) {
        await execAsync(`git reset --hard ${firstCommit.trim()}`, { cwd, timeout: 10000 })
        await execAsync('git clean -fd', { cwd, timeout: 5000 })
        return { ok: true, resetTo: 'initial commit' }
      }
    }

    return { ok: true, message: `No gate tag for ${targetStage}, filesystem not changed` }
  } catch (err) {
    console.error(`[Project] gitResetToGate failed:`, err.message)
    return { ok: false, error: err.message }
  }
}

// ─── CLI Git Safety Operations (R33) ───────────────────────────────────────

/**
 * Check if project has uncommitted changes.
 */
export async function hasUncommittedChanges(projectPath) {
  try {
    const { stdout } = await execAsync('git status --porcelain', { cwd: projectPath })
    return stdout.trim().length > 0
  } catch {
    return false
  }
}

/**
 * Discard all changes since a baseline commit hash.
 * Falls back to heuristic commit detection if no baseline provided.
 */
export async function discardChanges(projectPath, baselineHash = null) {
  try {
    if (baselineHash) {
      // Hard reset to baseline — discards all CLI commits + working tree changes
      console.log(`[CliEngine] Resetting to baseline ${baselineHash.slice(0, 7)}`)
      await execAsync(`git reset --hard ${baselineHash}`, { cwd: projectPath })
    }

    // Discard any remaining unstaged/staged changes
    await execAsync('git checkout -- .', { cwd: projectPath })
    // Clean untracked files created by CLI
    await execAsync('git clean -fd', { cwd: projectPath })
  } catch (err) {
    console.warn(`[CliEngine] Failed to discard changes: ${err.message}`)
  }
}

/**
 * Get current HEAD commit hash.
 */
export async function getHeadHash(projectPath) {
  try {
    const { stdout } = await execAsync('git rev-parse HEAD', { cwd: projectPath })
    return stdout.trim()
  } catch {
    return ''
  }
}

/**
 * Find the most recent PS system/task commit hash as a baseline for reverting CLI work.
 * Walks git log looking for [system] or [task-] prefixed commits.
 */
export async function findBaselineHash(projectPath) {
  try {
    const { stdout } = await execAsync('git log --oneline -20', { cwd: projectPath })
    for (const line of stdout.trim().split('\n')) {
      if (!line.trim()) continue
      const lower = line.toLowerCase()
      if (lower.includes('[system]') || lower.includes('[task-') || lower.includes('initial scaffolding')) {
        return line.split(' ')[0]
      }
    }
    return null
  } catch {
    return null
  }
}

/**
 * Check if the CLI made any changes since a baseline commit.
 * @param {string} projectPath - Project directory
 * @param {string} baselineHash - HEAD hash from before CLI ran (optional)
 * @returns {string} Summary of changes, or empty string if none
 */
export async function getGitDiffSummary(projectPath, baselineHash = null) {
  try {
    // Check unstaged changes
    const { stdout: unstaged } = await execAsync('git diff --stat', { cwd: projectPath })
    if (unstaged.trim()) return unstaged.trim()

    // Check staged changes (git add but not committed)
    const { stdout: staged } = await execAsync('git diff --cached --stat', { cwd: projectPath })
    if (staged.trim()) return staged.trim()

    // Check for new untracked files
    const { stdout: untracked } = await execAsync('git ls-files --others --exclude-standard', { cwd: projectPath })
    if (untracked.trim()) return `Untracked files:\n${untracked.trim()}`

    // Check if HEAD moved since baseline (CLI committed via git/Bash)
    if (baselineHash) {
      const { stdout: currentHead } = await execAsync('git rev-parse HEAD', { cwd: projectPath })
      if (currentHead.trim() !== baselineHash) {
        const { stdout: diffStat } = await execAsync(`git diff --stat ${baselineHash}..HEAD`, { cwd: projectPath })
        return diffStat.trim() || `HEAD moved: ${baselineHash.slice(0, 7)} → ${currentHead.trim().slice(0, 7)}`
      }
    }

    return ''
  } catch {
    return ''
  }
}

// ─── Cursor Gitignore Management (R33) ─────────────────────────────────────

/**
 * Ensure .cursor/rules/task.mdc is in .gitignore for Cursor projects.
 */
export function ensureCursorGitignore(projectPath) {
  if (!projectPath) return
  const gitignorePath = join(projectPath, '.gitignore')
  const entry = '.cursor/rules/task.mdc'

  try {
    if (existsSync(gitignorePath)) {
      const existing = readFileSync(gitignorePath, 'utf8')
      if (existing.includes(entry)) return  // Already there
      appendFileSync(gitignorePath, `\n# PS CLI engine temp files\n${entry}\n`)
    } else {
      writeFileSync(gitignorePath, `# PS CLI engine temp files\n${entry}\n`)
    }
  } catch { /* best effort */ }
}
