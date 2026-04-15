/**
 * @module dex/gates/budgetGate
 * Stub for the budget gate. Real implementation arrives with 08g (credits
 * snapshot writer + forecast + budget gate service). Until then every call
 * returns { action: 'allow' } so the toolbelt wrapper compiles and runs.
 *
 * Spec: docs/dex/04-tools-and-ledger.md §5, docs/dex/08g-budget-gate.md
 */

/**
 * @param {string} _toolName
 * @param {Object} _ctx
 * @returns {Promise<{ action: 'allow'|'throttle'|'stop'|'approve-first', reason?: string, severity?: string }>}
 */
export async function check(_toolName, _ctx) {
  return { action: 'allow' }
}
