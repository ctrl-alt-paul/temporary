# Phase B — Dex Toolbelt, Budget Gate & Safety Rails

**Status:** Planning (started 2026-04-15)
**Scope:** Implementation decomposition of specs 01, 02 (partial), 04, and 05 into a shippable sequence. Phase B delivers Dex in *supervised mode* — Dex proposes actions through a real toolbelt, every mutation is ledgered, every revert works, budget gates block spend before it happens, and the CEO approves danger-zone actions. Spec 06 (notifications rebuild) runs as a parallel workstream; Phase B consumes a minimum-viable approvals surface that cleanly upgrades to the full spec 06 dispatcher when it lands.

---

## 1. Exit criteria

Phase B is done when:

1. Every mutation PS performs — manual or Dex-initiated — writes a ledger row with before/after snapshots and a compensating action recipe.
2. A CEO can open a ledger row in the UI, click Revert, and the system walks the recipe (DB / git / OS file) to undo it.
3. Dex can invoke ~50 tools through a single wrapper that enforces concurrency, budget, and danger-zone gates synchronously before the mutation fires.
4. Sub-agents (Rift/Nova/Knox/Stitch/Stride/Echo) spawn via one unified helper, with per-agent concurrency caps, and their proposed tool calls from the transcript become child ledger rows under the spawn row.
5. Budget gates block tool execution when credits forecast shows Stop threshold will breach before task completion.
6. Global STOP endpoint (graceful + hard) drains or kills all running work.
7. Specs 04 and 05 are in production behind a mode flag (`supervised` on, `autonomous` off); Phase C unlocks autonomous.

## 2. Dependency order

```
08a-migrations              ─►  056 agent_config, 057 dex_sessions, 058 audit_log ext, 062 credits_snapshots, 063 dex_budget_gates
08b-agent-config            ─►  spec 01 CRUD + seed (independent of toolbelt)
08c-ledger-wrapper          ─►  toolbelt chokepoint (depends on 08a + 08b)
08d-sub-agent-invocation    ─►  spawn helper + concurrency semaphore (depends on 08b + 08c)
08e-revert-mechanisms       ─►  revert dispatcher + git/OS-file backends (depends on 08c)
08f-must-build-endpoints    ─►  5 new routes (retry/bulk/brief/revert_def/convert) (depends on 08c)
08g-budget-gate             ─►  spec 05 credits/forecast/gate service (depends on 08a)
08h-stop-and-safety         ─►  /api/dex/stop + resume + stale handler + danger-zone store (depends on 08c + 08g)
08i-approvals-stub          ─►  minimal persistent approvals surface pre-spec-06 (depends on 08c)
08j-cleanup                 ─►  in-place spec corrections (already landed 2026-04-15); endpoint path consistency; Harbourmaster removal
```

Roughly buildable in four groups:

- **Group 1 (foundation):** 08a, 08b, 08j — migrations, agent config table, drift cleanup. ~1 day.
- **Group 2 (core):** 08c, 08d, 08e, 08f — toolbelt, sub-agent spawn, revert, new endpoints. ~2 weeks.
- **Group 3 (safety):** 08g, 08h — budget gate + STOP. ~1 week.
- **Group 4 (surface):** 08i — approvals stub + minimal UI. ~3 days.

Group 2 is the long pole. Groups 3 and 4 can start as soon as 08c is skeleton-wired.

## 3. Cross-spec fixes applied on 2026-04-15

The following drift was found while planning Phase B and corrected in the locked specs:

- **00-index.md:** Migration inventory reordered (056 agent_config, 057 dex_sessions, 058 audit_log extension). Rationale: 058's ledger FKs reference 056/057, so those must land first.
- **04-tools-and-ledger.md:** Migration number updated to 058; `parent_action_id`, `reverted_by_action_id`, `session_id` retyped from `INTEGER` to `TEXT` (FKs target TEXT UUID tables); §6 rewritten to describe fresh-spawn transcript-parse model and to wire `sub_agent_spawn` through existing `cliEngineService` / `gatewayHttpClient` (the prior "lifted from scanExecutionService" claim was aspirational); §9 registry retyped to JS + JSDoc + hand-written validators (no TypeScript, no Zod); endpoint paths corrected (`start/cancel_pipeline`, `run_scan`, `publish_definition_version`); `update_canvas_item` moved to 🟢 (already built); §12 adds mid-execution sub-agent tool calling as deferred.
- **05-safety-and-budget.md:** `credits_snapshots.id` and `dex_budget_gates.id` retyped to `TEXT` UUID; `dex_budget_gates.project_id` retyped to `TEXT`; service filenames retyped `.ts` → `.js`.
- **06-notifications-rebuild.md:** `notifications` and `notification_preferences` id/FK columns retyped to `TEXT`; service filenames retyped `.ts` → `.js`.

## 4. What Phase B does NOT cover

- **Spec 02 Dex HQ page** — the CEO-facing chat-centric page. Phase B builds the backend surface it talks to (toolbelt, ledger, approvals) but not the page itself. That's Phase B.2 or Phase C depending on priority.
- **Autonomous mode** — toggle exists (`projects.dex_autonomy_mode` column lands in migration 061, project-settings UI edits it), but Phase B ships with every mode gated to `supervised`. Autonomous = Phase C.
- **Full notifications rebuild (spec 06)** — Phase B ships a minimal approvals stub (08i). Full dispatcher, Telegram two-way, daily digest = separate Phase B workstream or deferred.
- **Playbook refinement / proposal generation from Dex** — Phase C.
- **Continuous mode** — Phase D.

## 5. Sub-doc map

| Doc | What it covers |
|---|---|
| `08a-migrations.md` | Migrations 056–058, 062–063 — SQL, seed data, rollback notes, ordering invariants |
| `08b-agent-config.md` | Spec 01 must-build — `agent_config` CRUD, seed defaults, Dex Settings stub route |
| `08c-ledger-wrapper.md` | `server/services/dex/toolbelt.js` — wrapper shape, registry, synchronous ledger write, gate stack |
| `08d-sub-agent-invocation.md` | Fresh-spawn model, `invokeSubAgent`, transcript parser, concurrency semaphore, parent/child linkage |
| `08e-revert-mechanisms.md` | Compensating-action dispatch, git revert reuse, OS definition file-writeback + single-file re-import, revert-of-revert, descendant-queue, revert-impact UI |
| `08f-must-build-endpoints.md` | `retry_task_with_prompt`, `bulk_create_tasks`, `update_brief`, `revert_definition`, `convert_proposal_to_project`, memory notes endpoints |
| `08g-budget-gate.md` | Spec 05 core — `credits_snapshots` writer, forecast API, `budgetGateService`, wrapper integration |
| `08h-stop-and-safety.md` | Graceful + hard STOP endpoints, resume, stale-credits handler, Danger Zone allowlist storage + UI seed |
| `08i-approvals-stub.md` | Minimal `dex_approvals` approach? No — we reuse `audit_log` rows tagged for approval + a thin route. Details inside. |
| `08j-cleanup.md` | Spec corrections log (already landed), endpoint path audit, Harbourmaster removal, dead-code check |

## 6. Open questions deferred to build time

- Ledger row size: `before_snapshot` / `after_snapshot` for large entities (brief markdown, canvas JSON, transcripts). If any snapshot exceeds ~50KB, split into a separate `audit_log_snapshots` table referenced by id. Decide per-tool during 08c implementation.
- Registry hot-reload in dev: nice-to-have, not blocking; add if trivial.
- Revert impact preview (dry-run): design in 08e but ship as Phase C if schedule slips.

## 7. Rollout

- **Feature flag:** All new toolbelt routes live behind `DEX_TOOLBELT_ENABLED` (default `false`). Flip to true per project once smoke tests pass.
- **Shadow mode:** For 48 hours after toolbelt ships, wrapper writes ledger rows but returns `allowed: false` by default — all tool calls pass through legacy paths. Used to validate ledger completeness before flipping.
- **Danger Zone default:** Everything OFF at Phase B ship. CEO flips on per-tool in Dex Settings as trust builds.

_Last updated: 2026-04-15_
