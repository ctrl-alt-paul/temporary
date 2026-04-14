/**
 * Ollama catalog service — scrapes ollama.com/library for model discovery.
 * Provides a searchable catalog with variants/tags and file sizes.
 * Results are cached in-memory for 10 minutes to avoid hammering ollama.com.
 * @module server/services/ollamaCatalogService
 */

const UA = 'Mozilla/5.0 (compatible; ProjectStudio-Ollama-Catalog/1.0)'
const CACHE_TTL_MS = 10 * 60 * 1000
const BASE = 'https://ollama.com'

// Popular models shown when no search query is provided.
// This is a curated fallback — ollama.com/library doesn't expose a "popular list" API.
const POPULAR_MODELS = [
  'llama3.2', 'llama3.3', 'gemma3', 'gemma4', 'qwen3',
  'deepseek-r1', 'phi4', 'mistral', 'gpt-oss', 'codellama',
]

/** @type {Map<string, { data: any, expires: number }>} */
const cache = new Map()

/** Read from cache if fresh, else undefined. */
function cacheGet(key) {
  const entry = cache.get(key)
  if (!entry) return undefined
  if (entry.expires < Date.now()) {
    cache.delete(key)
    return undefined
  }
  return entry.data
}

/** Store a value with TTL. */
function cacheSet(key, data) {
  cache.set(key, { data, expires: Date.now() + CACHE_TTL_MS })
}

/**
 * Fetch a URL with a browser-ish User-Agent.
 * @param {string} url
 * @returns {Promise<string>}
 */
async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`Fetch ${url} failed: ${res.status}`)
  return res.text()
}

/**
 * Scrape ollama.com/search?q=<query> to find matching model names.
 * Returns an array of unique model slugs like ['gemma3', 'gemma2'].
 *
 * @param {string} query
 * @returns {Promise<string[]>}
 */
export async function searchModels(query) {
  const trimmed = (query || '').trim()
  if (!trimmed) return POPULAR_MODELS

  const key = `search:${trimmed.toLowerCase()}`
  const cached = cacheGet(key)
  if (cached) return cached

  const html = await fetchHtml(`${BASE}/search?q=${encodeURIComponent(trimmed)}`)
  const matches = html.matchAll(/href="\/library\/([a-z0-9][a-z0-9._-]*)"/gi)
  const names = Array.from(new Set(Array.from(matches, (m) => m[1])))

  cacheSet(key, names)
  return names
}

/**
 * Scrape the model's tags page and extract variants with sizes.
 * Returns an array of { tag, fullName, size } objects.
 *
 * @param {string} modelName - e.g. 'gemma3'
 * @returns {Promise<Array<{ tag: string, fullName: string, size: string | null }>>}
 */
export async function getModelTags(modelName) {
  const key = `tags:${modelName.toLowerCase()}`
  const cached = cacheGet(key)
  if (cached) return cached

  let html
  try {
    html = await fetchHtml(`${BASE}/library/${encodeURIComponent(modelName)}/tags`)
  } catch {
    return []
  }

  // Each tag appears in the HTML as `>model:tag<` multiple times (link + command text).
  // We dedupe on the tag name.
  const tagPattern = new RegExp(`>(${escapeRe(modelName)}:[\\w.\\-]+)<`, 'gi')
  const seen = new Set()
  const tags = []
  for (const m of html.matchAll(tagPattern)) {
    const fullName = m[1]
    if (seen.has(fullName)) continue
    seen.add(fullName)

    const tag = fullName.split(':')[1]

    // Find the first size hint (e.g. "3.3GB", "815MB") within ~400 chars after this tag occurrence
    const idx = m.index ?? 0
    const window = html.slice(idx, idx + 400)
    const sizeMatch = window.match(/[\d.]+\s*[GM]B/)
    const size = sizeMatch ? sizeMatch[0] : null

    tags.push({ tag, fullName, size })
  }

  // Sort: "latest" first, then by tag name
  tags.sort((a, b) => {
    if (a.tag === 'latest') return -1
    if (b.tag === 'latest') return 1
    return a.tag.localeCompare(b.tag)
  })

  cacheSet(key, tags)
  return tags
}

/**
 * Fetch description and capabilities from a model's library page (best-effort).
 * Capabilities are extracted from the "indigo badge" pills on ollama.com
 * (e.g. "tools", "vision", "thinking", "embedding").
 *
 * @param {string} modelName
 * @returns {Promise<{ description: string, capabilities: string[] }>}
 */
export async function getModelMeta(modelName) {
  const key = `meta:${modelName.toLowerCase()}`
  const cached = cacheGet(key)
  if (cached != null) return cached

  try {
    const html = await fetchHtml(`${BASE}/library/${encodeURIComponent(modelName)}`)

    // Description lives in og:description / meta description
    const og = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i)
    const description = og ? og[1].trim() : ''

    // Capability badges: <span class="...bg-indigo-50...">tools</span>
    const capRegex = /<span[^>]*class="[^"]*bg-indigo-50[^"]*"[^>]*>([a-z]+)<\/span>/gi
    const capsSet = new Set()
    for (const m of html.matchAll(capRegex)) capsSet.add(m[1].toLowerCase())
    const capabilities = Array.from(capsSet)

    const meta = { description, capabilities }
    cacheSet(key, meta)
    return meta
  } catch {
    const meta = { description: '', capabilities: [] }
    cacheSet(key, meta)
    return meta
  }
}

/**
 * Get a full catalog entry for a model (tags + description + capabilities) in parallel.
 * @param {string} modelName
 * @returns {Promise<{ name: string, description: string, capabilities: string[], variants: Array<object> }>}
 */
export async function getModelDetails(modelName) {
  const [variants, meta] = await Promise.all([
    getModelTags(modelName),
    getModelMeta(modelName),
  ])
  return {
    name: modelName,
    description: meta.description,
    capabilities: meta.capabilities,
    variants,
  }
}

/**
 * Search the catalog and return full details (variants + descriptions) for each match.
 * Limits to top 10 results to keep the response size reasonable.
 *
 * @param {string} query
 * @returns {Promise<Array<{ name: string, description: string, variants: Array<object> }>>}
 */
export async function searchCatalog(query) {
  const names = await searchModels(query)
  const limited = names.slice(0, 10)

  const results = await Promise.all(limited.map((name) => getModelDetails(name).catch(() => null)))
  return results.filter((r) => r && r.variants.length > 0)
}

/** Escape a string for use in a regex. */
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
