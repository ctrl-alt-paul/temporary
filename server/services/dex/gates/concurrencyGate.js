/**
 * @module dex/gates/concurrencyGate
 * In-memory per-agent semaphore. Used only by sub-agent spawns; other Dex
 * tools bypass. Capacity read from agent_config.max_parallel_sessions at
 * acquire time — cap changes take effect on next acquire.
 *
 * Single-process only. Cross-process locks (if PS ever runs multi-instance)
 * are deferred per spec 04 §7.
 *
 * Spec: docs/dex/08c-ledger-wrapper.md §6.3, docs/dex/08d-sub-agent-invocation.md §4
 */
import * as agentConfigService from '../../agentConfigService.js'
import { randomUUID } from 'node:crypto'

/** @type {Map<string, { running: Set<string>, queue: Array<{resolve, reject, timer}> }>} */
const semaphores = new Map()

function getSlot(agentKey) {
  if (!semaphores.has(agentKey)) semaphores.set(agentKey, { running: new Set(), queue: [] })
  return semaphores.get(agentKey)
}

/**
 * Acquire a concurrency slot for an agent. Resolves with a token string
 * you must pass to release(). Rejects with a TimeoutError if the wait exceeds
 * timeoutMs.
 * @param {string} agentKey
 * @param {number} [timeoutMs=600000]  default 10 minutes
 * @returns {Promise<string>} token
 */
export function acquire(agentKey, timeoutMs = 10 * 60 * 1000) {
  const slot = getSlot(agentKey)
  const cap = agentConfigService.getMaxParallel(agentKey)
  const token = randomUUID()

  if (slot.running.size < cap) {
    slot.running.add(token)
    return Promise.resolve(token)
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const idx = slot.queue.findIndex(q => q.resolve === resolve)
      if (idx !== -1) slot.queue.splice(idx, 1)
      const err = new Error(`concurrency_timeout after ${timeoutMs}ms for agent ${agentKey}`)
      err.code = 'CONCURRENCY_TIMEOUT'
      reject(err)
    }, timeoutMs)
    slot.queue.push({ resolve: () => { clearTimeout(timer); slot.running.add(token); resolve(token) }, reject, timer })
  })
}

/** Release a slot. Dequeues the next waiter if any. */
export function release(agentKey, token) {
  const slot = semaphores.get(agentKey)
  if (!slot) return
  slot.running.delete(token)
  const next = slot.queue.shift()
  if (next) next.resolve()
}

/** Snapshot of current state — used by /api/dex/agents/status. */
export function snapshot() {
  const out = {}
  for (const [agentKey, slot] of semaphores) {
    out[agentKey] = {
      running: slot.running.size,
      queued: slot.queue.length,
      cap: agentConfigService.getMaxParallel(agentKey),
    }
  }
  return out
}

/** Reset internal state — for tests only. */
export function _reset() {
  for (const slot of semaphores.values()) {
    for (const q of slot.queue) clearTimeout(q.timer)
  }
  semaphores.clear()
}
