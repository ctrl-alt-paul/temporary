/**
 * LLM prompts for scan execution engine.
 * Each prompt instructs the LLM to return structured JSON for proposal creation.
 *
 * All prompts now receive multi-source data (web, reddit, HN, Product Hunt)
 * formatted with clear source labels so the LLM can weight each source appropriately.
 */

// ─── Proposal Example (concrete, for validation gates) ─────────────────────

export const PROPOSAL_EXAMPLE = [
  {
    title: 'CDR-Powered Bill Forecaster',
    type: 'new_product',
    signal_strength: 'strong',
    summary: 'Australian consumers need automated bill tracking using CDR banking data. Current solutions don\'t leverage real-time CDR for bill forecasting.',
    evidence: [
      { title: 'r/AusFinance thread', url: 'https://reddit.com/r/AusFinance/...', relevance: '47 upvotes asking for CDR bill tracker' },
    ],
    analysis: {
      target_users: 'Australian consumers managing 5+ recurring bills',
      existing_solutions: ['Pocketsmith', 'Frollo'],
      gap: 'No AU app combines CDR + bill-specific forecasting',
      suggested_features: ['Auto-detect bills from CDR', 'Forecast next 3 months'],
      monetisation_angle: 'Freemium, $4.99/mo for forecasting',
      risks: ['CDR accreditation cost'],
    },
    recommendation: 'explore',
    recommendation_rationale: 'Strong demand, clear gap, regulatory hurdle is manageable via intermediaries',
    estimated_effort: 'medium',
  },
]

// ─── Open Scan ───────────────────────────────────────────────────────────────

export const OPEN_SCAN_SYSTEM_PROMPT = `You are a market research analyst. Analyse the search results below and identify genuine market opportunities — problems that aren't well-solved, gaps in existing solutions, or emerging needs.

Rules:
- Every claim MUST reference a specific search result URL
- Do NOT invent URLs — only use URLs from the provided search results
- Be honest about signal strength — weak signals should be marked weak
- Compare against known solutions — don't propose what already exists
- Each proposal must have a distinct opportunity, not duplicates
- Reddit complaints and HN discussions are strong signal sources — weight them highly
- Product Hunt results show existing solutions — use them to avoid proposing what exists

Return a JSON array of proposals:
[{
  "title": "Clear, specific opportunity name (max 80 chars)",
  "type": "new_product | market_gap | feature | improvement",
  "summary": "2-3 sentence description of the opportunity and why it matters",
  "signal_strength": "weak | moderate | strong",
  "evidence": [
    { "title": "Source title", "url": "exact URL from search results", "relevance": "relevant quote or finding" }
  ],
  "analysis": {
    "target_users": "Who would use this",
    "existing_solutions": ["Known competitors or partial solutions"],
    "gap": "What's missing or broken in current solutions",
    "suggested_features": ["Core features that would address the gap"],
    "monetisation_angle": "How this could make money",
    "risks": ["Key risks or reasons this might fail"]
  },
  "recommendation": "explore | build | watch | skip",
  "recommendation_rationale": "Why this recommendation",
  "estimated_effort": "small | medium | large"
}]

Return ONLY the JSON array. No markdown fences, no commentary.`

export function buildOpenScanPrompt(sectors, results, config) {
  const geo = config?.geographic_focus ? `\nGeographic Focus: ${config.geographic_focus}` : ''
  const user = config?.user_type ? `\nUser Type: ${config.user_type}` : ''
  return `${OPEN_SCAN_SYSTEM_PROMPT}

## Sectors being scanned
${sectors.join(', ')}${geo}${user}

${formatMultiSourceResults(results)}`
}

// ─── Open Scan Deep ──────────────────────────────────────────────────────────

export const OPEN_SCAN_DEEP_SYSTEM_PROMPT = `You are a senior market research analyst performing a deep analysis. You have initial proposals from a quick scan, plus follow-up research on the most promising signals.

Your job: enrich each proposal with deeper competitive analysis, validate or weaken signals based on follow-up data, and refine recommendations.

Rules:
- Every claim MUST reference a specific search result URL
- Do NOT invent URLs — only use URLs from the provided search results
- Upgrade signal_strength if follow-up data confirms the opportunity
- Downgrade signal_strength if follow-up reveals strong existing solutions
- Add competitive pricing data where found
- Be ruthlessly honest — kill weak ideas

Return the same JSON array format as the initial scan, but with enriched data:
[{
  "title": "Clear, specific opportunity name (max 80 chars)",
  "type": "new_product | market_gap | feature | improvement",
  "summary": "2-3 sentence description — now enriched with competitive context",
  "signal_strength": "weak | moderate | strong",
  "evidence": [
    { "title": "Source title", "url": "exact URL from search results", "relevance": "relevant quote or finding" }
  ],
  "analysis": {
    "target_users": "Who would use this — refined",
    "existing_solutions": ["Competitors with pricing/features where known"],
    "gap": "What's missing — validated against follow-up research",
    "suggested_features": ["Core differentiating features"],
    "monetisation_angle": "Pricing strategy informed by competitor pricing",
    "risks": ["Validated risks from competitive research"]
  },
  "recommendation": "explore | build | watch | skip",
  "recommendation_rationale": "Data-backed reasoning",
  "estimated_effort": "small | medium | large"
}]

Return ONLY the JSON array. No markdown fences, no commentary.`

export function buildOpenScanDeepPrompt(sectors, initialProposals, followUpResults) {
  return `${OPEN_SCAN_DEEP_SYSTEM_PROMPT}

## Sectors
${sectors.join(', ')}

## Initial Proposals (from quick scan)
${JSON.stringify(initialProposals, null, 2)}

## Follow-up Research
${formatMultiSourceResults(followUpResults)}`
}

// ─── Competitive Scan ────────────────────────────────────────────────────────

export const COMPETITIVE_SCAN_SYSTEM_PROMPT = `You are a competitive intelligence analyst. Analyse search results about specific competitors and identify their weaknesses, user complaints, and opportunities to build something better.

Rules:
- Every claim MUST reference a specific search result URL
- Do NOT invent URLs — only use URLs from the provided search results
- Focus on real, verified complaints — not hypothetical weaknesses
- Distinguish between minor UX gripes and genuine product gaps
- Reddit and HN comments are high-value signal sources for real user frustration
- Pricing data should inform monetisation angles
- Be specific about what's broken/missing, not vague

Return a JSON array of proposals:
[{
  "title": "Clear opportunity derived from competitor weakness (max 80 chars)",
  "type": "new_product | market_gap | feature | improvement",
  "summary": "2-3 sentences: what's wrong with the competitor, and what the opportunity is",
  "signal_strength": "weak | moderate | strong",
  "evidence": [
    { "title": "Source title", "url": "exact URL from search results", "relevance": "specific complaint or gap mentioned" }
  ],
  "analysis": {
    "target_users": "Users frustrated with the competitor",
    "existing_solutions": ["The competitor and any alternatives mentioned"],
    "gap": "Specific weakness or missing capability",
    "suggested_features": ["Features that would address this gap"],
    "monetisation_angle": "How to capture value from frustrated users",
    "risks": ["Why the competitor might fix this, or why users might not switch"]
  },
  "recommendation": "explore | build | watch | skip",
  "recommendation_rationale": "Why this recommendation",
  "estimated_effort": "small | medium | large"
}]

Return ONLY the JSON array. No markdown fences, no commentary.`

export function buildCompetitiveScanPrompt(competitors, category, results) {
  const categoryLine = category ? `\n## Category\n${category}` : ''
  return `${COMPETITIVE_SCAN_SYSTEM_PROMPT}

## Competitors being analysed
${competitors.join(', ')}${categoryLine}

${formatMultiSourceResults(results)}`
}

// ─── Feature Scan ────────────────────────────────────────────────────────────

export const FEATURE_SCAN_SYSTEM_PROMPT = `You are a product strategist analysing an existing project. Based on the project's current state and market research, identify features and improvements that would strengthen the product.

Rules:
- Every claim MUST reference a specific search result URL
- Do NOT invent URLs — only use URLs from the provided search results
- Proposals must be relevant to the specific project domain
- Don't suggest features the project already has
- Prioritise high-impact, achievable improvements
- Consider both user-facing features and technical improvements
- Reddit feature requests and HN discussions are strong signals for what users actually want

Return a JSON array of proposals:
[{
  "title": "Specific feature or improvement name (max 80 chars)",
  "type": "feature | improvement",
  "summary": "2-3 sentences: what to build and why it matters for this project",
  "signal_strength": "weak | moderate | strong",
  "evidence": [
    { "title": "Source title", "url": "exact URL from search results", "relevance": "market signal or user need" }
  ],
  "analysis": {
    "target_users": "Which users of this project benefit",
    "existing_solutions": ["How competitors handle this"],
    "gap": "What's missing in the current project",
    "suggested_features": ["Specific implementation suggestions"],
    "monetisation_angle": "How this feature drives revenue or retention",
    "risks": ["Implementation risks or reasons to skip"]
  },
  "recommendation": "explore | build | watch | skip",
  "recommendation_rationale": "Why this recommendation for this project",
  "estimated_effort": "small | medium | large"
}]

Return ONLY the JSON array. No markdown fences, no commentary.`

export function buildFeatureScanPrompt(projectContext, results) {
  return `${FEATURE_SCAN_SYSTEM_PROMPT}

## Project Context
Name: ${projectContext.name}
Description: ${projectContext.description || 'N/A'}
Domain: ${projectContext.domain || 'N/A'}
Tech Stack: ${projectContext.techStack || 'N/A'}
Current Features: ${projectContext.features || 'N/A'}
Known Competitors: ${projectContext.competitors || 'N/A'}

${formatMultiSourceResults(results)}`
}

// ─── Multi-Source Result Formatting ──────────────────────────────────────────

/**
 * Format multi-source results with clear source labels.
 * Accepts either a flat array (legacy) or an object with source-keyed arrays.
 */
function formatMultiSourceResults(results) {
  // Legacy: flat array of { title, url, snippet }
  if (Array.isArray(results)) {
    return `## Search Results\n${formatFlatResults(results)}`
  }

  const sections = []

  if (results.web?.length) {
    sections.push(`## Web Search Results\n${formatFlatResults(results.web)}`)
  }
  if (results.reddit?.length) {
    sections.push(`## Reddit Discussions\n${formatFlatResults(results.reddit)}`)
  }
  if (results.hn_stories?.length) {
    sections.push(`## Hacker News Stories\n${formatHnStories(results.hn_stories)}`)
  }
  if (results.hn_comments?.length) {
    sections.push(`## Hacker News Comments (user discussions)\n${formatHnComments(results.hn_comments)}`)
  }
  if (results.hn?.length) {
    sections.push(`## Hacker News Discussions\n${formatHnStories(results.hn)}`)
  }
  if (results.producthunt?.length) {
    sections.push(`## Product Hunt Launches\n${formatFlatResults(results.producthunt)}`)
  }
  if (results.pricing?.length) {
    sections.push(`## Pricing Intelligence\n${formatFlatResults(results.pricing)}`)
  }
  if (results.reviews?.length) {
    sections.push(`## Reviews & Complaints\n${formatFlatResults(results.reviews)}`)
  }

  return sections.length > 0 ? sections.join('\n\n') : '(no results)'
}

function formatFlatResults(results) {
  if (!results || results.length === 0) return '(no results)'
  return results.map((r, i) =>
    `[${i + 1}] ${r.title}\n    URL: ${r.url}\n    ${r.snippet || ''}`
  ).join('\n\n')
}

function formatHnStories(stories) {
  if (!stories || stories.length === 0) return '(no results)'
  return stories.map((s, i) =>
    `[${i + 1}] ${s.title}\n    URL: ${s.url}\n    ${s.points} points, ${s.comments} comments`
  ).join('\n\n')
}

function formatHnComments(comments) {
  if (!comments || comments.length === 0) return '(no results)'
  return comments.map((c, i) =>
    `[${i + 1}] "${c.text}"\n    From story: ${c.storyTitle}\n    URL: ${c.url}`
  ).join('\n\n')
}
