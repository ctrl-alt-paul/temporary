# Dex Toolbelt & Action Ledger

**Status:** Locked (2026-04-14)
**Scope:** The full set of tools Dex and his sub-agents can invoke, the ledger that records every mutation, the compensating actions that enable revert, the sub-agent invocation pattern, concurrency enforcement, and Telegram approval callbacks. This is the engineering-ready spec — each tool maps to an endpoint (existing or must-build), each mutation has a revert mechanism, each risky action has a safety gate.

---

## 1. Architecture overview

```
                    ┌─────────────────────────┐
  CEO chat ───────► │   Dex (orchestrator)    │
                    │   - reasons             │
                    │   - decides             │
                    │   - dispatches          │
                    └────────────┬────────────┘
                                 │ tool call
                                 ▼
                    ┌─────────────────────────┐
                    │   Dex Toolbelt Wrapper  │  ◄── concurrency check
                    │   - validates input     │  ◄── budget gate
                    │   - captures before     │  ◄── danger-zone check
                    │   - dispatches          │
                    │   - captures after      │
                    │   - writes ledger row   │  ◄── SYNCHRONOUS
                    └────────────┬────────────┘
                                 │
              ┌──────────────────┼──────────────────────┐
              ▼                  ▼                      ▼
      ┌───────────────┐  ┌───────────────┐   ┌─────────────────┐
      │ PS API routes │  │ Sub-agent     │   │ OC Gateway      │
      │ (existing)    │  │ spawn (CLI)   │   │ (Codex, Minimax)│
      └───────────────┘  └───────────────┘   └─────────────────┘
```

**Key properties:**
- Toolbelt wrapper is the single chokepoint — every mutation goes through it.
- Ledger write is **synchronous** inside the wrapper (EventEmitter is in-process, lost on crash — cannot be relied on for durability).
- Reads (`query_*`) bypass the wrapper entirely — not ledgered, not gated.
- Sub-agent spawns follow the `scanExecutionService` pattern (canonical — see §7).

## 2. Tool catalogue

Tools grouped by capability. Legend:
- 🟢 Exists (endpoint live)
- 🟡 Exists but needs wrapping/refactor
- 🔴 Must build

### 2.1 Task tools
| Tool | Endpoint | Ledger | Compensating action | Notes |
|---|---|---|---|---|
| 🟢 `create_task` | `POST /api/tasks` | ✓ | `cancel_created_task` (soft-delete) | Safe |
| 🟢 `update_task` | `PATCH /api/tasks/:id` | ✓ | Restore before-snapshot fields | Safe |
| 🟢 `delete_task` | `DELETE /api/tasks/:id` | ✓ | N/A (hard delete) — **Danger Zone** | |
| 🟢 `transition_task` | `POST /api/tasks/:id/transition` | ✓ | Restore previous status | Safe |
| 🟢 `reset_task` | `POST /api/tasks/:id/reset` | ✓ | **No revert** — reverts git + deletes attempts. **Danger Zone.** | |
| 🟢 `run_task` | `POST /api/tasks/:id/run` | ✓ | Abort if still running | Blocks on pipeline |
| 🟢 `abort_task` | `POST /api/tasks/:id/abort` | ✓ | N/A | Safe |
| 🔴 `retry_task_with_prompt` | `POST /api/tasks/:id/retry-with` | ✓ | Revert to previous attempt state | New endpoint needed |
| 🔴 `bulk_create_tasks` | `POST /api/tasks/bulk` | ✓ (parent + N children) | Delete all created | Plan-apply primitive |

### 2.2 Scheduling tools
| Tool | Endpoint | Ledger | Compensating action |
|---|---|---|---|
| 🟢 `schedule_job` | `POST /api/work-queue` | ✓ | `delete_job` |
| 🟢 `update_job` | `PATCH /api/work-queue/:id` | ✓ | Restore before-snapshot |
| 🟢 `pause_job` | `POST /api/work-queue/:id/pause` | ✓ | `resume_job` |
| 🟢 `resume_job` | `POST /api/work-queue/:id/resume` | ✓ | `pause_job` |
| 🟢 `run_job_now` | `POST /api/work-queue/:id/run-now` | ✓ | Abort if still running |
| 🟢 `stop_job` | `POST /api/work-queue/:id/stop` | ✓ | N/A |
| 🟢 `delete_job` | `DELETE /api/work-queue/:id` | ✓ | Re-create from snapshot |

### 2.3 Project & pipeline tools
| Tool | Endpoint | Ledger | Compensating action |
|---|---|---|---|
| 🟢 `create_project_from_brief` | `POST /api/pipeline/projects` | ✓ | Archive project. **Danger Zone** (requires approval even in autonomous) |
| 🟢 `update_project` | `PATCH /api/pipeline/projects/:id` | ✓ | Restore before-snapshot |
| 🟢 `set_stage_settings` | `PUT /api/pipeline/projects/:id/stage-settings` | ✓ | Restore before-snapshot |
| 🟢 `set_build_engine` | `PUT /api/pipeline/projects/:id/build-engine` | ✓ | Restore before-snapshot |
| 🟢 `set_qa_routing` | `PUT /api/projects/:id/qa-routing` | ✓ | Restore before-snapshot |
| 🟢 `archive_project` | `POST /api/pipeline/projects/:id/archive` | ✓ | `unarchive_project` |
| 🟢 `unarchive_project` | `POST /api/pipeline/projects/:id/unarchive` | ✓ | `archive_project` |
| 🟢 `start_pipeline` | `POST /api/projects/:id/pipeline/start` | ✓ | `cancel_pipeline` |
| 🟢 `cancel_pipeline` | `POST /api/projects/:id/pipeline/cancel` | ✓ | N/A (resume via start) |

### 2.4 Deliverables & gates tools
| Tool | Endpoint | Ledger | Compensating action | Notes |
|---|---|---|---|---|
| 🟢 `review_deliverable` | `POST /api/deliverables/:id/review` | ✓ | Reset deliverable status | Triggers gate advance if approved |
| 🟢 `request_gate_advance` | `POST /api/gates/request/:id` | ✓ | N/A | Safe |
| 🟢 `approve_gate` | `POST /api/gates/approve/:id` | ✓ | **No revert** — advances stage. **Danger Zone.** | |
| 🟢 `reject_gate` | `POST /api/gates/reject/:id` | ✓ | N/A | Safe |
| 🟢 `send_back_stage` | `POST /api/gates/sendback/:id` | ✓ | **No revert** — deletes downstream tasks. **HARD ESCALATION.** | CEO-only even in autonomous |

### 2.5 Proposal tools
| Tool | Endpoint | Ledger | Compensating action |
|---|---|---|---|
| 🟢 `create_proposal` | `POST /api/proposals` | ✓ | `delete_proposal` (soft) |
| 🟢 `update_proposal` | `PATCH /api/proposals/:id` | ✓ | Restore before-snapshot |
| 🟢 `approve_proposal` | `POST /api/proposals/:id/approve` | ✓ | Restore status to pending. **Danger Zone** |
| 🟢 `reject_proposal` | `POST /api/proposals/:id/reject` | ✓ | Restore status to pending |
| 🟢 `shelve_proposal` | `POST /api/proposals/:id/shelve` | ✓ | Restore status to pending |
| 🟢 `read_proposal` | `GET /api/proposals/:id` | ✗ | Read-only, not ledgered |
| 🔴 `convert_proposal_to_project` | composite: read_proposal + create_project_from_brief | ✓ | Archive project | Requires approval |

### 2.6 OS definition tools
| Tool | Endpoint | Ledger | Compensating action | Notes |
|---|---|---|---|---|
| 🟢 `create_definition_draft` | `POST /api/os/definitions/:id/versions` | ✓ | Archive draft | Drafts are safe — not live |
| 🟢 `publish_definition_version` | `POST /api/os/definition-versions/:versionId/publish` | ✓ | **`revert_definition`** (new) | **Danger Zone.** Writes to file + re-imports (§6.2) |
| 🔴 `revert_definition` | `POST /api/os/definitions/:id/revert-to/:versionId` | ✓ | Revert the revert (re-publish previous) | Writes DB + file, triggers re-import |
| 🟢 `create_binding` | `POST /api/os/definitions/:id/bindings` | ✓ | `delete_binding` |
| 🟢 `update_binding` | `PATCH /api/os/bindings/:id` | ✓ | Restore before-snapshot |
| 🟢 `delete_binding` | `DELETE /api/os/bindings/:id` | ✓ | Re-create from snapshot |
| 🟢 `archive_definition` | `POST /api/os/definitions/:id/archive` | ✓ | Unarchive (if supported) |

### 2.7 Brief / ideas tools
| Tool | Endpoint | Ledger | Compensating action |
|---|---|---|---|
| 🔴 `update_brief` | `PATCH /api/briefs/:id` | ✓ | Restore before-snapshot |
| 🟢 `approve_brief` | `POST /api/briefs/:id/approve` | ✓ | `retract_brief` |
| 🟢 `retract_brief` | `POST /api/briefs/:id/retract` | ✓ | `approve_brief` |
| 🟢 `create_idea` | `POST /api/ideas` | ✓ | `archive_idea` |
| 🟢 `update_idea` | `PATCH /api/ideas/:id` | ✓ | Restore before-snapshot |
| 🟢 `delete_idea` | `DELETE /api/ideas/:id` | ✓ | Restore from snapshot |
| 🟢 `duplicate_idea` | `POST /api/ideas/:id/duplicate` | ✓ | Delete the duplicate |
| 🟢 `add_canvas_item` | `POST /api/ideas/:id/canvas` | ✓ | Delete the item |
| 🟢 `update_canvas_item` | `PATCH /api/ideas/:id/canvas/:itemId` | ✓ | Restore before-snapshot |
| 🟢 `delete_canvas_item` | `DELETE /api/ideas/:id/canvas/:itemId` | ✓ | Re-create from snapshot |

### 2.8 Scan tools
| Tool | Endpoint | Ledger | Compensating action |
|---|---|---|---|
| 🟢 `create_scan_profile` | `POST /api/scan-profiles` | ✓ | Delete profile |
| 🟢 `update_scan_profile` | `PUT /api/scan-profiles/:id` | ✓ | Restore before-snapshot |
| 🟢 `delete_scan_profile` | `DELETE /api/scan-profiles/:id` | ✓ | Re-create from snapshot |
| 🟢 `run_scan` | `POST /api/scans/run` | ✓ | `POST /api/scans/:id/cancel` |

### 2.9 Chat / session tools
| Tool | Endpoint | Ledger | Compensating action |
|---|---|---|---|
| 🟢 `create_session` | `POST /api/project-chat/:id/sessions` | ✓ | Delete session |
| 🟢 `update_session` | `PATCH /api/project-chat/:id/sessions/:sid` | ✓ | Restore before-snapshot |
| 🟢 `delete_session` | `DELETE /api/project-chat/:id/sessions/:sid` | ✓ | N/A |
| 🟢 `post_message` | `POST /api/project-chat/:id/messages` | ✗ | Messages are append-only; not ledgered |

### 2.10 Memory tools (Dex self-memory)
| Tool | Endpoint | Ledger | Compensating action | Notes |
|---|---|---|---|---|
| 🔴 `append_project_note` | `POST /api/dex/projects/:id/notes` | ✓ | Truncate to before | Append-only markdown |
| 🔴 `append_global_note` | `POST /api/dex/global/notes` | ✓ | Truncate to before | Append-only markdown |
| 🔴 `compact_notes` | `POST /api/dex/notes/compact` | ✓ | Restore from snapshot | Triggered at summarisation threshold |
| 🔴 `read_ledger` | `GET /api/dex/ledger?filters=` | ✗ | Read-only | Dex queries own history |

### 2.11 Credits & budget tools
| Tool | Endpoint | Ledger | Compensating action | Notes |
|---|---|---|---|---|
| 🔴 `snapshot_credits` | internal scheduled job | ✗ | N/A | Background, every 5 min |
| 🔴 `read_credits` | `GET /api/credits/current` | ✗ | Read-only | Latest snapshot per provider |
| 🔴 `read_credits_history` | `GET /api/credits/history?since=` | ✗ | Read-only | Time-series for forecast |
| 🔴 `forecast_credits` | `GET /api/credits/forecast?provider=` | ✗ | Read-only | Linear extrapolation |
| 🔴 `set_budget_gate` | `POST /api/dex/budget/gate` | ✓ | Restore before-snapshot | CEO-set via Dex Settings |

### 2.12 Notification tools
| Tool | Endpoint | Ledger | Compensating action |
|---|---|---|---|
| 🔴 `send_telegram` | `POST /api/notifications/telegram` | ✓ | N/A (append-only) |
| 🔴 `send_notification` | `POST /api/notifications/app` | ✓ | N/A |
| 🟡 `telegram_callback_handler` | `POST /api/notifications/telegram/callback` | ✓ | N/A — webhook endpoint |

### 2.13 Sub-agent spawn tools (internal, used by Dex only)
| Tool | Implementation | Ledger | Compensating action |
|---|---|---|---|
| 🔴 `spawn_sub_agent` | Wraps `cliEngineService.spawnCliEngine()` or `gatewayHttpClient.sendAndStream()` based on tier | ✓ (parent; child actions ledgered by sub-agent's tool calls) | Abort if still running |
| 🔴 `abort_sub_agent` | Kills spawn | ✓ | N/A |

Enforcement: wrapper checks concurrency cap (§8) before spawning.

### 2.14 Read/query tools (bypass wrapper, never ledgered)
Read-only, non-destructive, called freely:
- `query_task_state(id)`, `query_pipeline_state(pid)`, `query_job_state(id)`
- `list_tasks(filters)`, `list_jobs(filters)`, `list_proposals(filters)`
- `read_deliverable(id)`, `read_transcript(taskId, attempt)`
- `validate_gate_ready(projectId)`
- `list_audit_events(filters)`, `read_ledger(filters)`

## 3. Action ledger — schema

**Decision: extend existing `audit_log` table** rather than create a separate ledger. Single timeline for all mutations (manual + Dex).

### 3.1 Schema migration (migration 058)

Depends on migration 056 (`agent_config`) and 057 (`dex_sessions`) having run — see 00-index migration inventory. All FK column types are `TEXT` because the referenced tables use TEXT UUID primary keys (audit_log.id and dex_sessions.id are both TEXT).

```sql
ALTER TABLE audit_log ADD COLUMN actor TEXT;                    -- 'ceo' | 'dex' | 'sub-agent:knox' | 'system'
ALTER TABLE audit_log ADD COLUMN tool_name TEXT;                -- e.g. 'create_task', null for non-Dex events
ALTER TABLE audit_log ADD COLUMN input_json TEXT;               -- tool input payload
ALTER TABLE audit_log ADD COLUMN output_json TEXT;              -- tool return value
ALTER TABLE audit_log ADD COLUMN before_snapshot TEXT;          -- state before mutation
ALTER TABLE audit_log ADD COLUMN after_snapshot TEXT;           -- state after mutation
ALTER TABLE audit_log ADD COLUMN compensating_action TEXT;      -- JSON recipe for revert
ALTER TABLE audit_log ADD COLUMN parent_action_id TEXT REFERENCES audit_log(id);
ALTER TABLE audit_log ADD COLUMN reverted_by_action_id TEXT REFERENCES audit_log(id);
ALTER TABLE audit_log ADD COLUMN reverted_at TEXT;
ALTER TABLE audit_log ADD COLUMN pinned INTEGER DEFAULT 0;      -- 1 = keep past retention
ALTER TABLE audit_log ADD COLUMN session_id TEXT REFERENCES dex_sessions(id);
ALTER TABLE audit_log ADD COLUMN severity TEXT;                 -- 'info' | 'warn' | 'danger'
CREATE INDEX idx_audit_parent ON audit_log(parent_action_id);
CREATE INDEX idx_audit_actor ON audit_log(actor);
CREATE INDEX idx_audit_tool ON audit_log(tool_name);
```

Existing columns (`event_type`, `entity_type`, `entity_id`, `project_id`, `message`, `metadata_json`, `created_at`) retained. Existing `logAudit()` callsites stay compatible — new columns nullable. SQLite does not enforce FK cascade on ALTER TABLE ADD COLUMN; revert cascade is handled in application code (see Phase B doc 08e §3).

### 3.2 Compensating action format

```jsonc
{
  "type": "invoke_tool",
  "tool": "update_task",
  "input": { "id": 42, "title": "Previous title" }
}
```

Or, for irreversible actions:
```jsonc
{
  "type": "none",
  "reason": "Gate advance — stage progression is one-way; use send_back_stage to reverse"
}
```

### 3.3 Parent/child for bulk actions

When `bulk_create_tasks` runs:
- One parent ledger row: `tool_name: bulk_create_tasks`, metadata contains plan summary
- N child rows: `tool_name: create_task`, each with `parent_action_id` pointing to parent

Revert behaviour:
- Revert **parent** → cascades to all children (reverts each in reverse order)
- Revert **child** → reverts just that one; parent remains

### 3.4 Retention

- Default: **90 days**. Older rows pruned by background job (daily).
- **Pinned** rows (`pinned = 1`) survive pruning — set via Dex HQ History tab or CLI.
- Configurable in Dex Settings → Memory (`ledger_retention_days` default 90).

### 3.5 Revert-of-revert

Revert is itself a ledger action with its own compensating action (re-apply the original). This makes revert reversible.

Chain: action A → revert A (action B) → revert B (re-apply A as action C) → revert C → ...

## 4. Revert mechanisms

Three mechanisms depending on what was mutated:

### 4.1 DB-state revert (most tools)
Wrapper reads `before_snapshot` from ledger row, dispatches the inverse tool call. Handled by the compensating action recipe (§3.2).

### 4.2 Git-backed revert (engineering task output)
Engineering `reset_task` already uses `server/utils/git.js`. Verified primitives: `discardChanges()`, `getHeadHash()`, `getGitDiffSummary()`, `ensureCursorGitignore()`. If `stageAndCommit()` or `resetToHead()` are referenced by implementation and don't yet exist in git.js, add them as thin wrappers around `git reset --hard HEAD` and `git add . && git commit -m`. Dex's revert of a deliverable approval triggers `reset_task` which reverts git — no new core plumbing needed beyond any missing wrapper fns.

### 4.3 OS definition revert — **DB + file writeback + re-import**

The mechanism (answering spec-04 question 2, option B):

```
revert_definition(def_id, target_version) →
  1. Read os_definition_versions[target_version].content_body
  2. Write content to the file on disk (resolves path from os_definitions.file_path)
  3. Update os_definitions.current_version_id = target_version.id
  4. Trigger osInventoryImporter re-import on that file (re-syncs DB to file)
  5. Log ledger row with compensating_action: { type: "invoke_tool", tool: "revert_definition", input: { def_id, target_version: CURRENT } }
```

No file watcher exists — step 4 is explicit, synchronous. If re-import fails (parse error, etc.), the whole revert transactionally rolls back.

Git picks up the file change naturally — no separate git call needed (files are under version control at the repo level).

## 5. Safety envelope — Danger Zone

Tools marked **Danger Zone** in §2 require one of:
- **Supervised/Autonomous mode + Danger Zone allowlist entry** (Dex Settings)
- **Hard escalation approval** (queued in Dex HQ + Telegram)

Default allowlist (off — everything requires approval):
- `delete_task`, `reset_task`, `approve_gate`, `send_back_stage` (never allowlisted even in autonomous)
- `publish_definition_version`, `revert_definition`, `approve_proposal`, `create_project_from_brief` — CEO can enable per-allowlist

Always gated, never autonomous regardless of mode:
- `send_back_stage`
- Any tool whose compensating action is `{type: "none"}`

Budget gate (from spec 05): before any tool spend > threshold, wrapper checks `forecast_credits()`. If forecast breaches gate → tool queues as an approval instead of executing.

**Three-layer budget hierarchy** (per spec 05 §4):
1. **Task-level (innermost)** — existing `work_queue.budget_cap_usd` with 120% overrun auto-pause. Enforced by scheduler tick, not by toolbelt. Retained unchanged.
2. **Project-level + Global (middle / outer)** — `dex_budget_gates` table rows. Enforced by `budgetGateService.check()` called from the toolbelt wrapper on every spend-bearing mutation.
3. **CEO override (top)** — hard-escalation approval can bypass all gates for a single action.

Toolbelt wrapper only checks layers 2 + 3. Scheduler handles layer 1 independently — no duplicated enforcement.

## 6. Sub-agent invocation pattern

**v1 model: fresh CLI spawn per task + transcript parsing.** One sub-agent task = one CLI spawn (or one OC gateway turn). The sub-agent does not make mid-execution tool calls back into PS; it emits structured markers in its output transcript, which Dex parses and converts into ledgered tool calls it issues itself. This keeps the invocation semantics identical to the existing `cliTaskRunner` / `scanExecutionService` patterns (no new RPC channel, no long-lived sub-agent processes). Mid-execution sub-agent tool-calling is a deferred upgrade — see §12.

```js
async function invokeSubAgent({
  agentKey,          // 'knox' | 'rift' | ...
  taskType,          // 'feature' | 'spec' | ...
  tier,              // 1 | 2 | 3 — resolved by ladder (spec 01)
  prompt,            // assembled per playbook + task context
  projectId,
  parentActionId,
}) {
  // 1. concurrency check (§7)
  await concurrencyGate.acquire(agentKey)
  try {
    // 2. write ledger (parent) — synchronous
    const actionId = await ledger.write({
      actor: `sub-agent:${agentKey}`,
      tool_name: 'spawn_sub_agent',
      parent_action_id: parentActionId,
      project_id: projectId,
      input_json: { agentKey, taskType, tier, prompt_hash },
      ...
    })

    // 3. dispatch per tier — existing service calls
    const engine = resolveTier(agentKey, tier, taskType)
    const result = engine.type === 'cli'
      ? await cliEngineService.spawnCliEngine(engine.bin, { prompt, model: engine.model, session_key: `${agentKey}-${actionId}` })
      : await gatewayHttpClient.sendAndStream(`${agentKey}-${projectId}`, prompt, { model: engine.model })

    // 4. parse transcript — markers (<!--TASK_COMPLETE-->, <!--TOOL_CALL tool=... -->) extracted by extractFinalOutput.js helpers
    const parsed = extractStructuredOutput(result)

    // 5. issue each tool call the sub-agent proposed — each becomes a child ledger row under actionId
    for (const call of parsed.toolCalls) {
      await toolbelt.invoke(call.tool, call.input, { parentActionId: actionId, actor: `sub-agent:${agentKey}` })
    }

    // 6. close ledger row
    await ledger.update(actionId, { output_json: parsed.summary, after_snapshot: parsed.artifacts })

    return parsed
  } finally {
    concurrencyGate.release(agentKey)
  }
}
```

Child ledger rows from step 5 carry `parent_action_id = actionId` — revert cascades and descendant queries walk this tree.

## 7. Concurrency enforcement

**Location: Dex Toolbelt Wrapper** (answer to Q9).

- In-memory semaphore per `agent_key`, capacity from `agent_config.max_parallel_sessions` (default 2).
- `acquire(agentKey)` blocks (with timeout) when at capacity.
- `release(agentKey)` on task completion, abort, or error (in `finally`).
- Cross-process safety: not needed today (single server process). If PS ever runs multi-instance, move to DB advisory lock.

## 8. Telegram approval callbacks

**Unified format — defined in spec 06 §11 and §15.2.** Approval callbacks are one type of notification action; they share the same `callback_data` scheme as all other notification actions:

```
callback_data: "act:<notification_id>:<action_key>:<hmac>"
```

For an approval, `action_key` is `approve` / `reject` / `defer_1h` / etc. Server handler, HMAC verification, chat-ID check, message-edit-on-resolve, and ledger write all live in spec 06 §15.2. Spec 04 consumes that infrastructure — no separate scheme here.

On callback resolution: handler invokes the corresponding approval tool from spec 04 toolbelt (e.g. `approve_gate`, `approve_proposal`) with the payload attached to the notification's `actions_json`. Ledger row written as `actor='ceo', tool_name='resolve_approval'`, with `parent_action_id` linking back to whichever Dex action originally queued the approval.

## 9. Tool registry (code-only)

All tools defined in `server/services/dex/toolbelt/*.js` (JavaScript — matches repo convention; no TypeScript in the server). Single export `TOOLS_REGISTRY` — array of tool definitions shaped as:

```js
/**
 * @typedef {Object} Tool
 * @property {string} name
 * @property {string} capability_group   // 'task' | 'scheduling' | ...
 * @property {string} endpoint            // REST path invoked
 * @property {'POST'|'PATCH'|'PUT'|'DELETE'|'GET'} method
 * @property {boolean} danger_zone
 * @property {Array<'supervised'|'autonomous'|'continuous'>} requires_approval_in
 * @property {number} [budget_tier_min]   // below this, skip budget gate
 * @property {(input: object, output: object) => (object|null)} compensating_action
 * @property {string} description
 * @property {(input: unknown) => { ok: boolean, errors?: string[], value?: object }} validateInput
 */
```

Input validation is hand-written per-tool (`validateInput` function) — no runtime schema library. Simple predicate-style checks, failing with `{ ok: false, errors: [...] }`. Keeps the registry dependency-free and matches existing validators in `osParserContractSpec.js` / `osValidationCheckSpec.js`.

Registry is read at Dex startup. Not editable at runtime. Changes require code deploy + Dex restart.

## 10. Must-build summary

Backend:
1. Extend `audit_log` schema — migration 058 (§3.1)
2. Toolbelt wrapper service (`server/services/dex/toolbelt.js` + per-capability modules)
3. Concurrency gate service (in-memory semaphore, §7)
4. `revert_definition` endpoint + file writeback + single-file re-import entry point (§4.3)
5. `retry_task_with_prompt` endpoint
6. `bulk_create_tasks` endpoint
7. `update_brief` endpoint (`PATCH /api/briefs/:id`)
8. `convert_proposal_to_project` composite tool
9. Credits infrastructure (snapshots table + writer + `/current`/`/history`/`/forecast` endpoints) — detail in spec 05
10. Budget gate API (`/api/dex/budget/gate`)
11. Telegram send endpoint + callback webhook handler (HMAC + chat-ID verification) — provided by spec 06; Phase B.04 consumes it
12. Dex memory endpoints (append/compact/read notes)
13. Ledger retention pruner (daily background job)
14. `sub_agent_spawn` unified invocation helper wrapping existing `cliEngineService.spawnCliEngine()` + `gatewayHttpClient.sendAndStream()` (§6)

(`update_canvas_item` removed — already built as `PATCH /api/ideas/:id/canvas/:itemId`.)

Frontend (ledger-adjacent):
- Dex HQ History tab reads ledger with filters
- Per-action "Revert" button (with impact preview)
- Pin/unpin action (sets `pinned` flag)

## 11. v1 checklist

- [x] `audit_log` schema extended with ledger columns
- [x] Toolbelt wrapper synchronously writes ledger before/after mutations
- [x] All 50+ tools have compensating action defined (§2) or `{type: "none"}`
- [x] Parent/child linkage for bulk actions (revert cascades)
- [x] Revert of revert creates new action (reversible chain)
- [x] OS definition revert writes file + triggers re-import
- [x] Engineering revert uses existing git utilities
- [x] Danger Zone gate checks allowlist before auto-executing
- [x] Budget gate consults credits forecast before tool spend
- [x] Concurrency semaphore per sub-agent (default 2, configurable)
- [x] Telegram callback with chat-ID + HMAC verification
- [x] Tool registry in code; not runtime-editable
- [x] 90-day retention with pin override
- [x] Read tools bypass wrapper, not ledgered

## 12. Deferred (Phase 2+)

- Multi-user actor tracking (currently all actors are `ceo` / `dex` / `sub-agent:*`)
- Cross-process concurrency locks (needed only if PS runs multi-instance)
- File watcher for OS definitions (re-import triggered only on explicit Dex revert or user import action today)
- Ledger export (JSON/CSV) for external audit
- Revert impact preview as a dry-run tool invocation
- **Mid-execution sub-agent tool calling.** v1 parses the final transcript; sub-agents cannot observe tool-call *results* within a task. Upgrade path: route sub-agent spawns through the OC gateway tools channel, so Dex's toolbelt becomes a function set the sub-agent can invoke live. Requires OC-side tool schema exposure + mid-stream result injection. Revisit after v1 runs autonomously for 2 weeks.

## 13. Non-goals (explicit cuts)

- Runtime-editable tool registry
- OS definitions as git-first (DB is truth; file is mirror)
- Async ledger writes (must be synchronous for crash durability)
- Per-user permission model (single-user CEO assumption)

## 14. Open items (not blocking lock-in)

- Exact retention pruner schedule (daily 3am default; confirmable)
- Telegram callback URL config (Dex Settings → Notifications)
- Registry hot-reload in dev mode (DX nice-to-have)
- Ledger row size budgeting — if `before/after_snapshot` grows large for some entities (e.g. brief markdown), consider storing snapshots in separate table referenced by id

_Locked 2026-04-14. Changes require a new version of this doc + audit_log migration plan._
