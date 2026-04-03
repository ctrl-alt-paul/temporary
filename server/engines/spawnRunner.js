/**
 * @module spawnRunner
 * Shared spawn runner with timeout, stall detection, abort handling, and output buffering.
 * Used by both spawnCliEngine and spawnCliChatStream.
 */
import { spawn } from 'node:child_process'

/** Default hard timeout: 10 minutes */
export const DEFAULT_HARD_TIMEOUT_MS = 600_000
/** Stall warning threshold: 90s no output */
export const STALL_WARN_MS = 90_000
/** Stall kill threshold: 180s no output */
export const STALL_KILL_MS = 180_000

/**
 * Spawn a CLI process with timeout, stall detection, abort handling, and output buffering.
 *
 * @param {string} command - CLI command name
 * @param {string[]} args - Argument array
 * @param {Object} options
 * @param {string} options.cwd - Working directory
 * @param {number} [options.timeout] - Hard timeout in ms
 * @param {AbortController} [options.abortController] - For cancellation
 * @param {function} [options.onStdout] - Per-chunk stdout handler
 * @param {function} [options.onStderr] - Per-chunk stderr handler
 * @param {boolean} [options.disableStallDetection] - Skip stall detection (CLI engines buffer stdout)
 * @param {function} [options.onProgress] - Progress callback for stall warnings
 * @returns {Promise<{ stdout: string, stderr: string, exitCode: number|null, timedOut: boolean, aborted: boolean }>}
 */
export function spawnWithMonitoring(command, args, {
  cwd,
  timeout = DEFAULT_HARD_TIMEOUT_MS,
  abortController = null,
  onStdout = null,
  onStderr = null,
  disableStallDetection = true,
  onProgress = null,
} = {}) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let lastDataTime = Date.now()
    let stallWarnTimer = null
    let stallKillTimer = null
    let hardTimer = null
    let resolved = false
    let aborted = false
    let timedOut = false

    const finish = (result) => {
      if (resolved) return
      resolved = true
      clearTimeout(stallWarnTimer)
      clearTimeout(stallKillTimer)
      clearTimeout(hardTimer)
      resolve(result)
    }

    const child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    })

    // Abort handling
    if (abortController) {
      const onAbort = () => {
        aborted = true
        child.kill('SIGTERM')
        setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
        finish({ stdout, stderr, exitCode: null, timedOut: false, aborted: true })
      }
      if (abortController.signal.aborted) {
        child.kill('SIGTERM')
        finish({ stdout, stderr, exitCode: null, timedOut: false, aborted: true })
        return
      }
      abortController.signal.addEventListener('abort', onAbort, { once: true })
    }

    // Hard timeout
    hardTimer = setTimeout(() => {
      timedOut = true
      if (onProgress) onProgress('warning', 'Engine timed out — checking for partial work...')
      child.kill('SIGTERM')
      setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
    }, timeout)

    // Stall detection
    const resetStallTimers = () => {
      lastDataTime = Date.now()
      if (disableStallDetection) return
      clearTimeout(stallWarnTimer)
      clearTimeout(stallKillTimer)
      stallWarnTimer = setTimeout(() => {
        if (onProgress) onProgress('warning', 'No output for 90s — engine may be stalled...')
      }, STALL_WARN_MS)
      stallKillTimer = setTimeout(() => {
        if (onProgress) onProgress('warning', 'Engine stalled (180s no output) — killing process...')
        child.kill('SIGTERM')
        setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 5000)
      }, STALL_KILL_MS)
    }
    resetStallTimers()

    child.stdout.on('data', (data) => {
      const chunk = data.toString()
      stdout += chunk
      resetStallTimers()
      if (onStdout) onStdout(chunk)
    })

    child.stderr.on('data', (data) => {
      const chunk = data.toString()
      stderr += chunk
      resetStallTimers()
      if (onStderr) onStderr(chunk)
    })

    child.on('error', (err) => {
      finish({ stdout, stderr: stderr + `\nFailed to spawn ${command}: ${err.message}`, exitCode: null, timedOut: false, aborted: false })
    })

    child.on('close', (code) => {
      finish({ stdout, stderr, exitCode: code, timedOut, aborted })
    })
  })
}
