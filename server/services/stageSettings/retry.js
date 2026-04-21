// Retry policy — currently just wraps projectService.getExecutionSettings for
// a consistent name in the resolver API. Split out so Phase 3 per-stage retry
// overrides have a home when they land.

import { getExecutionSettings } from '../projectService.js'

/**
 * @param {Object} args
 * @param {string} args.projectId
 * @returns {{auto_retry_enabled: boolean, auto_retry_max: number, timeout_enabled: boolean, timeout_minutes: number}}
 */
export function resolveRetryPolicy({ projectId }) {
  return getExecutionSettings(projectId)
}
