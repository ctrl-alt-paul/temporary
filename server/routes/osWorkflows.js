/**
 * @module server/routes/osWorkflows
 * Workflow routes.
 *
 *   GET  /api/os/workflows                       — list of all workflows
 *   GET  /api/os/workflows/:id                   — single workflow detail
 *   GET  /api/os/workflows/:id/evidence          — aggregated attempts
 *   GET  /api/os/workflows/:id/validation-summary — aggregated validation
 *   GET  /api/os/workflows/:id/versions          — rolled-up version history
 *   GET  /api/os/workflows/:id/reviews           — review history
 *   GET  /api/os/workflow-reviews/:reviewId       — single review detail
 *   POST /api/os/workflows/:id/ai-review         — sync AI review (persisted)
 *   POST /api/os/workflows/:id/ai-review-stream  — streaming AI review (persisted)
 *
 * Phase 4 hardening Pieces B1–B5 + Pass 3 (review persistence).
 */
import * as workflowQuery from '../services/osWorkflowQueryService.js'
import * as workflowEvidence from '../services/osWorkflowEvidenceService.js'
import * as reviewService from '../services/osWorkflowReviewService.js'
import * as verificationService from '../services/osVerificationService.js'
import { setupSseResponse } from '../utils/sse.js'
import { AppError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/os/workflows', async (req, res) => {
    await handle(res, () => [200, workflowQuery.listWorkflows()])
  })

  router.get('/api/os/workflows/:id', async (req, res) => {
    await handle(res, () => [200, workflowQuery.getWorkflowDetail(req.params.id)])
  })

  router.get('/api/os/workflows/:id/evidence', async (req, res) => {
    await handle(res, () => [200, workflowEvidence.getWorkflowEvidence(req.params.id, { limit: 50 })])
  })

  router.get('/api/os/workflows/:id/validation-summary', async (req, res) => {
    await handle(res, () => [200, workflowEvidence.getWorkflowValidationSummary(req.params.id)])
  })

  router.get('/api/os/workflows/:id/versions', async (req, res) => {
    await handle(res, () => [200, workflowEvidence.getWorkflowVersions(req.params.id)])
  })

  // Review history
  router.get('/api/os/workflows/:id/reviews', async (req, res) => {
    await handle(res, () => [200, reviewService.listReviews(req.params.id)])
  })

  router.get('/api/os/workflow-reviews/:reviewId', async (req, res) => {
    await handle(res, () => [200, reviewService.getReview(req.params.reviewId)])
  })

  // Approve changes — creates draft versions for approved definitions
  router.post('/api/os/workflow-reviews/:reviewId/approve-changes', async (req, res) => {
    await handle(res, () => {
      const { approved_definition_ids } = req.body ?? {}
      return [200, reviewService.approveChanges(req.params.reviewId, approved_definition_ids ?? [])]
    })
  })

  // Save verification verdicts on a review
  router.post('/api/os/workflow-reviews/:reviewId/verdicts', async (req, res) => {
    await handle(res, () => {
      return [200, reviewService.saveVerdicts(req.params.reviewId, req.body?.verdicts ?? [])]
    })
  })

  // Save verify-changes results
  router.post('/api/os/workflow-reviews/:reviewId/save-verify-changes', async (req, res) => {
    await handle(res, () => [200, reviewService.saveVerifyChanges(req.params.reviewId, req.body?.result ?? {})])
  })

  // Verify review — SSE streaming to avoid proxy timeouts
  router.post('/api/os/workflow-reviews/:reviewId/verify-review', (req, res) => {
    streamVerification(req, res, 'review')
  }, { sse: true })

  // Verify changes — SSE streaming to avoid proxy timeouts
  router.post('/api/os/workflow-reviews/:reviewId/verify-changes', (req, res) => {
    streamVerification(req, res, 'changes')
  }, { sse: true })

  // Second opinion — re-review with a different model
  router.post('/api/os/workflow-reviews/:reviewId/second-opinion', async (req, res) => {
    await handle(res, async () => {
      const result = await reviewService.secondOpinion(
        req.params.reviewId,
        { model: req.body?.model ?? null },
      )
      return [200, result]
    })
  })

  // Generate changes — SSE streaming with per-definition progress
  router.post('/api/os/workflow-reviews/:reviewId/generate-changes', (req, res) => {
    streamGenerateChanges(req, res, req.params.reviewId)
  }, { sse: true })

  // Sync AI review — persisted
  router.post('/api/os/workflows/:id/ai-review', async (req, res) => {
    await handle(res, async () => {
      const result = await reviewService.startReview(req.params.id, req.body ?? {})
      return [200, result]
    })
  })

  // Streaming AI review — persisted, emits SSE chunks during the LLM call
  router.post('/api/os/workflows/:id/ai-review-stream', (req, res) => {
    streamWorkflowReview(req, res, req.params.id)
  }, { sse: true })
}

async function streamVerification(req, res, type) {
  setupSseResponse(res)
  const sseWrite = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* client gone */ }
  }

  sseWrite('heartbeat', { ts: Date.now() })
  const heartbeat = setInterval(() => sseWrite('heartbeat', { ts: Date.now() }), 10_000)

  try {
    const row = reviewService.getReview(req.params.reviewId)
    const model = req.body?.model ?? null
    const onChunk = (chunk) => sseWrite('chunk', { text: chunk })

    let result
    if (type === 'review') {
      const recs = req.body?.recommendation_ids
        ? row.review.recommendations.filter((r) => req.body.recommendation_ids.includes(r.id))
        : row.review.recommendations
      result = await verificationService.verifyReview(
        row.review.workflow_id, recs, { model, onChunk },
      )
    } else {
      const changes = row.review.changes?.changes ?? []
      result = await verificationService.verifyChanges(
        row.review.workflow_id, changes, { model, onChunk },
      )
    }
    sseWrite('done', result)
  } catch (err) {
    sseWrite('error', errorBody(err))
  } finally {
    clearInterval(heartbeat)
  }
  res.end()
}

async function streamGenerateChanges(req, res, reviewId) {
  setupSseResponse(res)
  const sseWrite = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* client gone */ }
  }

  sseWrite('heartbeat', { ts: Date.now() })
  const heartbeat = setInterval(() => sseWrite('heartbeat', { ts: Date.now() }), 10_000)

  try {
    const { accepted_ids, model } = req.body ?? {}
    const result = await reviewService.generateChanges(
      reviewId,
      accepted_ids ?? [],
      {
        model,
        onProgress: (event) => sseWrite('progress', event),
      },
    )
    sseWrite('done', result)
  } catch (err) {
    sseWrite('error', errorBody(err))
  } finally {
    clearInterval(heartbeat)
  }
  res.end()
}

async function streamWorkflowReview(req, res, workflowId) {
  setupSseResponse(res)
  const sseWrite = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* client gone */ }
  }

  // Immediate heartbeat so proxies (nginx/Tailscale) don't 504
  sseWrite('heartbeat', { ts: Date.now() })
  const heartbeat = setInterval(() => sseWrite('heartbeat', { ts: Date.now() }), 10_000)

  try {
    const envelope = await reviewService.startReviewStream(
      workflowId,
      req.body ?? {},
      (chunk) => sseWrite('chunk', { text: chunk }),
    )
    sseWrite('done', envelope)
  } catch (err) {
    sseWrite('error', errorBody(err))
  } finally {
    clearInterval(heartbeat)
  }
  res.end()
}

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
