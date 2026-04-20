/**
 * @module dex/heartbeatService
 * The continuous supervisor loop that makes Dex proactive. Runs on three
 * cadences (fast 5s, reconcile 5m, slow 30m).
 *
 * This file is a barrel re-exporter only. Actual implementation lives in:
 *
 *   heartbeat/state.js         — state singleton + getState + refreshCounts + status helpers
 *   heartbeat/lifecycle.js     — start/stop/sleep/wake + tick scheduling
 *   heartbeat/fastTick.js      — 5s audit-event polling loop
 *   heartbeat/eventHandlers.js — handleEvent + emitHeartbeatNote (with #005 dedup) + invokeForProject
 *   heartbeat/reconcile.js     — reconcileSystemMonitors + repairBrokenProjects + scaffold backoff
 *
 * Spec: docs/dex/02-dex-hq-ui-spec.md §6
 * Known issues affecting this domain are tracked in docs/audit/open-issues.md.
 */

export { getState } from './heartbeat/state.js'
export { start, stop, sleep, wake, isSleeping } from './heartbeat/lifecycle.js'
export { clearScaffoldBackoff } from './heartbeat/reconcile.js'

// Test-only hooks for the dedup window in tests/heartbeat-service.test.ts.
import { emitHeartbeatNote, __resetEmitDedupForTest } from './heartbeat/eventHandlers.js'
export const __test__ = { emitHeartbeatNote, resetEmitDedup: __resetEmitDedupForTest }
