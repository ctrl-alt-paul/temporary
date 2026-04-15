/**
 * Dex Agents routes — read + update sub-agent tier ladders, concurrency caps,
 * task-type maxes. Drives the Dex Settings → Agents tab (stub in Phase B,
 * polished UI in spec 02).
 *
 * Spec: docs/dex/01-agents-and-tiers.md, docs/dex/08b-agent-config.md
 *
 * @module server/routes/dexAgents
 */
import * as agentConfigService from '../services/agentConfigService.js'

const VALID_ENGINES = new Set(['claude-code-cli', 'codex-cli', 'cursor-cli', 'openclaw'])
const VALID_TIERS = new Set([1, 2, 3])

/**
 * Validate a PATCH body. Hand-written to match the toolbelt registry's
 * validateInput convention (see 08c §5).
 * @param {object} input
 * @returns {{ ok: boolean, errors: string[] }}
 */
function validatePatch(input) {
  const errors = []
  if (input == null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['body must be an object'] }
  }

  if ('enabled' in input && typeof input.enabled !== 'boolean') {
    errors.push('enabled must be boolean')
  }

  if ('max_parallel_sessions' in input) {
    const n = input.max_parallel_sessions
    if (!Number.isInteger(n) || n < 1 || n > 10) {
      errors.push('max_parallel_sessions must be an integer between 1 and 10')
    }
  }

  if ('tiers' in input) {
    if (!Array.isArray(input.tiers)) {
      errors.push('tiers must be an array')
    } else {
      for (const [i, t] of input.tiers.entries()) {
        if (t == null || typeof t !== 'object') {
          errors.push(`tiers[${i}] must be an object`)
          continue
        }
        if (!VALID_TIERS.has(t.tier)) errors.push(`tiers[${i}].tier must be 1, 2, or 3`)
        if (!VALID_ENGINES.has(t.engine)) errors.push(`tiers[${i}].engine must be one of ${[...VALID_ENGINES].join(', ')}`)
        if ('model' in t && t.model !== null && typeof t.model !== 'string') {
          errors.push(`tiers[${i}].model must be string or null`)
        }
      }
    }
  }

  if ('task_type_caps' in input) {
    const caps = input.task_type_caps
    if (caps == null || typeof caps !== 'object' || Array.isArray(caps)) {
      errors.push('task_type_caps must be an object')
    } else {
      for (const [k, v] of Object.entries(caps)) {
        if (!VALID_TIERS.has(v)) errors.push(`task_type_caps.${k} must be 1, 2, or 3`)
      }
    }
  }

  return { ok: errors.length === 0, errors }
}

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  router.get('/api/dex/agents', (_req, res) => {
    res.json(200, { agents: agentConfigService.listAll() })
  })

  router.get('/api/dex/agents/:key', (req, res) => {
    const agent = agentConfigService.get(req.params.key)
    if (!agent) return res.json(404, { error: `agent "${req.params.key}" not found` })
    res.json(200, { agent })
  })

  router.patch('/api/dex/agents/:key', (req, res) => {
    const existing = agentConfigService.get(req.params.key)
    if (!existing) return res.json(404, { error: `agent "${req.params.key}" not found` })

    const validation = validatePatch(req.body || {})
    if (!validation.ok) return res.json(400, { error: 'validation_failed', errors: validation.errors })

    const updated = agentConfigService.update(req.params.key, req.body)
    res.json(200, { agent: updated })
  })
}
