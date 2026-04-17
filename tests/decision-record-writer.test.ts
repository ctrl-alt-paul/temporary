/**
 * Phase E §01 §4 — decisionRecordWriter pure-function builders.
 * Persist path is covered by integration tests once runTask is wired in step 3e.
 */
import { describe, it, expect } from 'vitest'
import {
  buildManualRecord,
  buildOrchestratedRecord,
} from '../server/services/dex/decisionRecordWriter.js'

describe('buildManualRecord', () => {
  it('marks decided_by=ceo_manual and scope=manual', () => {
    const rec = buildManualRecord({ engine: 'openclaw', model: 'main' })
    expect(rec.decided_by).toBe('ceo_manual')
    expect(rec.scope).toBe('manual')
  })

  it('omits specialist signals — only stage_setting considered', () => {
    const rec = buildManualRecord({ engine: 'openclaw', model: 'main' })
    expect(rec.signals_considered).toEqual(['stage_setting'])
    expect(rec.alternatives_considered).toEqual([])
    expect(rec.veto).toBeNull()
    expect(rec.override).toBeNull()
    expect(rec.pinned_override).toBeNull()
  })

  it('rationale reflects CEO button press by default', () => {
    const rec = buildManualRecord({ engine: 'openclaw', model: 'main' })
    expect(rec.chosen.rationale[0]).toMatch(/CEO pressed/)
  })

  it('rationale reflects scheduler replay when caller=scheduler', () => {
    const rec = buildManualRecord({ engine: 'openclaw', model: 'main', caller: 'scheduler' })
    expect(rec.chosen.rationale[0]).toMatch(/Scheduler/)
  })

  it('includes source_chain in rationale', () => {
    const rec = buildManualRecord({
      engine: 'cursor',
      model: 'composer-2',
      source_chain: ['task_override', 'stage_setting'],
    })
    expect(rec.chosen.rationale).toContain('Source: task_override')
    expect(rec.chosen.rationale).toContain('Source: stage_setting')
  })

  it('confidence defaults to high (CEO intent is explicit)', () => {
    const rec = buildManualRecord({ engine: 'openclaw', model: 'main' })
    expect(rec.confidence).toBe('high')
  })
})

describe('buildOrchestratedRecord', () => {
  const sampleDraft = {
    chosen: { tier: 2, engine: 'claude-code', model: 'haiku', expected_cost_usd: 0.18 },
    effective_floor: 2,
    signals_considered: ['role_default', 'task_type_floor', 'budget'],
    alternatives: [{ tier: 3, rejected_because: 'below floor' }],
    budget_state: { pct_used: 42, gate: 'ok' },
    credits_state: { claude: 78, openai: 92 },
    veto: null,
    pinned_override: null,
    confidence: 'high',
    rationale: ['Role default (Stride): tier-2', 'Budget OK'],
  }

  it('stamps decided_by and decided_at', () => {
    const rec = buildOrchestratedRecord(sampleDraft, { decided_by: 'dex' })
    expect(rec.decided_by).toBe('dex')
    expect(rec.decided_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('preserves chosen tier/engine/model and rationale', () => {
    const rec = buildOrchestratedRecord(sampleDraft, { decided_by: 'dex' })
    expect(rec.chosen.tier).toBe(2)
    expect(rec.chosen.engine).toBe('claude-code')
    expect(rec.chosen.model).toBe('haiku')
    expect(rec.chosen.expected_cost_usd).toBe(0.18)
    expect(rec.chosen.rationale).toContain('Role default (Stride): tier-2')
  })

  it('defaults scope to orchestrated; flips to pinned_run_only when pin present', () => {
    const withoutPin = buildOrchestratedRecord(sampleDraft, { decided_by: 'dex' })
    expect(withoutPin.scope).toBe('orchestrated')

    const withPin = buildOrchestratedRecord(
      { ...sampleDraft, pinned_override: { engine: 'cursor', model: 'composer-2' } },
      { decided_by: 'dex' }
    )
    expect(withPin.scope).toBe('pinned_run_only')
    expect(withPin.pinned_override).toEqual({ engine: 'cursor', model: 'composer-2' })
  })

  it('supports specialist as decided_by', () => {
    const rec = buildOrchestratedRecord(sampleDraft, { decided_by: 'specialist:stride' })
    expect(rec.decided_by).toBe('specialist:stride')
  })

  it('defaults confidence to medium when draft omits it', () => {
    const { confidence, ...rest } = sampleDraft
    const rec = buildOrchestratedRecord(rest, { decided_by: 'dex' })
    expect(rec.confidence).toBe('medium')
  })

  it('throws when draft is missing', () => {
    expect(() => buildOrchestratedRecord(null as any, { decided_by: 'dex' })).toThrow(/draft is required/)
  })
})
