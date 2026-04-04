/**
 * Market Validation Engine — stress-tests proposals, ideas, and projects
 * with real market data via search + conversational LLM analysis.
 *
 * Uses the LLM Conversation Engine (llmConversation.js) for all LLM calls:
 * prompt → parse → validate → retry with corrections if invalid.
 * All passes share ONE session key so the model has full conversation context.
 */

import { randomUUID } from 'node:crypto'
import * as validationReportRepo from '../repos/validationReportRepo.js'
import * as proposalRepo from '../repos/proposalRepo.js'
import * as ideaRepo from '../repos/ideaRepo.js'
import * as canvasRepo from '../repos/canvasRepo.js'
import * as projectRepo from '../repos/projectRepo.js'
import * as briefRepo from '../repos/briefRepo.js'
import { braveBatchSearch } from './braveSearchService.js'
import { createConversation } from './llmConversation.js'
import { NotFoundError } from '../utils/errors.js'
import { createTask } from './taskService.js'
import { VALIDATION_SECTIONS, CHALLENGE_SCHEMA } from './validationSchemas.js'
import {
  buildValidationPreamble,
  buildContextFromProposal,
  buildContextFromIdea,
  buildContextFromProject,
  buildContextFromDescription,
} from '../prompts/validationPrompts.js'

const BRAVE_COST_PER_QUERY = 0.005

// ─── Read Operations ────────────────────────────────────────────────────────

export function getReport(id) {
  const report = validationReportRepo.findById(id)
  if (!report) throw new NotFoundError('ValidationReport', id)
  return report
}

export function getReportForProject(projectId) {
  return validationReportRepo.findByProjectId(projectId) || null
}

export function getReportsForProposal(proposalId) {
  return validationReportRepo.findByProposalId(proposalId) || []
}

export function getReportForProposal(proposalId) {
  const reports = validationReportRepo.findByProposalId(proposalId)
  return reports?.[0] || null
}

export function getReportForIdea(ideaId) {
  const reports = validationReportRepo.findByIdeaId(ideaId)
  return reports?.[0] || null
}

// ─── Trigger Operations ─────────────────────────────────────────────────────

/**
 * Create a report row and fire async validation. Returns the report ID immediately.
 * @param {'proposal'|'idea'|'project'|'standalone'} entryType
 * @param {string} entityId — ID of entity, or description text for standalone
 * @param {'standard'|'deep'} depth
 */
export function runValidation(entryType, entityId, depth = 'standard', model = null) {
  const id = randomUUID()
  const now = new Date().toISOString()

  const fields = {
    id,
    status: 'running',
    depth,
    model_used: model || null,
    created_at: now,
  }

  if (entryType === 'proposal') fields.proposal_id = entityId
  else if (entryType === 'idea') fields.idea_id = entityId
  else if (entryType === 'project') fields.project_id = entityId
  // standalone: no FK

  validationReportRepo.create(fields)

  // Fire-and-forget
  executeValidation(id, entryType, entityId, depth, model).catch(err => {
    console.error(`[marketValidation] Validation ${id} failed:`, err)
    failReport(id, err.message || 'Unknown error')
  })

  return id
}

// ─── Async Execution (Conversational LLM with Validation Gates) ───────────

async function executeValidation(reportId, entryType, entityId, depth, model = null) {
  // Step 1: Gather context
  const context = gatherContext(entryType, entityId)
  const subjectName = extractSubject(context)

  // Step 2: Generate search queries
  const queries = generateSearchQueries(context, depth)

  // Step 3: Search
  const searchResults = await braveBatchSearch(queries)
  trackSearchCost(reportId, queries.length)

  if (searchResults.length === 0) {
    failReport(reportId, 'No search results found — cannot validate without market data')
    return
  }

  // Create conversation — maintains full message history across all passes
  const sessionKey = `validation:${reportId}`
  const conversation = createConversation(sessionKey, model)

  // Build preamble (sent in pass 1 only)
  const preamble = buildValidationPreamble(entryType, context, searchResults)

  // Step 4: Section-by-section LLM analysis with validation gates
  const fullReport = {}

  for (let i = 0; i < VALIDATION_SECTIONS.length; i++) {
    const section = VALIDATION_SECTIONS[i]

    const prompt = i === 0
      ? `${preamble}\n\nNow analyse the data above. Return a JSON object with ONLY these sections: ${section.keys.join(', ')}\n\nHere is an example of the expected format:\n\`\`\`json\n${JSON.stringify(section.example, null, 2)}\n\`\`\`\n\nReturn ONLY valid JSON. No markdown fences, no commentary.`
      : `Good, that section is complete. Now continue your analysis. Return a JSON object with ONLY these sections: ${section.keys.join(', ')}\n\nExpected format:\n\`\`\`json\n${JSON.stringify(section.example, null, 2)}\n\`\`\`\n\nReturn ONLY valid JSON.`

    const result = await conversation.send(prompt, {
      validate: (data) => section.validate(data, entryType),
      label: `Validation: ${subjectName} — ${section.name}`,
      expectedSchema: section.example,
    })

    const usage = conversation.getUsage()
    trackLlmCostFromUsage(reportId, usage)

    if (result.data) {
      Object.assign(fullReport, result.data)
    }
    // Log any issues but continue — partial report > no report
    if (result.errors.length > 0) {
      console.warn(`[validation] Section ${section.name}: ${result.errors.join('; ')} (retries: ${result.retries})`)
    }
  }

  // Step 5: Challenge pass — same conversation, model has all context
  const challengeResult = await conversation.send(
    `Now be the devil's advocate. Challenge your own analysis above. Be sceptical.\n\nReturn a JSON object in this format:\n\`\`\`json\n${JSON.stringify(CHALLENGE_SCHEMA.example, null, 2)}\n\`\`\`\n\nReturn ONLY valid JSON.`,
    {
      validate: CHALLENGE_SCHEMA.validate,
      label: `Validation Challenge: ${subjectName}`,
      expectedSchema: CHALLENGE_SCHEMA.example,
    },
  )
  const finalUsage = conversation.getUsage()
  trackLlmCostFromUsage(reportId, finalUsage)
  if (challengeResult.data) fullReport.challenges = challengeResult.data

  // Step 6: Validate and save
  const recommendation = validateRecommendation(fullReport.recommendation, entryType)
  const confidence = validateConfidence(fullReport.confidence)

  validationReportRepo.updateFields(reportId, {
    status: 'completed',
    report_json: JSON.stringify(fullReport),
    recommendation,
    confidence,
    model_used: model || 'default',
    search_queries_used: queries.length,
    completed_at: new Date().toISOString(),
  })

  // Step 7: Link back to proposal if applicable
  if (entryType === 'proposal') {
    try {
      proposalRepo.updateFields(entityId, { validation_id: reportId })
    } catch { /* proposal may have been deleted */ }
  }
}

// ─── Context Gathering ──────────────────────────────────────────────────────

function gatherContext(entryType, entityId) {
  switch (entryType) {
    case 'proposal': {
      const proposal = proposalRepo.findById(entityId)
      if (!proposal) throw new Error(`Proposal ${entityId} not found`)
      return buildContextFromProposal(proposal)
    }
    case 'idea': {
      const idea = ideaRepo.findById(entityId)
      if (!idea) throw new Error(`Idea ${entityId} not found`)
      const items = canvasRepo.findByIdeaId(entityId)
      return buildContextFromIdea(idea, items)
    }
    case 'project': {
      const project = projectRepo.findById(entityId)
      if (!project) throw new Error(`Project ${entityId} not found`)
      const brief = briefRepo.findLatestByProjectId(entityId)
      return buildContextFromProject(project, brief)
    }
    case 'standalone':
      return buildContextFromDescription(entityId)
    default:
      throw new Error(`Unknown entry type: ${entryType}`)
  }
}

// ─── Search Query Generation ────────────────────────────────────────────────

function generateSearchQueries(context, depth) {
  const subject = extractSubject(context)
  const queries = [
    `${subject} competitors`,
    `${subject} pricing`,
    `${subject} reviews complaints`,
    `${subject} reddit discussion`,
    `${subject} market size`,
    `${subject} alternatives`,
    `${subject} monetisation`,
    `how to monetise ${subject}`,
    `${subject} go to market strategy`,
    `${subject} target audience`,
  ]

  if (depth === 'deep') {
    queries.push(
      `${subject} business model`,
      `${subject} revenue model`,
      `${subject} user acquisition cost`,
      `${subject} customer pain points`,
      `${subject} market trends 2026`,
      `${subject} investor analysis`,
      `${subject} product hunt`,
      `${subject} community feedback`,
      `${subject} open source vs paid`,
      `${subject} churn reasons`,
      `${subject} growth strategy`,
      `${subject} pricing comparison`,
      `${subject} regulatory requirements`,
      `${subject} unit economics`,
      `${subject} total addressable market`,
    )
  }

  return queries
}

/** Extract the most meaningful subject phrase from context for search queries. */
function extractSubject(context) {
  const titleMatch = context.match(/^(?:Title|Idea|Project|Description):\s*(.+)$/m)
  if (titleMatch) {
    const title = titleMatch[1].trim()
    if (title.length >= 5 && title.length <= 80) return title
    if (title.length > 80) return title.slice(0, 80).replace(/\s+\S*$/, '')
  }

  const lines = context.split('\n').filter(l => l.trim() && !l.startsWith('#'))
  const first = lines[0]?.replace(/^\w+:\s*/, '').trim() || 'software product'
  return first.length > 80 ? first.slice(0, 80).replace(/\s+\S*$/, '') : first
}

// ─── JSON Parsing (legacy export — kept for backward compatibility) ────────

export { parseJsonSafe as parseJsonResponse } from './llmConversation.js'

// ─── Validation Helpers ─────────────────────────────────────────────────────

const PROJECT_RECOMMENDATIONS = new Set(['monetise_now', 'monetise_after', 'pivot', 'open_source', 'shelve'])
const PROPOSAL_RECOMMENDATIONS = new Set(['pursue', 'park', 'kill'])

function validateRecommendation(rec, entryType) {
  if (entryType === 'project') {
    return PROJECT_RECOMMENDATIONS.has(rec) ? rec : 'monetise_after'
  }
  return PROPOSAL_RECOMMENDATIONS.has(rec) ? rec : 'park'
}

function validateConfidence(conf) {
  const valid = new Set(['high', 'medium', 'low'])
  return valid.has(conf) ? conf : 'medium'
}

// ─── Cost Tracking ──────────────────────────────────────────────────────────

function trackSearchCost(reportId, queryCount) {
  const report = validationReportRepo.findById(reportId)
  if (!report) return
  const newCost = (report.cost_usd || 0) + (queryCount * BRAVE_COST_PER_QUERY)
  validationReportRepo.updateFields(reportId, {
    cost_usd: newCost,
    search_queries_used: (report.search_queries_used || 0) + queryCount,
  })
}

/** Set LLM cost from cumulative conversation usage (absolute totals, not deltas). */
function trackLlmCostFromUsage(reportId, usage) {
  const report = validationReportRepo.findById(reportId)
  if (!report) return
  const inputTokens = usage?.prompt_tokens || 0
  const outputTokens = usage?.completion_tokens || 0
  const tokenCost = inputTokens * 3 / 1_000_000 + outputTokens * 15 / 1_000_000
  const searchCost = (report.search_queries_used || 0) * BRAVE_COST_PER_QUERY
  validationReportRepo.updateFields(reportId, {
    tokens_input: inputTokens,
    tokens_output: outputTokens,
    cost_usd: searchCost + tokenCost,
  })
}

function failReport(reportId, errorMessage) {
  console.error(`[marketValidation] Report ${reportId} failed: ${errorMessage}`)
  validationReportRepo.updateFields(reportId, {
    status: 'failed',
    completed_at: new Date().toISOString(),
  })
}

// ─── Create Tasks from Report ────────────────────────────────────────────────

/**
 * Extract actionable recommendations from a validation report and create tasks.
 * Only works for project-linked reports.
 * @returns {{ created: number, tasks: string[] }}
 */
export function createTasksFromReport(reportId) {
  const report = validationReportRepo.findById(reportId)
  if (!report) throw new NotFoundError('ValidationReport', reportId)
  if (!report.project_id) throw new Error('Can only create tasks from project validation reports')
  if (report.status !== 'completed' || !report.report_json) {
    throw new Error('Report must be completed to extract tasks')
  }


  let data
  try { data = JSON.parse(report.report_json) } catch { throw new Error('Invalid report JSON') }

  const tasks = []

  // Extract from next_steps
  if (Array.isArray(data.next_steps)) {
    for (const step of data.next_steps) {
      if (typeof step === 'string' && step.trim()) {
        tasks.push({
          title: step.trim().slice(0, 200),
          description: `From market analysis: ${step}\n\nSource: Market validation report ${reportId}`,
          stage: 'build',
          priority: 'medium',
        })
      }
    }
  }

  // Extract from go_to_market.pre_launch_requirements
  if (data.go_to_market?.pre_launch_requirements) {
    const req = data.go_to_market.pre_launch_requirements
    if (typeof req === 'string' && req.trim()) {
      tasks.push({
        title: 'Pre-launch requirements (from market analysis)',
        description: `${req}\n\nSource: Market validation report ${reportId}`,
        stage: 'launch',
        priority: 'high',
      })
    }
  }

  // Create tasks in DB
  let created = 0
  const titles = []
  for (const t of tasks) {
    try {
      createTask({
        project_id: report.project_id,
        title: t.title,
        description: t.description,
        stage: t.stage,
        priority: t.priority,
        task_type: 'feature',
      })
      created++
      titles.push(t.title)
    } catch (err) {
      console.error(`[marketValidation] Failed to create task "${t.title}":`, err.message)
    }
  }

  return { created, tasks: titles }
}
