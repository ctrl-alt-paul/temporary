/**
 * Phase E §04 §2 — intent parser tests (sub-step C).
 * Covers the rule matcher for the 16 canonical intents + the LLM fallback
 * path (injected sender) + validator rejection of malformed LLM responses.
 *
 * The parser is pure — no DB dependency. No fixture setup needed.
 */
import { describe, it, expect } from 'vitest'
import * as intentParser from '../server/services/dex/intentParser.js'

function ruleOnly(text: string) {
  return intentParser.parseIntent(text, { skipLlm: true })
}

describe('intentParser — rule matcher', () => {
  it('complete project', async () => {
    const r = await ruleOnly('Complete project Gloworm')
    expect(r.intent).toBe('complete_project')
    expect(r.params.project_name).toBe('Gloworm')
    expect(r.matched_by).toBe('rule')
    expect(r.confidence).toBe('high')
  })

  it('finish current stage', async () => {
    const r = await ruleOnly('Finish current stage of Gloworm')
    expect(r.intent).toBe('complete_stage')
    expect(r.params.project_name).toBe('Gloworm')
  })

  it('finish everything safe → complete_project with safe_only', async () => {
    const r = await ruleOnly('Finish everything safe in Gloworm, stop before anything risky')
    expect(r.intent).toBe('complete_project')
    expect(r.params.safe_only).toBe(true)
  })

  it('start at time', async () => {
    const r = await ruleOnly('Start project Gloworm at 12pm today')
    expect(r.intent).toBe('start_at_time')
    expect(r.params.start_at).toBe('12pm today')
  })

  it('plan over window', async () => {
    const r = await ruleOnly('Plan project Gloworm over 6 hours starting 12pm today')
    expect(r.intent).toBe('plan_over_window')
    expect(r.params.window_hours).toBe(6)
    expect(r.params.start_at).toBe('12pm today')
  })

  it('overnight safe', async () => {
    const r = await ruleOnly('Queue safe overnight work for all active projects')
    expect(r.intent).toBe('overnight_safe')
  })

  it('feasibility check', async () => {
    const r = await ruleOnly('Can we finish the remaining tasks in Gloworm with available credits?')
    expect(r.intent).toBe('feasibility_check')
    expect(r.params.project_name).toBe('Gloworm')
  })

  it('cheapest path', async () => {
    const r = await ruleOnly('Show me the cheapest path to finishing Gloworm')
    expect(r.intent).toBe('cheapest_plan')
    expect(r.params.optimize).toBe('cheapest')
  })

  it('fastest path', async () => {
    const r = await ruleOnly('Show me the fastest path to finishing Gloworm')
    expect(r.intent).toBe('fastest_plan')
  })

  it('deadline plan', async () => {
    const r = await ruleOnly('Finish Gloworm by Friday 5pm')
    expect(r.intent).toBe('deadline_plan')
    expect(r.params.deadline).toBe('Friday 5pm')
  })

  it('pin engine (start with)', async () => {
    const r = await ruleOnly('Start project Gloworm using only cursor+composer-2')
    expect(r.intent).toBe('pin_engine')
    expect(r.params.engine).toBe('cursor')
    expect(r.params.model).toBe('composer-2')
  })

  it('pin engine (use X for Y)', async () => {
    const r = await ruleOnly('Use claude-code for project Gloworm')
    expect(r.intent).toBe('pin_engine')
    expect(r.params.engine).toBe('claude-code')
  })

  it('review project', async () => {
    const r = await ruleOnly('Review project Gloworm and propose improvements')
    expect(r.intent).toBe('review_project')
    expect(r.params.project_name).toBe('Gloworm')
  })

  it('audit PS', async () => {
    const r = await ruleOnly('Audit PS for problems needing my attention')
    expect(r.intent).toBe('audit_ps')
  })

  it('research', async () => {
    const r = await ruleOnly('Research competitors in the X space')
    expect(r.intent).toBe('research')
    expect(r.params.topic).toBe('competitors in the X space')
  })

  it('validate proposal', async () => {
    const r = await ruleOnly('Validate proposal abc-123 with Claude Sonnet')
    expect(r.intent).toBe('validate_proposal')
    expect(r.params.proposal_id).toBe('abc-123')
    expect(r.params.provider).toBe('Claude Sonnet')
  })

  it('pause project', async () => {
    const r = await ruleOnly('Pause project Gloworm')
    expect(r.intent).toBe('pause')
  })

  it('resume project', async () => {
    const r = await ruleOnly('Resume project Gloworm')
    expect(r.intent).toBe('resume')
  })

  it('cancel plan', async () => {
    const r = await ruleOnly('Cancel plan p1')
    expect(r.intent).toBe('cancel')
    expect(r.params.target).toBe('p1')
  })

  it('what is blocking', async () => {
    const r = await ruleOnly("What's stopping project Gloworm from finishing?")
    expect(r.intent).toBe('what_is_blocking')
  })
})

// ─── Fallback behaviour ───────────────────────────────────────────────────

describe('intentParser — fallback', () => {
  it('empty input returns unknown', async () => {
    const r = await intentParser.parseIntent('')
    expect(r.intent).toBe('unknown')
  })

  it('null input returns unknown', async () => {
    const r = await intentParser.parseIntent(null as any)
    expect(r.intent).toBe('unknown')
  })

  it('skipLlm + no rule match returns unknown', async () => {
    const r = await intentParser.parseIntent('Please bake me a pie', { skipLlm: true })
    expect(r.intent).toBe('unknown')
    expect(r.matched_by).toBe('fallback')
  })
})

// ─── LLM fallback with injected sender ────────────────────────────────────

describe('intentParser — LLM fallback (injected sender)', () => {
  it('accepts a valid classification from the LLM', async () => {
    const sender = async (_prompt: string, _validate: any) => ({
      data: { intent: 'feasibility_check', params: { project_name: 'Mystery' }, confidence: 'medium' },
    })
    const r = await intentParser.parseIntent('Totally unparseable question about Mystery', {
      llmSender: sender as any,
    })
    expect(r.intent).toBe('feasibility_check')
    expect(r.matched_by).toBe('llm')
    expect(r.confidence).toBe('medium')
    expect(r.params.project_name).toBe('Mystery')
  })

  it('rejects an invalid intent from the LLM', async () => {
    const sender = async () => ({ data: { intent: 'detonate', params: {}, confidence: 'high' } })
    const r = await intentParser.parseIntent('something', { llmSender: sender as any })
    expect(r.intent).toBe('unknown')
    expect(r.matched_by).toBe('fallback')
  })

  it('handles LLM errors gracefully', async () => {
    const sender = async () => { throw new Error('network down') }
    const r = await intentParser.parseIntent('something', { llmSender: sender as any })
    expect(r.intent).toBe('unknown')
  })
})

// ─── validateClassification ───────────────────────────────────────────────

describe('intentParser.validateClassification', () => {
  const { validateClassification } = (intentParser as any).__test__

  it('accepts well-formed classification', () => {
    const v = validateClassification({ intent: 'complete_project', params: {}, confidence: 'high' })
    expect(v.valid).toBe(true)
  })

  it('rejects unknown intent', () => {
    const v = validateClassification({ intent: 'bogus', params: {}, confidence: 'high' })
    expect(v.valid).toBe(false)
  })

  it('rejects non-object params', () => {
    const v = validateClassification({ intent: 'complete_project', params: 'nope', confidence: 'high' })
    expect(v.valid).toBe(false)
  })
})

// ─── Slice 06 — contextual "yes" after COMPLETION_REVIEW_OFFERED ──────

describe('intentParser — completion-review contextual rule', () => {
  const ctx = { pendingCompletionReview: { project_id: 'pReview', offered_at: '2026-04-19T10:00:00Z' } }

  it('resolves "yes" after a completion offer to review_project', async () => {
    const r = await intentParser.parseIntent('yes', { skipLlm: true, ctx })
    expect(r.intent).toBe('review_project')
    expect(r.params.project_id).toBe('pReview')
    expect(r.matched_by).toBe('context')
    expect(r.confidence).toBe('high')
  })

  it('resolves "Yes please" / "yeah" / "sure" likewise', async () => {
    for (const text of ['Yes please', 'yeah', 'sure', 'Sure.', 'yep', 'okay']) {
      const r = await intentParser.parseIntent(text, { skipLlm: true, ctx })
      expect(r.intent).toBe('review_project')
      expect(r.matched_by).toBe('context')
    }
  })

  it('resolves "review it" / "go ahead" / "do it" / "let\'s do it"', async () => {
    for (const text of ['review it', 'Go ahead', 'go ahead and review', "let's do it", 'do it']) {
      const r = await intentParser.parseIntent(text, { skipLlm: true, ctx })
      expect(r.intent).toBe('review_project')
      expect(r.matched_by).toBe('context')
    }
  })

  it('ignores "yes" when no pending offer in ctx', async () => {
    const r = await intentParser.parseIntent('yes', { skipLlm: true })
    expect(r.intent).not.toBe('review_project')
  })

  it('does not override a text-matched canonical rule', async () => {
    // "review project Foo" matches the existing review_project rule
    // directly — contextual rule must not clobber it with a different
    // project_id.
    const r = await intentParser.parseIntent('review project Foo', { skipLlm: true, ctx })
    expect(r.intent).toBe('review_project')
    expect(r.params.project_name).toBe('Foo')
    expect(r.matched_by).toBe('rule') // canonical rule wins over contextual
  })

  it('ignores "no" / "not now" after the offer', async () => {
    for (const text of ['no', 'not now', 'skip it', 'maybe later']) {
      const r = await intentParser.parseIntent(text, { skipLlm: true, ctx })
      expect(r.intent).toBe('unknown')
    }
  })
})
