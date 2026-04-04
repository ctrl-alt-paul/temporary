import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

// ─── LLM Conversation Engine ───────────────────────────────────────────────

describe('LLM Conversation Engine', () => {
  let sendAndValidate: (...args: any[]) => Promise<any>
  let buildCorrectionPrompt: (errors: string[], schema?: any) => string
  let parseJsonSafe: (text: string) => any

  const mockSendAndStream = vi.fn()
  const mockSetSessionLabel = vi.fn()

  beforeAll(async () => {
    vi.doMock('../server/services/gatewayHttpClient.js', () => ({
      sendAndStream: mockSendAndStream,
    }))
    vi.doMock('../server/services/gatewayWsUtil.js', () => ({
      setSessionLabel: mockSetSessionLabel,
    }))

    const mod = await import('../server/services/llmConversation.js')
    sendAndValidate = mod.sendAndValidate
    buildCorrectionPrompt = mod.buildCorrectionPrompt
    parseJsonSafe = mod.parseJsonSafe
  })

  beforeEach(() => {
    mockSendAndStream.mockReset()
    mockSetSessionLabel.mockReset()
    mockSetSessionLabel.mockResolvedValue(undefined)
  })

  describe('parseJsonSafe', () => {
    it('parses plain JSON object', () => {
      expect(parseJsonSafe('{"a": 1}')).toEqual({ a: 1 })
    })

    it('parses plain JSON array', () => {
      expect(parseJsonSafe('[{"a": 1}]')).toEqual([{ a: 1 }])
    })

    it('strips markdown fences with json tag', () => {
      expect(parseJsonSafe('```json\n{"a": 1}\n```')).toEqual({ a: 1 })
    })

    it('strips markdown fences without language tag', () => {
      expect(parseJsonSafe('```\n{"b": 2}\n```')).toEqual({ b: 2 })
    })

    it('extracts JSON object from surrounding text', () => {
      const text = 'Here is the result:\n{"key": "value"}\nEnd.'
      expect(parseJsonSafe(text)).toEqual({ key: 'value' })
    })

    it('extracts JSON array from surrounding text', () => {
      const text = 'Results:\n[{"a": 1}, {"b": 2}]\nDone.'
      expect(parseJsonSafe(text)).toEqual([{ a: 1 }, { b: 2 }])
    })

    it('returns null for non-JSON text', () => {
      expect(parseJsonSafe('not json at all')).toBeNull()
    })

    it('returns null for empty/null input', () => {
      expect(parseJsonSafe('')).toBeNull()
      expect(parseJsonSafe(null as any)).toBeNull()
      expect(parseJsonSafe(undefined as any)).toBeNull()
    })
  })

  describe('buildCorrectionPrompt', () => {
    it('includes all errors', () => {
      const prompt = buildCorrectionPrompt(['Missing "title"', 'Missing "summary"'])
      expect(prompt).toContain('Missing "title"')
      expect(prompt).toContain('Missing "summary"')
      expect(prompt).toContain('Your previous response had issues')
    })

    it('includes expected schema when provided', () => {
      const schema = { title: 'Example', type: 'new_product' }
      const prompt = buildCorrectionPrompt(['bad format'], schema)
      expect(prompt).toContain('"title"')
      expect(prompt).toContain('"new_product"')
      expect(prompt).toContain('Expected format')
    })

    it('works without schema', () => {
      const prompt = buildCorrectionPrompt(['error one'])
      expect(prompt).toContain('error one')
      expect(prompt).not.toContain('Expected format')
    })
  })

  describe('sendAndValidate', () => {
    it('returns parsed data on first valid response', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"title": "Test"}',
        usage: { prompt_tokens: 100, completion_tokens: 50 },
        error: null,
      })

      const result = await sendAndValidate('session-1', 'prompt', {
        validate: (data: any) => ({
          valid: !!data.title,
          errors: data.title ? [] : ['Missing title'],
        }),
      })

      expect(result.data).toEqual({ title: 'Test' })
      expect(result.retries).toBe(0)
      expect(result.errors).toEqual([])
      expect(result.usage.prompt_tokens).toBe(100)
      expect(result.usage.completion_tokens).toBe(50)
    })

    it('retries on invalid response and succeeds', async () => {
      // First call: invalid (missing title)
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"name": "wrong key"}',
        usage: { prompt_tokens: 100, completion_tokens: 50 },
        error: null,
      })
      // Retry: valid
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"title": "Fixed"}',
        usage: { prompt_tokens: 80, completion_tokens: 40 },
        error: null,
      })

      const result = await sendAndValidate('session-2', 'prompt', {
        validate: (data: any) => ({
          valid: !!data.title,
          errors: data.title ? [] : ['Missing title'],
        }),
      })

      expect(result.data).toEqual({ title: 'Fixed' })
      expect(result.retries).toBe(1)
      expect(result.errors).toEqual([])
      expect(result.usage.prompt_tokens).toBe(180)
      expect(result.usage.completion_tokens).toBe(90)
      expect(mockSendAndStream).toHaveBeenCalledTimes(2)
    })

    it('exhausts retries and returns partial data with errors', async () => {
      const badResponse = {
        text: '{"wrong": true}',
        usage: { prompt_tokens: 50, completion_tokens: 30 },
        error: null,
      }
      // Initial + 3 retries = 4 calls
      mockSendAndStream.mockResolvedValue(badResponse)

      const result = await sendAndValidate('session-3', 'prompt', {
        validate: (data: any) => ({
          valid: !!data.title,
          errors: ['Missing title'],
        }),
      })

      expect(result.data).toEqual({ wrong: true })
      expect(result.retries).toBe(3)
      expect(result.errors).toEqual(['Missing title'])
      expect(mockSendAndStream).toHaveBeenCalledTimes(4) // initial + 3 retries
    })

    it('handles LLM error on initial call', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '',
        usage: { prompt_tokens: 50, completion_tokens: 0 },
        error: 'Rate limited',
      })

      const result = await sendAndValidate('session-4', 'prompt', {})

      expect(result.data).toBeNull()
      expect(result.errors).toEqual(['LLM error: Rate limited'])
      expect(result.retries).toBe(0)
    })

    it('returns parsed data without validator', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"any": "json"}',
        usage: { prompt_tokens: 50, completion_tokens: 20 },
        error: null,
      })

      const result = await sendAndValidate('session-5', 'prompt', {})

      expect(result.data).toEqual({ any: 'json' })
      expect(result.retries).toBe(0)
      expect(result.errors).toEqual([])
    })

    it('retries on non-JSON response', async () => {
      // First: not JSON
      mockSendAndStream.mockResolvedValueOnce({
        text: 'Here is my analysis of the market...',
        usage: { prompt_tokens: 100, completion_tokens: 200 },
        error: null,
      })
      // Retry: valid JSON
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"result": true}',
        usage: { prompt_tokens: 80, completion_tokens: 30 },
        error: null,
      })

      const result = await sendAndValidate('session-6', 'prompt', {})

      expect(result.data).toEqual({ result: true })
      expect(result.retries).toBe(1)
    })

    it('sets session label when provided', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"ok": true}',
        usage: { prompt_tokens: 50, completion_tokens: 20 },
        error: null,
      })

      await sendAndValidate('session-7', 'prompt', { label: 'Test Label' })

      expect(mockSetSessionLabel).toHaveBeenCalledWith('session-7', 'Test Label')
    })

    it('accumulates usage across retries', async () => {
      mockSendAndStream
        .mockResolvedValueOnce({
          text: 'bad',
          usage: { prompt_tokens: 100, completion_tokens: 50 },
          error: null,
        })
        .mockResolvedValueOnce({
          text: 'still bad',
          usage: { prompt_tokens: 90, completion_tokens: 40 },
          error: null,
        })
        .mockResolvedValueOnce({
          text: '{"valid": true}',
          usage: { prompt_tokens: 80, completion_tokens: 30 },
          error: null,
        })

      const result = await sendAndValidate('session-8', 'prompt', {})

      expect(result.usage.prompt_tokens).toBe(270)
      expect(result.usage.completion_tokens).toBe(120)
    })
  })
})

// ─── Validation Section Schemas ─────────────────────────────────────────────

describe('Validation Section Schemas', () => {
  let VALIDATION_SECTIONS: any[]
  let CHALLENGE_SCHEMA: any

  beforeAll(async () => {
    const mod = await import('../server/services/validationSchemas.js')
    VALIDATION_SECTIONS = mod.VALIDATION_SECTIONS
    CHALLENGE_SCHEMA = mod.CHALLENGE_SCHEMA
  })

  describe('competitors_demand validator', () => {
    it('accepts valid data', () => {
      const section = VALIDATION_SECTIONS[0]
      const result = section.validate(section.example)
      expect(result.valid).toBe(true)
      expect(result.errors).toEqual([])
    })

    it('rejects missing competitors', () => {
      const section = VALIDATION_SECTIONS[0]
      const result = section.validate({ demand: section.example.demand })
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('Missing "competitors" object')
    })

    it('rejects non-array entries', () => {
      const section = VALIDATION_SECTIONS[0]
      const result = section.validate({
        competitors: { entries: 'not array', gap_summary: 'ok' },
        demand: section.example.demand,
      })
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('competitors.entries must be an array')
    })
  })

  describe('users_monetisation validator', () => {
    it('accepts valid data', () => {
      const section = VALIDATION_SECTIONS[1]
      const result = section.validate(section.example)
      expect(result.valid).toBe(true)
    })

    it('rejects missing monetisation', () => {
      const section = VALIDATION_SECTIONS[1]
      const result = section.validate({ target_users: section.example.target_users })
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('Missing "monetisation" object')
    })
  })

  describe('gtm_effort validator', () => {
    it('accepts valid data', () => {
      const section = VALIDATION_SECTIONS[2]
      const result = section.validate(section.example)
      expect(result.valid).toBe(true)
    })

    it('rejects missing go_to_market', () => {
      const section = VALIDATION_SECTIONS[2]
      const result = section.validate({ effort_vs_opportunity: section.example.effort_vs_opportunity })
      expect(result.valid).toBe(false)
    })
  })

  describe('risks_recommendation validator', () => {
    it('accepts valid proposal data', () => {
      const section = VALIDATION_SECTIONS[3]
      const result = section.validate(section.example, 'proposal')
      expect(result.valid).toBe(true)
    })

    it('accepts valid project data with project recommendations', () => {
      const section = VALIDATION_SECTIONS[3]
      const data = { ...section.example, recommendation: 'monetise_now' }
      const result = section.validate(data, 'project')
      expect(result.valid).toBe(true)
    })

    it('rejects invalid recommendation for proposal', () => {
      const section = VALIDATION_SECTIONS[3]
      const data = { ...section.example, recommendation: 'monetise_now' }
      const result = section.validate(data, 'proposal')
      expect(result.valid).toBe(false)
      expect(result.errors.some((e: string) => e.includes('recommendation must be one of'))).toBe(true)
    })

    it('rejects short rationale', () => {
      const section = VALIDATION_SECTIONS[3]
      const data = { ...section.example, rationale: 'Short' }
      const result = section.validate(data, 'proposal')
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('rationale must be a string of at least 20 characters')
    })

    it('rejects empty next_steps', () => {
      const section = VALIDATION_SECTIONS[3]
      const data = { ...section.example, next_steps: [] }
      const result = section.validate(data, 'proposal')
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('next_steps must be a non-empty array')
    })
  })

  describe('CHALLENGE_SCHEMA validator', () => {
    it('accepts valid challenge data', () => {
      const result = CHALLENGE_SCHEMA.validate(CHALLENGE_SCHEMA.example)
      expect(result.valid).toBe(true)
    })

    it('rejects missing fields', () => {
      const result = CHALLENGE_SCHEMA.validate({ competitor_challenges: 'ok' })
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('Missing demand_challenges string')
      expect(result.errors).toContain('Missing confidence_adjustment')
    })
  })
})

// ─── Proposal Array Validator ───────────────────────────────────────────────

describe('Proposal Array Validator', () => {
  let validateProposalArray: (data: any) => { valid: boolean; errors: string[] }

  beforeAll(async () => {
    const mod = await import('../server/services/scanExecutionService.js')
    validateProposalArray = mod.validateProposalArray
  })

  it('accepts valid proposal array', () => {
    const result = validateProposalArray([
      { title: 'Prop 1', summary: 'Summary 1', type: 'new_product' },
      { title: 'Prop 2', summary: 'Summary 2', type: 'feature' },
    ])
    expect(result.valid).toBe(true)
    expect(result.errors).toEqual([])
  })

  it('rejects non-array', () => {
    const result = validateProposalArray({ title: 'Not an array' })
    expect(result.valid).toBe(false)
    expect(result.errors).toContain('Response must be a JSON array of proposals')
  })

  it('rejects empty array', () => {
    const result = validateProposalArray([])
    expect(result.valid).toBe(false)
    expect(result.errors).toContain('Array is empty — expected at least 1 proposal')
  })

  it('catches missing required fields', () => {
    const result = validateProposalArray([
      { summary: 'No title', type: 'feature' },
      { title: 'No summary', type: 'feature' },
      { title: 'No type', summary: 'Has summary' },
    ])
    expect(result.valid).toBe(false)
    expect(result.errors).toContain('Proposal 0: missing "title"')
    expect(result.errors).toContain('Proposal 1: missing "summary"')
    expect(result.errors).toContain('Proposal 2: missing "type"')
  })
})
