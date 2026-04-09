/**
 * @module server/routes/osAdmin
 * Admin/migration routes for the Validation/Playbooks/Prompts OS.
 *
 * Currently exposes a single endpoint for seeding the inventory from the
 * current repo state (filesystem playbooks + code-resident prompt /
 * validation / parser-contract / governance systems). The Phase 1 importer
 * is callable via this route — that's the only inbound trigger so it
 * remains opt-in (no auto-run at server startup).
 *
 * Spec: docs/validation_playbooks_prompts_os/10-api-surface.md
 *   POST /api/os/admin/seed-inventory
 */
import { runInventoryImport } from '../services/osInventoryImporter.js'
import { AppError } from '../utils/errors.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.post('/api/os/admin/seed-inventory', (req, res) => {
    try {
      const result = runInventoryImport()
      res.json(200, result)
    } catch (err) {
      if (err instanceof AppError) {
        return res.json(err.statusCode, errorBody(err))
      }
      throw err
    }
  })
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
