/**
 * @module server/routes/osWorkflows
 * Workflow routes.
 *
 *   GET  /api/os/workflows                       — list of all workflows
 *   GET  /api/os/workflows/:id                   — single workflow detail
 *   POST /api/os/workflows/:id/ai-review         — sync AI review (test path)
 *   POST /api/os/workflows/:id/ai-review-stream  — streaming AI review (UI path)
 *
 * Phase 4 hardening Pieces B1 (read) + B2 (AI review).
 */
import * as workflowQuery from '../services/osWorkflowQueryService.js'
import * as workflowEvidence from '../services/osWorkflowEvidenceService.js'
import * as aiReviewService from '../services/osAiReviewService.js'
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

  // Sync AI review — used by tests + non-streaming clients
  router.post('/api/os/workflows/:id/ai-review', async (req, res) => {
    await handle(res, async () => {
      const result = await aiReviewService.reviewWorkflow(req.params.id, req.body ?? {})
      return [200, result]
    })
  })

  // Streaming AI review — emits SSE chunks during the LLM call, then a
  // final 'done' event with the parsed envelope. Production UI path.
  router.post('/api/os/workflows/:id/ai-review-stream', (req, res) => {
    streamWorkflowReview(req, res, req.params.id)
  }, { sse: true })
}

async function streamWorkflowReview(req, res, workflowId) {
  setupSseResponse(res)
  const sseWrite = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* client gone */ }
  }

  // Send an immediate heartbeat so proxies (nginx/Tailscale) don't 504
  // while we prepare the prompt and wait for the first LLM token.
  sseWrite('heartbeat', { ts: Date.now() })
  const heartbeat = setInterval(() => sseWrite('heartbeat', { ts: Date.now() }), 10_000)

  try {
    const envelope = await aiReviewService.reviewWorkflowStream(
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
