/**
 * @module dex/decisionRecordWriter
 * Builds the §01 §4.2 DecisionDraft shape and hands it to attemptLifecycle.
 * Pure-function builder (no DB, no side effects) + a convenience persist().
 *
 * Manual mode: minimal record — signals_considered=['stage_setting'],
 * decided_by='ceo_manual', alternatives/veto/override all null.
 *
 * Orchestrated mode: full record — populated by tierResolver.resolve()
 * which already returns a DecisionDraft per §03 §6.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §4
 */
import { writeDecisionRecord } from '../attemptLifecycle.js'

/** @typedef {1|2|3} Tier */

/**
 * @typedef {Object} DecisionRecord
 * @property {'dex'|'ceo_manual'|`specialist:${string}`} decided_by
 * @property {string} decided_at                               ISO 8601 timestamp
 * @property {DecisionChosen} chosen
 * @property {DecisionAlternative[]} alternatives_considered
 * @property {Tier|null} effective_floor
 * @property {Object} budget_state                             { pct_used, gate }
 * @property {Object} credits_state                            provider → % remaining
 * @property {string[]} signals_considered
 * @property {DecisionVeto|null} veto
 * @property {DecisionOverride|null} override
 * @property {'orchestrated'|'manual'|'pinned_run_only'} scope
 * @property {Object|null} pinned_override                     { engine, model } | null
 * @property {'high'|'medium'|'low'} confidence
 *
 * @typedef {Object} DecisionChosen
 * @property {Tier|null} tier
 * @property {string} engine
 * @property {string|null} model
 * @property {number|null} expected_cost_usd
 * @property {string[]} rationale
 *
 * @typedef {Object} DecisionAlternative
 * @property {Tier} tier
 * @property {string} rejected_because
 *
 * @typedef {Object} DecisionVeto
 * @property {string} triggered_signal
 * @property {Tier} proposed_tier
 * @property {Tier} floor
 * @property {string|null} resolution
 * @property {string|null} resolved_by
 *
 * @typedef {Object} DecisionOverride
 * @property {'ceo_approved'|'ceo_forced'|'ceo_upgraded'|'ceo_waited'|'ceo_paused'|'ceo_resumed'} type
 * @property {string} at
 * @property {string|null} rationale
 */

/**
 * Build a minimal manual-mode decision record. The caller pressed the button;
 * stage settings are the signal; no specialist judgment was consulted.
 *
 * @param {Object} input
 * @param {string} input.engine                                resolved engine (e.g. 'openclaw')
 * @param {string|null} input.model                            resolved model
 * @param {'ceo'|'scheduler'} [input.caller]                   'ceo' (default) or scheduler replaying a CEO job
 * @param {string[]} [input.source_chain]                      where the engine came from (§02 §5)
 * @returns {DecisionRecord}
 */
export function buildManualRecord({ engine, model, caller = 'ceo', source_chain = ['stage_setting'] }) {
  return {
    decided_by: 'ceo_manual',
    decided_at: new Date().toISOString(),
    chosen: {
      tier: null,
      engine,
      model: model ?? null,
      expected_cost_usd: null,
      rationale: [
        caller === 'scheduler'
          ? 'Scheduler replayed a CEO-created job — manual intent preserved.'
          : 'CEO pressed the button — stage settings are authoritative.',
        ...source_chain.map(step => `Source: ${step}`),
      ],
    },
    alternatives_considered: [],
    effective_floor: null,
    budget_state: { pct_used: null, gate: 'ok' },
    credits_state: {},
    signals_considered: ['stage_setting'],
    veto: null,
    override: null,
    scope: 'manual',
    pinned_override: null,
    confidence: 'high',
  }
}

/**
 * Normalise whatever the orchestrated tier resolver returned into a
 * DecisionRecord. The resolver already emits a DecisionDraft per §03 §6;
 * this helper stamps `decided_by`, `decided_at`, and `scope`, and harmonises
 * the field names.
 *
 * @param {Object} draft                                       §03 §6 DecisionDraft
 * @param {Object} meta
 * @param {string} meta.decided_by                             'dex' | 'specialist:<name>'
 * @param {'orchestrated'|'pinned_run_only'} [meta.scope]
 * @returns {DecisionRecord}
 */
export function buildOrchestratedRecord(draft, { decided_by, scope = 'orchestrated' }) {
  if (!draft) throw new Error('decisionRecordWriter: draft is required')
  return {
    decided_by,
    decided_at: new Date().toISOString(),
    chosen: {
      tier: draft.chosen?.tier ?? null,
      engine: draft.chosen?.engine,
      model: draft.chosen?.model ?? null,
      expected_cost_usd: draft.chosen?.expected_cost_usd ?? null,
      rationale: Array.isArray(draft.rationale) ? draft.rationale : [],
    },
    alternatives_considered: Array.isArray(draft.alternatives) ? draft.alternatives : [],
    effective_floor: draft.effective_floor ?? null,
    budget_state: draft.budget_state ?? { pct_used: null, gate: 'ok' },
    credits_state: draft.credits_state ?? {},
    signals_considered: Array.isArray(draft.signals_considered) ? draft.signals_considered : [],
    veto: draft.veto ?? null,
    override: draft.override ?? null,
    scope: draft.pinned_override ? 'pinned_run_only' : scope,
    pinned_override: draft.pinned_override ?? null,
    confidence: draft.confidence ?? 'medium',
  }
}

/**
 * Persist a DecisionRecord to the attempt row (decision_json + engine_used).
 *
 * @param {string} attemptId
 * @param {DecisionRecord} record
 */
export function persist(attemptId, record) {
  if (!attemptId) throw new Error('decisionRecordWriter.persist: attemptId required')
  if (!record?.chosen?.engine) throw new Error('decisionRecordWriter.persist: record.chosen.engine required')
  writeDecisionRecord(attemptId, record, record.chosen.engine)
}
