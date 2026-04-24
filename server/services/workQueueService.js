/**
 * Work Queue Service — CRUD for scheduled jobs in the work_queue table.
 *
 * This file is a barrel re-exporter only. Actual implementation lives in:
 *
 *   workQueue/constants.js  — enum values + default durations + priority order
 *   workQueue/helpers.js    — computeNextRunAt / computeNextCronRun (cron-parser wrapper)
 *   workQueue/validate.js   — validate (insert/update guard) + validateSystemSteps
 *   workQueue/insert.js     — create, bulkCreate
 *   workQueue/mutate.js     — update, cancel, pause, resume, deleteJob
 *   workQueue/state.js      — markRunning, markCompleted, markFailed (+ cascade),
 *                             syncFailedRowsForTask, incrementRetry, scheduleNextRun
 *   workQueue/read.js       — getById, list, getUpcoming, expandRecurringJobs,
 *                             getRunning, getDueJobs, getConflicts
 *   workQueue/reports.js    — getCostForPeriod, getMonthOverlays, getHistory,
 *                             getFailedJobIdsForToday
 *
 * Known raw-SQL writers that bypass this service (pre-existing single-writer
 * violation, future L14 slice): planMaterialiser.js, planControlService.js,
 * qaBugRoutingService.js.
 *
 * @module server/services/workQueueService
 */

export { create, bulkCreate } from './workQueue/insert.js'
export { update, cancel, pause, resume, deleteJob } from './workQueue/mutate.js'
export {
  markRunning,
  markCompleted,
  markFailed,
  syncFailedRowsForTask,
  incrementRetry,
  scheduleNextRun,
} from './workQueue/state.js'
export {
  getById,
  list,
  getUpcoming,
  expandRecurringJobs,
  getRunning,
  getDueJobs,
  getConflicts,
} from './workQueue/read.js'
export {
  getCostForPeriod,
  getMonthOverlays,
  getHistory,
  getFailedJobIdsForToday,
} from './workQueue/reports.js'
