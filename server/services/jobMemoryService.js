/**
 * Job Memory Service — persistent memory files for scheduled general jobs.
 *
 * Memory files live outside the Mission Control repo at:
 *   ~/.openclaw/workspace/context/openclaw/scheduled-job-memory/<jobId>.md
 *
 * @module server/services/jobMemoryService
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

// ─── Constants ──────────────────────────────────────────────────────────────

const MEMORY_DIR = join(homedir(), '.openclaw', 'workspace', 'context', 'openclaw', 'scheduled-job-memory')

const STUB_TEMPLATE = `---
status: not_yet_run
---

context:

last_output:

agent_notes:
`

// ─── Helpers ────────────────────────────────────────────────────────────────

function ensureDir() {
  if (!existsSync(MEMORY_DIR)) {
    mkdirSync(MEMORY_DIR, { recursive: true })
  }
}

/** Return the absolute path for a job's memory file. */
export function getMemoryPath(jobId) {
  return join(MEMORY_DIR, `${jobId}.md`)
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Ensure the memory file exists for a job. Creates a stub if missing.
 * @returns {string} The absolute path to the memory file.
 */
export function ensureMemoryFile(jobId) {
  ensureDir()
  const filePath = getMemoryPath(jobId)
  if (!existsSync(filePath)) {
    writeFileSync(filePath, STUB_TEMPLATE, 'utf-8')
  }
  return filePath
}

/**
 * Read the memory file contents for a job.
 * @returns {{ exists: boolean, content: string | null, path: string }}
 */
export function readMemory(jobId) {
  const filePath = getMemoryPath(jobId)
  if (!existsSync(filePath)) {
    return { exists: false, content: null, path: filePath }
  }
  return { exists: true, content: readFileSync(filePath, 'utf-8'), path: filePath }
}

/**
 * Delete the memory file for a job (cleanup).
 * @returns {boolean} Whether a file was deleted.
 */
export function deleteMemory(jobId) {
  const filePath = getMemoryPath(jobId)
  if (!existsSync(filePath)) return false
  unlinkSync(filePath)
  return true
}
