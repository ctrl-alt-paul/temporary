/**
 * Dex Heartbeat routes — pulse strip state, sleep/wake.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §6
 *
 * @module server/routes/dexHeartbeat
 */
import * as heartbeat from '../services/dex/heartbeatService.js'
import * as ledger from '../services/dex/ledger.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  /**
   * Pulse strip endpoint — returns everything the UI needs in one call.
   * Polled every 5s by the frontend (matches heartbeat tick cadence).
   */
  router.get('/api/dex/heartbeat', (_req, res) => {
    const state = heartbeat.getState()
    res.json(200, { heartbeat: state })
  })

  /**
   * Sleep Dex with a duration. Different from STOP:
   * - Toolbelt still accepts manual CEO invocations
   * - Only pauses proactive heartbeat actions + monitor firing
   * - Auto-wakes when duration expires
   */
  router.post('/api/dex/sleep', (req, res) => {
    const minutes = Number(req.body?.duration_minutes)
    if (!minutes || minutes <= 0) {
      return res.json(400, { error: 'duration_minutes required (positive number)' })
    }
    const result = heartbeat.sleep(minutes)

    // Ledger the sleep so the CEO can audit
    const actionId = ledger.writeStart({
      actor: 'ceo', tool_name: 'dex_sleep',
      entity_type: 'dex_runtime', severity: 'info',
      input: { duration_minutes: minutes },
      metadata: { until: result.until },
    })
    ledger.updateAfter(actionId, {
      output: result,
      compensating_action: { type: 'invoke_tool', tool: 'dex_wake', input: {} },
    })

    res.json(200, { ...result, actionId })
  })

  /**
   * Wake Dex from sleep immediately.
   */
  router.post('/api/dex/wake', (_req, res) => {
    const result = heartbeat.wake()

    const actionId = ledger.writeStart({
      actor: 'ceo', tool_name: 'dex_wake',
      entity_type: 'dex_runtime', severity: 'info',
      input: {},
    })
    ledger.updateAfter(actionId, {
      output: result,
      compensating_action: { type: 'none', reason: 'wake_is_one_way' },
    })

    res.json(200, { ...result, actionId })
  })
}
