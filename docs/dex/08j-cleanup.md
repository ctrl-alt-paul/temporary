# 08j — Cleanup & Drift Corrections

**Scope:** In-place fixes applied to the locked specs during Phase B planning (2026-04-15), plus repo cleanup tasks that should land as part of Phase B's housekeeping. Mostly a log so the audit trail is clear; also a checklist of code touch-ups to do during implementation.

---

## 0. Migration number reallocations (post-build reality)

Ground truth diverged from the original 00-index allocation as the build
progressed. Final state documented in `08a-migrations.md` §9. Key difference:
migration 064 is `agent_config_engine_names` (Phase B Stage 2.2 fix), not
`notifications` as originally allocated; spec 06 notification tables move to
067 + 068 when that workstream starts.

## 1. Spec corrections applied 2026-04-15

All four locked specs were edited in-place to fix drift found during repo research:

### `00-index.md`
- Migration inventory reordered: 056 = agent_config, 057 = dex_sessions, 058 = audit_log extension (previously 056/057/058 → 058/056/057). Rationale: 058 now FKs into 056 + 057 and needs them first.
- Added "ID convention" section: all new tables use `TEXT PRIMARY KEY` (UUID) because every referenced table in PS (projects/tasks/audit_log/os_definitions) uses TEXT UUIDs; INTEGER FKs would have been type-mismatched.
- Status footer updated to reference Phase B index.

### `04-tools-and-ledger.md`
- §2.3: `start_pipeline` / `cancel_pipeline` endpoints corrected from `/api/pipeline/:id/{start,cancel}` to `/api/projects/:id/pipeline/{start,cancel}`.
- §2.6: `publish_definition_version` path corrected from `/api/os/definitions/:id/publish` to `/api/os/definition-versions/:versionId/publish`; `revert_definition` path similarly updated to reference `:versionId`.
- §2.7: `update_canvas_item` moved from 🔴 (must-build) to 🟢 (already exists as `PATCH /api/ideas/:id/canvas/:itemId`).
- §2.8: `run_scan` endpoint corrected from `POST /api/scan-runs` to `POST /api/scans/run`.
- §3.1: Migration number updated to 058. All FK columns retyped from `INTEGER` to `TEXT` (`parent_action_id`, `reverted_by_action_id`, `session_id`). Added note on FK cascade being application-level.
- §6: Sub-agent pattern rewritten. Prior "canonical template lifted from scanExecutionService" claim was aspirational — real `scanExecutionService` uses `llmConversation.createConversation`, not `cliEngineService.spawnCliEngine` / `gatewayHttpClient.sendAndStream` split. New text describes fresh-spawn + transcript-parse model; references `toolbelt.invoke()` for child tool calls; notes the deferred mid-execution upgrade path.
- §9: Registry retyped from TypeScript (`ZodSchema`) to JavaScript + JSDoc + hand-written `validateInput`. Matches repo convention.
- §10: `update_canvas_item` removed from must-build. Numbering refreshed. `sub_agent_spawn` note clarifies it wraps existing services, not a new HTTP endpoint.
- §12: Added deferred item — mid-execution sub-agent tool calling via OC tools channel.

### `05-safety-and-budget.md`
- §2.1: `credits_snapshots.id` retyped `INTEGER AUTOINCREMENT` → `TEXT PRIMARY KEY` (UUID). Consistency with PS convention.
- §2.2: `credits_snapshot_writer.ts` → `.js`.
- §4.1: `dex_budget_gates.id` retyped to TEXT UUID. `project_id` retyped `INTEGER` → `TEXT`.
- §12: `creditsForecastService.ts` → `.js`.

### `06-notifications-rebuild.md`
- §3: `notifications` table `id`, `project_id`, `entity_id`, `audit_log_id`, `bundled_into` all retyped to TEXT.
- §4: `notification_preferences.id` and `project_id` retyped to TEXT.
- §17 + §18: `notificationDispatcher.ts` / `telegramClient.ts` → `.js`.

### `01-agents-and-tiers.md`
- §10 item 1 originally said migration 056 for `agent_config`; after renumbering, this is correct again (agent_config = 056 under the new order). No edit needed; verified by inspection.

## 2. Repo cleanup tasks (ship during Phase B)

### 2.1 Harbourmaster removal

Spec 00-index §"Sub-agent roster" deprecates Harbourmaster. Grep targets:

- Playbooks / OS definitions with `owner_domain = 'harbourmaster'` or references in binding bodies.
- Any playbook file under `docs/project-studio/playbooks/` named `harbourmaster/*`.
- Constants / enums listing `'harbourmaster'` as an agent key.
- Dashboard UI panels keyed by Harbourmaster.

Action: audit during 08b implementation, remove/rename. Any binding that *used* Harbourmaster gets re-mapped to Dex or to the appropriate sub-agent per the new roster.

### 2.2 Endpoint path audit

During 08c wrapper build, audit every registry tool against running routes via a one-shot test that:

1. Starts the server.
2. Iterates `TOOLS_REGISTRY`.
3. For `method: 'GET'` tools, HEAD-requests the route (no body effect) — expects non-404.
4. For mutation tools, verifies the route is registered via an introspection endpoint (`GET /api/_routes` — existing? add if missing).
5. Fails the build if any registry entry references an unregistered path.

This catches drift early. Save as `server/__tests__/toolRegistry.routes.test.js`.

### 2.3 `logAudit` callsites compatibility check

Migration 058 adds nullable columns, so existing inserts keep working. But: any code path that does `SELECT * FROM audit_log` into a typed DTO needs to know the new columns exist.

Grep targets:
- `activityFeedService.js` — already reads audit_log for the cross-project feed; Phase A built it, so it should be fine. Verify it tolerates new columns.
- `routes/activity.js` — same.
- `importService.js` — check.
- Any test fixture that inserts hand-crafted audit_log rows.

Action: one pass through all callsites during 08c, add small test covering the new-columns-nullable contract.

### 2.4 Update CLAUDE.md reference docs if needed

Phase B introduces a new system (toolbelt). `ps-operations.md` should reference it eventually. Not urgent — update when the toolbelt is live and stable. Flag for Phase C completion.

### 2.5 Dead-code check (cliTaskRunner vs cliEngineService)

Both files exist; verify their split. Likely: `cliEngineService` is the shared spawn primitive, `cliTaskRunner` is the existing task-runner that uses it. 08d's `invokeSubAgent` should use `cliEngineService` directly, not route through `cliTaskRunner` (which has task-specific concerns). Confirm during implementation.

## 3. Docs to update after Phase B ships

- `docs/agent-references/ps-operations.md` — add a "Dex toolbelt" section documenting tool invocation rules for playbook-writers.
- `docs/agent-references/ps-db-schema.md` — refresh audit_log columns, add `agent_config`, `dex_sessions`, `dex_project_notes`, `dex_global_notes`, `credits_snapshots`, `dex_budget_gates`.
- `CLAUDE.md` — no update needed (this work is all server-side, rules stay the same).

## 4. Test-runner flags for Phase B

- `DEX_TOOLBELT_ENABLED` — default `false`. Env var or `dex_settings['toolbelt_enabled']`. All new `/api/dex/*` routes 503 when false.
- `DEX_TOOLBELT_SHADOW` — `dex_settings['toolbelt_shadow']`, `true` for the first 48h after ship. Wrapper ledger-writes but skips dispatch (see 08c §9).
- `DEX_BUDGET_GATE_ENABLED` — default `false` during the bootstrap period (`dex_settings['budget_gate_bootstrap_days']`, default 7 days per 08g §8). Flip to true when history is built.

## 5. What was not corrected

Spec claims left intentionally in place despite looking off:

- **Spec 04 §10 wording around `sub_agent_spawn` "unified helper"** — still called a "unified helper" even though it wraps two existing services. That's accurate — it *is* a unifying wrapper, not a net-new service. No edit needed.
- **Spec 05 §12 item 7 duplication** — item 7 appears twice (Dex toolbelt integration + Global STOP endpoint both numbered 7). Minor cosmetic issue; leave it and fix only if a future edit passes through.
- **Spec 01 §9 JSON example `tiers` inner shape** — uses `engine: 'claude-code-cli'` as a string but §3 tables use `Claude Code CLI` / etc. as display names. The code convention is the hyphenated-lowercase form; 08b's validator enforces this. Spec reads fine; no edit.

_Last updated: 2026-04-15_
