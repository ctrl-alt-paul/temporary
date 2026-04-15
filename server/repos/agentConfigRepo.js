/**
 * @module agentConfigRepo
 * Repository for the agent_config table — per-sub-agent tier ladders and
 * concurrency caps. Consumed by agentConfigService and the Dex toolbelt.
 * Spec: docs/dex/01-agents-and-tiers.md, docs/dex/08b-agent-config.md
 */
import { getDb } from '../db/sqlite.js'

/** @returns {Array<{ agent_key, enabled, max_parallel_sessions, tiers_json, task_type_caps_json, updated_at }>} */
export function listAll(db = getDb()) {
  return db.prepare('SELECT * FROM agent_config ORDER BY agent_key').all()
}

/** @returns {object|null} */
export function findByKey(agentKey, db = getDb()) {
  return db.prepare('SELECT * FROM agent_config WHERE agent_key = ?').get(agentKey) || null
}

/**
 * Update a row by primary key. Patch fields are individually applied;
 * unknown fields ignored. tiers_json / task_type_caps_json should already
 * be JSON strings (caller stringifies).
 */
export function updateByKey(agentKey, patch, db = getDb()) {
  const fields = []
  const values = []
  for (const [k, v] of Object.entries(patch)) {
    if (!['enabled', 'max_parallel_sessions', 'tiers_json', 'task_type_caps_json'].includes(k)) continue
    fields.push(`${k} = ?`)
    values.push(v)
  }
  if (fields.length === 0) return findByKey(agentKey, db)
  fields.push(`updated_at = datetime('now')`)
  values.push(agentKey)
  db.prepare(`UPDATE agent_config SET ${fields.join(', ')} WHERE agent_key = ?`).run(...values)
  return findByKey(agentKey, db)
}
