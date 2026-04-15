# 08b — Agent Config

**Scope:** Spec 01's must-build items — the `agent_config` table (created in 08a) plus a thin service + routes + a minimal Dex Settings stub that lets the CEO edit ladders later. Phase B keeps the UI minimal; the toolbelt and sub-agent invocation both read from this table on startup.

---

## 1. Data flow

```
  agent_config table (migration 056)
        │
        ▼
  agentConfigService.js
    - loadAll() on server start, cached in memory
    - getTiers(agentKey)         → array of { tier, engine, model }
    - getMaxParallel(agentKey)   → integer (default 2 if row missing)
    - getTaskTypeCap(agentKey, taskType) → max tier
    - update(agentKey, patch)    → writes DB, refreshes cache, bumps updated_at
        │
        ▼
  Consumers:
    - dex/toolbelt.js            → reads max_parallel_sessions for semaphore sizing (§7 of spec 04)
    - dex/subAgentInvocation.js  → resolves tier ladder per task (§4 of spec 01)
    - dex/budgetGateService.js   → downgrades tier when throttle threshold hit (§5.1 of spec 05)
```

Cache invalidation: `update()` both writes and refreshes in-process. Server restart reloads from DB. No file watcher, no cross-process invalidation (single-process assumption consistent with spec 04 §7).

## 2. Service shape

`server/services/agentConfigService.js`:

```js
/**
 * @typedef {Object} TierEntry
 * @property {1|2|3} tier
 * @property {'claude-code-cli'|'codex-cli'|'cursor-cli'|'openclaw'} engine
 * @property {string|null} model
 */

/** Load all agent configs into in-process cache. Called at server start. */
export function loadAll() { ... }

/** @returns {TierEntry[]} */
export function getTiers(agentKey) { ... }

/** @returns {number} default 2 when row missing */
export function getMaxParallel(agentKey) { ... }

/** @returns {number|null} null = no cap for this task type */
export function getTaskTypeCap(agentKey, taskType) { ... }

/** @returns {{ agent_key: string, enabled: boolean, max_parallel_sessions: number, tiers: TierEntry[], task_type_caps: Record<string, number> }[]} */
export function listAll() { ... }

/** @param {string} agentKey @param {{ enabled?: boolean, max_parallel_sessions?: number, tiers?: TierEntry[], task_type_caps?: Record<string, number> }} patch */
export function update(agentKey, patch) { ... }
```

Repository layer: `server/repos/agentConfigRepo.js` — thin CRUD (`findByKey`, `updateByKey`, `listAll`). Follows existing PS repo convention.

## 3. Routes

`server/routes/dexAgents.js` (new file):

- `GET /api/dex/agents` → returns `listAll()` result as JSON array
- `PATCH /api/dex/agents/:key` → validates patch body, calls `update()`, returns updated row. Ledgered via toolbelt wrapper — this endpoint is itself a Dex tool (`update_agent_config`) and can therefore be reverted.

Input validation (hand-written, per spec 04 §9 convention):

```js
function validateAgentConfigPatch(input) {
  const errors = []
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean') errors.push('enabled must be boolean')
  if (input.max_parallel_sessions !== undefined) {
    const n = input.max_parallel_sessions
    if (!Number.isInteger(n) || n < 1 || n > 10) errors.push('max_parallel_sessions must be integer 1-10')
  }
  if (input.tiers !== undefined) {
    if (!Array.isArray(input.tiers)) errors.push('tiers must be array')
    else {
      for (const [i, t] of input.tiers.entries()) {
        if (![1,2,3].includes(t.tier)) errors.push(`tiers[${i}].tier must be 1|2|3`)
        if (!['claude-code-cli','codex-cli','cursor-cli','openclaw'].includes(t.engine)) errors.push(`tiers[${i}].engine invalid`)
        // model is free text (null allowed)
      }
    }
  }
  if (input.task_type_caps !== undefined) {
    if (typeof input.task_type_caps !== 'object' || Array.isArray(input.task_type_caps)) errors.push('task_type_caps must be object')
    // values must be 1|2|3
    for (const [k, v] of Object.entries(input.task_type_caps || {})) {
      if (![1,2,3].includes(v)) errors.push(`task_type_caps.${k} must be 1|2|3`)
    }
  }
  return { ok: errors.length === 0, errors }
}
```

## 4. Startup wiring

In `server/index.js` (or wherever existing services init):

```js
import * as agentConfigService from './services/agentConfigService.js'
// ... after db init
agentConfigService.loadAll()
```

## 5. Dex Settings → Agents tab (stub)

Spec 02 owns the full UI; Phase B ships a read-only JSON panel so you can at least verify seeds loaded correctly. Location: `client/src/pages/DexSettingsPage.jsx` with a single "Agents" tab that fetches `GET /api/dex/agents` and renders each row as a read-only card. Editing happens via the API directly (or via a later Phase C UI). No tier-ladder drag-reorder, no save button — just the read.

If Dex Settings page doesn't exist yet when this ships: put the panel at `/dex/agents` as a standalone page. When Dex HQ lands, it's a trivial move.

## 6. Tests

- `agentConfigService.test.js`: seed loads correctly, `getTiers('knox')` returns 3-tier array, `getMaxParallel('nova')` returns 2 (default), `update()` then `getTiers()` reflects change.
- `routes/dexAgents.test.js`: PATCH with invalid shape returns 400 with errors array; valid patch returns 200 with updated row.
- Integration: after `agentConfigService.update('knox', { max_parallel_sessions: 3 })`, a fresh load from DB shows the new value.

## 7. Override precedence (for record)

Per spec 01 §5, most specific wins:

```
Task pin (tasks.engine_override + tasks.model_override — already exists)
  ↓ overrides
Project stage setting (project_stage_settings table — already exists)
  ↓ overrides
Agent ladder + task-type max tier (agent_config — this doc)
  ↓ overrides
Shipped agent defaults (the seed values)
```

The resolver that computes the effective engine/model for a given task lives in 08d, not here — this doc only wires the *data source*.

## 8. Out of scope

- The full Dex Settings page (spec 02).
- Ladder drag-reorder UI (Phase C).
- Per-agent model-version pinning (deferred per spec 01 §11).
- Live validation that seeded engines/models are installed (availability checks live in `cliEngineService.checkEngineAvailability` already; Phase B surfaces those in the UI only via the "Agents" read-only card's status badge if cheap).
