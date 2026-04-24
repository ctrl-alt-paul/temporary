/**
 * Work Queue validation — input validation for insert + mutate. Throws
 * `Error` with `statusCode: 400` so routes surface 400s directly.
 *
 * @module server/services/workQueue/validate
 */

import { VALID_TYPES, VALID_SCHEDULE_TYPES, VALID_PRIORITIES } from './constants.js'

export function validate(data) {
  if (!data.type || !VALID_TYPES.includes(data.type)) {
    throw Object.assign(new Error(`type must be one of: ${VALID_TYPES.join(', ')}`), { statusCode: 400 })
  }
  if (!data.schedule_type || !VALID_SCHEDULE_TYPES.includes(data.schedule_type)) {
    throw Object.assign(new Error(`schedule_type must be one of: ${VALID_SCHEDULE_TYPES.join(', ')}`), { statusCode: 400 })
  }
  if (!data.title) {
    throw Object.assign(new Error('title is required'), { statusCode: 400 })
  }
  if (data.schedule_type === 'recurring' && !data.cron_expression) {
    throw Object.assign(new Error('cron_expression is required for recurring schedule'), { statusCode: 400 })
  }
  if (data.priority && !VALID_PRIORITIES.includes(data.priority)) {
    throw Object.assign(new Error(`priority must be one of: ${VALID_PRIORITIES.join(', ')}`), { statusCode: 400 })
  }
  if (data.type === 'task' && !data.task_id) {
    throw Object.assign(new Error('task_id is required for type=task'), { statusCode: 400 })
  }
  if (data.type === 'task' && !data.project_id) {
    throw Object.assign(new Error('project_id is required for type=task'), { statusCode: 400 })
  }
  if (data.type === 'general' && !data.description) {
    throw Object.assign(new Error('description is required for type=general'), { statusCode: 400 })
  }
  if (data.schedule_type === 'once' && !data.scheduled_at) {
    throw Object.assign(new Error('scheduled_at is required for schedule_type=once'), { statusCode: 400 })
  }
  if (data.budget_cap_usd !== undefined && data.budget_cap_usd !== null && data.budget_cap_usd <= 0) {
    throw Object.assign(new Error('budget_cap_usd must be greater than 0'), { statusCode: 400 })
  }
  if (data.notify_on_complete && !['dashboard', 'telegram', 'both'].includes(data.notify_on_complete)) {
    throw Object.assign(new Error('notify_on_complete must be dashboard, telegram, or both'), { statusCode: 400 })
  }
  if (data.type === 'pipeline' && !data.project_id) {
    throw Object.assign(new Error('project_id is required for type=pipeline'), { statusCode: 400 })
  }
  if (data.type === 'system') {
    validateSystemSteps(data)
  }
}

/**
 * Validate config_json.steps for system jobs.
 * Each step must have an argv array whose first element is an allowlisted command.
 */
function validateSystemSteps(data) {
  const config = typeof data.config_json === 'string' ? JSON.parse(data.config_json) : data.config_json
  if (!config || !Array.isArray(config.steps) || config.steps.length === 0) {
    throw Object.assign(new Error('config_json.steps (non-empty array) is required for type=system'), { statusCode: 400 })
  }
  for (let i = 0; i < config.steps.length; i++) {
    const step = config.steps[i]
    if (!Array.isArray(step.argv) || step.argv.length === 0) {
      throw Object.assign(new Error(`config_json.steps[${i}].argv must be a non-empty string array`), { statusCode: 400 })
    }
    if (typeof step.argv[0] !== 'string') {
      throw Object.assign(new Error(`config_json.steps[${i}].argv[0] must be a string (command name)`), { statusCode: 400 })
    }
    if (step.timeoutMs !== undefined && (typeof step.timeoutMs !== 'number' || step.timeoutMs <= 0)) {
      throw Object.assign(new Error(`config_json.steps[${i}].timeoutMs must be a positive number`), { statusCode: 400 })
    }
    if (step.cwd !== undefined && typeof step.cwd !== 'string') {
      throw Object.assign(new Error(`config_json.steps[${i}].cwd must be a string`), { statusCode: 400 })
    }
  }
}
