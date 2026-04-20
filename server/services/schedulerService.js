/**
 * Unified Scheduler — tick-based job runner replacing scanScheduler.
 * Checks work_queue every 60s for due jobs and dispatches them.
 *
 * This file is a barrel re-exporter only. Actual implementation lives in:
 *
 *   scheduler/lifecycle.js   — start/stop, getStatus, setMonthlyBudget, runJobNow, stopJob
 *   scheduler/tick.js        — 60s tick loop (budget + orphan + plan gates → executeJob)
 *   scheduler/planGate.js    — checkPlanGate + handleBlock (reschedule/pause on block)
 *   scheduler/dispatch.js    — executeJob, per-type dispatch, completion notifications
 *   scheduler/systemJobs.js  — allowlisted shell jobs (qmd/echo/date/uptime)
 *
 * Known issues affecting this domain are tracked in docs/audit/open-issues.md.
 *
 * @module server/services/schedulerService
 */

export {
  startScheduler,
  stopScheduler,
  setMonthlyBudget,
  getStatus,
  runJobNow,
  stopJob,
} from './scheduler/lifecycle.js'

import { checkPlanGate } from './scheduler/planGate.js'

// Exposed for unit testing — not part of the public API.
// Preserved from the pre-split module so tests/gloworm-23-safety.test.ts
// and tests/scheduler-plan-gate.test.ts can import the gate directly.
export const __test__ = { checkPlanGate }
