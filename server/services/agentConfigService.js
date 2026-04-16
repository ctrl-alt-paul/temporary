/**
 * @module agentConfigService
 * In-memory cache + accessor for sub-agent tier ladders and concurrency caps.
 * Loaded once at server startup; updated in-process when PATCH /api/dex/agents/:key
 * is called. Single-process assumption (consistent with toolbelt concurrency
 * gate, see docs/dex/04-tools-and-ledger.md §7).
 *
 * Spec: docs/dex/01-agents-and-tiers.md, docs/dex/08b-agent-config.md
 */
import * as repo from '../repos/agentConfigRepo.js'

/**
 * @typedef {Object} TierEntry
 * @property {1|2|3} tier
 * @property {'claude-code-cli'|'codex-cli'|'cursor-cli'|'openclaw'} engine
 * @property {string|null} model
 */

/**
 * @typedef {Object} AgentConfig
 * @property {string} agent_key
 * @property {boolean} enabled
 * @property {number} max_parallel_sessions
 * @property {TierEntry[]} tiers
 * @property {Record<string, number>} task_type_caps
 * @property {string} updated_at
 */

const DEFAULT_MAX_PARALLEL = 2

/** @type {Map<string, AgentConfig>} */
const cache = new Map()

function rowToConfig(row) {
  if (!row) return null
  return {
    agent_key: row.agent_key,
    enabled: !!row.enabled,
    max_parallel_sessions: row.max_parallel_sessions,
    tiers: safeParse(row.tiers_json, []),
    task_type_caps: safeParse(row.task_type_caps_json, {}),
    updated_at: row.updated_at,
  }
}

function safeParse(s, fallback) {
  try { return JSON.parse(s) } catch { return fallback }
}

/** Load all agent configs into the cache. Call at server startup and after any direct DB write. */
export function loadAll() {
  cache.clear()
  for (const row of repo.listAll()) {
    const cfg = rowToConfig(row)
    if (cfg) cache.set(cfg.agent_key, cfg)
  }
  return cache.size
}

/** @returns {AgentConfig[]} */
export function listAll() {
  return Array.from(cache.values())
}

/** @returns {AgentConfig|null} */
export function get(agentKey) {
  return cache.get(agentKey) || null
}

/** @returns {TierEntry[]} */
export function getTiers(agentKey) {
  return cache.get(agentKey)?.tiers || []
}

/** @returns {number} default DEFAULT_MAX_PARALLEL when row missing */
export function getMaxParallel(agentKey) {
  return cache.get(agentKey)?.max_parallel_sessions ?? DEFAULT_MAX_PARALLEL
}

/**
 * Per-task-type max-tier cap. Returns null if no cap is configured (no ceiling).
 * @returns {number|null}
 */
export function getTaskTypeCap(agentKey, taskType) {
  const caps = cache.get(agentKey)?.task_type_caps || {}
  return Object.prototype.hasOwnProperty.call(caps, taskType) ? caps[taskType] : null
}

/**
 * Apply a patch to an agent config. Persists to DB, refreshes cache for that key,
 * returns the new config.
 * @returns {AgentConfig|null}
 */
export function update(agentKey, patch) {
  const dbPatch = {}
  if ('enabled' in patch) dbPatch.enabled = patch.enabled ? 1 : 0
  if ('max_parallel_sessions' in patch) dbPatch.max_parallel_sessions = patch.max_parallel_sessions
  if ('tiers' in patch) dbPatch.tiers_json = JSON.stringify(patch.tiers)
  if ('task_type_caps' in patch) dbPatch.task_type_caps_json = JSON.stringify(patch.task_type_caps)
  const row = repo.updateByKey(agentKey, dbPatch)
  const cfg = rowToConfig(row)
  if (cfg) cache.set(agentKey, cfg)
  else cache.delete(agentKey)
  return cfg
}
