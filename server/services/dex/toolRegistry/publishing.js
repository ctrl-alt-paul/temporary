/**
 * @module dex/toolRegistry/publishing
 * Static-site publishing tools. Wraps the here-now CLI so every engine
 * (claude-code / openclaw / codex / cursor) invokes publishing through
 * the toolbelt ledger instead of a direct shell-out with no audit trail.
 *
 * Closes #003 — agents previously shelled out to `here-now` from playbooks
 * which silently failed when the binary wasn't on PATH for the active
 * engine's environment.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, statSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'
import * as settingsService from '../settingsService.js'
import { getProject, resolveProjectPath } from '../../projectService.js'

const realExecFileP = promisify(execFile)

// Test seam — production callers leave this as the real promisified execFile.
// `__test__.setExecFileImpl(fn)` swaps it for tests so we don't need to mock
// node:child_process (vi.mock interception of `node:` specifiers is flaky).
let _execFileImpl = realExecFileP

const HERE_NOW_URL_RE = /https?:\/\/[\w-]+\.here\.now\/[^\s)"]*/

export const PUBLISHING_TOOLS = [
  {
    name: 'publish_static_site',
    capability_group: 'publishing',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'warn',
    description: 'Publish a directory to here.now static hosting. Returns {url, stdout}. Replaces the raw `here-now` CLI invocation scattered across playbooks.',
    validateInput: (input) => {
      const errors = []
      if (!input?.project_id) errors.push('project_id required')
      if (!input?.dir) errors.push('dir required (relative to project root)')
      if (input?.dir && isAbsolute(input.dir)) errors.push('dir must be relative to project root')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => ({
      project_id: input.project_id,
      requested_dir: input.dir,
    }),
    dispatch: async (input) => {
      const proj = getProject(input.project_id)
      if (!proj?.path) throw new Error(`project has no path: ${input.project_id}`)
      const root = resolveProjectPath(proj.path)
      if (!root) throw new Error(`could not resolve project path: ${proj.path}`)
      const abs = resolve(root, input.dir)
      if (abs !== root && !abs.startsWith(root + sep)) {
        throw new Error(`dir escapes project root: ${input.dir}`)
      }
      if (!existsSync(abs) || !statSync(abs).isDirectory()) {
        throw new Error(`dir does not exist or is not a directory: ${abs}`)
      }
      const binary = settingsService.get('publish_static_site.binary', 'here-now')
      const client = input.client || settingsService.get('publish_static_site.default_client', 'openclaw')
      const timeoutSec = Number(settingsService.get('publish_static_site.timeout_sec', 60)) || 60
      const { stdout } = await _execFileImpl(binary, [abs, '--client', client], { timeout: timeoutSec * 1000 })
      const stdoutStr = String(stdout)
      const urlMatch = stdoutStr.match(HERE_NOW_URL_RE)
      if (!urlMatch) {
        throw new Error(`here-now returned no here.now URL. stdout: ${stdoutStr.slice(0, 200)}`)
      }
      const url = urlMatch[0].replace(/[`.,;:!?]+$/, '').replace(/\/+$/, '')
      return { url, stdout: stdoutStr.trim() }
    },
    captureAfter: (output) => (output ? { url: output.url } : null),
    compensating_action: () => ({
      type: 'none',
      reason: 'here.now has no unpublish primitive; publishes are visible on the preview URL immediately',
    }),
  },
]

export const __test__ = {
  setExecFileImpl: (fn) => { _execFileImpl = fn || realExecFileP },
  resetExecFileImpl: () => { _execFileImpl = realExecFileP },
}
