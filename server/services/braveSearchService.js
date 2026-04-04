/**
 * Brave Search service — isolated HTTP client for Brave Web Search API.
 */

const BRAVE_API_KEY = process.env.BRAVE_API_KEY || ''
const RATE_LIMIT_MS = 200 // Brave free tier: 1 req/sec, we use 200ms to be safe

let lastRequestTime = 0

/**
 * Single Brave Search query. Returns array of { title, url, snippet }.
 */
export async function braveSearch(query, count = 5) {
  if (!BRAVE_API_KEY) {
    console.error('[braveSearch] BRAVE_API_KEY not set')
    return []
  }

  // Rate limiting
  const now = Date.now()
  const elapsed = now - lastRequestTime
  if (elapsed < RATE_LIMIT_MS) {
    await sleep(RATE_LIMIT_MS - elapsed)
  }
  lastRequestTime = Date.now()

  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}&search_lang=en`
  try {
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': BRAVE_API_KEY,
      },
    })
    if (!response.ok) {
      console.error(`[braveSearch] HTTP ${response.status} for query: ${query}`)
      return []
    }
    const data = await response.json()
    return (data?.web?.results || []).map(r => ({
      title: r.title || '',
      url: r.url || '',
      snippet: r.description || '',
    }))
  } catch (err) {
    console.error(`[braveSearch] Error for query "${query}":`, err.message)
    return []
  }
}

/**
 * Run multiple search queries, deduplicate results by URL.
 */
export async function braveBatchSearch(queries, countPerQuery = 5) {
  const allResults = []
  const seenUrls = new Set()

  for (const query of queries) {
    const results = await braveSearch(query, countPerQuery)
    for (const r of results) {
      if (!seenUrls.has(r.url)) {
        seenUrls.add(r.url)
        allResults.push(r)
      }
    }
  }

  return allResults
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}
