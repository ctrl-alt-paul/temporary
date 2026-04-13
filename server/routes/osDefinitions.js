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
import { createDraftFromReview } from '../services/osWorkflowAiReview.js'
import { setupSseResponse, startSseHeartbeat } from '../utils/sse.js'
import { AppError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // ── Definitions ──────────────────────────────────────────────────────────
  router.post('/api/os/definitions', async (req, res) => {
    await handle(res, () => {
      const def = defService.createDefinition(req.body)
      return [201, { definition: def }]
    })
  })

  router.post('/api/os/definitions/:id/archive', async (req, res) => {
    await handle(res, () => {
      const def = defService.archiveDefinition(req.params.id)
      return [200, { definition: def }]
    })
  })

  // ── Versions ─────────────────────────────────────────────────────────────
  router.post('/api/os/definitions/:id/versions', async (req, res) => {
    await handle(res, () => {
      const version = versionService.createDraft(req.params.id, req.body)
      return [201, { version }]
    })
  })

  router.patch('/api/os/definition-versions/:versionId', async (req, res) => {
    await handle(res, () => {
      const version = versionService.updateDraft(req.params.versionId, req.body)
      return [200, { version }]
    })
  })

  router.post('/api/os/definition-versions/:versionId/publish', async (req, res) => {
    await handle(res, () => {
      const version = publishService.publishVersion(req.params.versionId, req.body)
      return [200, { version }]
    })
  })

  router.get('/api/os/definition-versions/:versionId/diff', async (req, res) => {
    await handle(res, () => {
      const payload = diffService.diffVersion(req.params.versionId, {
        against: req.query?.against,
      })
      return [200, payload]
    })
  })

  // ── Bindings ─────────────────────────────────────────────────────────────
  router.post('/api/os/definitions/:id/bindings', async (req, res) => {
    await handle(res, () => {
      const binding = bindingService.createBinding({
        ...req.body,
        definition_id: req.params.id,
      })
      return [201, { binding }]
    })
  })

  router.patch('/api/os/bindings/:bindingId', async (req, res) => {
    await handle(res, () => {
      const binding = bindingService.updateBinding(req.params.bindingId, req.body)
      return [200, { binding }]
    })
  })

  router.delete('/api/os/bindings/:bindingId', async (req, res) => {
    await handle(res, () => {
      bindingService.deleteBinding(req.params.bindingId)
      return [200, { ok: true }]
    })
  })

  // ── AI review (real LLM — Phase 4 Task 04) ───────────────────────────────
  // Sync variant — used by tests + non-streaming clients. Production UI uses
  // the streaming variant below.
  router.post('/api/os/definitions/:id/ai-review', async (req, res) => {
    await handle(res, async () => {
      const result = await aiReviewService.reviewDefinition(req.params.id, req.body)
      return [200, result]
    })
  })

  // Streaming variant — emits SSE chunks as the LLM produces tokens, then
  // a final 'done' event with the parsed envelope. The CEO sees a live
  // typewriter on the recommendations panel.
  router.post('/api/os/definitions/:id/ai-review-stream', (req, res) => {
    streamAiReview(aiReviewService, req, res, req.params.id)
  }, { sse: true })

  // Sync apply — backwards-compatible: accepts a content_body and stores
  // it verbatim under source='ai_review' metadata. Used by the legacy
  // Phase 4.4 first-cut path; see ai-apply / ai-apply-stream for the
  // re-prompt path that actually edits the content.
  router.post('/api/os/definitions/:id/ai-draft', async (req, res) => {
    await handle(res, () => {
      const version = createDraftFromReview(req.params.id, req.body)
      return [201, { version }]
    })
  })

  // Sync apply variant — runs the second LLM call ("apply these recs to
  // this content_body") and creates a draft with the resulting edited
  // body. Returns the new draft.
  router.post('/api/os/definitions/:id/ai-apply', async (req, res) => {
    await handle(res, async () => {
      try {
        const { draft, applied_count, usage } = await aiReviewService.applyRecommendations(
          req.params.id,
          req.body,
        )
        return [201, { version: draft, applied_count, usage }]
      } catch (err) {
        // applyRecommendations throws plain Errors with .code; map to 400.
        if (err && (err.code === 'NO_PUBLISHED_VERSION' || err.code === 'NO_RECOMMENDATIONS' || err.code === 'APPLY_FAILED')) {
          return [400, errorBody({ code: err.code, message: err.message })]
        }
        throw err
      }
    })
  })

  // Streaming apply — same flow as ai-apply but emits SSE chunks while
  // the model produces the edited body. Final 'done' event carries the
  // persisted draft.
  router.post('/api/os/definitions/:id/ai-apply-stream', (req, res) => {
    streamAiApply(aiReviewService, req, res, req.params.id)
  }, { sse: true })
}

/**
 * Stream an AI review over SSE. Emits 'chunk' events as text comes back,
 * 'done' when the parsed envelope is ready, 'error' on failure.
 */
async function streamAiReview(aiReviewService, req, res, definitionId) {
  setupSseResponse(res)
  const stopHeartbeat = startSseHeartbeat(res)
  const sseWrite = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* client gone */ }
  }
  try {
    const envelope = await aiReviewService.reviewDefinitionStream(
      definitionId,
      req.body ?? {},
      (chunk) => sseWrite('chunk', { text: chunk }),
    )
    sseWrite('done', envelope)
  } catch (err) {
    sseWrite('error', errorBody(err))
  }
  stopHeartbeat()
  res.end()
}

/**
 * Stream an AI apply over SSE. Emits 'chunk' events while the model
 * produces the edited body, 'done' when the draft is persisted,
 * 'error' on failure.
 */
async function streamAiApply(aiReviewService, req, res, definitionId) {
  setupSseResponse(res)
  const stopHeartbeat = startSseHeartbeat(res)
  const sseWrite = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* client gone */ }
  }
  try {
    const { draft, applied_count, usage } = await aiReviewService.applyRecommendationsStream(
      definitionId,
      req.body ?? {},
      (chunk) => sseWrite('chunk', { text: chunk }),
    )
    sseWrite('done', { version: draft, applied_count, usage })
  } catch (err) {
    if (err && err.code) {
      sseWrite('error', errorBody({ code: err.code, message: err.message }))
    } else {
      sseWrite('error', errorBody(err))
    }
  }
  stopHeartbeat()
  res.end()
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
