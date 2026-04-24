/**
 * Work Queue constants — enum values + static lookup tables shared across
 * insert / mutate / validate / read / state sub-modules.
 *
 * @module server/services/workQueue/constants
 */

// 'block' is the Phase E §09 §6.6 calendar-exclusion type — never dispatched
// by the scheduler, read-only for planner conflict checks.
export const VALID_TYPES = ['task', 'pipeline', 'scan', 'generate_tasks', 'general', 'system', 'block']
export const VALID_SCHEDULE_TYPES = ['immediate', 'once', 'recurring']
export const VALID_PRIORITIES = ['critical', 'high', 'medium', 'low']
export const VALID_STATUSES = ['queued', 'scheduled', 'running', 'completed', 'failed', 'cancelled', 'paused', 'paused_upstream_failed']

export const PRIORITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 }

export const DEFAULT_DURATIONS = {
  task: 30,
  pipeline: 60,
  scan: 15,
  general: 15,
  generate_tasks: 20,
  system: 30,
  block: 60,
}
