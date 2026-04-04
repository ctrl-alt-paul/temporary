/**
 * Scan Execution Engine — orchestrates search → LLM analysis → proposal creation.
 *
 * Entry point: executeScan(scanRunId) — called with a queued scan_runs row.
 * Supports three modes: open, competitive, feature.
 */

import { randomUUID } from 'node:crypto'
import * as scanRunRepo from '../repos/scanRunRepo.js'
import * as proposalRepo from '../repos/proposalRepo.js'
import * as projectRepo from '../repos/projectRepo.js'
import * as briefRepo from '../repos/briefRepo.js'
import { braveBatchSearch } from './braveSearchService.js'
import { sendAndStream } from './gatewayHttpClient.js'
import {
  buildOpenScanPrompt,
  buildOpenScanDeepPrompt,
  buildCompetitiveScanPrompt,
  buildFeatureScanPrompt,
} from '../prompts/scanPrompts.js'
import { getStatus as getSchedulerStatus } from './scanScheduler.js'

const BRAVE_COST_PER_QUERY = 0.005 // estimated $/query

// ─── Main Entry Point ────────────────────────────────────────────────────────

/**
 * Execute a scan run. The scan_runs row must already exist with status='queued'.
 * This runs asynchronously — call it with fire-and-forget from the route.
 */
export async function executeScan(scanRunId) {
  const run = scanRunRepo.findById(scanRunId)
  if (!run) {
    console.error(`[scanExecution] Scan run ${scanRunId} not found`)
    return
  }
  if (run.status !== 'queued') {
    console.error(`[scanExecution] Scan run ${scanRunId} has status ${run.status}, expected queued`)
    return
  }

  // Mark as running
  const now = new Date().toISOString()
  scanRunRepo.updateFields(scanRunId, { status: 'running', started_at: now })

  // Resolve model from scan_runs row (may be null for gateway default)
  const model = run.model_used || null

  let config
  try {
    config = JSON.parse(run.config_json)
  } catch {
    failRun(scanRunId, 'Invalid config_json — could not parse')
    return
  }

  try {
    let result
    switch (run.mode) {
      case 'open':
        result = await runOpenScan(config, scanRunId, run.depth || 'quick', model)
        break
      case 'competitive':
        result = await runCompetitiveScan(config, scanRunId, model)
        break
      case 'feature':
        result = await runFeatureScan(config, scanRunId, model)
        break
      default:
        failRun(scanRunId, `Unknown scan mode: ${run.mode}`)
        return
    }

    // Complete the run
    const completedAt = new Date().toISOString()
    scanRunRepo.updateFields(scanRunId, {
      status: 'completed',
      completed_at: completedAt,
      proposals_created: result.proposalsCreated,
      result_summary: result.summary,
    })

    // Auto-escalation: if this was a quick scan with strong signals, trigger a deep scan
    maybeAutoEscalate(run, config, scanRunId)
  } catch (err) {
    console.error(`[scanExecution] Scan ${scanRunId} failed:`, err)
    failRun(scanRunId, err.message || 'Unknown error')
  }
}

// ─── Open Scan ───────────────────────────────────────────────────────────────

async function runOpenScan(config, scanRunId, depth, model) {
  const sectors = config.sectors || []
  if (sectors.length === 0) throw new Error('Open scan requires at least one sector')
  const maxProposals = config.max_proposals_per_run || 20

  // Step 1: Generate search queries
  const queries = []
  for (const sector of sectors) {
    queries.push(
      `${sector} pain points 2026`,
      `${sector} complaints reddit`,
      `${sector} I wish there was`,
      `${sector} gaps market opportunity`,
    )
  }

  // Step 2: Search
  const searchResults = await braveBatchSearch(queries)
  trackSearchCost(scanRunId, queries.length)

  if (searchResults.length === 0) {
    return { proposalsCreated: 0, summary: 'No search results found' }
  }

  // Step 3: LLM analysis
  const prompt = buildOpenScanPrompt(sectors, searchResults)
  const sessionKey = `scan:open:${scanRunId}:${Date.now()}`
  const llmResult = await sendAndStream(sessionKey, prompt, { model })
  trackLlmCost(scanRunId, llmResult.usage)

  if (llmResult.error) throw new Error(`LLM error: ${llmResult.error}`)

  // Step 4: Parse proposals
  let proposals = parseProposalsJson(llmResult.text)
  if (proposals.length === 0) {
    return { proposalsCreated: 0, summary: 'LLM returned no valid proposals' }
  }

  // Step 5: Smart merge
  proposals = smartMerge(proposals)

  // Step 6: Deep pass (if requested)
  if (depth === 'deep' && proposals.length > 0) {
    proposals = await runOpenScanDeep(sectors, proposals, scanRunId, model)
  }

  // Step 7: Cap and save
  proposals = proposals.slice(0, maxProposals)
  const created = saveProposals(proposals, scanRunId, 'open_scan')

  return {
    proposalsCreated: created,
    summary: `Found ${created} opportunities across ${sectors.length} sector(s). Top signal: ${proposals[0]?.title || 'N/A'}`,
  }
}

async function runOpenScanDeep(sectors, initialProposals, scanRunId, model) {
  // Take top 3 signals for follow-up
  const topSignals = initialProposals
    .sort((a, b) => strengthRank(b.signal_strength) - strengthRank(a.signal_strength))
    .slice(0, 3)

  const followUpQueries = []
  for (const signal of topSignals) {
    const topic = signal.title
    followUpQueries.push(
      `${topic} competitors pricing`,
      `${topic} existing solutions comparison`,
      `${topic} product hunt similar`,
    )
  }

  const followUpResults = await braveBatchSearch(followUpQueries)
  trackSearchCost(scanRunId, followUpQueries.length)

  if (followUpResults.length === 0) return initialProposals

  // Second LLM pass
  const prompt = buildOpenScanDeepPrompt(sectors, initialProposals, followUpResults)
  const sessionKey = `scan:open-deep:${scanRunId}:${Date.now()}`
  const llmResult = await sendAndStream(sessionKey, prompt, { model })
  trackLlmCost(scanRunId, llmResult.usage)

  if (llmResult.error) {
    console.error(`[scanExecution] Deep pass LLM error: ${llmResult.error}`)
    return initialProposals // Fall back to quick results
  }

  const enriched = parseProposalsJson(llmResult.text)
  return enriched.length > 0 ? enriched : initialProposals
}

// ─── Competitive Scan ────────────────────────────────────────────────────────

async function runCompetitiveScan(config, scanRunId, model) {
  const competitors = config.competitors || []
  if (competitors.length === 0) throw new Error('Competitive scan requires at least one competitor')

  // Step 1: Generate queries
  const queries = []
  for (const competitor of competitors) {
    queries.push(
      `${competitor} complaints`,
      `${competitor} alternatives better`,
      `${competitor} vs`,
      `${competitor} missing features reddit`,
    )
  }

  // Step 2: Search
  const searchResults = await braveBatchSearch(queries)
  trackSearchCost(scanRunId, queries.length)

  if (searchResults.length === 0) {
    return { proposalsCreated: 0, summary: 'No search results found' }
  }

  // Step 3: LLM analysis
  const prompt = buildCompetitiveScanPrompt(competitors, config.category, searchResults)
  const sessionKey = `scan:competitive:${scanRunId}:${Date.now()}`
  const llmResult = await sendAndStream(sessionKey, prompt, { model })
  trackLlmCost(scanRunId, llmResult.usage)

  if (llmResult.error) throw new Error(`LLM error: ${llmResult.error}`)

  // Step 4: Parse and save
  let proposals = parseProposalsJson(llmResult.text)
  proposals = smartMerge(proposals)

  // Tag with target project if specified
  if (config.target_project_id) {
    for (const p of proposals) {
      p.target_project_id = config.target_project_id
    }
  }

  const created = saveProposals(proposals, scanRunId, 'competitive_scan')

  return {
    proposalsCreated: created,
    summary: `Found ${created} opportunities from ${competitors.length} competitor(s). Top signal: ${proposals[0]?.title || 'N/A'}`,
  }
}

// ─── Feature Scan ────────────────────────────────────────────────────────────

async function runFeatureScan(config, scanRunId, model) {
  const projectId = config.project_id
  if (!projectId) throw new Error('Feature scan requires project_id')

  // Step 1: Load project context
  const project = projectRepo.findById(projectId)
  if (!project) throw new Error(`Project ${projectId} not found`)

  const brief = briefRepo.findLatestByProjectId(projectId)
  let briefContent = {}
  if (brief?.content_json) {
    try { briefContent = JSON.parse(brief.content_json) } catch { /* skip */ }
  }

  const projectContext = {
    name: project.name,
    description: briefContent.description || project.description || '',
    domain: briefContent.problem || '',
    techStack: briefContent.techStack || project.tech_stack || '',
    features: formatFeatures(briefContent.features),
    competitors: Array.isArray(briefContent.constraints)
      ? briefContent.constraints.map(c => typeof c === 'string' ? c : c.text).join(', ')
      : '',
  }

  // Step 2: Generate search queries based on domain, category, and competitors — NOT the project name
  // Private/unreleased apps won't have web results, so we search by what the app does and who it competes with
  const queries = []

  // Extract meaningful search terms from the brief
  const domainKeywords = extractDomainKeywords(projectContext)
  const competitorNames = extractCompetitors(briefContent)

  // Domain-based queries (what the app does)
  if (domainKeywords) {
    queries.push(
      `${domainKeywords} app features 2026`,
      `${domainKeywords} feature requests reddit`,
      `${domainKeywords} software trends 2026`,
      `${domainKeywords} user complaints`,
    )
  }

  // Competitor-based queries (what rivals offer)
  for (const comp of competitorNames.slice(0, 3)) {
    queries.push(
      `${comp} new features 2026`,
      `${comp} missing features`,
      `${comp} vs alternatives`,
    )
  }

  // Category-level queries if we have the problem domain
  if (projectContext.domain) {
    const category = projectContext.domain.split(/[.,;]/).slice(0, 2).join(' ').trim()
    if (category && category.length > 5) {
      queries.push(`${category} best practices 2026`)
    }
  }

  // Fallback: if nothing useful extracted, use the project name
  if (queries.length === 0) {
    queries.push(
      `${projectContext.name} features`,
      `${projectContext.name} alternatives`,
      `${projectContext.name} review`,
    )
  }

  const searchResults = await braveBatchSearch(queries)
  trackSearchCost(scanRunId, queries.length)

  if (searchResults.length === 0) {
    return { proposalsCreated: 0, summary: 'No search results found' }
  }

  // Step 3: LLM analysis
  const prompt = buildFeatureScanPrompt(projectContext, searchResults)
  const sessionKey = `scan:feature:${scanRunId}:${Date.now()}`
  const llmResult = await sendAndStream(sessionKey, prompt, { model })
  trackLlmCost(scanRunId, llmResult.usage)

  if (llmResult.error) throw new Error(`LLM error: ${llmResult.error}`)

  // Step 4: Parse and save — always tagged to project
  let proposals = parseProposalsJson(llmResult.text)
  proposals = smartMerge(proposals)

  for (const p of proposals) {
    p.target_project_id = projectId
    // Feature scan only produces feature/improvement types
    if (!['feature', 'improvement'].includes(p.type)) {
      p.type = 'feature'
    }
  }

  const created = saveProposals(proposals, scanRunId, 'feature_scan')

  return {
    proposalsCreated: created,
    summary: `Found ${created} feature opportunities for ${project.name}. Top signal: ${proposals[0]?.title || 'N/A'}`,
  }
}


// ─── Feature Scan Helpers ────────────────────────────────────────────────────

/**
 * Extract domain keywords from project context for search queries.
 * Prefers brief description/problem over the project name.
 */
function extractDomainKeywords(ctx) {
  // Try description first — usually the most concise category descriptor
  if (ctx.description) {
    // Take first sentence or first 60 chars, strip fluff words
    const desc = ctx.description.split(/[.!?]/)[0].trim()
    if (desc.length >= 10 && desc.length <= 80) return desc
    if (desc.length > 80) return desc.slice(0, 80).replace(/\s+\S*$/, '')
  }
  // Fall back to domain/problem statement keywords
  if (ctx.domain) {
    const domain = ctx.domain.split(/[.!?]/)[0].trim()
    if (domain.length >= 5 && domain.length <= 80) return domain
  }
  // Last resort: project name (works for public projects)
  return ctx.name || ''
}

/**
 * Extract competitor names from brief content.
 * Looks in constraints, existing_solutions, and competitive notes.
 */
function extractCompetitors(briefContent) {
  const competitors = new Set()

  // From constraints (often has "competitors: X, Y, Z" or similar)
  if (Array.isArray(briefContent.constraints)) {
    for (const c of briefContent.constraints) {
      const text = typeof c === 'string' ? c : c?.text || ''
      // If it looks like a product name (capitalised, short), add it
      const names = text.match(/[A-Z][a-z]+(?:\s[A-Z][a-z]+)*/g) || []
      for (const n of names) {
        if (n.length >= 3 && n.length <= 30) competitors.add(n)
      }
    }
  }

  // From explicit competitors field if present
  if (briefContent.competitors) {
    const list = Array.isArray(briefContent.competitors) ? briefContent.competitors : [briefContent.competitors]
    for (const c of list) {
      if (typeof c === 'string' && c.trim()) competitors.add(c.trim())
    }
  }

  return [...competitors]
}

// ─── Smart Merge ─────────────────────────────────────────────────────────────

/**
 * Merge similar proposals before saving. Groups by title word overlap > 60%.
 */
function smartMerge(proposals) {
  if (proposals.length <= 1) return proposals

  const merged = []
  const used = new Set()

  for (let i = 0; i < proposals.length; i++) {
    if (used.has(i)) continue

    const group = [proposals[i]]
    for (let j = i + 1; j < proposals.length; j++) {
      if (used.has(j)) continue
      if (titleSimilarity(proposals[i].title, proposals[j].title) > 0.6) {
        group.push(proposals[j])
        used.add(j)
      }
    }
    used.add(i)

    if (group.length === 1) {
      merged.push(group[0])
    } else {
      merged.push(mergeGroup(group))
    }
  }

  return merged
}

function titleSimilarity(a, b) {
  const wordsA = new Set(normalizeTitle(a))
  const wordsB = new Set(normalizeTitle(b))
  if (wordsA.size === 0 || wordsB.size === 0) return 0
  let overlap = 0
  for (const w of wordsA) {
    if (wordsB.has(w)) overlap++
  }
  const union = new Set([...wordsA, ...wordsB]).size
  return union > 0 ? overlap / union : 0
}

function normalizeTitle(title) {
  return (title || '').toLowerCase().split(/\W+/).filter(w => w.length > 2)
}

function mergeGroup(group) {
  // Use the longest summary as primary
  const primary = group.reduce((best, p) =>
    (p.summary || '').length > (best.summary || '').length ? p : best
  , group[0])

  // Combine all evidence
  const allEvidence = group.flatMap(p => p.evidence || [])

  // Upgrade signal strength
  let strength = primary.signal_strength || 'moderate'
  if (group.some(p => p.signal_strength === 'strong') || allEvidence.length >= 8) {
    strength = 'strong'
  } else if (allEvidence.length >= 4 && strength === 'weak') {
    strength = 'moderate'
  }

  return {
    ...primary,
    evidence: allEvidence,
    signal_strength: strength,
  }
}

// ─── Proposal Persistence ────────────────────────────────────────────────────

function saveProposals(proposals, scanRunId, source) {
  let created = 0
  const now = new Date().toISOString()

  for (const p of proposals) {
    try {
      const id = randomUUID()
      proposalRepo.create({
        id,
        title: (p.title || 'Untitled Proposal').slice(0, 200),
        type: validateType(p.type),
        status: 'pending',
        source,
        signal_strength: validateStrength(p.signal_strength),
        summary: p.summary || '',
        evidence_json: JSON.stringify(p.evidence || []),
        analysis_json: JSON.stringify(
          p.analysis && typeof p.analysis === 'object'
            ? p.analysis
            : {
                target_users: p.target_users || null,
                existing_solutions: p.existing_solutions || [],
                gap: p.gap || null,
                monetisation_angle: p.monetisation_angle || null,
                risks: p.risks || [],
                suggested_features: p.suggested_features || [],
              }
        ),
        target_project_id: p.target_project_id || null,
        recommendation: validateRecommendation(p.recommendation),
        recommendation_rationale: p.recommendation_rationale || null,
        estimated_effort: validateEffort(p.estimated_effort),
        scan_run_id: scanRunId,
        created_at: now,
      })
      scanRunRepo.incrementProposalCount(scanRunId)
      created++
    } catch (err) {
      console.error(`[scanExecution] Failed to save proposal "${p.title}":`, err.message)
    }
  }

  return created
}

// ─── Cost Tracking ───────────────────────────────────────────────────────────

function trackSearchCost(scanRunId, queryCount) {
  const run = scanRunRepo.findById(scanRunId)
  if (!run) return
  const newCost = (run.cost_usd || 0) + (queryCount * BRAVE_COST_PER_QUERY)
  scanRunRepo.updateFields(scanRunId, { cost_usd: newCost })
}

function trackLlmCost(scanRunId, usage) {
  const run = scanRunRepo.findById(scanRunId)
  if (!run) return
  const inputTokens = (run.tokens_input || 0) + (usage?.prompt_tokens || 0)
  const outputTokens = (run.tokens_output || 0) + (usage?.completion_tokens || 0)
  // Rough cost estimate: $3/M input, $15/M output (Sonnet-class pricing)
  const tokenCost = (usage?.prompt_tokens || 0) * 3 / 1_000_000
    + (usage?.completion_tokens || 0) * 15 / 1_000_000
  const newCost = (run.cost_usd || 0) + tokenCost
  scanRunRepo.updateFields(scanRunId, {
    tokens_input: inputTokens,
    tokens_output: outputTokens,
    cost_usd: newCost,
  })
}

// ─── Auto-Escalation ────────────────────────────────────────────────────────

/**
 * After a quick scan completes, check if any proposals have signal_strength='strong'.
 * If yes and budget allows, automatically trigger a deep scan on the same config.
 */
async function maybeAutoEscalate(run, config, scanRunId) {
  try {
    // Only escalate quick scans
    if (run.depth === 'deep') return

    // Check budget
    const schedulerStatus = getSchedulerStatus()
    if (schedulerStatus.monthlySpend >= schedulerStatus.monthlyBudget) {
      console.log('[scanExecution] Auto-escalation skipped — monthly budget exceeded')
      return
    }

    // Check for strong signals in proposals from this scan
    const proposals = proposalRepo.listAll({ status: 'pending' })
    const strongFromThisScan = proposals.filter(
      p => p.scan_run_id === scanRunId && p.signal_strength === 'strong'
    )

    if (strongFromThisScan.length === 0) return

    console.log(`[scanExecution] Auto-escalation: ${strongFromThisScan.length} strong signal(s) found, triggering deep scan`)

    // Dynamic import to avoid circular dependency at module level
    const { createAndExecuteScan } = await import('./scanRunService.js')
    createAndExecuteScan(run.mode, 'deep', config, 'auto_escalation')
  } catch (err) {
    console.error('[scanExecution] Auto-escalation error:', err.message)
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function failRun(scanRunId, errorMessage) {
  const completedAt = new Date().toISOString()
  scanRunRepo.updateFields(scanRunId, {
    status: 'failed',
    error: errorMessage,
    completed_at: completedAt,
  })
}

function parseProposalsJson(text) {
  if (!text) return []

  // Strip markdown fences if present
  let cleaned = text.trim()
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '')
  }

  try {
    const parsed = JSON.parse(cleaned)
    if (Array.isArray(parsed)) return parsed
    if (parsed && typeof parsed === 'object') return [parsed]
    return []
  } catch {
    // Try to extract JSON array from the text
    const match = cleaned.match(/\[[\s\S]*\]/)
    if (match) {
      try {
        return JSON.parse(match[0])
      } catch { /* fall through */ }
    }
    console.error('[scanExecution] Failed to parse LLM response as JSON')
    return []
  }
}

function formatFeatures(features) {
  if (!features) return 'N/A'
  if (typeof features === 'string') return features
  const parts = []
  if (features.must?.length) parts.push(`Must: ${features.must.join(', ')}`)
  if (features.should?.length) parts.push(`Should: ${features.should.join(', ')}`)
  if (features.could?.length) parts.push(`Could: ${features.could.join(', ')}`)
  return parts.length > 0 ? parts.join('; ') : 'N/A'
}

function strengthRank(strength) {
  return { strong: 3, moderate: 2, weak: 1 }[strength] || 0
}

const VALID_TYPES = new Set(['new_product', 'market_gap', 'feature', 'improvement'])
function validateType(type) {
  return VALID_TYPES.has(type) ? type : 'market_gap'
}

const VALID_STRENGTHS = new Set(['weak', 'moderate', 'strong'])
function validateStrength(strength) {
  return VALID_STRENGTHS.has(strength) ? strength : 'moderate'
}

const VALID_RECOMMENDATIONS = new Set(['explore', 'build', 'watch', 'skip'])
function validateRecommendation(rec) {
  return VALID_RECOMMENDATIONS.has(rec) ? rec : null
}

const VALID_EFFORTS = new Set(['small', 'medium', 'large'])
function validateEffort(effort) {
  return VALID_EFFORTS.has(effort) ? effort : null
}
