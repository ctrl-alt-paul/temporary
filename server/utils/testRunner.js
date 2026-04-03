/**
 * @module server/utils/testRunner
 * Project test command runner — simple exec wrapper for running test suites.
 * Extracted from cliEngineService.js (R33).
 */
import { exec } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(exec)

export const TEST_TIMEOUT_MS = 60_000  // 60s for test command

/**
 * Run a project's test command and return stdout/stderr.
 * Simple child_process.exec wrapper — not a full CLI engine spawn.
 *
 * @param {string} projectPath - Project directory
 * @param {string} testCommand - Test command to run (e.g., 'npm test')
 * @param {number} timeoutMs - Timeout (default 60s)
 * @returns {Promise<string>} Combined stdout + stderr output
 */
export async function runProjectTests(projectPath, testCommand, timeoutMs = TEST_TIMEOUT_MS) {
  try {
    const { stdout, stderr } = await execAsync(testCommand, {
      cwd: projectPath,
      timeout: timeoutMs,
      env: { ...process.env, CI: '1', NO_COLOR: '1' },
    })
    return (stdout || '') + (stderr ? '\nSTDERR:\n' + stderr : '')
  } catch (err) {
    // exec throws on non-zero exit — still useful output
    return (err.stdout || '') + (err.stderr ? '\nSTDERR:\n' + err.stderr : '') + `\nExit code: ${err.code || 'unknown'}`
  }
}
