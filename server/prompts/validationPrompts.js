/**
 * LLM prompts for market validation engine.
 * Section-by-section approach: splits validation into sequential passes within one session,
 * preventing truncation on smaller models.
 *
 * Pass 1: Competitors + Demand (includes preamble + search results)
 * Pass 2: Users + Monetisation
 * Pass 3: Go-to-Market + Effort
 * Pass 4: Risks + Recommendation
 * Pass 5: Challenge (devil's advocate)
 */

// ─── Section Definitions ───────────────────────────────────────────────────

export const VALIDATION_SECTIONS = [
  {
    name: 'competitors_demand',
    keys: ['competitors', 'demand'],
    schema: `{
  "competitors": {
    "entries": [{ "name": "str", "url": "str", "pricing": "str", "strengths": "str", "weaknesses": "str" }],
    "your_position": "str — how the subject differentiates or could differentiate",
    "gap_summary": "str — key gaps in the competitive landscape"
  },
  "demand": {
    "signals": [{ "source": "str", "url": "str", "detail": "str", "sentiment": "positive|negative|mixed" }],
    "signal_quality": "str — how reliable these signals are",
    "sustained_demand": true/false
  }
}`,
  },
  {
    name: 'users_monetisation',
    keys: ['target_users', 'monetisation'],
    schema: `{
  "target_users": {
    "primary": "str — primary user persona",
    "secondary": "str — secondary user persona",
    "current_solution": "str — what they use today",
    "willingness_to_pay": "str — evidence of willingness to pay",
    "gap_for_projects": "str — unmet needs"
  },
  "monetisation": {
    "models": ["str — viable business models"],
    "pricing_benchmarks": "str — what competitors charge",
    "recommended_strategy": "str",
    "pricing_rationale": "str",
    "free_vs_paid_split": "str — what to give free vs. charge for",
    "revenue_estimate": "str — rough estimate with assumptions"
  }
}`,
  },
  {
    name: 'gtm_effort',
    keys: ['go_to_market', 'effort_vs_opportunity'],
    schema: `{
  "go_to_market": {
    "channels": ["str — distribution channels"],
    "communities": ["str — relevant communities to engage"],
    "launch_sequence": "str — phased launch plan",
    "minimum_viable_launch": "str — smallest useful launch",
    "pre_launch_requirements": "str — what must be ready before launch"
  },
  "effort_vs_opportunity": {
    "build_effort": "small|medium|large",
    "key_challenges": ["str"],
    "maintenance_burden": "str — ongoing effort after launch",
    "market_size_proxy": "str — rough market sizing with sources",
    "roi_estimate": "str — effort-to-reward ratio"
  }
}`,
  },
  {
    name: 'risks_recommendation',
    keys: ['risks', 'recommendation', 'confidence', 'rationale', 'next_steps'],
    schema: `{
  "risks": {
    "technical": ["str"],
    "market": ["str"],
    "execution": ["str"],
    "regulatory": ["str"]
  },
  "recommendation": "str — see rules for valid values",
  "confidence": "high|medium|low",
  "rationale": "3-5 sentence recommendation rationale citing evidence",
  "next_steps": ["str — concrete next actions"]
}`,
  },
]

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

// ─── Section Prompt Builder ────────────────────────────────────────────────

/**
 * Build a prompt for a specific validation section.
 * @param {string|null} preamble — included only for the first pass
 * @param {object} section — section definition from VALIDATION_SECTIONS
 * @param {boolean} isFirst — whether this is the first pass
 */
export function buildSectionPrompt(preamble, section, isFirst) {
  const intro = isFirst
    ? `${preamble}\n\nAnalyse the search results. Return JSON for these sections only:`
    : `Continue your analysis. Now return JSON for these sections only: ${section.keys.join(', ')}.`

  return `${intro}

${section.schema}

Return ONLY valid JSON. No markdown fences, no explanation.`
}

// ─── Challenge Prompt ──────────────────────────────────────────────────────

export const VALIDATION_CHALLENGE_SYSTEM_PROMPT = `You are a sceptical analyst performing a devil's advocate review. Your job is to poke holes in the validation report below. Be constructively critical — find what the analysis overestimated, missed, or got wrong.

Return a single JSON object (no markdown fences, no commentary):
{
  "competitor_challenges": "str — what the analysis overestimated or missed about competition",
  "demand_challenges": "str — why demand signals might be misleading",
  "monetisation_challenges": "str — why the pricing strategy might not work",
  "go_to_market_challenges": "str — distribution risks and blind spots",
  "overlooked_risks": ["str — risks the original analysis missed"],
  "confidence_adjustment": "raise|maintain|lower",
  "adjusted_recommendation": "str — same or different recommendation with reasoning"
}

Rules:
- Reference specific claims from the report and explain why they might be wrong
- Don't be contrarian for the sake of it — only challenge where there's genuine weakness
- If the analysis is solid, say so and maintain confidence

Return ONLY the JSON object. No markdown fences, no commentary.`

/**
 * Build the challenge prompt with the draft report.
 * @param {object} draftReport — merged JSON from all analysis passes
 */
export function buildChallengePrompt(draftReport) {
  return `${VALIDATION_CHALLENGE_SYSTEM_PROMPT}

## Draft Validation Report
${JSON.stringify(draftReport, null, 2)}`
}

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
