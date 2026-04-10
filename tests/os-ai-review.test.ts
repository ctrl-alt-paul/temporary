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
let workflowAiReview: typeof import('../server/services/osWorkflowAiReview.js')
let defService: typeof import('../server/services/osDefinitionService.js')
let versionService: typeof import('../server/services/osVersionService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-ai-review-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  aiReviewService = await import('../server/services/osAiReviewService.js')
  workflowAiReview = await import('../server/services/osWorkflowAiReview.js')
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

  it('surfaces raw_text + parser-failure notice when the model response is unparseable', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway('not JSON, just chatter')
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    // Unparseable response → empty recommendations but still source='llm',
    // with raw_text surfaced and the notice flagging the parse failure.
    expect(result.source).toBe('llm')
    expect(result.recommendations).toEqual([])
    expect(result.raw_text).toBe('not JSON, just chatter')
    expect(result.notice).toMatch(/no parseable recommendations envelope/i)
  })

  it('does NOT set raw_text when the parser succeeds (even with empty list)', async () => {
    const def = makePublishedDef()
    const gateway = mockGateway('<recommendations>{"recommendations":[]}</recommendations>')
    const result = await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(result.raw_text).toBeNull()
    expect(result.notice).toMatch(/no recommendations/i)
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
  it('returns null for empty / non-string input (signals "no envelope found")', () => {
    expect(aiReviewService.parseRecommendations('')).toBeNull()
    expect(aiReviewService.parseRecommendations(null as any)).toBeNull()
  })

  it('returns null when no envelope can be parsed at all', () => {
    expect(aiReviewService.parseRecommendations('just chatter, no JSON here')).toBeNull()
  })

  it('returns [] when the envelope is found but the recommendations array is empty', () => {
    const text = '<recommendations>{"recommendations":[]}</recommendations>'
    expect(aiReviewService.parseRecommendations(text)).toEqual([])
  })

  it('parses a bare JSON array inside <recommendations> (no recommendations key)', () => {
    const text = `<recommendations>[{"id":"r1","kind":"edit_content","title":"x","description":"y"}]</recommendations>`
    const recs = aiReviewService.parseRecommendations(text)
    expect(recs).not.toBeNull()
    expect(recs!.length).toBe(1)
    expect(recs![0].id).toBe('r1')
  })

  it('parses an unclosed <recommendations> tag (model forgot the closing tag)', () => {
    const text = `<recommendations>\n[{"id":"r1","kind":"edit_content","title":"x","description":"y"}]`
    const recs = aiReviewService.parseRecommendations(text)
    expect(recs).not.toBeNull()
    expect(recs!.length).toBe(1)
  })

  it('parses a bare top-level JSON array with no envelope at all', () => {
    const text = `[{"id":"r1","kind":"note","title":"hi","description":"ok"}]`
    const recs = aiReviewService.parseRecommendations(text)
    expect(recs).not.toBeNull()
    expect(recs!.length).toBe(1)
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
    const draft = workflowAiReview.createDraftFromReview(def.id, {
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
    const draft = workflowAiReview.createDraftFromReview(def.id, { content_body: 'edit' })
    const meta = JSON.parse(draft.metadata_json)
    expect(meta.applied_recommendation_ids).toEqual([])
  })

  it('throws NotFoundError for unknown definition', () => {
    expect(() => workflowAiReview.createDraftFromReview('nope', { content_body: 'x' }))
      .toThrow(/not found/)
  })
})

// ─── streaming review ─────────────────────────────────────────────────────

function streamGateway(text: string, error: string | null = null) {
  return {
    sendAndStream: async (_sessionKey: string, _prompt: string, opts: any) => {
      // Emit the text in chunks so the test sees the streaming surface.
      const mid = Math.floor(text.length / 2)
      if (text.length > 0 && opts?.onDelta) {
        opts.onDelta(text.slice(0, mid))
        opts.onDelta(text.slice(mid))
      }
      return { text, usage: { prompt_tokens: 80, completion_tokens: 40 }, error }
    },
    chatCompletion: async () => ({ text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: null }),
  }
}

describe('osAiReviewService.reviewDefinitionStream', () => {
  it('emits chunks via the onChunk callback and returns the parsed envelope', async () => {
    const def = makePublishedDef()
    const gateway = streamGateway(
      `<recommendations>{"recommendations":[{"id":"r1","kind":"note","title":"hi","description":"d"}]}</recommendations>`
    )
    const chunks: string[] = []
    const result = await aiReviewService.reviewDefinitionStream(
      def.id,
      { gateway },
      (chunk: string) => chunks.push(chunk),
    )
    expect(chunks.length).toBe(2)
    expect(chunks.join('')).toContain('<recommendations>')
    expect(result.source).toBe('llm')
    expect(result.recommendations.length).toBe(1)
  })

  it('falls back to the stub envelope when the stream errors', async () => {
    const def = makePublishedDef()
    const gateway = streamGateway('', 'gateway down')
    const result = await aiReviewService.reviewDefinitionStream(def.id, { gateway }, () => {})
    expect(result.source).toBe('stub')
    expect(result.notice).toContain('gateway down')
  })
})

// ─── streaming apply (real LLM-driven edit) ────────────────────────────────

describe('osAiReviewService.applyRecommendations', () => {
  function applyGateway(text: string) {
    return {
      sendAndStream: async (_k: string, _p: string, opts: any) => {
        if (text && opts?.onDelta) opts.onDelta(text)
        return { text, usage: { prompt_tokens: 200, completion_tokens: 100 }, error: null }
      },
      chatCompletion: async () => ({
        text,
        usage: { prompt_tokens: 200, completion_tokens: 100 },
        error: null,
      }),
    }
  }

  const RECS = [
    { id: 'r1', kind: 'edit_content', title: 'tighten', description: 'shorter', target: 'line 1' },
  ]

  it('runs the second LLM call and creates a draft with the edited content', async () => {
    const def = makePublishedDef('# original heading\n\nbody')
    const gateway = applyGateway('<content># edited heading\n\nshorter body</content>')
    const { draft, applied_count, usage } = await aiReviewService.applyRecommendations(def.id, {
      recommendations: RECS,
      gateway,
    })
    expect(draft.content_body).toBe('# edited heading\n\nshorter body')
    expect(draft.published_at).toBeNull()
    expect(applied_count).toBe(1)
    expect(usage?.prompt_tokens).toBe(200)
    const meta = JSON.parse(draft.metadata_json)
    expect(meta.source).toBe('ai_review')
    expect(meta.applied_recommendation_ids).toEqual(['r1'])
    expect(meta.apply_method).toBe('llm_reprompt')
  })

  it('falls back to raw text when the model omits the <content> tags', async () => {
    const def = makePublishedDef('original')
    const gateway = applyGateway('just the new content, no tags')
    const { draft } = await aiReviewService.applyRecommendations(def.id, {
      recommendations: RECS,
      gateway,
    })
    expect(draft.content_body).toBe('just the new content, no tags')
  })

  it('rejects when no recommendations are supplied', async () => {
    const def = makePublishedDef('x')
    await expect(aiReviewService.applyRecommendations(def.id, {
      recommendations: [],
      gateway: applyGateway('x'),
    })).rejects.toThrow(/at least one recommendation/)
  })

  it('rejects when the definition has no published version', async () => {
    counter += 1
    const def = defService.createDefinition({
      definition_type: 'playbook', key: `apply/no-pub-${counter}`, title: 'no pub',
    })
    await expect(aiReviewService.applyRecommendations(def.id, {
      recommendations: RECS,
      gateway: applyGateway('x'),
    })).rejects.toThrow(/no published version/)
  })

  it('surfaces a clean error when the model call errors', async () => {
    const def = makePublishedDef('x')
    const gateway = {
      sendAndStream: async () => ({ text: '', usage: null, error: 'gateway 503' }),
      chatCompletion: async () => ({ text: '', usage: null, error: 'gateway 503' }),
    }
    await expect(aiReviewService.applyRecommendations(def.id, {
      recommendations: RECS,
      gateway,
    })).rejects.toThrow(/AI apply failed/)
  })
})

describe('osAiReviewService.applyRecommendationsStream', () => {
  it('emits chunks while producing the edited content and persists the draft', async () => {
    const def = makePublishedDef('original')
    const gateway = {
      sendAndStream: async (_k: string, _p: string, opts: any) => {
        opts?.onDelta?.('<content>')
        opts?.onDelta?.('# new')
        opts?.onDelta?.('</content>')
        return { text: '<content># new</content>', usage: null, error: null }
      },
      chatCompletion: async () => ({ text: '', usage: null, error: null }),
    }
    const chunks: string[] = []
    const { draft } = await aiReviewService.applyRecommendationsStream(
      def.id,
      { recommendations: [{ id: 'r1', title: 'x' }], gateway },
      (c: string) => chunks.push(c),
    )
    expect(chunks.length).toBe(3)
    expect(chunks.join('')).toBe('<content># new</content>')
    expect(draft.content_body).toBe('# new')
  })
})

// ─── evidence injection (#2) ───────────────────────────────────────────────

describe('reviewDefinition — evidence injection', () => {
  it('passes the evidence_summary back in the envelope when results exist', async () => {
    const evidence = await import('../server/services/osEvidenceService.js')
    const resultService = await import('../server/services/osValidationResultService.js')

    const validationDef = defService.createDefinition({
      definition_type: 'validation',
      key: `validation/test-${counter}-evidence`,
      title: 'test',
    })
    const v = versionService.createDraft(validationDef.id, {
      content_body: JSON.stringify({ source_file: 'validationService.js' }),
      content_format: 'json',
    })
    versionService.publishDraft(v.id)

    // Record an attempt + a validation result against the validation def
    const attempt = evidence.startAttempt({
      source_type: 'task', source_id: 'task-evidence', engine_type: 'openclaw',
    })
    evidence.completeAttempt(attempt.id, { summary: 'all good' })
    resultService.recordResult({
      attempt_id: attempt.id,
      validation_definition_id: validationDef.id,
      status: 'passed',
    })

    let capturedPrompt: string | null = null
    const gateway = {
      chatCompletion: async (_k: string, msgs: any[]) => {
        capturedPrompt = msgs[1]?.content ?? null
        return {
          text: '<recommendations>{"recommendations":[]}</recommendations>',
          usage: { prompt_tokens: 50, completion_tokens: 10 },
          error: null,
        }
      },
    }

    const result = await aiReviewService.reviewDefinition(validationDef.id, { gateway })
    expect(result.evidence_summary).not.toBeNull()
    expect(result.evidence_summary?.validation_total).toBe(1)
    // The prompt should mention the recorded validation results
    expect(capturedPrompt).toContain('validation result')
    expect(capturedPrompt).toContain('1 passed')
  })

  it('omits the evidence section when nothing is recorded', async () => {
    const def = makePublishedDef('# fresh playbook with no results')
    let capturedPrompt: string | null = null
    const gateway = {
      chatCompletion: async (_k: string, msgs: any[]) => {
        capturedPrompt = msgs[1]?.content ?? null
        return {
          text: '<recommendations>{"recommendations":[]}</recommendations>',
          usage: null, error: null,
        }
      },
    }
    await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(capturedPrompt).not.toContain('Observed runtime evidence')
  })
})

// ─── parseAppliedContent unit ──────────────────────────────────────────────

describe('parseAppliedContent', () => {
  it('extracts the body from <content>...</content>', () => {
    expect(aiReviewService.parseAppliedContent('<content># hi</content>')).toBe('# hi')
  })

  it('returns null when no envelope is present', () => {
    expect(aiReviewService.parseAppliedContent('no envelope here')).toBeNull()
  })

  it('returns null for empty / non-string input', () => {
    expect(aiReviewService.parseAppliedContent('')).toBeNull()
    expect(aiReviewService.parseAppliedContent(null as any)).toBeNull()
  })
})

// ─── managed AI prompt loaders (Piece A2) ──────────────────────────────────

describe('osAiReviewService — managed prompt loaders', () => {
  it('falls back to the default constant when the prompt definition is not seeded', () => {
    // beforeEach wipes os_definitions, so no prompt/ai-review-system row exists.
    expect(aiReviewService.getReviewSystemPrompt()).toContain('editorial reviewer')
    expect(aiReviewService.getApplySystemPrompt()).toContain('careful copy editor')
  })

  it('returns the published version content_body once the prompt is seeded', async () => {
    const aiImporter = await import('../server/services/osImportAiPrompts.js')
    aiImporter.importAiPrompts()
    expect(aiReviewService.getReviewSystemPrompt()).toContain('editorial reviewer')
    expect(aiReviewService.getApplySystemPrompt()).toContain('careful copy editor')

    // Edit the seeded prompt and confirm the loader picks up the new version.
    const seeded = defService.getDefinitionByKey('prompt/ai-review-system')
    const draft = versionService.createDraft(seeded.id, {
      content_body: 'CUSTOM REVIEW PROMPT for the OS',
      content_format: 'text',
    })
    versionService.publishDraft(draft.id)
    expect(aiReviewService.getReviewSystemPrompt()).toBe('CUSTOM REVIEW PROMPT for the OS')
  })

  it('reviewDefinition uses the dynamically-loaded review prompt', async () => {
    const aiImporter = await import('../server/services/osImportAiPrompts.js')
    aiImporter.importAiPrompts()
    const seeded = defService.getDefinitionByKey('prompt/ai-review-system')
    const draft = versionService.createDraft(seeded.id, {
      content_body: 'I AM THE NEW REVIEW SYSTEM PROMPT',
      content_format: 'text',
    })
    versionService.publishDraft(draft.id)

    const def = makePublishedDef('# pb')
    let capturedSystem: string | null = null
    const gateway = {
      chatCompletion: async (_k: string, msgs: any[]) => {
        capturedSystem = msgs.find((m) => m.role === 'system')?.content ?? null
        return {
          text: '<recommendations>{"recommendations":[]}</recommendations>',
          usage: null, error: null,
        }
      },
    }
    await aiReviewService.reviewDefinition(def.id, { gateway })
    expect(capturedSystem).toBe('I AM THE NEW REVIEW SYSTEM PROMPT')
  })

  it('applyRecommendations uses the dynamically-loaded apply prompt', async () => {
    const aiImporter = await import('../server/services/osImportAiPrompts.js')
    aiImporter.importAiPrompts()
    const seeded = defService.getDefinitionByKey('prompt/ai-review-apply')
    const draft = versionService.createDraft(seeded.id, {
      content_body: 'CUSTOM APPLY PROMPT',
      content_format: 'text',
    })
    versionService.publishDraft(draft.id)

    const def = makePublishedDef('# pb')
    let capturedSystem: string | null = null
    const gateway = {
      sendAndStream: async () => ({ text: '<content>edited</content>', usage: null, error: null }),
      chatCompletion: async (_k: string, msgs: any[]) => {
        capturedSystem = msgs.find((m) => m.role === 'system')?.content ?? null
        return { text: '<content>edited</content>', usage: null, error: null }
      },
    }
    await aiReviewService.applyRecommendations(def.id, {
      recommendations: [{ id: 'r1', kind: 'note', title: 't', description: 'd', target: null }],
      gateway,
    })
    expect(capturedSystem).toBe('CUSTOM APPLY PROMPT')
  })
})
