/**
 * @module server/routes/osDefinitions
 * Mutating routes for the Validation/Playbooks/Prompts OS definition layer.
 * Phase 2 Task 04 — companion to the Phase 1 read-only routes in osInventory.js.
 *
 * All logic delegates to services; this module only handles HTTP plumbing
 * and structured error responses per docs/validation_playbooks_prompts_os/10-api-surface.md.
 */
import * as defService from '../services/osDefinitionService.js'
import * as versionService from '../services/osVersionService.js'
import * as bindingService from '../services/osBindingService.js'
import * as publishService from '../services/osPublishService.js'
import * as diffService from '../services/osDiffService.js'
import * as aiReviewService from '../services/osAiReviewService.js'
import { AppError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // ── Definitions ──────────────────────────────────────────────────────────
  router.post('/api/os/definitions', (req, res) => {
    handle(res, () => {
      const def = defService.createDefinition(req.body)
      return [201, { definition: def }]
    })
  })

  router.post('/api/os/definitions/:id/archive', (req, res) => {
    handle(res, () => {
      const def = defService.archiveDefinition(req.params.id)
      return [200, { definition: def }]
    })
  })

  // ── Versions ─────────────────────────────────────────────────────────────
  router.post('/api/os/definitions/:id/versions', (req, res) => {
    handle(res, () => {
      const version = versionService.createDraft(req.params.id, req.body)
      return [201, { version }]
    })
  })

  router.patch('/api/os/definition-versions/:versionId', (req, res) => {
    handle(res, () => {
      const version = versionService.updateDraft(req.params.versionId, req.body)
      return [200, { version }]
    })
  })

  router.post('/api/os/definition-versions/:versionId/publish', (req, res) => {
    handle(res, () => {
      const version = publishService.publishVersion(req.params.versionId, req.body)
      return [200, { version }]
    })
  })

  router.get('/api/os/definition-versions/:versionId/diff', (req, res) => {
    handle(res, () => {
      const payload = diffService.diffVersion(req.params.versionId, {
        against: req.query?.against,
      })
      return [200, payload]
    })
  })

  // ── Bindings ─────────────────────────────────────────────────────────────
  router.post('/api/os/definitions/:id/bindings', (req, res) => {
    handle(res, () => {
      const binding = bindingService.createBinding({
        ...req.body,
        definition_id: req.params.id,
      })
      return [201, { binding }]
    })
  })

  router.patch('/api/os/bindings/:bindingId', (req, res) => {
    handle(res, () => {
      const binding = bindingService.updateBinding(req.params.bindingId, req.body)
      return [200, { binding }]
    })
  })

  router.delete('/api/os/bindings/:bindingId', (req, res) => {
    handle(res, () => {
      bindingService.deleteBinding(req.params.bindingId)
      return [200, { ok: true }]
    })
  })

  // ── AI review (real LLM — Phase 4 Task 04) ───────────────────────────────
  router.post('/api/os/definitions/:id/ai-review', (req, res) => {
    handle(res, async () => {
      const result = await aiReviewService.reviewDefinition(req.params.id, req.body)
      return [200, result]
    })
  })

  router.post('/api/os/definitions/:id/ai-draft', (req, res) => {
    handle(res, () => {
      const version = aiReviewService.createDraftFromReview(req.params.id, req.body)
      return [201, { version }]
    })
  })
}

/**
 * Wrap a handler in the structured error envelope. AppError subclasses map
 * to their statusCode + machine-readable code; everything else bubbles up
 * to the global error handler as a 500.
 */
async function handle(res, fn) {
  try {
    const [status, body] = await fn()
    res.json(status, body)
  } catch (err) {
    if (err instanceof AppError) {
      return res.json(err.statusCode, errorBody(err))
    }
    throw err
  }
}

function errorBody(err) {
  return {
    error: {
      code: err.code ?? 'INTERNAL_ERROR',
      message: err.message,
      details: err.details ?? null,
      retryable: false,
    },
  }
}
