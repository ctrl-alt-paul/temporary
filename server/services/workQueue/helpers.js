/**
 * Work Queue helpers — next-run-at computation shared by insert + mutate +
 * state sub-modules. Pure functions; no DB access.
 *
 * @module server/services/workQueue/helpers
 */

import { CronExpressionParser } from 'cron-parser'

export function computeNextRunAt(scheduleType, cronExpression, scheduledAt, timezone = 'Australia/Brisbane') {
  if (scheduleType === 'immediate') return new Date().toISOString()
  if (scheduleType === 'once') return scheduledAt || new Date().toISOString()
  if (scheduleType === 'recurring' && cronExpression) {
    return computeNextCronRun(cronExpression, timezone)
  }
  return null
}

export function computeNextCronRun(cronExpression, timezone = 'Australia/Brisbane') {
  try {
    const interval = CronExpressionParser.parse(cronExpression, { tz: timezone })
    return interval.next().toISOString()
  } catch {
    return null
  }
}
