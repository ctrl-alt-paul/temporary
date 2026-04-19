/**
 * @module dex/intentParser
 * §04 §2 intent classifier. Maps a CEO chat prompt to one of 16 canonical
 * intents plus extracted parameters. Rule matcher first (covers the canonical
 * prompts from §00 §3); LLM fallback for variations.
 *
 * The parser does NOT resolve project names to ids, nor normalise times to
 * ISO. Those are caller concerns — the parser's job is classification +
 * raw param extraction.
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §2
 */
import { createConversation } from '../llmConversation.js'

/** All intent names the parser may return (+ 'unknown'). */
export const INTENT_NAMES = [
  'complete_project',
  'complete_stage',
  'start_at_time',
  'plan_over_window',
  'feasibility_check',
  'cheapest_plan',
  'fastest_plan',
  'tradeoff_plan',
  'deadline_plan',
  'pin_engine',
  'review_project',
  'audit_ps',
  'research',
  'validate_proposal',
  'pause',
  'resume',
  'cancel',
  'what_is_blocking',
  'overnight_safe',
  'run_e2e_smoke',
]

/**
 * Each rule is a pattern + extractor. Order matters — first match wins.
 * Patterns are deliberately conservative: a miss falls through to the LLM
 * fallback which handles variations.
 */
const INTENT_RULES = [
  // Completion / stage
  {
    pattern: /^\s*complete\s+project\s+(.+?)\s*$/i,
    build: m => ({ intent: 'complete_project', params: { project_name: m[1] } }),
  },
  {
    pattern: /^\s*finish\s+(?:the\s+)?current\s+stage\s+of\s+(?:project\s+)?(.+?)\s*$/i,
    build: m => ({ intent: 'complete_stage', params: { project_name: m[1] } }),
  },
  {
    pattern: /^\s*finish\s+(?:everything\s+safe|safe\s+work)\s+in\s+(?:project\s+)?(.+?)\s*(?:,\s*stop\s+before.*)?$/i,
    build: m => ({ intent: 'complete_project', params: { project_name: m[1], safe_only: true } }),
  },
  {
    pattern: /^\s*prepare\s+to\s+complete\s+(?:project\s+)?(.+?)\s*(?:,\s*but\s+don.?t\s+start.*)?$/i,
    build: m => ({ intent: 'complete_project', params: { project_name: m[1], hold: true } }),
  },

  // Scheduling
  {
    pattern: /^\s*start\s+(?:project\s+)?(.+?)\s+at\s+(.+?)\s*$/i,
    build: m => ({ intent: 'start_at_time', params: { project_name: m[1], start_at: m[2] } }),
  },
  {
    pattern: /^\s*plan\s+(?:project\s+)?(.+?)\s+over\s+(\d+)\s*hours?\s+(?:starting|from)\s+(.+?)\s*$/i,
    build: m => ({ intent: 'plan_over_window', params: { project_name: m[1], window_hours: Number(m[2]), start_at: m[3] } }),
  },
  {
    pattern: /^\s*queue\s+safe\s+overnight\s+work(?:\s+for.*)?\s*$/i,
    build: () => ({ intent: 'overnight_safe', params: {} }),
  },

  // Feasibility / deadline / optimize
  {
    pattern: /^\s*(?:can\s+we\s+)?finish\s+(?:the\s+remaining\s+tasks\s+in\s+)?(?:project\s+)?(.+?)\s+with\s+(?:available|current)\s+credits\??\s*$/i,
    build: m => ({ intent: 'feasibility_check', params: { project_name: m[1] } }),
  },
  {
    pattern: /^\s*(?:show\s+me\s+the\s+)?cheapest\s+path\s+to\s+(?:finishing\s+)?(?:project\s+)?(.+?)\s*$/i,
    build: m => ({ intent: 'cheapest_plan', params: { project_name: m[1], optimize: 'cheapest' } }),
  },
  {
    pattern: /^\s*(?:show\s+me\s+the\s+)?fastest\s+path\s+to\s+(?:finishing\s+)?(?:project\s+)?(.+?)\s*$/i,
    build: m => ({ intent: 'fastest_plan', params: { project_name: m[1], optimize: 'fastest' } }),
  },
  {
    pattern: /^\s*compare\s+(?:fastest,?\s+safest,?\s+and\s+cheapest|tradeoffs?)\s+.*?(?:project\s+)?([\w\- ]+)\s*$/i,
    build: m => ({ intent: 'tradeoff_plan', params: { project_name: m[1].trim() } }),
  },
  {
    pattern: /^\s*(?:can\s+we\s+)?finish\s+(?:project\s+)?(.+?)\s+by\s+(.+?)\s*(?:within\s+safe\s+budget)?\s*\??\s*$/i,
    build: m => ({ intent: 'deadline_plan', params: { project_name: m[1], deadline: m[2] } }),
  },

  // Engine pin
  {
    pattern: /^\s*(?:start\s+|run\s+)?(?:project\s+)?(.+?)\s+using\s+only\s+([\w-]+)(?:\s*\+\s*([\w-]+))?\s*$/i,
    build: m => ({ intent: 'pin_engine', params: { project_name: m[1], engine: m[2], model: m[3] || null, scope: 'project' } }),
  },
  {
    pattern: /^\s*use\s+([\w-]+)(?:\s*\+\s*([\w-]+))?\s+for\s+(?:project\s+)?(.+?)\s*$/i,
    build: m => ({ intent: 'pin_engine', params: { engine: m[1], model: m[2] || null, project_name: m[3], scope: 'project' } }),
  },

  // Review / audit / research
  {
    pattern: /^\s*review\s+project\s+(.+?)(?:\s+and\s+propose.*)?\s*$/i,
    build: m => ({ intent: 'review_project', params: { project_name: m[1] } }),
  },
  {
    pattern: /^\s*audit\s+(?:ps|project\s+studio)(?:\s+for\s+.*)?\s*$/i,
    build: () => ({ intent: 'audit_ps', params: {} }),
  },
  {
    pattern: /^\s*research\s+(.+?)\s*$/i,
    build: m => ({ intent: 'research', params: { topic: m[1] } }),
  },

  // Validation
  {
    pattern: /^\s*validate\s+proposal\s+(\S+)\s+with\s+(.+?)\s*$/i,
    build: m => ({ intent: 'validate_proposal', params: { proposal_id: m[1], provider: m[2] } }),
  },

  // Pause / resume / cancel
  {
    pattern: /^\s*pause\s+(?:project\s+)?(.+?)\s*$/i,
    build: m => ({ intent: 'pause', params: { project_name: m[1] } }),
  },
  {
    pattern: /^\s*resume\s+(?:project\s+)?(.+?)\s*$/i,
    build: m => ({ intent: 'resume', params: { project_name: m[1] } }),
  },
  {
    pattern: /^\s*cancel\s+(?:plan|project)\s+(.+?)\s*$/i,
    build: m => ({ intent: 'cancel', params: { target: m[1] } }),
  },

  // Questions
  {
    pattern: /^\s*what(?:'?s|\s+is)\s+(?:stopping|blocking)\s+(?:project\s+)?(.+?)(?:\s+from\s+finishing)?\??\s*$/i,
    build: m => ({ intent: 'what_is_blocking', params: { project_name: m[1] } }),
  },

  // Diagnostics — slice 6.5
  {
    pattern: /^\s*run\s+(?:e2e\s+|end[-\s]?to[-\s]?end\s+)?smoke(?:\s+test)?\s*$/i,
    build: () => ({ intent: 'run_e2e_smoke', params: {} }),
  },
]

/**
 * Context-sensitive rule: affirmative reply after a recent
 * COMPLETION_REVIEW_OFFERED audit resolves to review_project.
 *
 * Slice 06 §5.6. The ctx.pendingCompletionReview pre-resolved by the
 * caller (e.g. a chat handler scanning audit_log) lets the parser
 * promote a generic "yes" to a specific review intent without adding a
 * whole audit-reading path inside the parser.
 */
const AFFIRMATIVE_REVIEW_PATTERN = /^\s*(?:yes(?:\s+please)?|yep|yeah|sure|go(?:\s+ahead)?(?:\s+and\s+review)?|do\s+it|review\s+it|ok(?:ay)?|let['’]?s\s+do\s+it)\s*[.!]?\s*$/i

function matchContextualRule(text, ctx) {
  if (!ctx?.pendingCompletionReview?.project_id) return null
  if (!AFFIRMATIVE_REVIEW_PATTERN.test(text)) return null
  return {
    intent: 'review_project',
    params: { project_id: ctx.pendingCompletionReview.project_id },
  }
}

/**
 * Parse a CEO prompt into a structured intent.
 *
 * @param {string} text                                 the raw CEO message
 * @param {Object} [opts]
 * @param {boolean} [opts.skipLlm]                      disable LLM fallback (tests)
 * @param {Function} [opts.llmSender]                   injected send(prompt, validateFn) for tests
 * @param {string} [opts.sessionKey]                    gateway session label; defaults to 'dex-intent-parser'
 * @param {Object} [opts.ctx]                           optional conversation context
 * @param {Object} [opts.ctx.pendingCompletionReview]   { project_id, offered_at } — caller pre-resolves from
 *                                                      a recent COMPLETION_REVIEW_OFFERED audit; "yes" et al.
 *                                                      within the 24h window then resolve to review_project.
 * @returns {Promise<{intent: string, params: object, confidence: 'high'|'medium'|'low', matched_by: 'rule'|'context'|'llm'|'fallback'}>}
 */
export async function parseIntent(text, opts = {}) {
  if (!text || typeof text !== 'string') {
    return { intent: 'unknown', params: {}, confidence: 'low', matched_by: 'fallback' }
  }

  // Context-sensitive rules run FIRST — a bare "yes" after a completion
  // offer should never degrade to the LLM fallback, and no other rule
  // matches it anyway.
  const ctxResult = matchContextualRule(text, opts.ctx)
  if (ctxResult) {
    return { ...ctxResult, confidence: 'high', matched_by: 'context' }
  }

  const ruleResult = matchRule(text)
  if (ruleResult) {
    return { ...ruleResult, confidence: 'high', matched_by: 'rule' }
  }

  if (opts.skipLlm) {
    return { intent: 'unknown', params: {}, confidence: 'low', matched_by: 'fallback' }
  }

  const llmResult = await classifyWithLlm(text, opts)
  if (llmResult && INTENT_NAMES.includes(llmResult.intent)) {
    return {
      intent: llmResult.intent,
      params: llmResult.params || {},
      confidence: llmResult.confidence || 'medium',
      matched_by: 'llm',
    }
  }

  return { intent: 'unknown', params: {}, confidence: 'low', matched_by: 'fallback' }
}

/**
 * Match against the ordered rule set. Returns null on no match.
 *
 * @param {string} text
 * @returns {{intent: string, params: object}|null}
 */
export function matchRule(text) {
  for (const { pattern, build } of INTENT_RULES) {
    const m = text.match(pattern)
    if (m) return build(m)
  }
  return null
}

/**
 * LLM fallback. Uses llmConversation with strict JSON validation against the
 * canonical intent enum. Returns the parsed classification or null if the
 * model refused/returned garbage.
 */
async function classifyWithLlm(text, opts) {
  const sender = opts.llmSender || defaultLlmSender(opts)
  const systemGuidance = buildClassifierPrompt()
  try {
    const result = await sender(`${systemGuidance}\n\nUser prompt:\n${text}`, validateClassification)
    if (!result || !result.data) return null
    return result.data
  } catch {
    return null
  }
}

function defaultLlmSender(opts) {
  const sessionKey = opts.sessionKey || 'dex-intent-parser'
  const conv = createConversation(sessionKey, opts.model || null)
  return (prompt, validate) => conv.send(prompt, { validate, label: 'dex-intent-parser' })
}

function buildClassifierPrompt() {
  return [
    'You are Dex\'s intent classifier. Given the user\'s prompt, return JSON:',
    '{"intent": "<one of the enum values>", "params": {<extracted params>}, "confidence": "high"|"medium"|"low"}',
    'Enum values:',
    INTENT_NAMES.join(', '),
    'Return JSON ONLY — no prose, no markdown fences.',
    'If uncertain, pick the closest intent and set confidence to "low".',
  ].join('\n')
}

function validateClassification(data) {
  const errors = []
  if (!data || typeof data !== 'object') errors.push('result must be an object')
  if (!INTENT_NAMES.includes(data?.intent)) errors.push(`intent must be one of ${INTENT_NAMES.join(',')}`)
  if (data?.params != null && typeof data.params !== 'object') errors.push('params must be object or missing')
  if (data?.confidence != null && !['high', 'medium', 'low'].includes(data.confidence)) errors.push('confidence must be high|medium|low')
  return { valid: errors.length === 0, errors }
}

export const __test__ = { validateClassification, buildClassifierPrompt }
