# 08d — Sub-agent Invocation

**Scope:** The unified helper that spawns sub-agent CLI processes or OC gateway turns, enforces per-agent concurrency caps, parses their transcripts into proposed tool calls, and ledgers those calls as children of the spawn row. Replaces the ad-hoc pattern currently scattered across `scanExecutionService`, `cliTaskRunner`, and a handful of stage executors.

---

## 1. Model — fresh spawn, transcript parse

One sub-agent task = one spawn. No persistent sub-agent processes, no session pool, no mid-execution tool calls. The sub-agent runs, emits a transcript containing:

- Structured next-action markers (`<!--TOOL_CALL ... -->`, `<!--TASK_COMPLETE-->`, `<!--BUG_FIXES--> ... <!--/BUG_FIXES-->`, `<!--TASK_PLAN ... TASK_PLAN-->`)
- Free text summary for the CEO-readable "what happened"

Dex parses the transcript post-hoc, issues each proposed tool call through `toolbelt.invoke()` (08c) with `parentActionId = spawnActionId`, and records the results.

**Deferred:** mid-execution tool calls — see spec 04 §12 and the "Future upgrade" section below.

## 2. The `invokeSubAgent()` helper

File: `server/services/dex/subAgentInvocation.js`

```js
/**
 * Spawn a sub-agent for one task; parse its output; ledger child tool calls.
 * @param {object} args
 * @param {'rift'|'nova'|'knox'|'stitch'|'stride'|'echo'} args.agentKey
 * @param {string} args.taskType              — 'spec'|'feature'|'testing'|... per playbook keys
 * @param {string} args.prompt                — fully-assembled prompt including playbook + task context
 * @param {string|null} args.projectId
 * @param {string|null} args.parentActionId   — the Dex action that caused this spawn
 * @param {string|null} args.sessionId
 * @param {AbortSignal} [args.signal]
 * @returns {Promise<{ ok: boolean, actionId: string, output: { summary, toolCalls, transcript }, error?: string }>}
 */
export async function invokeSubAgent(args) { ... }
```

### 2.1 Steps inside

1. **Resolve tier.** `resolveTier(agentKey, taskType, projectContext)` returns `{ tier, engine, model }`. Resolution order (most-specific wins, per spec 01 §5):
   - Task pin (`tasks.engine_override` / `model_override`) — bypasses ladder
   - Project stage setting (`project_stage_settings` row) — bypasses ladder
   - Agent ladder start tier = `min(agent_default_tier_1, task_type_cap, project_stage_override_tier)`
   - Budget-gate downgrade: if `budgetGateService.check()` returns `throttle`, drop one tier (if cap allows)
2. **Concurrency acquire** — `await concurrencyGate.acquire(agentKey)`. Blocks with timeout (default 10 min) if at cap; timeout returns `{ ok: false, error: 'concurrency_timeout' }`.
3. **Write parent ledger row** — `ledger.write({ actor: 'sub-agent:${agentKey}', tool_name: 'spawn_sub_agent', parent_action_id, project_id, input_json: { agentKey, taskType, tier, prompt_hash, engine, model } })`. `prompt_hash` rather than full prompt for size reasons; full prompt goes in `before_snapshot` only if small (<8KB), else a file reference.
4. **Dispatch**:
   ```js
   const spawnResult = engine === 'openclaw'
     ? await gatewayHttpClient.sendAndStream(`${agentKey}-${projectId ?? 'global'}`, prompt, { model, signal })
     : await cliEngineService.spawnCliEngine(engine, {
         prompt, model,
         session_key: `${agentKey}-${actionId}`,    // fresh session per spawn
         timeout_ms: tierTimeout(tier),
         signal,
       })
   ```
5. **Parse transcript** — `extractStructuredOutput(spawnResult.text)` returns `{ summary, toolCalls, status, bugs, artifacts }`. Reuses/extends `server/utils/extractFinalOutput.js` (existing helper) plus new marker parsers for `<!--TOOL_CALL ... -->`.
6. **Issue child tool calls** — for each proposed `toolCall`:
   ```js
   await toolbelt.invoke(call.tool, call.input, {
     actor: `sub-agent:${agentKey}`,
     parentActionId: actionId,
     sessionId,
     projectId,
     mode: projectMode,
   })
   ```
   Failures are collected but do not abort the loop — the remaining proposed calls still run. The failure list goes into `output_json.tool_call_failures`.
7. **Close parent ledger row** — `ledger.update(actionId, { output_json: { summary, tool_calls_issued: N, tool_call_failures, token_usage: spawnResult.usage }, after_snapshot: { artifacts } })`.
8. **Release concurrency** — in `finally`.

### 2.2 Return shape

On success:
```js
{ ok: true, actionId, output: { summary, toolCalls, transcript, failures: [...] } }
```

On failure (spawn error, timeout, budget stop):
```js
{ ok: false, actionId, error, reason: 'spawn'|'timeout'|'budget'|'concurrency_timeout' }
```

The spawn row stays in the ledger either way — a failed spawn is audit-relevant.

## 3. Transcript marker parser

Markers are HTML-comment-delimited to avoid collision with code blocks or prose:

```
<!--TOOL_CALL tool="update_task"-->
{
  "id": "task-abc-123",
  "status": "completed",
  "status_reason": "feature implemented, tests passing"
}
<!--/TOOL_CALL-->

<!--TOOL_CALL tool="post_message"-->
{ "project_id": "proj-xyz", "text": "Knox finished the login feature." }
<!--/TOOL_CALL-->

<!--TASK_COMPLETE-->
```

Parser contract:

- Scans for `<!--TOOL_CALL tool="([a-z_]+)"-->`, grabs body up to `<!--/TOOL_CALL-->`, parses body as JSON.
- Malformed JSON → recorded as failure with the raw body, not halting.
- Unknown tool names → recorded as failure (registry rejects at invoke time anyway).
- Order preserved — tool calls issued in transcript order.
- Limit: max 50 tool calls per spawn. Exceeding logs a warning and truncates; more than 50 is a playbook smell.

## 4. Concurrency gate

`server/services/dex/gates/concurrencyGate.js`:

```js
const semaphores = new Map()  // agent_key → { running: Set<string>, queue: Array<{resolve, reject, timer}> }

export async function acquire(agentKey, timeoutMs = 10 * 60 * 1000) { ... }
export function release(agentKey, token) { ... }
export function snapshot() { ... }  // for /api/dex/agents/status — running + queued counts
```

- `running` holds ticket-style tokens (UUIDs) — on release, the first queued waiter gets the slot.
- `cap = agentConfigService.getMaxParallel(agentKey)`. Cap is read each `acquire()`; config updates take effect for new acquires.
- **Adjustment under load:** if cap shrinks via `PATCH /api/dex/agents/:key`, already-running spawns keep running; new spawns block until count drops below new cap.
- In-process only — see 08-phase-b-index §6, cross-process locking deferred.

## 5. Ledger parent/child semantics

- Parent: `actor = 'sub-agent:${agentKey}'`, `tool_name = 'spawn_sub_agent'`, `parent_action_id` points at Dex's own action if a Dex tool caused the spawn (e.g. `dex` invoked `plan_and_spawn`).
- Children: each transcript-proposed tool call's row sets `parent_action_id = parentSpawnActionId` and `actor = 'sub-agent:${agentKey}'` (same actor as parent — the sub-agent is "responsible" even though Dex's loop issued the call). This lets the UI render a hierarchical timeline: Dex → Knox spawn → [Knox's create_task, update_task, post_message, …].

## 6. Tier-downgrade wiring (spec 05 §5.1)

When `invokeSubAgent()` is mid-flight and `budgetGateService` emits a `budget_gate_state_changed` event crossing into throttle:

- Running spawns are **not interrupted** (graceful). The event only affects the *next* `resolveTier()` call.
- If autonomous mode: next `invokeSubAgent()` for any agent drops one tier; `tier_downgraded` ledger row written with `reason: 'budget_throttle'`.
- If supervised mode: next `invokeSubAgent()` is blocked, approval queued (via 08i); once approved, spawn proceeds at chosen tier.

This logic lives in `resolveTier()` — reads the latest gate verdict at resolve time.

## 7. Timeouts

Per tier, because tier-1 work is deeper reasoning:

- T1 — 30 min hard timeout (SIGTERM → 5s → SIGKILL, existing `spawnRunner` pattern)
- T2 — 15 min
- T3 — 10 min

Timeout = `cancel` of the spawn; ledger row closes with `output_json.error = 'timeout'`. Upstream retry logic (spec 01 §4.3 — "first failure bump up one tier") lives in the caller, not here.

## 8. Future upgrade: mid-execution tool calling

**Not in Phase B.** Recorded here so the upgrade path is obvious when we get there.

Today's limitation: a sub-agent can't observe the *result* of a tool call. Knox writes "please update this task to in_progress" in its transcript, Dex applies it after Knox's run completes — too late for Knox to react.

Upgrade path, when we decide we need it:

1. Expose Dex's toolbelt as an OC tools schema (JSON Schema per tool) — published to the OC gateway.
2. When `invokeSubAgent` dispatches via OC gateway, include `tools: TOOLBELT_SCHEMA` in the request. Claude/Codex-via-OC can then invoke tools mid-stream; OC forwards each call as an HTTP request to PS.
3. PS adds `POST /api/dex/subagent-tool-call` that takes `{ session_key, tool, input }`, resolves `session_key` back to a live `spawnActionId`, calls `toolbelt.invoke()` with that parent, streams the result back over OC's tool-result channel.
4. CLI engines (Claude Code, Codex CLI, Cursor) don't support remote tools today — stays transcript-parsed unless the CLIs gain a tool-proxy feature.

Blockers before upgrade:
- OC gateway must support registering custom tools (check with OpenClaw team — may already work)
- Authentication between PS and OC for tool callbacks (shared secret, HMAC'd payloads)
- Rate-limiting the mid-execution calls so a buggy sub-agent can't hammer the toolbelt

Ship transcript-parse for Phase B. Revisit after 2 weeks of live use, pending first real autonomy proposals landing from Dex.

## 9. Tests

- Parser unit tests: well-formed transcript, malformed JSON marker, unknown tool, > 50 markers truncation.
- Concurrency test: simulate 5 concurrent `invokeSubAgent('knox', ...)` with cap 2, verify 2 run at once, 3 queue, all eventually resolve.
- Downgrade test: mock `budgetGateService.check()` returning `throttle`, call `resolveTier('knox', 'feature')`, expect tier 2 instead of tier 1.
- End-to-end: feed a canned CLI output through a stubbed `spawnCliEngine`, verify parent ledger row + 3 child rows written with correct `parent_action_id` chain.

## 10. Out of scope

- Playbook prompt assembly — caller's job, owned by whatever task-runner or Dex decision module triggers the spawn.
- Retry on failure — Spec 01 §4.3 rules implemented in the caller (Phase C).
- The full `dex_sessions` shape beyond id+basics — spec 02.
