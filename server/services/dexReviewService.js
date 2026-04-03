/**
 * Dex Review — prompt building and response parsing for project reviews.
 * Extracted from server/index.js (R29).
 * @module server/services/dexReviewService
 */

import { getDb } from '../db/sqlite.js'
import * as projects from './projectService.js'

/**
 * Build the prompt for a Dex review of a project.
 * @param {Object} project
 * @param {Object|null} briefContent
 * @param {Object} summary
 * @param {Array} taskSummaries
 * @param {Array} transcriptSummaries
 * @returns {string}
 */
export function buildDexReviewPrompt(project, briefContent, summary, taskSummaries, transcriptSummaries) {
  const sections = []
  sections.push('# Project Review Request')
  sections.push('')
  sections.push(`You are reviewing the project **${project.name}** for quality, cost-efficiency, and completeness.`)
  sections.push('')

  if (briefContent) {
    sections.push('## Project Brief')
    if (briefContent.description) sections.push(`**Description:** ${briefContent.description}`)
    if (briefContent.problem) sections.push(`**Problem:** ${briefContent.problem}`)
    if (briefContent.features?.must?.length) sections.push(`**Must-Have:** ${briefContent.features.must.join(', ')}`)
    sections.push('')
  }

  sections.push('## Metrics Summary')
  sections.push(`- **Tasks:** ${summary.done_tasks}/${summary.total_tasks} completed`)
  sections.push(`- **Total Cost:** $${summary.total_cost.toFixed(2)}`)
  sections.push(`- **Total Tokens:** ${(summary.total_tokens_input + summary.total_tokens_output).toLocaleString()}`)
  sections.push(`- **Duration:** ${Math.round(summary.total_duration_s / 60)}m`)
  sections.push(`- **First-Pass Rate:** ${(summary.first_pass_rate * 100).toFixed(0)}%`)
  sections.push(`- **Quality Score:** ${summary.quality_score.toFixed(1)}/5`)
  sections.push('')

  sections.push('## Task Summaries')
  for (const t of taskSummaries) {
    sections.push(`- **${t.title}** [${t.stage}/${t.department}] — ${t.status}, ${t.attempts} attempt(s), $${(t.cost || 0).toFixed(3)}, via ${t.engine}`)
  }
  sections.push('')

  if (transcriptSummaries.length > 0) {
    sections.push('## Transcript Summaries (abbreviated)')
    for (const ts of transcriptSummaries.slice(0, 20)) {
      const summary = ts.transcript_summary || ts.result_text || ''
      if (summary) {
        sections.push(`### ${ts.title} (attempt ${ts.attempt})`)
        sections.push(summary.slice(0, 500))
        sections.push('')
      }
    }
  }

  sections.push('## Instructions')
  sections.push('')
  sections.push('Produce a review with exactly 3 sections, each clearly marked:')
  sections.push('')
  sections.push('### SCORECARD')
  sections.push('A JSON array (one object per task):')
  sections.push('```json')
  sections.push('[{"task": "...", "engine": "...", "score": 1-5, "notes": "..."}]')
  sections.push('```')
  sections.push('Scoring: 5=first-pass clean, 4=resumed+fixed, 3=retried, 2=manual fix needed, 1=still blocked')
  sections.push('')
  sections.push('### SUMMARY')
  sections.push('A JSON object:')
  sections.push('```json')
  sections.push('{"overall_score": N, "total_cost": N, "total_tokens": N, "total_duration_s": N, "first_pass_rate": N, "rejection_rate": N, "top_issues": [...], "recommendations": [...]}')
  sections.push('```')
  sections.push('')
  sections.push('### ASSESSMENT')
  sections.push('A markdown analysis (200-500 words) covering:')
  sections.push('- What went well')
  sections.push('- What went wrong')
  sections.push('- Specific recommendations for improving the pipeline')
  sections.push('- Engine comparison if multiple engines were used')
  sections.push('- Whether the brief requirements were met')

  return sections.join('\n')
}

/**
 * Parse a Dex review response into scorecard, summary, and assessment.
 * @param {string} text
 * @returns {{ scorecard: Array, summary: Object, assessment: string }}
 */
export function parseDexReviewResponse(text) {
  const result = {
    scorecard: [],
    summary: { overall_score: 0, total_cost: 0, total_tokens: 0, total_duration_s: 0, first_pass_rate: 0, rejection_rate: 0, top_issues: [], recommendations: [] },
    assessment: '',
  }

  try {
    const scorecardMatch = text.match(/### SCORECARD[\s\S]*?```json\s*([\s\S]*?)```/)
    if (scorecardMatch) {
      result.scorecard = JSON.parse(scorecardMatch[1].trim())
    }

    const summaryMatch = text.match(/### SUMMARY[\s\S]*?```json\s*([\s\S]*?)```/)
    if (summaryMatch) {
      result.summary = JSON.parse(summaryMatch[1].trim())
    }

    const assessmentMatch = text.match(/### ASSESSMENT\s*([\s\S]*)/)
    if (assessmentMatch) {
      result.assessment = assessmentMatch[1].trim()
    }
  } catch (err) {
    console.warn('[DexReview] Failed to parse review response:', err.message)
    result.assessment = text
  }

  return result
}

/**
 * Run a full Dex review for a project: gather context, call gateway, parse response.
 * @param {string} projectId
 * @returns {Promise<Object>} The saved review
 */
export async function runDexReview(projectId) {
  const db = getDb()
  const analytics = projects.getProjectAnalytics(projectId)
  const project = projects.getProject(projectId)
  if (!project) throw new Error('Project not found')

  const taskSummaries = analytics.tasks.map(t => ({
    title: t.title, stage: t.stage, status: t.status,
    department: t.department_id, attempts: t.attempt_count,
    cost: t.task_cost, tokens: t.task_tokens,
    engine: t.last_session_key?.startsWith('cli:') ?
      (t.last_session_key.includes('claude-code') ? 'Claude Code' : 'Cursor') : 'OpenClaw',
  }))

  const brief = db.prepare("SELECT content_json FROM briefs WHERE project_id = ? AND status = 'approved' ORDER BY version DESC LIMIT 1").get(projectId)
  const briefContent = brief ? JSON.parse(brief.content_json) : null

  const transcriptSummaries = db.prepare(`
    SELECT t.title, tra.attempt, tra.transcript_summary, tra.result_text
    FROM task_run_attempts tra
    JOIN tasks t ON t.id = tra.task_id
    WHERE t.project_id = ? AND (tra.transcript_summary IS NOT NULL OR tra.result_text IS NOT NULL)
    ORDER BY t.sort_order, tra.attempt
  `).all(projectId)

  const reviewPrompt = buildDexReviewPrompt(project, briefContent, analytics.summary, taskSummaries, transcriptSummaries)

  const { sendAndStream } = await import('./gatewayHttpClient.js')
  const sessionKey = 'dex-review:' + projectId + ':' + Date.now()
  const result = await sendAndStream(sessionKey, reviewPrompt, { model: null })

  if (result.error) {
    throw new Error(result.error)
  }

  const parsed = parseDexReviewResponse(result.text)
  return projects.saveProjectReview(projectId, parsed.scorecard, parsed.summary, parsed.assessment)
}
