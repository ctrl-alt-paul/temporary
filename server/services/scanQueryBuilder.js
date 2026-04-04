/**
 * Scan Query Builder — generates source-specific search queries for each scan mode.
 * Extracted from scanExecutionService.js to keep files under 400 lines.
 */

import { braveBatchSearch, searchPricing, searchReviews } from './braveSearchService.js'
import { searchStories, searchComments } from './hnSearchService.js'

// ─── Open Scan Queries ──────────────────────────────────────────────────────

/**
 * Generate multi-source search results for an open (market research) scan.
 * Returns { web, reddit, hn_stories, hn_comments, producthunt } arrays.
 */
export async function buildOpenScanResults(config) {
  const { sectors, geographic_focus, user_type, sources } = config
  const results = { web: [], reddit: [], hn_stories: [], hn_comments: [], producthunt: [] }

  for (const sector of sectors) {
    const baseQuery = [sector, geographic_focus, user_type].filter(Boolean).join(' ')

    // Brave web search — targeted queries
    if (sources?.web !== false) {
      results.web.push(...await braveBatchSearch([
        `${baseQuery} pain points problems`,
        `${baseQuery} gaps "no good solution"`,
        `${baseQuery} startup opportunity 2026`,
      ]))
    }

    // Reddit — specific complaint/request queries
    if (sources?.reddit !== false) {
      results.reddit.push(...await braveBatchSearch([
        `site:reddit.com ${baseQuery} "I wish" OR "why isn't there" OR "looking for"`,
        `site:reddit.com ${baseQuery} complaint OR frustrated OR "switched from"`,
      ]))
    }

    // HN — stories and discussions
    if (sources?.hn !== false) {
      results.hn_stories.push(...await searchStories(baseQuery, 10))
      results.hn_comments.push(...await searchComments(`${baseQuery} problem`, 10))
    }

    // Product Hunt — existing solutions
    if (sources?.producthunt !== false) {
      results.producthunt.push(...await braveBatchSearch([
        `site:producthunt.com ${baseQuery}`,
      ], 5))
    }
  }

  return results
}

/**
 * Count the number of Brave API queries used by an open scan.
 */
export function countOpenScanQueries(config) {
  const { sectors, sources } = config
  let count = 0
  for (const _sector of sectors) {
    if (sources?.web !== false) count += 3
    if (sources?.reddit !== false) count += 2
    if (sources?.producthunt !== false) count += 1
  }
  return count
}

// ─── Open Scan Deep Queries ─────────────────────────────────────────────────

/**
 * Generate follow-up queries for the deep pass of an open scan.
 */
export async function buildOpenScanDeepResults(topSignals) {
  const results = { web: [], reddit: [], hn_stories: [] }

  for (const signal of topSignals) {
    const topic = signal.title

    results.web.push(...await braveBatchSearch([
      `${topic} competitors pricing`,
      `${topic} existing solutions comparison`,
    ]))

    results.reddit.push(...await braveBatchSearch([
      `site:reddit.com "${topic}" review OR comparison`,
    ]))

    results.hn_stories.push(...await searchStories(topic, 5))
  }

  return results
}

export function countDeepQueries(topSignalCount) {
  return topSignalCount * 3 // 2 brave + 1 reddit per signal
}

// ─── Competitive Scan Queries ───────────────────────────────────────────────

/**
 * Generate multi-source search results for a competitive intelligence scan.
 * Returns { web, reddit, reviews, pricing, hn } arrays.
 */
export async function buildCompetitiveScanResults(config) {
  const { competitors, analyse_pricing, analyse_features, analyse_reviews } = config
  const results = { web: [], reddit: [], reviews: [], pricing: [], hn: [] }

  for (const comp of competitors) {
    const name = typeof comp === 'string' ? comp : comp.name

    // Pricing intelligence
    if (analyse_pricing !== false) {
      results.pricing.push(...await searchPricing(name))
    }

    // User complaints and reviews
    if (analyse_reviews !== false) {
      results.reviews.push(...await searchReviews(name))
      results.reddit.push(...await braveBatchSearch([
        `site:reddit.com "${name}" complaint OR "switched from" OR "alternative to"`,
        `site:reddit.com "${name}" vs OR comparison`,
      ]))
    }

    // Feature analysis
    if (analyse_features !== false) {
      results.web.push(...await braveBatchSearch([
        `${name} features list`,
        `${name} changelog new features 2026`,
        `${name} missing features`,
      ]))
    }

    // HN discussions
    results.hn.push(...await searchStories(name, 5))
  }

  return results
}

/**
 * Count the number of Brave API queries used by a competitive scan.
 */
export function countCompetitiveScanQueries(config) {
  const { competitors, analyse_pricing, analyse_features, analyse_reviews } = config
  let count = 0
  for (const _comp of competitors) {
    if (analyse_pricing !== false) count += 1
    if (analyse_reviews !== false) count += 3 // 1 reviews + 2 reddit
    if (analyse_features !== false) count += 3
  }
  return count
}

// ─── Feature Scan Queries ───────────────────────────────────────────────────

/**
 * Generate multi-source search results for a feature/product opportunities scan.
 * Returns { web, reddit, pricing, hn_stories, hn_comments } arrays.
 */
export async function buildFeatureScanResults(config, projectContext, briefContent) {
  const { focus_areas, competitors_override } = config
  const results = { web: [], reddit: [], pricing: [], hn_stories: [], hn_comments: [] }

  const domainKeywords = extractDomainKeywords(projectContext)
  const competitorNames = competitors_override?.length
    ? competitors_override
    : extractCompetitors(briefContent)

  // Domain-based queries
  if (domainKeywords) {
    results.web.push(...await braveBatchSearch([
      `${domainKeywords} app features 2026`,
      `${domainKeywords} software trends 2026`,
      `${domainKeywords} user complaints`,
    ]))

    results.reddit.push(...await braveBatchSearch([
      `site:reddit.com ${domainKeywords} feature request OR "I wish" OR "please add"`,
    ]))

    results.hn_stories.push(...await searchStories(domainKeywords, 10))
    results.hn_comments.push(...await searchComments(`${domainKeywords} problem`, 10))
  }

  // Competitor-based queries
  for (const comp of competitorNames.slice(0, 3)) {
    results.web.push(...await braveBatchSearch([
      `${comp} new features 2026`,
      `${comp} changelog releases`,
    ]))

    results.reddit.push(...await braveBatchSearch([
      `site:reddit.com "${comp}" feature request OR "I wish" OR "please add"`,
    ]))
  }

  // Focus area specific
  if (focus_areas?.includes('monetisation')) {
    results.pricing.push(...await searchPricing(projectContext.name))
    results.web.push(...await braveBatchSearch([
      `${domainKeywords || projectContext.name} pricing strategy SaaS`,
    ]))
  }
  if (focus_areas?.includes('integrations')) {
    results.web.push(...await braveBatchSearch([
      `${domainKeywords || projectContext.name} integrations API ecosystem`,
    ]))
  }
  if (focus_areas?.includes('mobile')) {
    results.web.push(...await braveBatchSearch([
      `${domainKeywords || projectContext.name} mobile app trends`,
    ]))
  }
  if (focus_areas?.includes('performance')) {
    results.web.push(...await braveBatchSearch([
      `${domainKeywords || projectContext.name} performance optimization`,
    ]))
  }

  // Category-level queries from the domain
  if (projectContext.domain) {
    const category = projectContext.domain.split(/[.,;]/).slice(0, 2).join(' ').trim()
    if (category && category.length > 5) {
      results.web.push(...await braveBatchSearch([`${category} best practices 2026`]))
    }
  }

  // Fallback: if nothing was searched, use the project name
  const totalResults = Object.values(results).flat().length
  if (totalResults === 0) {
    results.web.push(...await braveBatchSearch([
      `${projectContext.name} features`,
      `${projectContext.name} alternatives`,
      `${projectContext.name} review`,
    ]))
  }

  return results
}

/**
 * Count the number of Brave API queries used by a feature scan.
 */
export function countFeatureScanQueries(config, hasKeywords, competitorCount, hasDomain) {
  let count = 0
  if (hasKeywords) count += 4 // 3 web + 1 reddit
  count += competitorCount * 3 // 2 web + 1 reddit per competitor
  if (config.focus_areas?.includes('monetisation')) count += 2
  if (config.focus_areas?.includes('integrations')) count += 1
  if (config.focus_areas?.includes('mobile')) count += 1
  if (config.focus_areas?.includes('performance')) count += 1
  if (hasDomain) count += 1
  return count
}

// ─── Helpers (exported for testing) ─────────────────────────────────────────

/**
 * Extract domain keywords from project context for search queries.
 * Prefers brief description/problem over the project name.
 */
export function extractDomainKeywords(ctx) {
  if (ctx.description) {
    const desc = ctx.description.split(/[.!?]/)[0].trim()
    if (desc.length >= 10 && desc.length <= 80) return desc
    if (desc.length > 80) return desc.slice(0, 80).replace(/\s+\S*$/, '')
  }
  if (ctx.domain) {
    const domain = ctx.domain.split(/[.!?]/)[0].trim()
    if (domain.length >= 5 && domain.length <= 80) return domain
  }
  return ctx.name || ''
}

/**
 * Extract competitor names from brief content.
 */
export function extractCompetitors(briefContent) {
  const competitors = new Set()

  if (Array.isArray(briefContent?.constraints)) {
    for (const c of briefContent.constraints) {
      const text = typeof c === 'string' ? c : c?.text || ''
      const names = text.match(/[A-Z][a-z]+(?:\s[A-Z][a-z]+)*/g) || []
      for (const n of names) {
        if (n.length >= 3 && n.length <= 30) competitors.add(n)
      }
    }
  }

  if (briefContent?.competitors) {
    const list = Array.isArray(briefContent.competitors) ? briefContent.competitors : [briefContent.competitors]
    for (const c of list) {
      if (typeof c === 'string' && c.trim()) competitors.add(c.trim())
    }
  }

  return [...competitors]
}
