/**
 * @module server/routes/osInventory
 * Read-only inventory routes for the Validation/Playbooks/Prompts OS.
 * Phase 1 Task 03 — additive only, no mutation endpoints (those arrive in Phase 2).
 *
 * Mounted under `/api/os/...`. All logic delegates to osInventoryQueryService;
 * route handlers stay thin.
 */
import * as query from '../services/osInventoryQueryService.js'
import { NotFoundError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/api/os/inventory/summary', (req, res) => {
    res.json(200, query.getInventorySummary())
  })

  router.get('/api/os/definitions', (req, res) => {
    const filters = {
      type:   req.query?.type,
      domain: req.query?.domain,
      status: req.query?.status,
      search: req.query?.search,
    }
    res.json(200, query.listDefinitions(filters))
  })

  router.get('/api/os/definitions/:id', (req, res) => {
    try {
      res.json(200, query.getDefinitionDetail(req.params.id))
    } catch (err) {
      if (err instanceof NotFoundError) return res.json(404, errorBody(err))
      throw err
    }
  })

  router.get('/api/os/definitions/:id/bindings', (req, res) => {
    try {
      res.json(200, query.listDefinitionBindings(req.params.id))
    } catch (err) {
      if (err instanceof NotFoundError) return res.json(404, errorBody(err))
      throw err
    }
  })

  router.get('/api/os/definitions/:id/versions', (req, res) => {
    try {
      res.json(200, query.listDefinitionVersions(req.params.id))
    } catch (err) {
      if (err instanceof NotFoundError) return res.json(404, errorBody(err))
      throw err
    }
  })

  router.get('/api/os/contracts', (req, res) => {
    res.json(200, query.listParserContracts())
  })
}

/** Structured error shape per docs/validation_playbooks_prompts_os/10-api-surface.md. */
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
