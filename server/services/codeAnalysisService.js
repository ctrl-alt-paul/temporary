/** @module server/services/codeAnalysisService — code analysis via Claude Code plan mode */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { getProject } from './projectService.js'
import { spawnCliEngine } from './cliEngineService.js'
import { getHeadHash } from '../utils/git.js'

const ANALYSIS_CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour
const ANALYSIS_TIMEOUT_MS = 120_000            // 120s hard timeout

/**
 * Run code analysis via Claude Code --mode plan (read-only).
 * Checks cache first; stores result on completion. Reports partial on timeout.
 */
export async function analyseProject(projectId, { query, scope = null }) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')
  if (!project.path) throw new Error('No codebase path set — nothing to analyse.')

  const db = getDb()

  // Normalise scope for cache key (null → '__full__')
  const cacheScope = scope || '__full__'

  // Check cache — same scope within TTL and same commit hash
  let currentHash = null
  try { currentHash = getHeadHash(project.path) } catch { /* no git or no path */ }

  const cached = db.prepare(`
    SELECT * FROM project_analysis_cache
    WHERE project_id = ? AND scope = ?
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId, cacheScope)

  if (cached) {
    const cacheAge = Date.now() - new Date(cached.created_at).getTime()
    const hashMatch = !currentHash || cached.commit_hash === currentHash
    if (cacheAge < ANALYSIS_CACHE_TTL_MS && hashMatch) {
      return { result: cached.result, cached: true, cost_usd: cached.cost_usd, timedOut: false }
    }
  }

  // Build analysis prompt
  const analysisPrompt = scope
    ? `Analyse this codebase. Focus on: ${scope}\n\nQuery: ${query}\n\nProvide a structured analysis covering: architecture, patterns, potential issues, and recommendations.`
    : `Analyse this codebase. Query: ${query}\n\nProvide a structured analysis covering: architecture, patterns, potential issues, and recommendations.`

  // Run Claude Code in plan mode (read-only) with restricted tools
  const abortController = new AbortController()
  const result = await spawnCliEngine('claude-code', {
    projectPath: project.path,
    prompt: analysisPrompt,
    model: null,
    timeout: ANALYSIS_TIMEOUT_MS,
    abortController,
    mode: 'plan',
    allowedTools: 'Read,Bash(find *),Bash(cat *),Bash(grep *)',
  })

  // Handle timeout — report partial findings rather than failing
  const timedOut = !!result.timedOut
  if (result.error && result.error !== 'Aborted' && !timedOut) {
    throw new Error(`Analysis failed: ${result.error}`)
  }

  let analysisResult = result.result || '(no analysis output)'
  if (timedOut && analysisResult !== '(no analysis output)') {
    analysisResult = `(partial — analysis timed out after ${ANALYSIS_TIMEOUT_MS / 1000}s)\n\n${analysisResult}`
  } else if (timedOut) {
    analysisResult = `Analysis timed out after ${ANALYSIS_TIMEOUT_MS / 1000}s with no output. Try a narrower scope.`
  }

  const costUsd = result.cost || null

  // Store in cache (even partial results are useful within the TTL window)
  const cacheId = randomUUID()
  db.prepare(`
    INSERT INTO project_analysis_cache (id, project_id, scope, result, commit_hash, cost_usd, created_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(cacheId, projectId, cacheScope, analysisResult, currentHash, costUsd)

  return { result: analysisResult, cached: false, cost_usd: costUsd, timedOut }
}
