# 08c — Toolbelt Wrapper & Ledger

**Scope:** The single chokepoint that every Dex-initiated mutation passes through. Synchronously writes the before-snapshot + ledger row, runs all gate checks (concurrency, danger-zone, budget), dispatches the underlying service call, captures after-snapshot + compensating action, returns. This is the heart of Phase B.

---

## 1. File layout

```
server/services/dex/
├── toolbelt.js                 # invoke() — the wrapper
├── toolRegistry.js             # TOOLS_REGISTRY — all ~50 tool definitions
├── toolValidators.js           # hand-written validateInput per tool
├── gates/
│   ├── concurrencyGate.js      # in-memory semaphore per agent_key
│   ├── dangerZoneGate.js       # reads allowlist, checks mode
│   └── budgetGate.js           # thin wrapper over budgetGateService (08g)
├── ledger.js                   # write() / update() / findDescendants() / revert()
└── compensating.js             # generic revert-recipe builders
```

All JavaScript. No TypeScript. Registry tools are split per capability group under `toolRegistry/` if the single file exceeds 700 lines (likely — cap is enforced per CLAUDE.md).

## 2. The `invoke()` function

The only entry point:

```js
/**
 * Invoke a Dex tool by name.
 * @param {string} toolName          — must match a TOOLS_REGISTRY entry
 * @param {object} input             — validated against tool.validateInput
 * @param {object} ctx
 * @param {'ceo'|'dex'|`sub-agent:${string}`} ctx.actor
 * @param {string|null} [ctx.parentActionId]
 * @param {string|null} [ctx.sessionId]
 * @param {string|null} [ctx.projectId]
 * @param {'manual'|'supervised'|'autonomous'|'continuous'} [ctx.mode='manual']
 * @returns {Promise<{ ok: true, output: any, actionId: string } | { ok: false, error: string, reason: 'validation'|'concurrency'|'danger_zone'|'budget'|'dispatch', queued_approval_id?: string }>}
 */
export async function invoke(toolName, input, ctx) { ... }
```

Contract: **never throws**. All failure modes return a structured result. Callers (chat handler, approval resolver, test harness) treat it uniformly.

## 3. Invocation pipeline

```
1. Registry lookup        — unknown tool → { ok:false, reason:'validation' }
2. Input validation       — tool.validateInput(input) → fail returns validation errors
3. Danger zone gate       — if tool.danger_zone && !allowlisted(mode) → enqueue approval, return { ok:false, reason:'danger_zone', queued_approval_id }
4. Budget gate            — budgetGate.check(toolName, ctx) → if 'stop' → { ok:false, reason:'budget' }
                            if 'throttle' in autonomous → proceed but emit tier_downgraded event for any sub-agent spawn
                            if 'approve-first' → queue approval, return
5. Concurrency gate       — only relevant for spawn_sub_agent; other tools skip (semaphore bypass)
6. Capture before         — tool.captureBefore(input) → opaque snapshot JSON (may read the entity's current state)
7. Ledger write (row A)   — synchronous, audit_log INSERT with actor, tool_name, input_json, before_snapshot,
                             parent_action_id, session_id, project_id, severity = tool.severity
8. Dispatch               — makes the actual HTTP call to the existing PS route, or calls the service directly
                             (routes are preferred — same path manual UI takes — for consistency)
9. Capture after          — tool.captureAfter(output, input) → snapshot JSON
10. Ledger update         — row A gets output_json + after_snapshot + compensating_action = tool.compensating_action(input, output)
11. Release locks         — finally block
12. Return                — { ok: true, output, actionId: rowA.id }
```

Dispatch step calls existing routes via an in-process HTTP helper (rather than service functions directly) so the route's own logging, validation, and side-effects (e.g. audit_log writes the route already makes) run normally. Deduplication of audit_log rows: the route's existing `logAudit()` writes a row with `tool_name = null` (legacy shape); the wrapper writes a separate row with `tool_name = toolName` and `parent_action_id` linking *from* the legacy row. Two rows per tool call is intentional — the legacy row records "what the route did", the ledger row records "what Dex asked for". They're joined by `parent_action_id` or by (timestamp, entity_id) if needed.

Alternative: call services directly and have the wrapper be the *only* audit writer for Dex calls. Decide during implementation based on how many routes have non-trivial post-processing between validation and `logAudit()`. My current bias is direct service calls for Dex tools where the service layer is clean, in-process HTTP for routes with thick middleware (pipeline, gates).

## 4. Ledger schema usage

Every row the wrapper writes sets:

| Column | Value |
|---|---|
| `id` | `randomUUID()` |
| `event_type` | `'dex_tool_invocation'` (new event type; legacy types untouched) |
| `entity_type` / `entity_id` / `project_id` | inferred from tool + input |
| `message` | `${actor} → ${toolName}(${entityId})` |
| `metadata_json` | `{ mode, ctx }` |
| `actor` | `ctx.actor` |
| `tool_name` | `toolName` |
| `input_json` | stringified input |
| `output_json` | set in step 10 |
| `before_snapshot` / `after_snapshot` | set in steps 6 + 9 |
| `compensating_action` | set in step 10 — JSON recipe per §3.2 of spec 04 |
| `parent_action_id` | from ctx |
| `session_id` | from ctx |
| `pinned` | 0 by default |
| `severity` | `'info' | 'warn' | 'danger'` — from registry |
| `created_at` | `datetime('now')` |

`reverted_by_action_id` and `reverted_at` are set by the revert path (08e), not by `invoke()`.

## 5. Registry shape

One export:

```js
export const TOOLS_REGISTRY = [
  {
    name: 'create_task',
    capability_group: 'task',
    endpoint: '/api/tasks',
    method: 'POST',
    danger_zone: false,
    requires_approval_in: [],           // empty = never needs approval
    severity: 'info',
    validateInput: (input) => { ... },
    captureBefore: (input) => null,     // create has no before-state
    captureAfter: (output) => ({ task_id: output.id, fields: output }),
    compensating_action: (input, output) => ({
      type: 'invoke_tool',
      tool: 'delete_task',
      input: { id: output.id, soft: true },
    }),
    description: 'Create a new task in a project pipeline',
  },
  // ... ~50 more
]
```

Built per table in spec 04 §2. Splitting by capability group keeps files < 400 lines.

## 6. Gate details

### 6.1 Danger Zone gate

Reads a config (stored in a dedicated table — see 08h for `dex_danger_zone_allowlist` schema). For the tool:

- `'manual'` mode: always passes (CEO is the actor)
- `'supervised'` mode: always routes to approval (spec 04 §5 — supervised = allowlist + hard escalation)
- `'autonomous'` mode: passes iff the tool is in the allowlist for this project
- `'continuous'` mode: same rule as autonomous
- Tools with `compensating_action.type === 'none'` never allowlist (see spec 04 §5)

### 6.2 Budget gate

Thin wrapper: `budgetGate.check(toolName, ctx)` delegates to `budgetGateService.check()` from 08g. Phase B ships it as a stub returning `{ action: 'allow' }` until 08g lands (which happens in the same Phase B group), so wrapper compiles and passes through.

Tool registry has `budget_tier_min` — tools below that tier (reads, tiny mutations) skip the gate entirely.

### 6.3 Concurrency gate

Only used by `spawn_sub_agent` (see 08d). Other tools pass through. Keeps the gate logic centralised without adding a no-op acquire/release on every mutation.

## 7. Dispatch strategy — per-tool

Two shapes, chosen per tool:

- **Direct service call** (preferred when service exists and is clean): `import { createTask } from '../../taskService.js'; return createTask(input)`. Tool is a method of the registry row — `dispatch: async (input, ctx) => taskService.createTask(input)`.
- **In-process HTTP** (used when route has thick middleware): `return httpClient.call(tool.method, tool.endpoint.replace(':id', input.id), body)`. Same process, no network hop. `httpClient` is a tiny helper that uses the `router.handle()` pattern from Express (or a `fetch` call back to `localhost:${PORT}` as fallback).

Default: direct service call. Route-level dispatch only where noted in registry. A follow-up audit during 08f flags routes that need either refactor to service-layer or in-process HTTP.

## 8. Errors & idempotency

- Validation failures do not write a ledger row. Rationale: a malformed call didn't happen; nothing to revert. It *does* emit a notification (severity `warn`) so you can see Dex tried something invalid.
- Gate rejections (danger_zone, budget) write a **deny** ledger row with `output_json = { denied_by: 'danger_zone', mode, approval_queued: approvalId }` — so you can audit what Dex wanted to do.
- Dispatch failures (route returned 500) write the ledger row with `output_json = { error }` and `after_snapshot = null`. The compensating action is `{ type: 'none', reason: 'dispatch_failed' }` — nothing to revert.
- Same-input retries are not auto-deduped. If Dex invokes the same tool twice by accident, two ledger rows, two mutations (where idempotent the duplicate is a no-op; where not, two separate rows show the double-call clearly).

## 9. Tests

- Unit: each gate in isolation, each registry tool's `validateInput` / `captureBefore` / `captureAfter` / `compensating_action`.
- Integration: end-to-end `invoke('create_task', { ... })` against in-memory db, verify row written, then `revert(actionId)` (from 08e) undoes.
- Concurrency: spawn 5 sub-agents under a 2-cap, verify 3 queue and execute in order after releases.
- Shadow-mode: a flag `DEX_TOOLBELT_SHADOW=true` makes step 8 a no-op; ledger writes still happen. Used to validate ledger completeness before flipping live.

## 10. Out of scope (for 08c itself)

- Actual registry entries — built per capability group in 08f + audited during 08c implementation. 08c ships with 3-5 representative tools for pipeline validation (`create_task`, `update_task`, `delete_task`, `transition_task`, `archive_project`) and the rest fill in as 08f lands.
- Revert logic — 08e.
- Budget gate service itself — 08g.
- Approval queue backing store — 08i.

## 11. File size discipline

`toolbelt.js` stays small (~200 lines) because it delegates. `toolRegistry/` fans out per capability group — one file per `.capability_group` value:

```
toolRegistry/
├── index.js         # imports + concatenates
├── task.js
├── scheduling.js
├── project.js
├── deliverable.js
├── proposal.js
├── os.js
├── brief.js
├── ideas.js
├── scan.js
├── chat.js
├── memory.js
├── credits.js
├── notifications.js
└── subagent.js
```

Each file ~5–10 tool definitions, easily under the 400-line target.
