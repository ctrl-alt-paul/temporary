/**
 * Tests for the Phase 4.4 AI review backend.
 * Verifies osAiReviewService.reviewDefinition wires the gateway,
 * parses recommendations, falls back to the stub envelope on error,
 * and that createDraftFromReview records the applied recommendation ids
 * in the new draft's metadata.
 *
 * The gateway is supplied via the `gateway` opts parameter — no real
 * network call.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let aiReviewService: typeof import('../server/services/osAiReviewService.js')
let defService: typeof import('../server/services/osDefinitionService.js')
let versionService: typeof import('../server/services/osVersionService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-ai-review-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  aiReviewService = await import('../server/services/osAiReviewService.js')
  defService = await import('../server/services/osDefinitionService.js')
  versionService = await import('../server/services/osVersionService.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_validation_results')
  db.exec('DELETE FROM os_artifacts')
  db.exec('DELETE FROM os_attempts')
  db.exec('DELETE FROM os_bindings')
  db.exec('DELETE FROM os_definition_versions')
  db.exec('DELETE FROM os_definitions')
})

let counter = 0
function makePublishedDef(content_body = '# original content') {
  counter += 1
  const def = defService.createDefinition({
    definition_type: 'playbook',
    key: `engineering/test-${counter}-${Date.now()}`,
    title: 'Test playbook',
    owner_domain: 'engineering',
  })
  const v = versionService.createDraft(def.id, { content_body, content_format: 'markdown' })
  versionService.publishDraft(v.id)
  return defService.getDefinition(def.id)
}

function mockGateway(text: string, error: string | null = null) {
  return {
    chatCompletion: async () => ({
      text,
      usage: { prompt_tokens: 100, completion_tokens: 50 },
      error,
    }),
  }
}

// ─── reviewDefinition happy path ───────────────────────────────────────────

describe('osAiReviewService.reviewDefinition — happy path', () => {
  it('parses tagged recommendations from a model response', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway(
      `Here are my notes:\n<recommendations>{"recommendations":[` +
      `{"id":"r1","kind":"edit_content","title":"Tighten intro","description":"First sentence is vague","target":"line 1"},` +
      `{"id":"r2","kind":"add_section","title":"Add success criteria","description":"Define what done looks like","target":"end"}` +
      `]}</recommendations>`
    )

    const result = await aiReviewService.reviewDefinition(def.id, {
      model: 'claude-sonnet-4-6', mode: 'critique', gateway,
    })

    expect(result.source).toBe('llm')
    expect(result.model).toBe('claude-sonnet-4-6')
    expect(result.mode).toBe('critique')
    expect(result.recommendations.length).toBe(2)
    expect(result.recommendations[0]).toMatchObject({
      id: 'r1', kind: 'edit_content', title: 'Tighten intro',
    })
    expect(result.recommendations[1].kind).toBe('add_section')
    expect(result.usage?.prompt_tokens).toBe(100)
    expect(result.notice).toBeNull()
  })

  it('parses bare JSON when the model omits the wrapping tags', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway(
      `{"recommendations":[{"id":"x","kind":"note","title":"Looks fine","description":"All good"}]}`
    )
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(result.recommendations.length).toBe(1)
    expect(result.recommendations[0].kind).toBe('note')
  })

  it('falls back to "note" for unknown recommendation kinds', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway(
      `<recommendations>{"recommendations":[{"id":"r1","kind":"made_up","title":"X","description":"Y"}]}</recommendations>`
    )
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(result.recommendations[0].kind).toBe('note')
  })

  it('caps recommendations at the per-call limit', async () => {
    const def = makePublishedDef()
    const recs = Array.from({ length: 30 }, (_, i) => ({
      id: `r${i}`, kind: 'note', title: `t${i}`, description: 'd',
    }))
    const gateway = mockGateway(
      `<recommendations>${JSON.stringify({ recommendations: recs })}</recommendations>`
    )
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(result.recommendations.length).toBeLessThanOrEqual(12)
  })

  it('returns an empty list with a "no recommendations" notice when the model is happy', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway(`<recommendations>{"recommendations":[]}</recommendations>`)
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(result.source).toBe('llm')
    expect(result.recommendations).toEqual([])
    expect(result.notice).toMatch(/no recommendations/i)
  })
})

// ─── reviewDefinition fallback paths ───────────────────────────────────────

describe('osAiReviewService.reviewDefinition — fallback paths', () => {
  it('returns the stub envelope when the gateway reports an error', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway('', 'Gateway connection failed: ECONNREFUSED')
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(result.source).toBe('stub')
    expect(result.recommendations).toEqual([])
    expect(result.notice).toContain('ECONNREFUSED')
  })

  it('returns the stub envelope when the gateway throws', async () => {
    const def = makePublishedDef()
    const gateway = {
      chatCompletion: async () => { throw new Error('boom') },
    }
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(result.source).toBe('stub')
    expect(result.notice).toContain('boom')
  })

  it('returns the stub envelope when the model response is unparseable', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway('not JSON, just chatter')
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    // Unparseable response → empty recommendations but still source='llm'
    expect(result.source).toBe('llm')
    expect(result.recommendations).toEqual([])
  })

  it('returns the stub envelope when no published version exists', async () => {
    counter += 1
    const def = defService.createDefinition({
      definition_type: 'playbook', key: `eng/no-pub-${counter}`, title: 'no pub',
    })
    const result = await aiReviewService.reviewDefinition(def.id, { gateway: mockGateway('x') })
    expect(result.source).toBe('stub')
    expect(result.notice).toContain('No published version')
  })

  it('throws NotFoundError for unknown definition', async () => {
    await expect(aiReviewService.reviewDefinition('nope', { gateway: mockGateway('x') }))
      .rejects.toThrow(/not found/)
  })
})

// ─── parseRecommendations unit ─────────────────────────────────────────────

describe('parseRecommendations', () => {
  it('returns [] for empty / non-string input', () => {
    expect(aiReviewService.parseRecommendations('')).toEqual([])
    expect(aiReviewService.parseRecommendations(null as any)).toEqual([])
  })

  it('drops items with neither title nor description', () => {
    const text = `<recommendations>${JSON.stringify({
      recommendations: [
        { id: 'a' },
        { id: 'b', title: 'has title' },
      ],
    })}</recommendations>`
    const recs = aiReviewService.parseRecommendations(text)
    expect(recs.length).toBe(1)
    expect(recs[0].id).toBe('b')
  })

  it('truncates very long titles', () => {
    const long = 'x'.repeat(500)
    const text = `<recommendations>${JSON.stringify({
      recommendations: [{ id: 'r', kind: 'note', title: long, description: 'd' }],
    })}</recommendations>`
    const recs = aiReviewService.parseRecommendations(text)
    expect(recs[0].title.length).toBe(200)
  })
})

// ─── createDraftFromReview ────────────────────────────────────────────────

describe('osAiReviewService.createDraftFromReview', () => {
  it('creates a draft with applied_recommendation_ids in metadata', () => {
    const def = makePublishedDef('original')
    const draft = aiReviewService.createDraftFromReview(def.id, {
      content_body: 'edited via AI suggestions',
      applied_recommendation_ids: ['r1', 'r2'],
      change_summary: 'apply 2 recs',
      created_by: 'tester',
    })
    expect(draft.published_at).toBeNull()
    expect(draft.content_body).toBe('edited via AI suggestions')
    expect(draft.change_summary).toBe('apply 2 recs')
    const meta = JSON.parse(draft.metadata_json)
    expect(meta.source).toBe('ai_review')
    expect(meta.applied_recommendation_ids).toEqual(['r1', 'r2'])
  })

  it('records an empty list when no recommendations are supplied', () => {
    const def = makePublishedDef('hi')
    const draft = aiReviewService.createDraftFromReview(def.id, { content_body: 'edit' })
    const meta = JSON.parse(draft.metadata_json)
    expect(meta.applied_recommendation_ids).toEqual([])
  })

  it('throws NotFoundError for unknown definition', () => {
    expect(() => aiReviewService.createDraftFromReview('nope', { content_body: 'x' }))
      .toThrow(/not found/)
  })
})
