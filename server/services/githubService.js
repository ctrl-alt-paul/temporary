/**
 * GitHub Service — repo creation, push, clone, branch operations.
 * Uses `gh` CLI (pre-authenticated as ctrl-alt-paul).
 *
 * Branch strategy:
 * - PS creates a branch per stage run: ps/{stage}-{YYYYMMDD-HHmmss}
 * - All task commits go on the branch
 * - Gate approved → squash-merge into main, delete branch
 * - Send-back → delete branch, main untouched
 * - Only main is pushed to GitHub (branches are local working state)
 */
import { getDb } from '../db/sqlite.js'
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { resolveProjectPath, getProject } from './projectService.js'

const execAsync = promisify(execChild)
const EXEC_TIMEOUT = 30_000

// ─── Branch Operations ──────────────────────────────────────────────────

/**
 * Create a stage branch from the project's default branch (usually main).
 * Branch name: ps/{stage}-{YYYYMMDD-HHmmss}
 * Returns the branch name or null if the project has no path/git.
 */
export async function createStageBranch(projectId, stage) {
  const project = getProject(projectId)
  if (!project?.path) return null
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return null

  const defaultBranch = project.default_branch || 'main'
  const timestamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15).replace(/^(\d{8})(\d{6})/, '$1-$2')
  const branchName = `ps/${stage}-${timestamp}`

  try {
    // Ensure we're on the default branch and up to date
    await execAsync(`git checkout ${defaultBranch}`, { cwd, timeout: EXEC_TIMEOUT })

    // Check for stale ps/ branches for this stage and clean up
    try {
      const { stdout: branches } = await execAsync(`git branch --list "ps/${stage}-*"`, { cwd, timeout: EXEC_TIMEOUT })
      const stale = branches.trim().split('\n').map(b => b.trim()).filter(Boolean)
      for (const b of stale) {
        console.log(`[GitHub] Cleaning stale branch: ${b}`)
        await execAsync(`git branch -D ${b}`, { cwd, timeout: EXEC_TIMEOUT })
      }
    } catch { /* no stale branches */ }

    // Create and checkout new branch
    await execAsync(`git checkout -b ${branchName}`, { cwd, timeout: EXEC_TIMEOUT })

    console.log(`[GitHub] Created stage branch: ${branchName}`)
    return branchName
  } catch (err) {
    console.error(`[GitHub] Failed to create stage branch: ${err.message}`)
    return null
  }
}

/**
 * Squash-merge a stage branch into the default branch.
 * Commit author: Project Studio <ps@local>
 * Commit message: [{stage}] Stage complete — {taskCount} tasks
 * Deletes the branch after merge.
 * Returns { ok, hash, error? }
 */
export async function mergeStageBranch(projectId, branchName, stage, taskCount = 0) {
  const project = getProject(projectId)
  if (!project?.path) return { ok: false, error: 'No project path' }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: false, error: 'Project directory not found' }

  const defaultBranch = project.default_branch || 'main'
  const message = `[${stage}] Stage complete — ${taskCount} task${taskCount !== 1 ? 's' : ''}`

  try {
    // Switch to default branch
    await execAsync(`git checkout ${defaultBranch}`, { cwd, timeout: EXEC_TIMEOUT })

    // Squash merge
    await execAsync(`git merge --squash ${branchName}`, { cwd, timeout: EXEC_TIMEOUT })

    // Check if there's anything to commit (might be empty if tasks made no changes)
    const { stdout: status } = await execAsync('git status --porcelain', { cwd, timeout: EXEC_TIMEOUT })
    let hash = null
    if (status.trim()) {
      const { stdout } = await execAsync(
        `git -c user.name="Project Studio" -c user.email="ps@local" commit -m ${JSON.stringify(message)}`,
        { cwd, timeout: EXEC_TIMEOUT }
      )
      const hashMatch = stdout.match(/\[[\w-]+\s+([a-f0-9]+)\]/)
      hash = hashMatch ? hashMatch[1] : null
    }

    // Delete the branch
    await execAsync(`git branch -D ${branchName}`, { cwd, timeout: EXEC_TIMEOUT })

    console.log(`[GitHub] Merged ${branchName} into ${defaultBranch}: ${hash || 'no changes'}`)
    return { ok: true, hash }
  } catch (err) {
    console.error(`[GitHub] Merge failed: ${err.message}`)
    // Try to get back to default branch
    try { await execAsync(`git merge --abort`, { cwd, timeout: EXEC_TIMEOUT }) } catch { /* already clean */ }
    try { await execAsync(`git checkout ${defaultBranch}`, { cwd, timeout: EXEC_TIMEOUT }) } catch { /* best effort */ }
    return { ok: false, error: err.message }
  }
}

/**
 * Delete a stage branch (used on send-back).
 * Switches to default branch first.
 */
export async function deleteStageBranch(projectId, branchName) {
  const project = getProject(projectId)
  if (!project?.path) return { ok: true, message: 'No project path' }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: true, message: 'No project directory' }

  const defaultBranch = project.default_branch || 'main'

  try {
    await execAsync(`git checkout ${defaultBranch}`, { cwd, timeout: EXEC_TIMEOUT })
    await execAsync(`git branch -D ${branchName}`, { cwd, timeout: EXEC_TIMEOUT })
    console.log(`[GitHub] Deleted branch: ${branchName}`)
    return { ok: true }
  } catch (err) {
    console.error(`[GitHub] Failed to delete branch: ${err.message}`)
    return { ok: false, error: err.message }
  }
}

/**
 * Get the current branch name for a project.
 */
export async function getCurrentBranch(projectId) {
  const project = getProject(projectId)
  if (!project?.path) return null
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return null

  try {
    const { stdout } = await execAsync('git branch --show-current', { cwd, timeout: EXEC_TIMEOUT })
    return stdout.trim() || null
  } catch {
    return null
  }
}

/**
 * Find any active PS stage branch for a project.
 * Returns the branch name or null.
 */
export async function findActiveStageBranch(projectId) {
  const project = getProject(projectId)
  if (!project?.path) return null
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return null

  try {
    const { stdout } = await execAsync('git branch --list "ps/*"', { cwd, timeout: EXEC_TIMEOUT })
    const branches = stdout.trim().split('\n').map(b => b.trim().replace(/^\* /, '')).filter(Boolean)
    return branches.length > 0 ? branches[0] : null
  } catch {
    return null
  }
}

// ─── GitHub Push ────────────────────────────────────────────────────────

/**
 * Push the default branch to GitHub.
 * Sets github_push_pending on failure (non-fatal).
 */
export async function pushToGithub(projectId) {
  const db = getDb()
  const project = getProject(projectId)
  if (!project?.github_repo || !project?.github_push_enabled) return { ok: true, skipped: true }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: false, error: 'No project directory' }

  const branch = project.default_branch || 'main'

  // Check if there's a pending push to retry first
  if (project.github_push_pending) {
    console.log(`[GitHub] Retrying pending push for ${project.name}`)
  }

  try {
    await execAsync(`git push origin ${branch}`, { cwd, timeout: EXEC_TIMEOUT })
    db.prepare("UPDATE projects SET github_push_pending = 0, updated_at = datetime('now') WHERE id = ?").run(projectId)
    console.log(`[GitHub] Pushed ${branch} to ${project.github_repo}`)
    return { ok: true }
  } catch (err) {
    db.prepare("UPDATE projects SET github_push_pending = 1, updated_at = datetime('now') WHERE id = ?").run(projectId)
    console.warn(`[GitHub] Push failed for ${project.name}: ${err.message}`)
    return { ok: false, error: err.message, pending: true }
  }
}

/**
 * Create a new GitHub repo and link it to the project.
 * Uses `gh repo create` with --private --source=. --push.
 */
export async function createGithubRepo(projectId) {
  const db = getDb()
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')
  if (project.github_repo) throw new Error('Project already has a GitHub repo')

  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory not found')

  const slug = project.slug
  if (!slug) throw new Error('Project has no slug')

  try {
    await execAsync(
      `gh repo create ctrl-alt-paul/${slug} --private --source=. --push`,
      { cwd, timeout: 60_000 }
    )

    db.prepare(
      "UPDATE projects SET github_repo = ?, github_push_enabled = 1, updated_at = datetime('now') WHERE id = ?"
    ).run(`ctrl-alt-paul/${slug}`, projectId)

    console.log(`[GitHub] Created repo: ctrl-alt-paul/${slug}`)
    return { ok: true, repo: `ctrl-alt-paul/${slug}` }
  } catch (err) {
    throw new Error(`Failed to create GitHub repo: ${err.message}`)
  }
}

/**
 * Link an existing GitHub repo to a project.
 * Adds the remote and verifies access.
 */
export async function linkGithubRepo(projectId, repoUrl) {
  const db = getDb()
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) throw new Error('Project directory not found')

  // Normalise repo identifier: accept URL or owner/repo format
  let repoSlug = repoUrl
  if (repoUrl.includes('github.com/')) {
    repoSlug = repoUrl.replace(/.*github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
  }

  try {
    // Check if remote already exists
    const { stdout: remotes } = await execAsync('git remote -v', { cwd, timeout: EXEC_TIMEOUT })
    if (remotes.includes('origin')) {
      await execAsync(`git remote set-url origin https://github.com/${repoSlug}.git`, { cwd, timeout: EXEC_TIMEOUT })
    } else {
      await execAsync(`git remote add origin https://github.com/${repoSlug}.git`, { cwd, timeout: EXEC_TIMEOUT })
    }

    // Verify access
    await execAsync('git ls-remote origin HEAD', { cwd, timeout: EXEC_TIMEOUT })

    db.prepare(
      "UPDATE projects SET github_repo = ?, github_push_enabled = 1, updated_at = datetime('now') WHERE id = ?"
    ).run(repoSlug, projectId)

    console.log(`[GitHub] Linked repo: ${repoSlug}`)
    return { ok: true, repo: repoSlug }
  } catch (err) {
    throw new Error(`Cannot access repo — check permissions: ${err.message}`)
  }
}

/**
 * Disconnect GitHub from a project.
 */
export function disconnectGithub(projectId) {
  const db = getDb()
  db.prepare(
    "UPDATE projects SET github_repo = NULL, github_push_enabled = 0, github_push_pending = 0, updated_at = datetime('now') WHERE id = ?"
  ).run(projectId)
  return { ok: true }
}

/**
 * Update github_push_enabled toggle.
 */
export function setGithubPushEnabled(projectId, enabled) {
  const db = getDb()
  db.prepare(
    "UPDATE projects SET github_push_enabled = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(enabled ? 1 : 0, projectId)
  return { ok: true }
}

// ─── Clone ──────────────────────────────────────────────────────────────

/**
 * Clone a GitHub repo into workspace/projects/{slug}.
 * Returns the local path.
 */
export async function cloneRepo(repoUrl, slug) {
  const { join } = await import('node:path')
  const { homedir } = await import('node:os')

  const targetDir = join(homedir(), '.openclaw', 'workspace', 'projects', slug)
  if (existsSync(targetDir)) {
    throw new Error(`Directory already exists: ${targetDir}`)
  }

  // Normalise repo identifier
  let repoSlug = repoUrl
  if (repoUrl.includes('github.com/')) {
    repoSlug = repoUrl.replace(/.*github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
  }

  try {
    await execAsync(`gh repo clone ${repoSlug} ${targetDir}`, { timeout: 120_000 })
    console.log(`[GitHub] Cloned ${repoSlug} to ${targetDir}`)
    return targetDir
  } catch (err) {
    throw new Error(`Clone failed — check permissions: ${err.message}`)
  }
}

// ─── Default Branch Detection ───────────────────────────────────────────

/**
 * Detect the default branch of a git repo.
 * Tries: symbolic-ref, then common names, then first branch.
 */
export async function detectDefaultBranch(cwd) {
  try {
    const { stdout } = await execAsync('git symbolic-ref refs/remotes/origin/HEAD', { cwd, timeout: EXEC_TIMEOUT })
    return stdout.trim().split('/').pop()
  } catch { /* no origin HEAD */ }

  // Fallback: check common branch names
  for (const name of ['main', 'master', 'develop']) {
    try {
      await execAsync(`git rev-parse --verify ${name}`, { cwd, timeout: EXEC_TIMEOUT })
      return name
    } catch { /* branch doesn't exist */ }
  }

  // Last resort: first branch
  try {
    const { stdout } = await execAsync('git branch --list', { cwd, timeout: EXEC_TIMEOUT })
    const first = stdout.trim().split('\n').map(b => b.trim().replace(/^\* /, '')).filter(Boolean)[0]
    return first || 'main'
  } catch {
    return 'main'
  }
}

/**
 * Push a tag to GitHub.
 */
export async function pushTag(projectId, tag) {
  const project = getProject(projectId)
  if (!project?.github_repo || !project?.github_push_enabled) return { ok: true, skipped: true }
  const cwd = resolveProjectPath(project.path)
  if (!cwd || !existsSync(cwd)) return { ok: false, error: 'No project directory' }

  try {
    await execAsync(`git push origin ${tag}`, { cwd, timeout: EXEC_TIMEOUT })
    return { ok: true }
  } catch (err) {
    console.warn(`[GitHub] Tag push failed: ${err.message}`)
    return { ok: false, error: err.message }
  }
}
