/**
 * @module server/routes/osWorkflows
 * Workflow routes. Review operations dispatch to CLI agents (fire-and-forget).
 * The frontend polls GET /api/os/workflow-reviews/:id for status.
 */
import * as workflowQuery from '../services/osWorkflowQueryService.js'
import * as workflowEvidence from '../services/osWorkflowEvidenceService.js'
import * as reviewService from '../services/osWorkflowReviewService.js'
import * as cliReview from '../services/osCliReviewService.js'
import { AppError } from '../utils/errors.js'
import { randomUUID } from 'node:crypto'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // ─── read endpoints ─────────────────────────────────────────────────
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

  // ─── review history + detail ────────────────────────────────────────
  router.get('/api/os/workflows/:id/reviews', async (req, res) => {
    await handle(res, () => [200, reviewService.listReviews(req.params.id)])
  })

  router.get('/api/os/workflow-reviews/:reviewId', async (req, res) => {
    await handle(res, () => [200, reviewService.getReview(req.params.reviewId)])
  })

  // ─── CLI review pipeline (fire-and-forget) ──────────────────────────

  /** Step 1: Start a CLI review (read-only agent). Creates record + dispatches. */
  router.post('/api/os/workflows/:id/cli-review', async (req, res) => {
    await handle(res, () => {
      const { engine, model, mode, scope } = req.body ?? {}
      const reviewId = reviewService.createReviewRecord(req.params.id, { engine, model, mode, scope })
      cliReview.dispatchReview(reviewId, { engine, model })
      return [202, { status: 'started', review_id: reviewId }]
    })
  })

  /** Step 2: Apply changes (continue CLI session with write permissions). */
  router.post('/api/os/workflow-reviews/:reviewId/cli-apply', async (req, res) => {
    await handle(res, () => {
      const { accepted_ids, engine, model } = req.body ?? {}
      cliReview.dispatchApply(req.params.reviewId, accepted_ids ?? [], { engine, model })
      return [202, { status: 'started', review_id: req.params.reviewId }]
    })
  })

  /** Step 3: Verify changes (optional, new CLI session). */
  router.post('/api/os/workflow-reviews/:reviewId/cli-verify', async (req, res) => {
    await handle(res, () => {
      const { engine, model } = req.body ?? {}
      cliReview.dispatchVerify(req.params.reviewId, { engine, model })
      return [202, { status: 'started', review_id: req.params.reviewId }]
    })
  })

  /** Approve all changes (all-or-nothing, requires verification passed). */
  router.post('/api/os/workflow-reviews/:reviewId/approve-changes', async (req, res) => {
    await handle(res, () => [200, reviewService.approveChanges(req.params.reviewId)])
  })

  // ─── registry update via CLI ────────────────────────────────────────

  router.post('/api/os/admin/update-registry', async (req, res) => {
    await handle(res, async () => {
      const { engine, model } = req.body ?? {}
      const result = await cliReview.dispatchRegistryUpdate({ engine, model })
      return [202, result]
    })
  })
}

// ─── helpers ──────────────────────────────────────────────────────────────

async function handle(res, fn) {
  try {
    const [status, body] = await fn()
    res.json(status, body)
  } catch (err) {
    if (err instanceof AppError) {
      return res.json(err.statusCode, { error: { code: err.code ?? 'INTERNAL_ERROR', message: err.message, retryable: false } })
    }
    throw err
  }
}
