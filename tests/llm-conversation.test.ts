import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

// ─── LLM Conversation Engine ───────────────────────────────────────────────

describe('LLM Conversation Engine', () => {
  let createConversation: (...args: any[]) => any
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
    createConversation = mod.createConversation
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

  describe('conversation.send', () => {
    it('returns parsed data on first valid response', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"title": "Test"}',
        usage: { prompt_tokens: 100, completion_tokens: 50 },
        error: null,
      })

      const conversation = createConversation('session-1')
      const result = await conversation.send('prompt', {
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

    it('sends messages array (not string) to sendAndStream', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"ok": true}',
        usage: { prompt_tokens: 100, completion_tokens: 50 },
        error: null,
      })

      const conversation = createConversation('session-arr')
      await conversation.send('hello world', {})

      const sentMessages = mockSendAndStream.mock.calls[0][1]
      expect(Array.isArray(sentMessages)).toBe(true)
      expect(sentMessages).toEqual([
        { type: 'message', role: 'user', content: 'hello world' },
      ])
    })

    it('builds up message history across multiple send() calls', async () => {
      mockSendAndStream
        .mockResolvedValueOnce({
          text: '{"step": 1}',
          usage: { prompt_tokens: 100, completion_tokens: 50 },
          error: null,
        })
        .mockResolvedValueOnce({
          text: '{"step": 2}',
          usage: { prompt_tokens: 200, completion_tokens: 60 },
          error: null,
        })

      const conversation = createConversation('session-multi')
      await conversation.send('first prompt', {})
      await conversation.send('second prompt', {})

      // Second call should include full history (4 messages: user, assistant, user)
      const secondCallMessages = mockSendAndStream.mock.calls[1][1]
      expect(secondCallMessages).toHaveLength(3)
      expect(secondCallMessages[0]).toEqual({ type: 'message', role: 'user', content: 'first prompt' })
      expect(secondCallMessages[1]).toEqual({ type: 'message', role: 'assistant', content: '{"step": 1}' })
      expect(secondCallMessages[2]).toEqual({ type: 'message', role: 'user', content: 'second prompt' })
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

      const conversation = createConversation('session-2')
      const result = await conversation.send('prompt', {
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

    it('retry adds correction to message history', async () => {
      mockSendAndStream
        .mockResolvedValueOnce({
          text: '{"name": "wrong"}',
          usage: { prompt_tokens: 100, completion_tokens: 50 },
          error: null,
        })
        .mockResolvedValueOnce({
          text: '{"title": "Fixed"}',
          usage: { prompt_tokens: 80, completion_tokens: 40 },
          error: null,
        })

      const conversation = createConversation('session-retry-hist')
      await conversation.send('prompt', {
        validate: (data: any) => ({
          valid: !!data.title,
          errors: data.title ? [] : ['Missing title'],
        }),
      })

      // The retry call should have 3 messages: user, assistant (bad), user (correction)
      const retryCallMessages = mockSendAndStream.mock.calls[1][1]
      expect(retryCallMessages).toHaveLength(3)
      expect(retryCallMessages[0]).toEqual({ type: 'message', role: 'user', content: 'prompt' })
      expect(retryCallMessages[1]).toEqual({ type: 'message', role: 'assistant', content: '{"name": "wrong"}' })
      expect(retryCallMessages[2].role).toBe('user')
      expect(retryCallMessages[2].content).toContain('Missing title')
    })

    it('exhausts retries and returns partial data with errors', async () => {
      const badResponse = {
        text: '{"wrong": true}',
        usage: { prompt_tokens: 50, completion_tokens: 30 },
        error: null,
      }
      // Initial + 3 retries = 4 calls
      mockSendAndStream.mockResolvedValue(badResponse)

      const conversation = createConversation('session-3')
      const result = await conversation.send('prompt', {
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

      const conversation = createConversation('session-4')
      const result = await conversation.send('prompt', {})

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

      const conversation = createConversation('session-5')
      const result = await conversation.send('prompt', {})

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

      const conversation = createConversation('session-6')
      const result = await conversation.send('prompt', {})

      expect(result.data).toEqual({ result: true })
      expect(result.retries).toBe(1)
    })

    it('sets session label when provided', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"ok": true}',
        usage: { prompt_tokens: 50, completion_tokens: 20 },
        error: null,
      })

      const conversation = createConversation('session-7')
      await conversation.send('prompt', { label: 'Test Label' })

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

      const conversation = createConversation('session-8')
      const result = await conversation.send('prompt', {})

      expect(result.usage.prompt_tokens).toBe(270)
      expect(result.usage.completion_tokens).toBe(120)
    })

    it('getHistory() returns full conversation', async () => {
      mockSendAndStream.mockResolvedValueOnce({
        text: '{"step": 1}',
        usage: { prompt_tokens: 100, completion_tokens: 50 },
        error: null,
      })

      const conversation = createConversation('session-hist')
      await conversation.send('first prompt', {})

      const history = conversation.getHistory()
      expect(history).toEqual([
        { type: 'message', role: 'user', content: 'first prompt' },
        { type: 'message', role: 'assistant', content: '{"step": 1}' },
      ])
    })

    it('getUsage() accumulates across multiple send() calls', async () => {
      mockSendAndStream
        .mockResolvedValueOnce({
          text: '{"a": 1}',
          usage: { prompt_tokens: 100, completion_tokens: 50 },
          error: null,
        })
        .mockResolvedValueOnce({
          text: '{"b": 2}',
          usage: { prompt_tokens: 200, completion_tokens: 60 },
          error: null,
        })

      const conversation = createConversation('session-usage')
      await conversation.send('first', {})
      await conversation.send('second', {})

      const usage = conversation.getUsage()
      expect(usage.prompt_tokens).toBe(300)
      expect(usage.completion_tokens).toBe(110)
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
