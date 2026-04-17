/**
 * Phase E §10-C — proposal similarity detection tests.
 * Covers: tokenise + jaccard math, detectAndCache caching,
 * score floor, top-N limit, empty subject clearing, stopword handling.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let proposalService: any
let similarity: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-similarity-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  proposalService = await import('../server/services/proposalService.js')
  similarity = await import('../server/services/dex/proposalSimilarityService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  sqlite.getDb().prepare('DELETE FROM proposals').run()
}

beforeEach(() => resetWorld())

// ─── Tokenise + Jaccard ───────────────────────────────────────────────────

describe('tokenise', () => {
  it('lowercases and splits on non-word chars', () => {
    const t = similarity.tokenise('Hello, World! Multi-word input.')
    expect(t.has('hello')).toBe(true)
    expect(t.has('world')).toBe(true)
    expect(t.has('multi')).toBe(true)
    expect(t.has('word')).toBe(true)
    expect(t.has('input')).toBe(true)
  })

  it('strips stopwords and single-char tokens', () => {
    const t = similarity.tokenise('a the of in x and for review')
    expect(t.has('review')).toBe(true)
    expect(t.has('a')).toBe(false)
    expect(t.has('the')).toBe(false)
    expect(t.has('of')).toBe(false)
    expect(t.has('x')).toBe(false)
  })

  it('handles empty / null input', () => {
    expect(similarity.tokenise('').size).toBe(0)
    expect(similarity.tokenise(null).size).toBe(0)
  })
})

describe('jaccard', () => {
  it('identical sets score 1', () => {
    const a = new Set(['alpha', 'beta', 'gamma'])
    expect(similarity.jaccard(a, new Set([...a]))).toBe(1)
  })

  it('disjoint sets score 0', () => {
    expect(similarity.jaccard(new Set(['a', 'b']), new Set(['c', 'd']))).toBe(0)
  })

  it('half-overlap scores ~0.333 (2 common / 6 union)', () => {
    const a = new Set(['alpha', 'beta', 'gamma', 'delta'])
    const b = new Set(['alpha', 'beta', 'epsilon', 'zeta'])
    expect(similarity.jaccard(a, b)).toBeCloseTo(2 / 6)
  })
})

// ─── detectAndCache ───────────────────────────────────────────────────────

describe('detectAndCache', () => {
  it('caches a high-similarity match above the floor', () => {
    const p1 = proposalService.createProposal({
      title: 'Improve calendar rendering',
      summary: 'Make calendar blocks render faster with virtualisation',
      type: 'feature', source: 'open_scan',
    })
    const p2 = proposalService.createProposal({
      title: 'Improve calendar rendering performance',
      summary: 'Virtualise calendar blocks for smoother scroll',
      type: 'feature', source: 'open_scan',
    })
    const result = similarity.detectAndCache(p2.id)
    expect(result.cached.length).toBeGreaterThan(0)
    expect(result.cached[0].id).toBe(p1.id)
    expect(result.cached[0].score).toBeGreaterThan(0.2)
    const row = sqlite.getDb().prepare('SELECT similar_to_json FROM proposals WHERE id = ?').get(p2.id)
    const parsed = JSON.parse(row.similar_to_json)
    expect(parsed[0].id).toBe(p1.id)
    expect(parsed[0].title).toBe('Improve calendar rendering')
  })

  it('returns empty + nulls the cache when nothing matches', () => {
    proposalService.createProposal({
      title: 'Unrelated topic here',
      summary: 'About completely different things with unique words',
      type: 'feature', source: 'open_scan',
    })
    const p2 = proposalService.createProposal({
      title: 'Alpha beta gamma zulu',
      summary: 'Greek letters and such unrelated stuff',
      type: 'feature', source: 'open_scan',
    })
    const result = similarity.detectAndCache(p2.id)
    expect(result.cached).toEqual([])
    const row = sqlite.getDb().prepare('SELECT similar_to_json FROM proposals WHERE id = ?').get(p2.id)
    expect(row.similar_to_json).toBeNull()
  })

  it('caps results at TOP_N', () => {
    const base = { title: 'calendar rendering performance', summary: 'speed up calendar display', type: 'feature', source: 'open_scan' }
    for (let i = 0; i < 5; i += 1) {
      proposalService.createProposal({ ...base, title: `${base.title} ${i}` })
    }
    const p = proposalService.createProposal(base)
    const result = similarity.detectAndCache(p.id)
    expect(result.cached.length).toBeLessThanOrEqual(3)
  })

  it('excludes merged / rejected proposals from candidate pool', () => {
    const existing = proposalService.createProposal({
      title: 'calendar render speed',
      summary: 'make calendar faster with virtualisation',
      type: 'feature', source: 'open_scan',
    })
    proposalService.updateProposal(existing.id, { status: 'rejected' })
    const p = proposalService.createProposal({
      title: 'calendar render speed',
      summary: 'make calendar faster with virtualisation',
      type: 'feature', source: 'open_scan',
    })
    const result = similarity.detectAndCache(p.id)
    expect(result.cached).toEqual([])
  })

  it('returns null for unknown id', () => {
    expect(similarity.detectAndCache('ghost')).toBeNull()
  })
})

// ─── Integration: createProposal fires similarity ─────────────────────────

describe('createProposal — async similarity fire', () => {
  it('eventually populates similar_to_json after creation', async () => {
    const p1 = proposalService.createProposal({
      title: 'Calendar performance improvement',
      summary: 'Virtualise calendar blocks for smoother scroll',
      type: 'feature', source: 'open_scan',
    })
    const p2 = proposalService.createProposal({
      title: 'Calendar performance improvement',
      summary: 'Virtualise calendar blocks to avoid lag',
      type: 'feature', source: 'open_scan',
    })
    // Dynamic import is fire-and-forget; wait a tick.
    await new Promise(r => setTimeout(r, 50))
    const row = sqlite.getDb().prepare('SELECT similar_to_json FROM proposals WHERE id = ?').get(p2.id)
    expect(row.similar_to_json).toBeTruthy()
    const cached = JSON.parse(row.similar_to_json)
    expect(cached[0].id).toBe(p1.id)
  })
})
