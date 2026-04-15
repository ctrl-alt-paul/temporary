# 08e — Revert Mechanisms

**Scope:** How a CEO (or Dex, later) reverts a ledgered action. Three backends — DB-state via compensating actions, git for engineering output, OS definition via file-writeback + single-file re-import. Plus: revert-of-revert, descendant-queue, impact preview.

---

## 1. Entry point

Single function, single route:

```js
// server/services/dex/revert.js
export async function revert(actionId, ctx) { ... }
```

```
// server/routes/dexLedger.js
POST /api/dex/ledger/:id/revert     — { ok, newActionId } or { ok:false, error, reason }
GET  /api/dex/ledger/:id/impact     — dry-run preview (§6)
POST /api/dex/ledger/:id/pin        — toggle pinned flag (retention override)
GET  /api/dex/ledger                — filterable list (actor, tool, project, since, severity, pinned)
```

Revert is itself a toolbelt invocation — the route calls `toolbelt.invoke('revert_action', { actionId }, ctx)`. The `revert_action` tool is unusual: its compensating action is "invoke `revert_action` on the newly-created revert row" — reverting the revert re-applies the original (§5).

## 2. Revert pipeline

```
1. Load original action row A from audit_log
2. Guard: if A.reverted_at is set → { ok:false, reason:'already_reverted', by: A.reverted_by_action_id }
3. Guard: if A.compensating_action is null or { type: 'none' } → { ok:false, reason:'irreversible', details: A.compensating_action?.reason }
4. Descendant queue check (§4) — if any descendant of A is still in-flight → queue revert, return { ok:false, reason:'queued', blocked_on }
5. Dispatch per compensating_action.type:
     - 'invoke_tool'   → toolbelt.invoke(tool, input, ctx)          — new ledger row B
     - 'git_revert'    → gitBackend(ctx, A)                          — new ledger row B
     - 'os_file_write' → osFileBackend(ctx, A)                       — new ledger row B
     - 'composite'     → walk list of sub-steps; partial failures abort and surface
6. Link: A.reverted_by_action_id = B.id, A.reverted_at = now
7. Cascade (optional, only for bulk parents) — see §3
8. Return { ok:true, newActionId: B.id }
```

Every path through writes *exactly one* new ledger row (B), except composite which writes one B + N sub-rows with `parent_action_id = B.id`.

## 3. Cascade (bulk parent)

Per spec 04 §3.3:
- Reverting the **parent** of a bulk action cascades to all children — reverts each in reverse creation order.
- Reverting a **child** reverts only that child; parent's `reverted_at` remains null (still a valid parent from the ledger's perspective — the user hasn't asked to undo the batch, only one item).

Cascade implementation: after B is written (step 6), query `audit_log WHERE parent_action_id = A.id AND reverted_at IS NULL ORDER BY created_at DESC`, call `revert()` on each. Each cascade-revert sets its own `parent_action_id = B.id` on the new revert row, so the ledger shows a cascade tree.

Failure mid-cascade: surface which child failed, leave partial state (user can retry or manually fix). Alternative (transactional) is tempting but most of these calls cross service boundaries — partial is honest.

## 4. Descendant queue (Paul's Q5 answer)

Before firing a revert, check for in-flight descendants:

```sql
WITH RECURSIVE descendants AS (
  SELECT id, tool_name, output_json FROM audit_log WHERE parent_action_id = ?
  UNION ALL
  SELECT a.id, a.tool_name, a.output_json FROM audit_log a
    JOIN descendants d ON a.parent_action_id = d.id
)
SELECT id FROM descendants WHERE output_json IS NULL    -- output_json set on completion; null = in-flight
```

If the result is non-empty, the revert cannot proceed. Options:

- **Default — queue.** Store `{ action_id, requested_at, requester, ctx }` in a small in-memory list. When a descendant's `ledger.update()` closes it out, check the queue — if all descendants of queued revert's target are now closed, fire the revert automatically. The CEO-facing UI shows "Revert queued — waiting on N in-flight descendants."
- **Cancel-then-revert.** Offered in the impact-preview UI as an alternative button: "Cancel in-flight descendants + revert." Walks descendants calling their tool's `abort_*` variant (if available), then proceeds.

Phase B ships default-queue only. Cancel-then-revert is a follow-up when we've seen how common the case is.

Queue durability: in-memory for Phase B. A server restart drops queued reverts; CEO sees the stuck revert row (still marked `reverted_at = null`) and can re-request. Adequate for single-process single-user.

## 5. Revert-of-revert

When `revert(actionId)` fires on B (a revert row), its own `compensating_action` is constructed at *B's write time* from A's input/output:

```js
// while writing B:
B.compensating_action = {
  type: 'invoke_tool',
  tool: A.tool_name,
  input: JSON.parse(A.input_json),   // re-apply original
}
```

So reverting B re-invokes the original tool, producing C (= A-again, semantically). C's compensating action in turn points at revert-of-C (= B-again). The chain has no cycle because each revert creates a new row with a new id.

The UI renders this as: "Action A → reverted by B → un-reverted by C → reverted by D …" A reset button ("back to original") walks the chain by `reverted_by_action_id` until the final tip.

## 6. Revert-impact preview (dry-run)

`GET /api/dex/ledger/:id/impact` returns what *would* happen without executing:

```jsonc
{
  "action": { "id":"...", "tool_name":"create_project_from_brief", "created_at":"...", "actor":"dex" },
  "reversible": true,
  "compensating_action": { "type":"invoke_tool", "tool":"archive_project", "input":{...} },
  "descendants": [
    { "id":"...", "tool_name":"create_task", "in_flight": false },
    { "id":"...", "tool_name":"spawn_sub_agent", "in_flight": true }
  ],
  "cascade_count": 12,
  "warnings": [
    "1 descendant is in-flight; revert will queue until it completes.",
    "Cascade will undo 12 child actions."
  ],
  "blocked": false
}
```

Implementation: everything up to step 5 of the pipeline runs as a pure read, then returns metadata. No mutation. Uses the same descendant SQL as §4.

## 7. Backends

### 7.1 DB-state (`invoke_tool` compensating action)

Most tools. The compensating action is a recipe; `revert()` calls `toolbelt.invoke()` with it. The new row is the tool's inverse result. Examples:

- `create_task` → `{ type:'invoke_tool', tool:'delete_task', input:{ id, soft: true } }`
- `update_task` → `{ type:'invoke_tool', tool:'update_task', input: before_snapshot_fields }`
- `transition_task` → `{ type:'invoke_tool', tool:'transition_task', input:{ id, to_status: before.status } }`

The `before_snapshot` stored on A provides the inverse input. Tools whose before-snapshot would be large (brief markdown, canvas JSON) store a *diff* rather than the full pre-state; diff is applied inverse.

### 7.2 Git (`git_revert` compensating action)

For engineering tasks whose output is files in a project repo. The compensating action is:

```jsonc
{
  "type": "git_revert",
  "project_id": "...",
  "commit_hash": "abc1234...",     // captured at time of action completion
  "previous_head": "def5678..."    // captured before the action
}
```

Backend calls `gitRevertTaskCommit(projectPath, commit_hash)` from `server/utils/git.js` (exists). If that fails due to conflicts, it falls back to `discardChanges(projectPath, previous_head)` + file list restore from transcript. The fallback is best-effort; if it fails, the ledger row records the failure and the CEO gets a notification with manual cleanup instructions.

No new git utilities needed. Spec 04 §4.2 mentioned `stageAndCommit` / `resetToHead` — not required; existing `gitRevertTaskCommit` + `discardChanges` + `gitCommitTask` (for Dex-initiated commits at revert time) cover everything.

### 7.3 OS definition (`os_file_write` compensating action)

For `publish_definition_version` / `revert_definition` actions. Compensating action:

```jsonc
{
  "type": "os_file_write",
  "definition_id": "...",
  "target_version_id": "...",        // the version to restore
  "file_path": "docs/project-studio/playbooks/engineering/feature.md",
  "previous_version_id": "..."       // for re-invert
}
```

Backend (`osFileBackend`):

1. Read `os_definition_versions` row for `target_version_id` → get `content_body`.
2. Write `content_body` to `file_path` (resolved from project root).
3. `UPDATE os_definitions SET current_version_id = target_version_id WHERE id = definition_id`.
4. Call `osInventoryImporter.importSingleFile(file_path)` — new entry point exposed on the importer (§8).
5. Write new ledger row with `compensating_action` pointing at `previous_version_id`.

All four steps inside one DB transaction; step 2 (file write) is idempotent but tracked in a rollback registry — if step 3 or 4 throws, step 2's file write is reverted from the rollback registry.

Git picks up the file change at repo-commit time — the revert itself doesn't commit.

### 7.4 Single-file re-import entry point (new)

Today: `server/services/osInventoryImporter.js` exports `runInventoryImport(opts)` which orchestrates seven per-category importers (`importPlaybooks`, `importPrompts`, `importValidations`, `importContracts`, `importSchedulerSystems`, `importAiPrompts`, `importVerificationPrompts`, `importCliReviewPrompts`). There is no per-file entry point.

What Phase B adds:

```js
// osInventoryImporter.js — new export
/**
 * Import a single file by path. Dispatches to the right per-category importer
 * based on the path pattern. Synchronous — completes before returning.
 * @param {string} filePath - absolute or repo-rooted
 * @returns {{ ok: boolean, definitionId?: string, versionId?: string, error?: string }}
 */
export function importSingleFile(filePath) {
  const category = categoriseByPath(filePath)     // 'playbook' | 'prompt' | 'validation' | ...
  switch (category) {
    case 'playbook': return importPlaybooks(null, { onlyPath: filePath })
    case 'prompt':   return importPrompts({ onlyPath: filePath })
    // ...
  }
}
```

Requires adding `opts.onlyPath` support to each per-category importer — they currently scan a directory; need to short-circuit to a single file when path given. Keeps existing behaviour of batch import intact. Target: ~30 lines per importer × 4 relevant categories + a dispatcher in `osInventoryImporter.js` = ~150 lines of refactor. Only the categories Dex might revert (playbook, prompt, validation, parser_contract) need the onlyPath hook; scheduler/ai/verification prompts are not revert targets.


## 8. Reversibility levels (tool registry tag)

Every tool in the registry declares one of:

- `reversible: true` — has a real compensating action
- `reversible: false` — `compensating_action` returns `{ type: 'none', reason: '...' }`
- `reversible: 'cascade_only'` — only makes sense to revert as part of a bulk parent (rare)

UI reads this to grey out or warn on the revert button.

## 9. UI surface

- **Ledger list page** (`/dex/ledger` or embedded in Dex HQ History tab once Phase B.2 ships). Columns: time · actor · tool · entity · severity · revertable? · reverted?. Row click → detail drawer.
- **Detail drawer**: input/output JSON, before/after diff, impact preview, Revert button (with confirm dialog showing cascade count), Pin button, "View descendants" link.
- **Descendants view**: flattens the subtree rooted at an action.

Phase B.2 (Dex HQ) owns the polished version; Phase B ships a functional `/dex/ledger` standalone page.

## 10. Tests

- Revert each compensating-action type with real DB state, verify after-state matches before-state of original.
- Git revert with clean HEAD, with merge-conflict scenario (expect fallback + failure-row).
- OS definition revert: publish v1, publish v2, revert-to-v1, verify file content = v1, DB current_version_id = v1, importer sync succeeded.
- Descendant queue: create action A → spawn descendant B (in-flight) → attempt revert A → expect queued. Complete B → observe revert A fires automatically.
- Revert-of-revert: A → revert(A) = B → revert(B) = C. Assert `C.output` matches `A.output`.
- Cascade: bulk_create_tasks → 5 children. Revert parent → all 5 reverted in reverse order + parent row `reverted_at` set.

## 11. Out of scope

- Revert-impact preview as a separately-ledgered dry-run invocation (spec 04 §12 defers).
- Partial revert (revert only some fields of an update). Always full.
- Cross-project cascade (shouldn't happen because parent_action_id scopes to one project).
