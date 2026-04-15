# 08f — Must-build Endpoints

**Scope:** The six backend endpoints spec 04 §10 flags as 🔴 must-build (one was moved to already-built during drift review; one is deferred to 08g/08h). Plus the Dex memory endpoints for self-notes. Each is a standard PS route + service + repo triple, ledgered through the 08c toolbelt.

---

## 1. Inventory

| Tool | Route | Service | Repo change | Difficulty |
|---|---|---|---|---|
| `retry_task_with_prompt` | `POST /api/tasks/:id/retry-with` | `taskService` extension | none | small |
| `bulk_create_tasks` | `POST /api/tasks/bulk` | new `taskBulkService` | none | small |
| `update_brief` | `PATCH /api/briefs/:id` | `briefService` extension | none | small |
| `revert_definition` | `POST /api/os/definitions/:id/revert-to/:versionId` | `osPublishService` + `osInventoryImporter.importSingleFile` | none | medium — see 08e §7.3 |
| `convert_proposal_to_project` | `POST /api/proposals/:id/convert-to-project` | new composite service | none | medium |
| `append_project_note` | `POST /api/dex/projects/:id/notes` | new `dexMemoryService` | new table (defer with spec 02 migration 060) | small |
| `append_global_note` | `POST /api/dex/global/notes` | new `dexMemoryService` | new table (defer with spec 02 migration 061) | small |
| `compact_notes` | `POST /api/dex/notes/compact` | `dexMemoryService` | none extra | medium |
| `read_ledger` | `GET /api/dex/ledger?filters=` | built in 08e | none | small |

Previously listed must-build items removed:
- `update_canvas_item` — already built (`PATCH /api/ideas/:id/canvas/:itemId`).
- `sub_agent_spawn` — covered in 08d via existing `cliEngineService` + `gatewayHttpClient`, not a new HTTP endpoint.
- Credits/budget/Telegram — owned by 08g / 08h / spec 06 respectively.

## 2. `retry_task_with_prompt`

### Shape
`POST /api/tasks/:id/retry-with`
```jsonc
{ "prompt_suffix": "Focus on error handling this pass." }   // free text appended to the playbook prompt for the retry
```

Returns: `{ ok: true, attempt_number, status: 'queued' }`.

### Behaviour
- Loads the task, preserves its current status.
- Creates a new attempt (via existing `attemptRepo.create`).
- Appends `prompt_suffix` to the playbook-assembled prompt for the retry only.
- Enqueues through the existing `taskRunnerService.runTask()` path.
- Compensating action for ledger: `{ type: 'invoke_tool', tool: 'abort_task', input: { id } }` — because retrying increments attempt count and starts a new run; aborting stops the run (the previous attempts stay in history).

### Why not just `update_task` + `run_task`?
The task might already be in a terminal state (`completed`, `blocked`). Retrying with a prompt override is one atomic CEO intent worth a first-class ledger row.

## 3. `bulk_create_tasks`

### Shape
`POST /api/tasks/bulk`
```jsonc
{
  "project_id": "proj-...",
  "tasks": [
    { "title":"...", "stage":"build", "department_id":"dept-...", "task_type":"feature", "description":"..." },
    // ... up to 100
  ]
}
```

Returns: `{ ok: true, parent_action_id, created: [ { id, title, sort_order } ] }`.

### Behaviour
- Validates every entry **before** inserting any. If any row fails validation, none created.
- Inserts in a single DB transaction.
- Ledger: one parent row (`tool_name: 'bulk_create_tasks'`, `input_json` with the full batch hash), N child rows (each `tool_name: 'create_task'`, `parent_action_id = parent.id`).
- Compensating action on parent: `{ type: 'composite', steps: [ {type:'invoke_tool', tool:'delete_task', input:{id, soft:true}} × N ] }` — cascades per 08e §3.
- Cap 100 tasks per call. Exceeding returns 400.

### Where it's used
- Rift emits a plan via transcript (`<!--TASK_PLAN-->`). Dex issues `bulk_create_tasks` to materialise the plan.
- CEO can use it via chat ("plan and file these tasks").

## 4. `update_brief`

### Shape
`PATCH /api/briefs/:id`
```jsonc
{
  "content_json": { ... }   // merged into existing JSON; only changed top-level keys update
}
```

Returns: `{ ok: true, brief: {...updated row...} }`.

### Behaviour
- Loads current brief, merges `content_json` at top level (not deep merge — shallow replace to keep semantics obvious).
- Writes with `updated_at = now`.
- Before-snapshot: the full pre-update `content_json` as a string.
- Compensating action: `{ type: 'invoke_tool', tool: 'update_brief', input: { id, content_json: <before> } }`.
- Only editable while brief is `status = 'draft'` (existing constraint); approved briefs return 409.

## 5. `revert_definition`

Route wires into 08e §7.3 backend directly. No logic here beyond parameter validation.

### Shape
`POST /api/os/definitions/:id/revert-to/:versionId`

Returns: `{ ok: true, definition_id, now_at_version: versionId, file_path, reverted_from: previousVersionId }`.

### Danger gates
- `danger_zone: true` in registry.
- `requires_approval_in: ['supervised','autonomous','continuous']` — always approval.
- Compensating action points at `previousVersionId` (pre-revert current version).

### Failure modes
- Target version not found → 404.
- File write fails (permission, disk full) → rollback: re-set current_version_id to previous, delete transient file write if any, return 500 with reason.
- Re-import fails (parse error on the restored content) → rollback same as above. The CEO sees a clear message: "The v1 content no longer parses under current parser_contract. Resolve by editing and re-publishing."

## 6. `convert_proposal_to_project`

Composite tool — reads proposal + creates project from brief derived from proposal content.

### Shape
`POST /api/proposals/:id/convert-to-project`
```jsonc
{ "overrides": { "name": "...", "tech_stack": [...] } }  // optional
```

Returns: `{ ok: true, project_id, brief_id }`.

### Behaviour
- Loads proposal, derives a brief skeleton from `analysis_json` + `summary`.
- Calls `create_project_from_brief` internally (existing tool).
- Marks proposal `status = 'converted'`, stores `converted_to_project_id`.
- Ledger: composite parent + 2 child rows (`create_project_from_brief`, `update_proposal`).
- Compensating action: `{ type: 'composite', steps: [ archive_project, update_proposal (restore status) ] }`.

### Danger gates
- Inherits `create_project_from_brief`'s danger (always approval even in autonomous).

### Defaults for brief fields
- `name` = proposal title
- `description` = proposal summary
- `problem` = proposal `analysis_json.gap` (if present)
- `features` = proposal `analysis_json.suggested_features` (if array)
- `constraints` = empty
- `techStack` = inferred from proposal `analysis_json.target_users` keywords (or empty)

Caller can override any of these. Inference is best-effort; "looks wrong" defaults are CEO's problem to fix in the newly-created brief.

## 7. Dex memory endpoints

Note: requires `dex_project_notes` (migration 060) and `dex_global_notes` (migration 061) tables. Those are **spec 02's migrations**, not Phase B's. Two options:

- **Option A:** Bring 060 + 061 forward into Phase B. Small tables (id, project_id, body markdown, created_at, pinned, compacted_from_id), no downstream dependencies. Clean.
- **Option B:** Defer these three endpoints to Phase B.2 (Dex HQ) alongside spec 02. Cleaner separation, but Dex's own memory is arguably core to supervised mode — if Dex can't remember project decisions across restarts, it regresses.

**Recommendation: Option A.** Bring migrations 060 + 061 into 08a's must-ship list. Minimal tables:

```sql
-- 060_dex_project_notes.sql
CREATE TABLE dex_project_notes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  body TEXT NOT NULL,
  compacted_from_ids TEXT,                 -- JSON array of source note ids if this is a compaction
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_dex_notes_project ON dex_project_notes(project_id, created_at);

-- 061_dex_global_notes.sql
CREATE TABLE dex_global_notes (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  compacted_from_ids TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE projects ADD COLUMN dex_autonomy_mode TEXT NOT NULL DEFAULT 'manual';
```

The `projects.dex_autonomy_mode` column lands with 061 since it's tiny; avoids a separate migration.

(08a should be updated to include 060 + 061. Since 08a is already written — will be updated when we formalise this as part of the final review. For now, treated as a Phase B addition.)

### Endpoints

- `POST /api/dex/projects/:id/notes` — `{ body }` → creates row, returns `{ id, body, created_at }`.
- `POST /api/dex/global/notes` — `{ body }` → same shape.
- `POST /api/dex/notes/compact` — `{ scope: 'project'|'global', project_id?: string, older_than?: ISO_DATE }` — runs a Dex-prompted summarisation across matching notes older than threshold, creates one new note with `compacted_from_ids` pointing at originals, marks originals as `compacted_from_ids` consumed. Details in 08c toolbelt registry.
- `GET /api/dex/projects/:id/notes?pinned=&since=&limit=`
- `GET /api/dex/global/notes?...`
- `PATCH /api/dex/notes/:id/pin` — toggle
- `DELETE /api/dex/notes/:id` — soft for compacted, hard for empty-body placeholders

Compensating actions:
- append → truncate (delete the row).
- compact → restore (unset the compacted_from flag on originals; delete the compaction row).

## 8. Ledger retention pruner

Runs daily at 03:00 Brisbane (existing cron infrastructure in `schedulerService`). SQL:

```sql
DELETE FROM audit_log
WHERE pinned = 0
  AND created_at < datetime('now', '-90 days')
  AND (actor IS NULL OR actor IN ('ceo','dex','system','sub-agent:rift','sub-agent:nova','sub-agent:knox','sub-agent:stitch','sub-agent:stride','sub-agent:echo'));
```

Configurable via a Dex Settings key `ledger_retention_days` (default 90). Reading from `agent_config` or a new `dex_settings` table? For Phase B, a single row in an existing `runtime_config` table (migration 014) with key `dex_ledger_retention_days`. Cheap.

## 9. Tests

- Each endpoint: happy path, validation failure, permission/state-guard failure, revert round-trip.
- `bulk_create_tasks` transactional: force a failure on the 3rd insert, assert 0 rows inserted.
- `convert_proposal_to_project` composite revert: convert, then revert, assert project archived + proposal back to `pending`.
- `revert_definition` with a parse-breaking target version: assert rollback, original current_version_id untouched.
- Pruner: seed 100 rows dated 91–100 days ago + 5 pinned, run pruner, assert 5 remain.
