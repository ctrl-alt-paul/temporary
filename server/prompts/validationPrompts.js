/**
 * LLM prompts for market validation engine.
 *
 * Section definitions (schemas, examples, validators) are now in validationSchemas.js.
 * This file provides: preamble builder, context builders, challenge prompt, helpers.
 */

// ─── Preamble (sent in pass 1 only) ────────────────────────────────────────

/**
 * Build the preamble with context + search results. Sent only in the first pass.
 * @param {'proposal'|'idea'|'project'|'standalone'} entryType
 * @param {string} context
 * @param {Array} searchResults
 */
export function buildValidationPreamble(entryType, context, searchResults) {
  const recTypes = entryType === 'project'
    ? 'monetise_now, monetise_after, pivot, open_source, or shelve'
    : 'pursue, park, or kill'

  return `You are a senior market analyst performing a rigorous market validation. I will ask you to analyse search results in multiple passes. Each pass, return ONLY a JSON object with the requested sections. No markdown fences, no commentary.

Rules:
- Every claim MUST cite a specific URL from the provided search results
- Do NOT invent URLs — only reference URLs that appear in the search results
- Be brutally honest — do not inflate opportunities or downplay risks
- If evidence is thin, say so. Low confidence is better than false confidence
- For recommendation values use: ${recTypes}

## Entry Type
${entryType}

## Subject Context
${context}

## Search Results
${formatSearchResults(searchResults)}`
}

// ─── Challenge System Prompt (kept for reference/testing) ─────────────────

export const VALIDATION_CHALLENGE_SYSTEM_PROMPT = `You are a sceptical analyst performing a devil's advocate review. Your job is to poke holes in the validation report below. Be constructively critical — find what the analysis overestimated, missed, or got wrong.

Rules:
- Reference specific claims from the report and explain why they might be wrong
- Don't be contrarian for the sake of it — only challenge where there's genuine weakness
- If the analysis is solid, say so and maintain confidence

Return ONLY the JSON object. No markdown fences, no commentary.`

// ─── Context Builders ──────────────────────────────────────────────────────

/** Build context string from a proposal record. */
export function buildContextFromProposal(proposal) {
  const parts = [`Title: ${proposal.title}`, `Type: ${proposal.type}`]
  if (proposal.summary) parts.push(`Summary: ${proposal.summary}`)

  if (proposal.evidence_json) {
    try {
      const evidence = JSON.parse(proposal.evidence_json)
      if (Array.isArray(evidence) && evidence.length > 0) {
        parts.push('Evidence:')
        for (const e of evidence.slice(0, 5)) {
          parts.push(`- ${e.title || 'Source'}: ${e.relevance || e.url || ''}`)
        }
      }
    } catch { /* skip */ }
  }

  if (proposal.analysis_json) {
    try {
      const analysis = JSON.parse(proposal.analysis_json)
      if (analysis.target_users) parts.push(`Target Users: ${analysis.target_users}`)
      if (analysis.gap) parts.push(`Gap: ${analysis.gap}`)
      if (analysis.monetisation_angle) parts.push(`Monetisation Angle: ${analysis.monetisation_angle}`)
      if (analysis.existing_solutions?.length) {
        parts.push(`Existing Solutions: ${analysis.existing_solutions.join(', ')}`)
      }
      if (analysis.risks?.length) {
        parts.push(`Known Risks: ${analysis.risks.join('; ')}`)
      }
    } catch { /* skip */ }
  }

  return parts.join('\n')
}

/** Build context string from an idea + its canvas items. */
export function buildContextFromIdea(idea, canvasItems) {
  const parts = [`Idea: ${idea.name}`]
  if (idea.description) parts.push(`Description: ${idea.description}`)

  if (canvasItems?.length > 0) {
    const bySec = {}
    for (const item of canvasItems) {
      const sec = item.section || 'other'
      if (!bySec[sec]) bySec[sec] = []
      bySec[sec].push(item.content || item.title || '')
    }
    for (const [sec, items] of Object.entries(bySec)) {
      parts.push(`\n${sec}:`)
      for (const item of items) {
        if (item) parts.push(`- ${item}`)
      }
    }
  }

  return parts.join('\n')
}

/** Build context string from a project + its brief. */
export function buildContextFromProject(project, brief) {
  const parts = [`Project: ${project.name}`]
  if (project.description) parts.push(`Description: ${project.description}`)
  if (project.stage) parts.push(`Stage: ${project.stage}`)
  if (project.tech_stack) parts.push(`Tech Stack: ${project.tech_stack}`)

  if (brief?.content_json) {
    try {
      const bc = JSON.parse(brief.content_json)
      if (bc.description) parts.push(`Brief Description: ${bc.description}`)
      if (bc.problem) parts.push(`Problem: ${bc.problem}`)
      if (bc.audience) parts.push(`Target Audience: ${bc.audience}`)
      if (bc.features) {
        const feats = typeof bc.features === 'string' ? bc.features : formatFeatures(bc.features)
        parts.push(`Features: ${feats}`)
      }
      if (bc.constraints?.length) {
        const cs = bc.constraints.map(c => typeof c === 'string' ? c : c.text || '').filter(Boolean)
        parts.push(`Constraints/Competitors: ${cs.join(', ')}`)
      }
    } catch { /* skip */ }
  }

  return parts.join('\n')
}

/** Build context from a standalone description string. */
export function buildContextFromDescription(description) {
  return `Description: ${description}`
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function formatSearchResults(results) {
  if (!results || results.length === 0) return '(no results)'
  return results.map((r, i) =>
    `[${i + 1}] ${r.title}\n    URL: ${r.url}\n    ${r.snippet}`
  ).join('\n\n')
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
