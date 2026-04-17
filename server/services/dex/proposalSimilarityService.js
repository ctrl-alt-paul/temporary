/**
 * @module dex/proposalSimilarityService
 * §10 §6.4 — semantic-similarity detection between proposals. Runs async
 * after createProposal; caches the top-N matches on
 * `proposals.similar_to_json` so the Proposals UI can render a
 * "possible duplicate" badge.
 *
 * Implementation is token-set Jaccard on title+summary — fast, no LLM,
 * deterministic. Upgrades to an embedding-based matcher can be slotted
 * in later; the cached shape is stable.
 *
 * Spec: docs/dex/phase-e/10-dex-proposals.md §6.4, §11 (merge detection runs async)
 */
import { getDb } from '../../db/sqlite.js'

/** Top-N matches stored on each proposal. */
const TOP_N = 3

/** Minimum score to record. Below this, treated as unrelated. */
const SCORE_FLOOR = 0.2

/**
 * Very small English stopword set so common words don't dominate the
 * overlap. Kept small so domain terms like "proposal" still count.
 */
const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'to', 'of', 'for',
  'in', 'on', 'at', 'by', 'with', 'from', 'as', 'is', 'are', 'be', 'been',
  'was', 'were', 'this', 'that', 'these', 'those', 'it', 'its', 'we', 'our',
  'you', 'your', 'i', 'me', 'my',
])

/**
 * Detect and cache similarity for a single proposal. Compares against other
 * pending proposals and writes the top-N non-trivial matches to
 * `proposals.similar_to_json` on the subject proposal.
 *
 * @param {string} proposalId
 * @returns {{id: string, cached: Array<{id, score, title}>}|null}
 */
export function detectAndCache(proposalId) {
  if (!proposalId) return null
  const db = getDb()
  const subject = db.prepare('SELECT id, title, summary FROM proposals WHERE id = ?').get(proposalId)
  if (!subject) return null

  const subjectTokens = tokenise(`${subject.title} ${subject.summary}`)
  if (subjectTokens.size === 0) {
    // Nothing to compare — still clear the cache so stale entries don't
    // linger after a title/summary edit wipes the content.
    db.prepare("UPDATE proposals SET similar_to_json = NULL WHERE id = ?").run(proposalId)
    return { id: proposalId, cached: [] }
  }

  const candidates = db.prepare(`
    SELECT id, title, summary FROM proposals
    WHERE id != ? AND status IN ('pending', 'approved')
  `).all(proposalId)

  const scored = []
  for (const c of candidates) {
    const tokens = tokenise(`${c.title} ${c.summary}`)
    const score = jaccard(subjectTokens, tokens)
    if (score >= SCORE_FLOOR) {
      scored.push({ id: c.id, title: c.title, score: Number(score.toFixed(3)) })
    }
  }

  scored.sort((a, b) => b.score - a.score)
  const top = scored.slice(0, TOP_N)

  db.prepare("UPDATE proposals SET similar_to_json = ? WHERE id = ?")
    .run(top.length > 0 ? JSON.stringify(top) : null, proposalId)

  return { id: proposalId, cached: top }
}

/**
 * Tokenise a string: lowercase, split on non-word chars, strip stopwords
 * and single-char tokens. Returns a Set for O(1) overlap.
 */
export function tokenise(text) {
  if (!text) return new Set()
  const tokens = new Set()
  const parts = String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u)
  for (const p of parts) {
    if (!p || p.length < 2) continue
    if (STOPWORDS.has(p)) continue
    tokens.add(p)
  }
  return tokens
}

/**
 * Jaccard similarity = |A ∩ B| / |A ∪ B|.
 */
export function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 0
  let inter = 0
  for (const t of a) if (b.has(t)) inter += 1
  const union = a.size + b.size - inter
  return union === 0 ? 0 : inter / union
}

export const __test__ = { tokenise, jaccard, TOP_N, SCORE_FLOOR }
