/**
 * Scan Execution Engine — orchestrates search → LLM analysis → proposal creation.
 *
 * Entry point: executeScan(scanRunId) — called with a queued scan_runs row.
 * Supports three modes: open, competitive, feature.
 *
 * Query generation is delegated to scanQueryBuilder.js.
 */

import { randomUUID } from 'node:crypto'
import * as scanRunRepo from '../repos/scanRunRepo.js'
import * as proposalRepo from '../repos/proposalRepo.js'
import * as projectRepo from '../repos/projectRepo.js'
import * as briefRepo from '../repos/briefRepo.js'
import { createConversation } from './llmConversation.js'
import {
  buildOpenScanPrompt,
  buildOpenScanDeepPrompt,
  buildCompetitiveScanPrompt,
  buildFeatureScanPrompt,
  PROPOSAL_EXAMPLE,
} from '../prompts/scanPrompts.js'
import {
  buildOpenScanResults,
  buildOpenScanDeepResults,
  buildCompetitiveScanResults,
  buildFeatureScanResults,
  countOpenScanQueries,
  countDeepQueries,
  countCompetitiveScanQueries,
  extractDomainKeywords,
} from './scanQueryBuilder.js'
import { getStatus as getSchedulerStatus } from './scanScheduler.js'
import { recordScanEvidence } from './osEvidenceWriter.js'

const BRAVE_COST_PER_QUERY = 0.005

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

  scanRunRepo.updateFields(scanRunId, { status: 'running', started_at: new Date().toISOString() })

  let config
  try {
    config = JSON.parse(run.config_json)
  } catch {
    failRun(scanRunId, 'Invalid config_json — could not parse')
    return
  }

  const model = run.model_used || config.model || null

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

    scanRunRepo.updateFields(scanRunId, {
      status: 'completed',
      completed_at: new Date().toISOString(),
      proposals_created: result.proposalsCreated,
      result_summary: result.summary,
    })

    // Phase 5 — canonical evidence for a completed scan run.
    recordScanEvidence(scanRunId)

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

  // Step 1: Multi-source search
  const allResults = await buildOpenScanResults(config)
  trackSearchCost(scanRunId, countOpenScanQueries(config))

  if (isEmptyResults(allResults)) {
    return { proposalsCreated: 0, summary: 'No search results found' }
  }

  // Step 2: LLM analysis with validation gate
  const prompt = buildOpenScanPrompt(sectors, allResults, config)
  const sessionKey = `scan:open:${scanRunId}`
  const conversation = createConversation(sessionKey, model)
  const llmResult = await conversation.send(prompt, {
    validate: validateProposalArray,
    label: `Discovery: Open Scan — ${sectors.join(', ')}`,
    expectedSchema: PROPOSAL_EXAMPLE,
  })
  trackLlmCost(scanRunId, conversation.getUsage())

  // Step 3: Parse and merge
  let proposals = llmResult.data || []
  // Wrap single object in array
  if (proposals && !Array.isArray(proposals)) proposals = [proposals]
  if (proposals.length === 0) {
    return { proposalsCreated: 0, summary: 'LLM returned no valid proposals' }
  }
  if (llmResult.errors.length > 0) {
    console.warn(`[scanExecution] Open scan: ${llmResult.errors.join('; ')} (retries: ${llmResult.retries})`)
  }
  proposals = smartMerge(proposals)

  // Step 4: Deep pass (if requested)
  if (depth === 'deep' && proposals.length > 0) {
    proposals = await runOpenScanDeep(sectors, proposals, scanRunId, model)
  }

  // Step 5: Cap and save
  proposals = proposals.slice(0, maxProposals)
  const created = saveProposals(proposals, scanRunId, 'open_scan', model)

  return {
    proposalsCreated: created,
    summary: `Found ${created} opportunities across ${sectors.length} sector(s). Top signal: ${proposals[0]?.title || 'N/A'}`,
  }
}

async function runOpenScanDeep(sectors, initialProposals, scanRunId, model) {
  const topSignals = initialProposals
    .sort((a, b) => strengthRank(b.signal_strength) - strengthRank(a.signal_strength))
    .slice(0, 3)

  const deepResults = await buildOpenScanDeepResults(topSignals)
  trackSearchCost(scanRunId, countDeepQueries(topSignals.length))

  if (isEmptyResults(deepResults)) return initialProposals

  const prompt = buildOpenScanDeepPrompt(sectors, initialProposals, deepResults)
  const sessionKey = `scan:open-deep:${scanRunId}`
  const topTopic = topSignals[0]?.title || 'signals'
  const conversation = createConversation(sessionKey, model)
  const llmResult = await conversation.send(prompt, {
    validate: validateProposalArray,
    label: `Discovery: Deep Analysis — ${topTopic}`,
    expectedSchema: PROPOSAL_EXAMPLE,
  })
  trackLlmCost(scanRunId, conversation.getUsage())

  if (llmResult.errors.length > 0) {
    console.warn(`[scanExecution] Deep pass: ${llmResult.errors.join('; ')} (retries: ${llmResult.retries})`)
  }

  const enriched = llmResult.data || []
  return enriched.length > 0 ? enriched : initialProposals
}

// ─── Competitive Scan ────────────────────────────────────────────────────────

async function runCompetitiveScan(config, scanRunId, model) {
  const competitors = config.competitors || []
  if (competitors.length === 0) throw new Error('Competitive scan requires at least one competitor')

  // Step 1: Multi-source search
  const allResults = await buildCompetitiveScanResults(config)
  trackSearchCost(scanRunId, countCompetitiveScanQueries(config))

  if (isEmptyResults(allResults)) {
    return { proposalsCreated: 0, summary: 'No search results found' }
  }

  // Step 2: LLM analysis with validation gate
  const compNames = competitors.map(c => typeof c === 'string' ? c : c.name)
  const prompt = buildCompetitiveScanPrompt(compNames, config.category, allResults)
  const sessionKey = `scan:competitive:${scanRunId}`
  const conversation = createConversation(sessionKey, model)
  const llmResult = await conversation.send(prompt, {
    validate: validateProposalArray,
    label: `Discovery: Competitive — ${compNames.join(', ')}`,
    expectedSchema: PROPOSAL_EXAMPLE,
  })
  trackLlmCost(scanRunId, conversation.getUsage())

  // Step 3: Parse and save
  let proposals = llmResult.data || []
  if (proposals && !Array.isArray(proposals)) proposals = [proposals]
  if (llmResult.errors.length > 0) {
    console.warn(`[scanExecution] Competitive scan: ${llmResult.errors.join('; ')} (retries: ${llmResult.retries})`)
  }
  proposals = smartMerge(proposals)

  if (config.target_project_id) {
    for (const p of proposals) p.target_project_id = config.target_project_id
  }

  const created = saveProposals(proposals, scanRunId, 'competitive_scan', model)

  return {
    proposalsCreated: created,
    summary: `Found ${created} opportunities from ${compNames.length} competitor(s). Top signal: ${proposals[0]?.title || 'N/A'}`,
  }
}

// ─── Feature Scan ────────────────────────────────────────────────────────────

async function runFeatureScan(config, scanRunId, model) {
  const projectId = config.project_id
  if (!projectId) throw new Error('Feature scan requires project_id')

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

  // Multi-source search
  const allResults = await buildFeatureScanResults(config, projectContext, briefContent)
  // Rough query count estimate (not exact, but close enough for cost tracking)
  const domainKeywords = extractDomainKeywords(projectContext)
  const braveQueryEstimate = domainKeywords ? 6 : 3
  trackSearchCost(scanRunId, braveQueryEstimate)

  if (isEmptyResults(allResults)) {
    return { proposalsCreated: 0, summary: 'No search results found' }
  }

  // LLM analysis with validation gate
  const prompt = buildFeatureScanPrompt(projectContext, allResults)
  const sessionKey = `scan:feature:${scanRunId}`
  const conversation = createConversation(sessionKey, model)
  const llmResult = await conversation.send(prompt, {
    validate: validateProposalArray,
    label: `Discovery: Feature Scan — ${project.name}`,
    expectedSchema: PROPOSAL_EXAMPLE,
  })
  trackLlmCost(scanRunId, conversation.getUsage())

  // Parse and save — always tagged to project
  let proposals = llmResult.data || []
  if (proposals && !Array.isArray(proposals)) proposals = [proposals]
  if (llmResult.errors.length > 0) {
    console.warn(`[scanExecution] Feature scan: ${llmResult.errors.join('; ')} (retries: ${llmResult.retries})`)
  }
  proposals = smartMerge(proposals)

  for (const p of proposals) {
    p.target_project_id = projectId
    if (!['feature', 'improvement'].includes(p.type)) p.type = 'feature'
  }

  const created = saveProposals(proposals, scanRunId, 'feature_scan', model)

  return {
    proposalsCreated: created,
    summary: `Found ${created} feature opportunities for ${project.name}. Top signal: ${proposals[0]?.title || 'N/A'}`,
  }
}

// ─── Smart Merge ─────────────────────────────────────────────────────────────

/**
 * Merge similar proposals before saving. Groups by title word overlap > 60%.
 */
export function smartMerge(proposals) {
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
  const primary = group.reduce((best, p) =>
    (p.summary || '').length > (best.summary || '').length ? p : best
  , group[0])

  const allEvidence = group.flatMap(p => p.evidence || [])

  let strength = primary.signal_strength || 'moderate'
  if (group.some(p => p.signal_strength === 'strong') || allEvidence.length >= 8) {
    strength = 'strong'
  } else if (allEvidence.length >= 4 && strength === 'weak') {
    strength = 'moderate'
  }

  return { ...primary, evidence: allEvidence, signal_strength: strength }
}

// ─── Proposal Persistence ────────────────────────────────────────────────────

export function saveProposals(proposals, scanRunId, source, model = null) {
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
        model_used: model || null,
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

/** Set LLM cost from cumulative conversation usage (absolute totals). */
function trackLlmCost(scanRunId, usage) {
  const run = scanRunRepo.findById(scanRunId)
  if (!run) return
  const inputTokens = usage?.prompt_tokens || 0
  const outputTokens = usage?.completion_tokens || 0
  const tokenCost = inputTokens * 3 / 1_000_000 + outputTokens * 15 / 1_000_000
  const searchCost = (run.cost_usd || 0) - ((run.tokens_input || 0) * 3 / 1_000_000 + (run.tokens_output || 0) * 15 / 1_000_000)
  scanRunRepo.updateFields(scanRunId, {
    tokens_input: inputTokens,
    tokens_output: outputTokens,
    cost_usd: Math.max(0, searchCost) + tokenCost,
  })
}

// ─── Auto-Escalation ────────────────────────────────────────────────────────

async function maybeAutoEscalate(run, config, scanRunId) {
  try {
    if (run.depth === 'deep') return

    const schedulerStatus = getSchedulerStatus()
    if (schedulerStatus.monthlySpend >= schedulerStatus.monthlyBudget) {
      console.log('[scanExecution] Auto-escalation skipped — monthly budget exceeded')
      return
    }

    const proposals = proposalRepo.listAll({ status: 'pending' })
    const strongFromThisScan = proposals.filter(
      p => p.scan_run_id === scanRunId && p.signal_strength === 'strong'
    )

    if (strongFromThisScan.length === 0) return

    console.log(`[scanExecution] Auto-escalation: ${strongFromThisScan.length} strong signal(s) found, triggering deep scan`)

    const { createAndExecuteScan } = await import('./scanRunService.js')
    createAndExecuteScan(run.mode, 'deep', config, 'auto_escalation')
  } catch (err) {
    console.error('[scanExecution] Auto-escalation error:', err.message)
  }
}

// ─── Proposal Validator ─────────────────────────────────────────────────────

/** Validate that LLM returned a non-empty array of proposals with required fields. */
export function validateProposalArray(data) {
  const errors = []
  if (!Array.isArray(data)) {
    errors.push('Response must be a JSON array of proposals')
    return { valid: false, errors }
  }
  if (data.length === 0) {
    errors.push('Array is empty — expected at least 1 proposal')
    return { valid: false, errors }
  }
  for (let i = 0; i < data.length; i++) {
    if (!data[i].title) errors.push(`Proposal ${i}: missing "title"`)
    if (!data[i].summary) errors.push(`Proposal ${i}: missing "summary"`)
    if (!data[i].type) errors.push(`Proposal ${i}: missing "type"`)
  }
  return { valid: errors.length === 0, errors }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function failRun(scanRunId, errorMessage) {
  scanRunRepo.updateFields(scanRunId, {
    status: 'failed',
    error: errorMessage,
    completed_at: new Date().toISOString(),
  })
  // Phase 5 — record the failed run so it still lands in the canonical layer.
  recordScanEvidence(scanRunId)
}

export function parseProposalsJson(text) {
  if (!text) return []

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

function isEmptyResults(results) {
  return Object.values(results).every(arr => arr.length === 0)
}

const VALID_TYPES = new Set(['new_product', 'market_gap', 'feature', 'improvement'])
export function validateType(type) {
  return VALID_TYPES.has(type) ? type : 'market_gap'
}

const VALID_STRENGTHS = new Set(['weak', 'moderate', 'strong'])
export function validateStrength(strength) {
  return VALID_STRENGTHS.has(strength) ? strength : 'moderate'
}

const VALID_RECOMMENDATIONS = new Set(['explore', 'build', 'watch', 'skip'])
export function validateRecommendation(rec) {
  return VALID_RECOMMENDATIONS.has(rec) ? rec : null
}

const VALID_EFFORTS = new Set(['small', 'medium', 'large'])
export function validateEffort(effort) {
  return VALID_EFFORTS.has(effort) ? effort : null
}
