/**
 * DevOps helpers — systemd service management, git status queries.
 * Extracted from server/index.js (R29).
 * @module server/services/devopsService
 */

import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(execChild)

/**
 * Run a systemctl --user command safely.
 * @param {string} action - start | stop | restart | status
 * @param {string} service - systemd unit name
 * @returns {Promise<{ ok: boolean, output?: string, error?: string }>}
 */
export async function systemctlUser(action, service) {
  if (!/^[a-zA-Z0-9@._-]+$/.test(service)) return { ok: false, error: 'Invalid service name' }
  const allowed = ['start', 'stop', 'restart', 'status']
  if (!allowed.includes(action)) return { ok: false, error: 'Invalid action' }
  try {
    const { stdout, stderr } = await execAsync(
      `systemctl --user ${action} ${service} --no-pager`,
      { timeout: 8000 }
    )
    return { ok: true, output: stdout || stderr }
  } catch (err) {
    if (action === 'status') return { ok: true, output: err.stdout || err.stderr || err.message }
    return { ok: false, error: err.message }
  }
}

/**
 * Parse running state from systemctl status output.
 * @param {string} output
 * @returns {string} running | stopped | failed | not-installed | unknown
 */
export function parseServiceState(output) {
  if (!output) return 'unknown'
  if (/Active: active \(running\)/.test(output)) return 'running'
  if (/Active: inactive/.test(output)) return 'stopped'
  if (/Active: failed/.test(output)) return 'failed'
  if (/could not be found/.test(output) || /not.*found/.test(output)) return 'not-installed'
  return 'unknown'
}

/**
 * Check if a systemd user service is enabled (auto-start on boot).
 * @param {string} service
 * @returns {Promise<boolean>}
 */
export async function isServiceEnabled(service) {
  if (!/^[a-zA-Z0-9@._-]+$/.test(service)) return false
  try {
    const { stdout } = await execAsync(
      `systemctl --user is-enabled ${service} 2>/dev/null`,
      { timeout: 5000 }
    )
    return stdout.trim() === 'enabled'
  } catch {
    return false
  }
}

/**
 * Enable or disable a systemd user service.
 * @param {string} service
 * @param {boolean} enabled
 * @returns {Promise<{ ok: boolean, enabled?: boolean, error?: string }>}
 */
export async function setServiceAutoStart(service, enabled) {
  if (!/^[a-zA-Z0-9@._-]+$/.test(service)) return { ok: false, error: 'Invalid service name' }
  const action = enabled ? 'enable' : 'disable'
  try {
    await execAsync(
      `systemctl --user ${action} ${service} --no-pager`,
      { timeout: 8000 }
    )
    return { ok: true, enabled: await isServiceEnabled(service) }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

/**
 * Get last N lines of journald logs for a service.
 * @param {string} service
 * @param {number} [lines=30]
 * @returns {Promise<string>}
 */
export async function getServiceLogs(service, lines = 30) {
  try {
    const { stdout } = await execAsync(
      `journalctl --user -u ${service} -n ${lines} --no-pager --output=short-iso`,
      { timeout: 5000 }
    )
    return stdout.trim()
  } catch (err) {
    return err.stdout?.trim() || err.message || 'No logs available'
  }
}

/**
 * Get extended git details for the Git Operations Dialog.
 * Includes commits ahead/behind, working tree changes, upstream info.
 * @param {string} locationPath
 * @param {string|null} repo - GitHub repo slug (e.g. "owner/repo")
 * @returns {Promise<Object>}
 */
export async function getGitDetails(locationPath, repo) {
  const base = await getGitStatus(locationPath, repo)
  const dir = locationPath.replace(/^~/, process.env.HOME || '')
  try {
    const [commitsAheadRes, commitsBehindRes, changesRes, upstreamRes] = await Promise.all([
      execAsync(
        'git log origin/main..HEAD --format="%h|||%s|||%ar|||%an" 2>/dev/null',
        { cwd: dir, timeout: 5000 }
      ).catch(() => null),
      execAsync(
        'git log HEAD..origin/main --format="%h|||%s|||%ar|||%an" --max-count=50 2>/dev/null',
        { cwd: dir, timeout: 5000 }
      ).catch(() => null),
      execAsync(
        'git status --porcelain 2>/dev/null',
        { cwd: dir, timeout: 3000 }
      ).catch(() => null),
      execAsync(
        'git rev-parse --abbrev-ref @{upstream} 2>/dev/null',
        { cwd: dir, timeout: 3000 }
      ).catch(() => null),
    ])

    const parseCommits = (raw) => {
      if (!raw?.stdout?.trim()) return []
      return raw.stdout.trim().split('\n').filter(Boolean).map(line => {
        const [hash, message, age, author] = line.split('|||')
        return { hash: hash || '', message: message || '', age: age || '', author: author || '' }
      })
    }

    const commitsAhead = parseCommits(commitsAheadRes)
    const commitsBehind = parseCommits(commitsBehindRes)

    const workingTreeChanges = []
    if (changesRes?.stdout?.trim()) {
      for (const line of changesRes.stdout.trim().split('\n').filter(Boolean)) {
        const code = line.substring(0, 2)
        const path = line.substring(3)
        let status = 'modified'
        if (code.includes('A')) status = 'added'
        else if (code.includes('D')) status = 'deleted'
        else if (code.includes('R')) status = 'renamed'
        else if (code === '??') status = 'untracked'
        workingTreeChanges.push({ path, status })
      }
    }

    const upstreamBranch = upstreamRes?.stdout?.trim() || null

    let upstreamAheadBy = 0
    let upstreamBehindBy = 0
    if (upstreamBranch) {
      try {
        const uRes = await execAsync(
          `echo "$(git rev-list --count @{upstream}..HEAD 2>/dev/null || echo 0)|||$(git rev-list --count HEAD..@{upstream} 2>/dev/null || echo 0)"`,
          { cwd: dir, timeout: 4000 }
        )
        const parts = (uRes.stdout?.trim() || '0|||0').split('|||')
        upstreamAheadBy = parseInt(parts[0] || '0', 10) || 0
        upstreamBehindBy = parseInt(parts[1] || '0', 10) || 0
      } catch {}
    }

    // Build remote branches list with metadata
    const remoteBranches = await getRemoteBranches(dir, base.branch, repo)

    return {
      ...base,
      commitsAhead,
      commitsBehind,
      workingTreeChanges,
      upstreamBranch,
      upstreamAheadBy,
      upstreamBehindBy,
      remoteBranches,
    }
  } catch {
    return {
      ...base,
      commitsAhead: [],
      commitsBehind: [],
      workingTreeChanges: [],
      upstreamBranch: null,
      upstreamAheadBy: 0,
      upstreamBehindBy: 0,
      remoteBranches: [],
    }
  }
}

/**
 * List remote branches on origin with metadata: local tracking, merged status, open PRs.
 * Excludes main/master, HEAD, and the current branch.
 * @param {string} dir - Repo directory
 * @param {string|null} currentBranch - Currently checked-out branch
 * @param {string|null} repo - GitHub repo slug (e.g. "owner/repo")
 * @returns {Promise<Array<{ branch: string, local: boolean, hasOpenPr: boolean, prNumber?: number, mergedIntoMain: boolean }>>}
 */
async function getRemoteBranches(dir, currentBranch, repo) {
  const PROTECTED = ['main', 'master']
  try {
    const [remoteRes, mergedRes, localRes, prRes] = await Promise.all([
      // All remote branches on origin
      execAsync('git branch -r --list "origin/*" 2>/dev/null', { cwd: dir, timeout: 5000 }).catch(() => null),
      // Remote branches merged into origin/main
      execAsync('git branch -r --merged origin/main 2>/dev/null', { cwd: dir, timeout: 5000 }).catch(() => null),
      // Local branches (to check if a local tracking branch exists)
      execAsync('git branch 2>/dev/null', { cwd: dir, timeout: 5000 }).catch(() => null),
      // Open PRs from GitHub (if repo is configured)
      repo
        ? execAsync(
            `gh pr list --repo ${repo} --state open --json number,headRefName --limit 100 2>/dev/null`,
            { cwd: dir, timeout: 10000 }
          ).catch(() => null)
        : Promise.resolve(null),
    ])

    const remoteBranches = (remoteRes?.stdout || '').split('\n')
      .map(l => l.trim().replace(/^origin\//, ''))
      .filter(b => b && !PROTECTED.includes(b) && b !== currentBranch && !b.includes('HEAD'))

    const mergedSet = new Set(
      (mergedRes?.stdout || '').split('\n')
        .map(l => l.trim().replace(/^origin\//, ''))
        .filter(Boolean)
    )

    const localSet = new Set(
      (localRes?.stdout || '').split('\n')
        .map(l => l.replace(/^\*?\s+/, '').trim())
        .filter(Boolean)
    )

    // Parse open PRs into a map: branchName → prNumber
    const prMap = new Map()
    if (prRes?.stdout?.trim()) {
      try {
        const prs = JSON.parse(prRes.stdout.trim())
        for (const pr of prs) {
          if (pr.headRefName) prMap.set(pr.headRefName, pr.number)
        }
      } catch {}
    }

    return remoteBranches.map(branch => ({
      branch,
      local: localSet.has(branch),
      hasOpenPr: prMap.has(branch),
      ...(prMap.has(branch) ? { prNumber: prMap.get(branch) } : {}),
      mergedIntoMain: mergedSet.has(branch),
    }))
  } catch {
    return []
  }
}

const ALLOWED_GIT_ACTIONS = ['refresh', 'fetch', 'push', 'create_pr', 'open_pr', 'merge_branch', 'delete_branch', 'delete_remote_branch']

/**
 * Execute a curated git action on the PS repo.
 * @param {string} action - One of: refresh, fetch, push, create_pr, open_pr, merge_branch, delete_branch
 * @param {string} locationPath - Repo path
 * @param {string|null} repo - GitHub repo slug
 * @param {{ targetBranch?: string }} [opts] - Additional options per action
 * @returns {Promise<{ ok: boolean, action: string, output: string, error?: string }>}
 */
export async function executeGitAction(action, locationPath, repo, opts) {
  if (!ALLOWED_GIT_ACTIONS.includes(action)) {
    return { ok: false, action, output: '', error: `Unknown action: ${action}` }
  }
  const dir = locationPath.replace(/^~/, process.env.HOME || '')

  try {
    switch (action) {
      case 'refresh':
        return { ok: true, action, output: 'Status refreshed' }

      case 'fetch': {
        const { stdout, stderr } = await execAsync('git fetch --all --prune 2>&1', { cwd: dir, timeout: 15000 })
        return { ok: true, action, output: (stdout || stderr || 'Fetch complete').trim() }
      }

      case 'push': {
        const branchRes = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd: dir, timeout: 3000 })
        const branch = branchRes.stdout.trim()
        const { stdout, stderr } = await execAsync(
          `git push -u origin ${branch} 2>&1`,
          { cwd: dir, timeout: 20000 }
        )
        return { ok: true, action, output: (stdout || stderr || 'Push complete').trim() }
      }

      case 'create_pr': {
        if (!repo) return { ok: false, action, output: '', error: 'No GitHub repo configured' }
        const branchRes = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd: dir, timeout: 3000 })
        const branch = branchRes.stdout.trim()
        if (branch === 'main') return { ok: false, action, output: '', error: 'Cannot create PR from main branch' }
        // Check if PR already exists
        const existing = await execAsync(
          `gh pr list --repo ${repo} --state open --head "${branch}" --json number --limit 1 2>/dev/null`,
          { cwd: dir, timeout: 5000 }
        ).catch(() => null)
        if (existing?.stdout?.trim()) {
          try {
            const prs = JSON.parse(existing.stdout.trim())
            if (prs.length > 0) return { ok: false, action, output: '', error: `PR already exists: #${prs[0].number}` }
          } catch {}
        }
        const { stdout, stderr } = await execAsync(
          `gh pr create --repo ${repo} --head "${branch}" --fill 2>&1`,
          { cwd: dir, timeout: 20000 }
        )
        return { ok: true, action, output: (stdout || stderr || 'PR created').trim() }
      }

      case 'open_pr':
        return { ok: true, action, output: 'Open PR URL in browser (handled client-side)' }

      case 'merge_branch': {
        // Safety: must not be on main
        const mbBranchRes = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd: dir, timeout: 3000 })
        const mbBranch = mbBranchRes.stdout.trim()
        if (mbBranch === 'main' || mbBranch === 'master') {
          return { ok: false, action, output: '', error: 'Cannot merge: already on main' }
        }
        // Safety: working tree must be clean
        const mbStatus = await execAsync('git status --porcelain 2>/dev/null', { cwd: dir, timeout: 3000 })
        if (mbStatus.stdout.trim()) {
          return { ok: false, action, output: '', error: 'Cannot merge: uncommitted changes present. Commit or stash first.' }
        }
        // Safety: must have upstream and be pushed
        try {
          await execAsync('git rev-parse --abbrev-ref @{upstream}', { cwd: dir, timeout: 3000 })
        } catch {
          return { ok: false, action, output: '', error: 'Cannot merge: branch has no upstream. Push first.' }
        }
        // Fetch latest, then check if local is up-to-date with remote
        await execAsync('git fetch origin 2>&1', { cwd: dir, timeout: 15000 })
        const mbLocalHash = (await execAsync('git rev-parse HEAD', { cwd: dir, timeout: 3000 })).stdout.trim()
        const mbRemoteHash = (await execAsync(`git rev-parse origin/${mbBranch}`, { cwd: dir, timeout: 3000 })).stdout.trim()
        if (mbLocalHash !== mbRemoteHash) {
          return { ok: false, action, output: '', error: 'Cannot merge: local branch differs from remote. Push or pull first.' }
        }
        // Merge workflow: checkout main, pull, merge, push
        const mbSteps = []
        await execAsync('git checkout main 2>&1', { cwd: dir, timeout: 10000 })
        mbSteps.push('Checked out main')
        await execAsync('git pull origin main 2>&1', { cwd: dir, timeout: 15000 })
        mbSteps.push('Pulled latest main')
        await execAsync(`git merge origin/${mbBranch} --no-ff -m "Merge branch '${mbBranch}'" 2>&1`, { cwd: dir, timeout: 15000 })
        mbSteps.push('Merged ' + mbBranch + ' into main')
        await execAsync('git push origin main 2>&1', { cwd: dir, timeout: 20000 })
        mbSteps.push('Pushed main')
        return { ok: true, action, output: mbSteps.join(' → ') }
      }

      case 'delete_branch': {
        // Requires targetBranch parameter (passed via opts)
        const dbTarget = opts?.targetBranch
        if (!dbTarget) {
          return { ok: false, action, output: '', error: 'delete_branch requires a targetBranch parameter' }
        }
        // Safety: never delete main/master
        if (dbTarget === 'main' || dbTarget === 'master') {
          return { ok: false, action, output: '', error: 'Cannot delete main or master branch' }
        }
        // Safety: never delete the currently checked-out branch
        const dbCurrentRes = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd: dir, timeout: 3000 })
        const dbCurrent = dbCurrentRes.stdout.trim()
        if (dbTarget === dbCurrent) {
          return { ok: false, action, output: '', error: 'Cannot delete the currently checked-out branch. Switch to another branch first.' }
        }
        // Safety: target must be merged into main
        await execAsync('git fetch origin 2>&1', { cwd: dir, timeout: 15000 })
        const dbMergedLocal = await execAsync(
          `git branch --merged main 2>/dev/null`,
          { cwd: dir, timeout: 5000 }
        ).catch(() => null)
        const dbMergedRemote = await execAsync(
          `git branch -r --merged origin/main 2>/dev/null`,
          { cwd: dir, timeout: 5000 }
        ).catch(() => null)
        const localMergedList = (dbMergedLocal?.stdout || '').split('\n').map(l => l.replace(/^\*?\s+/, '').trim())
        const remoteMergedList = (dbMergedRemote?.stdout || '').split('\n').map(l => l.trim().replace(/^origin\//, ''))
        const isLocalMerged = localMergedList.includes(dbTarget)
        const isRemoteMerged = remoteMergedList.includes(dbTarget)
        if (!isLocalMerged && !isRemoteMerged) {
          return { ok: false, action, output: '', error: `Cannot delete ${dbTarget}: branch has unmerged commits. Merge first.` }
        }
        // Delete remote branch if it exists (ignore failure)
        const dbSteps = []
        if (isRemoteMerged) {
          await execAsync(`git push origin --delete ${dbTarget} 2>&1`, { cwd: dir, timeout: 15000 }).catch(() => null)
          dbSteps.push('Deleted remote branch')
        }
        // Delete local branch if it exists
        if (isLocalMerged) {
          await execAsync(`git branch -d ${dbTarget} 2>&1`, { cwd: dir, timeout: 5000 })
          dbSteps.push('Deleted local branch ' + dbTarget)
        }
        return { ok: true, action, output: dbSteps.join(' → ') }
      }

      case 'delete_remote_branch': {
        const drbTarget = opts?.targetBranch
        if (!drbTarget) {
          return { ok: false, action, output: '', error: 'delete_remote_branch requires a targetBranch parameter' }
        }
        // Safety: never delete main/master
        if (drbTarget === 'main' || drbTarget === 'master') {
          return { ok: false, action, output: '', error: 'Cannot delete main or master branch' }
        }
        // Fetch latest remote state
        await execAsync('git fetch origin --prune 2>&1', { cwd: dir, timeout: 15000 })
        // Verify the remote branch exists
        const drbRemoteCheck = await execAsync(
          `git branch -r --list "origin/${drbTarget}" 2>/dev/null`,
          { cwd: dir, timeout: 5000 }
        ).catch(() => null)
        if (!drbRemoteCheck?.stdout?.trim()) {
          return { ok: false, action, output: '', error: `Remote branch origin/${drbTarget} not found` }
        }
        // Delete the remote branch
        const { stdout: drbOut, stderr: drbErr } = await execAsync(
          `git push origin --delete ${drbTarget} 2>&1`,
          { cwd: dir, timeout: 15000 }
        )
        return { ok: true, action, output: (drbOut || drbErr || `Deleted remote branch origin/${drbTarget}`).trim() }
      }

      default:
        return { ok: false, action, output: '', error: `Unhandled action: ${action}` }
    }
  } catch (err) {
    return { ok: false, action, output: '', error: err.message }
  }
}

/**
 * Get git status for a project by its location path.
 * @param {string} locationPath
 * @param {string|null} repo - GitHub repo slug (e.g. "owner/repo")
 * @returns {Promise<Object>}
 */
export async function getGitStatus(locationPath, repo) {
  try {
    const dir = locationPath.replace(/^~/, process.env.HOME || '')
    const [branchRes, logRes, statusRes, behindRes, upstreamRes, prRes, allPrsRes] = await Promise.all([
      execAsync('git rev-parse --abbrev-ref HEAD', { cwd: dir, timeout: 3000 }).catch(() => null),
      execAsync('git log -1 --format="%h|||%s|||%ar" 2>/dev/null', { cwd: dir, timeout: 3000 }).catch(() => null),
      execAsync('git status --short 2>/dev/null', { cwd: dir, timeout: 3000 }).catch(() => null),
      execAsync('git fetch --quiet 2>/dev/null; echo "$(git rev-list --count HEAD..origin/main 2>/dev/null || echo 0)|||$(git rev-list --count origin/main..HEAD 2>/dev/null || echo 0)"', { cwd: dir, timeout: 6000 }).catch(() => null),
      execAsync('git rev-parse --abbrev-ref @{upstream} 2>/dev/null && echo "$(git rev-list --count @{upstream}..HEAD 2>/dev/null || echo 0)|||$(git rev-list --count HEAD..@{upstream} 2>/dev/null || echo 0)"', { cwd: dir, timeout: 4000 }).catch(() => null),
      repo
        ? execAsync(`gh pr list --repo ${repo} --state open --json number,title,url --head "$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" --limit 1 2>/dev/null`, { cwd: dir, timeout: 5000 }).catch(() => null)
        : Promise.resolve(null),
      repo
        ? execAsync(`gh pr list --repo ${repo} --state open --json number,title,url --limit 5 2>/dev/null`, { cwd: dir, timeout: 5000 }).catch(() => null)
        : Promise.resolve(null),
    ])
    const branch = branchRes?.stdout?.trim() || null
    const logParts = logRes?.stdout?.trim().split('|||') || []
    const lastCommitHash = logParts[0] || null
    const lastCommitMessage = logParts[1] || null
    const lastCommitAge = logParts[2] || null
    const uncommitted = (statusRes?.stdout?.trim() || '').split('\n').filter(Boolean).length
    const behindParts = (behindRes?.stdout?.trim() || '0|||0').split('|||')
    const behindBy = parseInt(behindParts[0] || '0', 10) || 0
    const aheadBy = parseInt(behindParts[1] || '0', 10) || 0

    let upstreamDiverged = false
    if (upstreamRes?.stdout) {
      const lines = upstreamRes.stdout.trim().split('\n')
      const counts = (lines[lines.length - 1] || '0|||0').split('|||')
      const aheadOfUpstream = parseInt(counts[0] || '0', 10) || 0
      const behindUpstream = parseInt(counts[1] || '0', 10) || 0
      upstreamDiverged = aheadOfUpstream > 0 || behindUpstream > 0
    }

    let branchPR = null
    if (prRes?.stdout) {
      try {
        const prs = JSON.parse(prRes.stdout.trim())
        if (prs.length > 0) branchPR = prs[0]
      } catch {}
    }

    let openPRs = []
    if (allPrsRes?.stdout) {
      try {
        openPRs = JSON.parse(allPrsRes.stdout.trim())
      } catch {}
    }

    return { branch, lastCommitHash, lastCommitMessage, lastCommitAge, uncommitted, behindBy, aheadBy, upstreamDiverged, branchPR, openPRs, error: null }
  } catch (err) {
    return { branch: null, lastCommitHash: null, lastCommitMessage: null, lastCommitAge: null, uncommitted: 0, behindBy: 0, aheadBy: 0, upstreamDiverged: false, branchPR: null, openPRs: [], error: err.message }
  }
}
