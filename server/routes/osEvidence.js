/**
 * @module server/routes/osEvidence
 * Read-only routes for the OS evidence layer.
 *
 * Endpoints (per docs/validation_playbooks_prompts_os/10-api-surface.md):
 *   GET /api/os/attempts                                  — list with filters
 *   GET /api/os/attempts/:id                              — detail + artifacts + results
 *   GET /api/os/definitions/:id/attempts                  — attempts scored by this definition
 *   GET /api/os/definitions/:id/validation-summary        — aggregate outcomes + drift breakdown
 *   GET /api/os/artifacts/:id                             — artifact metadata
 *   GET /api/os/validation-results/:id                    — structured result
 *
 * Phase 4.2 — backs the Evidence + Validation tabs on the Playbooks
 * detail page. Read-only; mutation lives in osDefinitions.js.
 */
import * as evidenceQuery from '../services/osEvidenceQueryService.js'
import { AppError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/os/attempts', (req, res) => {
    handle(res, () => [200, evidenceQuery.listAttempts({
      source_type: req.query?.source_type,
      source_id:   req.query?.source_id,
      project_id:  req.query?.project_id,
      engine_type: req.query?.engine_type,
      status:      req.query?.status,
      since:       req.query?.since,
      until:       req.query?.until,
    })])
  })

  router.get('/api/os/attempts/:id', (req, res) => {
    handle(res, () => [200, evidenceQuery.getAttemptDetail(req.params.id)])
  })

  router.get('/api/os/definitions/:id/attempts', (req, res) => {
    handle(res, () => [200, evidenceQuery.listAttemptsForDefinition(req.params.id, {
      engine_type: req.query?.engine_type,
      status:      req.query?.status,
      since:       req.query?.since,
      until:       req.query?.until,
    })])
  })

  router.get('/api/os/definitions/:id/validation-summary', (req, res) => {
    handle(res, () => [200, evidenceQuery.getValidationSummary(req.params.id)])
  })

  router.get('/api/os/artifacts/:id', (req, res) => {
    handle(res, () => [200, evidenceQuery.getArtifactDetail(req.params.id)])
  })

  router.get('/api/os/validation-results/:id', (req, res) => {
    handle(res, () => [200, evidenceQuery.getValidationResultDetail(req.params.id)])
  })
}

/** Wrap a handler in the structured error envelope. */
function handle(res, fn) {
  try {
    const [status, body] = fn()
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
