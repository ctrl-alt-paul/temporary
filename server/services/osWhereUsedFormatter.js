/**
 * @module osWhereUsedFormatter
 * Pure-function formatter that turns os_bindings rows into human-readable
 * "where used" sentences for the future Phase 4 UI rework.
 *
 * The Bindings tab today renders the technical scope tuple
 * (binding_type/department_id/stage/task_type/runtime_type/engine_type/project_id),
 * which is jargon. This formatter produces natural sentences like:
 *
 *   "Used by all engineering tasks"
 *   "Used when an engineering task of type feature runs"
 *   "Used in the build stage for engineering"
 *   "Used for engineering tasks on static runtimes"
 *   "Pinned to project proj-1"
 *   "Always applied (global default)"
 *
 * Multiple bindings on a definition produce multiple sentences. The formatter
 * is also aware of binding_type so it can phrase the sentence appropriately
 * (task_execution → "tasks", project_chat → "project chat sessions",
 * gate → "gate checks", etc.).
 *
 * Phase 4 hardening (Piece A3). Pure function — no DB access, no I/O —
 * so it can be called from any layer (route, service, future UI hook)
 * with the same shape.
 */

/**
 * Human label for each binding_type as a noun phrase that fits inside
 * "Used {by|when|for|in} ...". Plural where appropriate.
 */
const BINDING_TYPE_NOUN = {
  task_execution:    'tasks',
  project_chat:      'project chat sessions',
  ideas_lab:         'ideas lab sessions',
  market_validation: 'market validation runs',
  gate:              'gate checks',
  manual_work:       'manual work entries',
  qa:                'QA reviews',
}

/**
 * Render a single binding row as a sentence. Returns an object with:
 *   - sentence: the human description
 *   - dimensions: structured list of the non-null dimensions for the
 *     "Show details" reveal in the UI
 *   - is_global: true when no scope dimension is set (a true wildcard)
 *
 * Caller is responsible for ordering / deduping multiple bindings.
 *
 * @param {object} binding raw os_bindings row
 */
export function formatBinding(binding) {
  if (!binding || typeof binding !== 'object') {
    throw new Error('formatBinding requires a binding object')
  }

  const noun = BINDING_TYPE_NOUN[binding.binding_type] ?? binding.binding_type ?? 'usages'
  const dimensions = collectDimensions(binding)
  const isGlobal = dimensions.length === 0

  let sentence
  if (isGlobal) {
    sentence = `Always applied to all ${noun} (global default)`
  } else {
    sentence = renderSentence(noun, binding, dimensions)
  }
  if (binding.active === 0 || binding.active === false) {
    sentence = `[inactive] ${sentence}`
  }

  return {
    binding_id: binding.id,
    sentence,
    dimensions,
    is_global: isGlobal,
    binding_type: binding.binding_type,
    priority: binding.priority ?? 0,
    active: binding.active === 1 || binding.active === true,
  }
}

/**
 * Format an array of bindings as a list of where-used entries, ordered by
 * priority desc (matching the resolver) and active-first.
 */
export function formatWhereUsed(bindings) {
  if (!Array.isArray(bindings)) return []
  return bindings
    .slice()
    .sort((a, b) => {
      const ap = a.active === 1 || a.active === true ? 1 : 0
      const bp = b.active === 1 || b.active === true ? 1 : 0
      if (ap !== bp) return bp - ap
      return (b.priority ?? 0) - (a.priority ?? 0)
    })
    .map(formatBinding)
}

// ─── helpers ────────────────────────────────────────────────────────────────

function collectDimensions(binding) {
  const out = []
  for (const key of ['department_id', 'stage', 'task_type', 'runtime_type', 'engine_type', 'project_id']) {
    const value = binding[key]
    if (value != null && value !== '') out.push({ key, value })
  }
  return out
}

function renderSentence(noun, binding, dimensions) {
  const parts = []
  const dim = (k) => dimensions.find((d) => d.key === k)?.value ?? null

  const department = dim('department_id')
  const stage = dim('stage')
  const taskType = dim('task_type')
  const runtime = dim('runtime_type')
  const engine = dim('engine_type')
  const projectId = dim('project_id')

  // Highest-leverage anchors first
  if (projectId) {
    parts.push(`Pinned to project ${projectId}`)
  }
  if (taskType && department) {
    parts.push(`Used when a ${department} task of type ${taskType} runs`)
  } else if (taskType) {
    parts.push(`Used for ${taskType} tasks`)
  } else if (stage && department) {
    parts.push(`Used in the ${stage} stage for ${department}`)
  } else if (stage) {
    parts.push(`Used in the ${stage} stage`)
  } else if (runtime && department) {
    parts.push(`Used for ${department} ${noun} on ${runtime} runtimes`)
  } else if (runtime) {
    parts.push(`Used on ${runtime} runtimes`)
  } else if (department) {
    parts.push(`Used by all ${department} ${noun}`)
  }
  if (engine) {
    parts.push(`when the engine is ${engine}`)
  }

  if (parts.length === 0) {
    // Fallback when none of the clauses fired (shouldn't happen given
    // the global-default short-circuit, but stay defensive).
    parts.push(`Applied to ${noun} (custom scope)`)
  }
  return parts.join(' ')
}

// Exposed for tests + future UI
export { BINDING_TYPE_NOUN as _BINDING_TYPE_NOUN }
