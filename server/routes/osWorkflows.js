/**
 * @module server/routes/osWorkflows
 * Read-only workflow routes.
 *
 *   GET /api/os/workflows         — list of all workflows in display order
 *   GET /api/os/workflows/:id     — single workflow detail with full member list
 *
 * Phase 4 hardening Piece B1 — backs the new workflow-based library + detail UI.
 */
import * as workflowQuery from '../services/osWorkflowQueryService.js'
import { AppError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/os/workflows', async (req, res) => {
    await handle(res, () => [200, workflowQuery.listWorkflows()])
  })

  router.get('/api/os/workflows/:id', async (req, res) => {
    await handle(res, () => [200, workflowQuery.getWorkflowDetail(req.params.id)])
  })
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
