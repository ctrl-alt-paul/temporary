/**
 * @module server/routes/osWorkflows
 * Workflow routes. All LLM operations are fire-and-forget — the route
 * returns immediately and the server runs the job in the background.
 * The frontend polls GET /api/os/workflow-reviews/:id for status.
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

  // Review history + detail
  router.get('/api/os/workflows/:id/reviews', async (req, res) => {
    await handle(res, () => [200, reviewService.listReviews(req.params.id)])
  })

  router.get('/api/os/workflow-reviews/:reviewId', async (req, res) => {
    await handle(res, () => [200, reviewService.getReview(req.params.reviewId)])
  })

  // Save verdicts + verify-changes results
  router.post('/api/os/workflow-reviews/:reviewId/verdicts', async (req, res) => {
    await handle(res, () => [200, reviewService.saveVerdicts(req.params.reviewId, req.body?.verdicts ?? [])])
  })

  router.post('/api/os/workflow-reviews/:reviewId/save-verify-changes', async (req, res) => {
    await handle(res, () => [200, reviewService.saveVerifyChanges(req.params.reviewId, req.body?.result ?? {})])
  })

  // ─── Fire-and-forget LLM operations ──────────────────────────────────
  // These return immediately. The frontend polls the review record for status.

  // Verify review — background job
  router.post('/api/os/workflow-reviews/:reviewId/verify-review', async (req, res) => {
    await handle(res, () => {
      const reviewId = req.params.reviewId
      const model = req.body?.model ?? null
      const recIds = req.body?.recommendation_ids

      // Fire and forget — runs in background
      runVerifyReviewJob(reviewId, model, recIds)
      return [202, { status: 'started', review_id: reviewId }]
    })
  })

  // Verify changes — background job
  router.post('/api/os/workflow-reviews/:reviewId/verify-changes', async (req, res) => {
    await handle(res, () => {
      const reviewId = req.params.reviewId
      const model = req.body?.model ?? null

      runVerifyChangesJob(reviewId, model)
      return [202, { status: 'started', review_id: reviewId }]
    })
  })

  // Generate changes — background job
  router.post('/api/os/workflow-reviews/:reviewId/generate-changes', async (req, res) => {
    await handle(res, () => {
      const reviewId = req.params.reviewId
      const { accepted_ids, model } = req.body ?? {}

      runGenerateChangesJob(reviewId, accepted_ids ?? [], model)
      return [202, { status: 'started', review_id: reviewId }]
    })
  })

  // Approve changes
  router.post('/api/os/workflow-reviews/:reviewId/approve-changes', async (req, res) => {
    await handle(res, () => {
      const { approved_definition_ids } = req.body ?? {}
      return [200, reviewService.approveChanges(req.params.reviewId, approved_definition_ids ?? [])]
    })
  })

  // Streaming AI review — SSE for live text display during the initial review
  router.post('/api/os/workflows/:id/ai-review-stream', (req, res) => {
    streamWorkflowReview(req, res, req.params.id)
  }, { sse: true })

  // Sync AI review (test path)
  router.post('/api/os/workflows/:id/ai-review', async (req, res) => {
    await handle(res, async () => {
      const result = await reviewService.startReview(req.params.id, req.body ?? {})
      return [200, result]
    })
  })
}

// ─── Background jobs ──────────────────────────────────────────────────────

function runVerifyReviewJob(reviewId, model, recIds) {
  const row = reviewService.getReview(reviewId)
  const recs = recIds
    ? row.review.recommendations.filter((r) => recIds.includes(r.id))
    : row.review.recommendations

  reviewService.setProgress(reviewId, 'Verifying recommendations…')

  verificationService.verifyReview(row.review.workflow_id, recs, { model })
    .then((result) => {
      if (result.verdicts?.length) {
        reviewService.saveVerdicts(reviewId, result.verdicts)
      }
      reviewService.setProgress(reviewId, null)
    })
    .catch((err) => {
      reviewService.setProgress(reviewId, `Verification failed: ${err.message}`)
    })
}

function runVerifyChangesJob(reviewId, model) {
  const row = reviewService.getReview(reviewId)
  const changes = row.review.changes?.changes ?? []

  reviewService.setProgress(reviewId, 'Verifying proposed changes…')

  verificationService.verifyChanges(row.review.workflow_id, changes, { model })
    .then((result) => {
      reviewService.saveVerifyChanges(reviewId, result)
      reviewService.setProgress(reviewId, null)
    })
    .catch((err) => {
      reviewService.setProgress(reviewId, `Change verification failed: ${err.message}`)
    })
}

function runGenerateChangesJob(reviewId, acceptedIds, model) {
  reviewService.generateChanges(reviewId, acceptedIds, {
    model,
    onProgress: (evt) => {
      reviewService.setProgress(reviewId,
        `${evt.status === 'processing' ? 'Generating' : evt.status} ${evt.definition_title ?? evt.definition_key} (${evt.current}/${evt.total})`
      )
    },
  })
    .then(() => {
      reviewService.setProgress(reviewId, null)
    })
    .catch((err) => {
      reviewService.setProgress(reviewId, `Generation failed: ${err.message}`)
    })
}

// ─── SSE for initial review streaming (kept for live text display) ───────

async function streamWorkflowReview(req, res, workflowId) {
  setupSseResponse(res)
  const sseWrite = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* client gone */ }
  }

  sseWrite('heartbeat', { ts: Date.now() })
  const heartbeat = setInterval(() => sseWrite('heartbeat', { ts: Date.now() }), 10_000)

  try {
    const envelope = await reviewService.startReviewStream(workflowId, req.body ?? {},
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

// ─── helpers ──────────────────────────────────────────────────────────────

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
