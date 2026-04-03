/**
 * Memory helpers — qmd CLI interaction, workspace path resolution, file listing.
 * Extracted from server/index.js (R29).
 * @module server/services/memoryService
 */

import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { WORKSPACE, BUN_BIN, QMD_SCRIPT, QMD_BIN } from '../config.js'

const execAsync = promisify(execChild)

/**
 * Build a qmd CLI command string.
 * Uses BUN_BIN + QMD_SCRIPT unless QMD_BIN override is set.
 * @param {string} args
 * @returns {string}
 */
export function qmdCmd(args) {
  if (QMD_BIN) return `${QMD_BIN} ${args}`
  return `${BUN_BIN} ${QMD_SCRIPT} ${args}`
}

/**
 * Resolve a relative path within the workspace, rejecting traversal attempts.
 * @param {string} relPath
 * @returns {string} Absolute path
 * @throws {Error} If path escapes workspace
 */
export function resolveWorkspacePath(relPath) {
  const base = resolve(WORKSPACE)
  if (relPath.startsWith('/')) throw new Error('Path outside workspace')
  const target = resolve(join(base, relPath))
  if (!target.startsWith(base + '/') && target !== base) {
    throw new Error('Path outside workspace')
  }
  return target
}

/**
 * Parse qmd status output into a structured object.
 * @param {string} raw
 * @returns {Object}
 */
export function parseQmdStatus(raw) {
  const result = {
    indexPath: null, indexSizeKb: null,
    totalDocs: null, totalVectors: null, lastUpdated: null,
    collections: [], gpu: null, cpuCores: null,
  }
  const lines = raw.split('\n')
  for (const line of lines) {
    const l = line.trim()
    if (l.startsWith('Index:')) result.indexPath = l.replace('Index:', '').trim()
    if (l.startsWith('Size:')) result.indexSizeKb = l.replace('Size:', '').trim()
    if (l.startsWith('Total:')) {
      const m = l.match(/(\d+)/)
      if (m) result.totalDocs = parseInt(m[1], 10)
    }
    if (l.startsWith('Vectors:')) {
      const m = l.match(/(\d+)/)
      if (m) result.totalVectors = parseInt(m[1], 10)
    }
    if (l.startsWith('Updated:')) result.lastUpdated = l.replace('Updated:', '').trim()
    if (l.startsWith('GPU:')) result.gpu = l.replace('GPU:', '').trim()
    if (l.startsWith('CPU:')) result.cpuCores = l.replace('CPU:', '').trim()
  }
  // Parse collections
  const collMatch = raw.match(/Collections\n([\s\S]*?)\n(?:Examples|Models|Device|$)/m)
  if (collMatch) {
    const collLines = collMatch[1].split('\n').filter(l => l.includes('qmd://'))
    for (const cl of collLines) {
      const m = cl.match(/qmd:\/\/([^/]+)/)
      if (m) result.collections.push(m[1])
    }
  }
  return result
}

/**
 * Parse qmd search output into a result array.
 * @param {string} raw
 * @returns {Array<{ uri: string, score: string|null, snippet: string }>}
 */
export function parseQmdSearch(raw) {
  const results = []
  const blocks = raw.split(/\n(?=qmd:\/\/)/)
  for (const block of blocks) {
    const lines = block.trim().split('\n')
    if (!lines[0]) continue
    const pathLine = lines[0].trim()
    const pathMatch = pathLine.match(/^(qmd:\/\/[^\s]+)/)
    if (!pathMatch) continue
    const uri = pathMatch[1]
    const scoreLine = lines.find(l => l.includes('Score:'))
    const score = scoreLine ? scoreLine.replace('Score:', '').trim() : null
    const atIdx = lines.findIndex(l => l.startsWith('@@'))
    const snippet = atIdx >= 0
      ? lines.slice(atIdx + 1).join('\n').trim()
      : lines.slice(1).filter(l => !l.includes('Score:')).join('\n').trim()
    results.push({ uri, score, snippet: snippet.slice(0, 500) })
  }
  return results
}

/**
 * List memory files in the workspace with modification times.
 * @returns {Promise<Array<{ path: string, mtime: string|null, size: number|null }>>}
 */
export async function listMemoryFiles() {
  const QUICK_ACCESS = [
    'MEMORY.md',
    'context/projects.md',
    'context/biz.md',
    'context/ideas.md',
    'context/current-focus.md',
  ]
  const results = []
  for (const rel of QUICK_ACCESS) {
    try {
      const abs = resolveWorkspacePath(rel)
      const s = await stat(abs)
      results.push({ path: rel, mtime: s.mtime.toISOString(), size: s.size })
    } catch {
      results.push({ path: rel, mtime: null, size: null })
    }
  }
  // Daily logs: scan memory/ dir
  try {
    const { stdout } = await execAsync(
      `ls ${join(WORKSPACE, 'memory')}/*.md 2>/dev/null | sort -r | head -30`,
      { timeout: 3000 }
    )
    const logFiles = stdout.trim().split('\n').filter(Boolean)
    for (const abs of logFiles) {
      const rel = abs.replace(WORKSPACE + '/', '')
      if (QUICK_ACCESS.includes(rel)) continue
      try {
        const s = await stat(abs)
        results.push({ path: rel, mtime: s.mtime.toISOString(), size: s.size })
      } catch {
        results.push({ path: rel, mtime: null, size: null })
      }
    }
  } catch {}
  return results
}
