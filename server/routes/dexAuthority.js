/**
 * Dex authority-rules routes — CRUD over the authority_rules governance
 * cascade. Drives the Dex HQ Settings → Projects tab toggles. Writes are
 * idempotent on (scope, project_id, role, action) and ledgered via audit_log.
 * Spec: docs/dex/phase-e/01-authority-model.md §2,
 *       docs/dex/phase-e/slice-02-ui-visibility.md §5.
 *
 * @module server/routes/dexAuthority
 */
import * as authorityService from '../services/dex/authorityService.js'
import { logAudit } from '../repos/auditRepo.js'

const VALID_SCOPES = new Set(['global', 'project', 'role'])
const VALID_RESOLUTIONS = new Set(['auto', 'escalate', 'block', 'log_only'])

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // List rules. When `projectId` is supplied, returns that project's rules
  // plus all global / role-scoped rules — i.e. the full resolution view for
  // that project. Without the filter, returns every rule (matrix editor).
  router.get('/api/dex/authority-rules', (req, res) => {
    const projectId = req.query?.projectId ?? req.query?.project_id ?? null
    const all = authorityService.list()
    const rules = projectId
      ? all.filter(r => r.scope !== 'project' || r.project_id === projectId)
      : all
    res.json(200, { rules })
  })

  // Idempotent upsert by composite (scope, project_id, role, action). The
  // Projects tab toggles call this without tracking rule ids — same composite
  // always hits the same row.
  router.put('/api/dex/authority-rules', (req, res) => {
    const body = req.body || {}
    const { scope, project_id = null, role = null, action, resolution, rationale = null, condition = null } = body

    const validation = validateUpsertInput({ scope, project_id, action, resolution })
    if (!validation.ok) return res.json(400, { error: validation.error })

    let rule
    try {
      rule = authorityService.upsertByCompositeKey({
        scope, project_id, role, action, resolution, rationale, condition,
        created_by: body.created_by || 'ceo',
      })
    } catch (err) {
      return res.json(400, { error: err.message })
    }

    logAudit(
      'AUTHORITY_RULE_UPSERTED',
      'authority_rule',
      rule.id,
      rule.project_id,
      `Authority rule ${rule.scope}/${rule.role ?? '*'}/${rule.action} → ${rule.resolution}`,
      {
        scope: rule.scope,
        project_id: rule.project_id,
        role: rule.role,
        action: rule.action,
        resolution: rule.resolution,
        rationale: rule.rationale,
      },
    )

    res.json(200, { rule })
  })

  // Remove a per-project grant (or any rule by id). 404 when the id is
  // unknown so CEO UI can detect stale rows instead of silently no-op'ing.
  router.delete('/api/dex/authority-rules/:id', (req, res) => {
    const { id } = req.params
    const existing = authorityService.get(id)
    if (!existing) return res.json(404, { error: `authority_rule not found: ${id}` })

    const ok = authorityService.remove(id)
    if (!ok) return res.json(500, { error: 'delete failed' })

    logAudit(
      'AUTHORITY_RULE_DELETED',
      'authority_rule',
      id,
      existing.project_id,
      `Authority rule ${existing.scope}/${existing.role ?? '*'}/${existing.action} deleted`,
      {
        scope: existing.scope,
        project_id: existing.project_id,
        role: existing.role,
        action: existing.action,
        resolution: existing.resolution,
      },
    )

    res.json(200, { ok: true, id })
  })
}

function validateUpsertInput({ scope, project_id, action, resolution }) {
  if (!scope) return { ok: false, error: 'scope required' }
  if (!VALID_SCOPES.has(scope)) return { ok: false, error: `scope must be one of: ${[...VALID_SCOPES].join(', ')}` }
  if (!action) return { ok: false, error: 'action required' }
  if (!resolution) return { ok: false, error: 'resolution required' }
  if (!VALID_RESOLUTIONS.has(resolution)) return { ok: false, error: `resolution must be one of: ${[...VALID_RESOLUTIONS].join(', ')}` }
  if (scope === 'project' && !project_id) return { ok: false, error: 'project_id required when scope=project' }
  return { ok: true }
}
