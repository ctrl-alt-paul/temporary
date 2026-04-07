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
