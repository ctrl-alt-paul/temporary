# Backend contract

## Migration (P2a) — LOCKED shape

CEO locked Open Decision A → **A2**. Final shape:

```sql
-- migrations/{next}_project_mode_columns.sql
ALTER TABLE projects ADD COLUMN reports_mode TEXT NULL;
ALTER TABLE projects ADD COLUMN qa_block_mode TEXT NULL;
-- Notifications use notification_preferences rows with scope='project'; no new column on projects.
```

Two nullable columns. Notifications are handled by writing `notification_preferences` rows at runtime (see [`03-pills.md`](./03-pills.md) §4 Notifications pill).

### Invariants

- Both new columns are nullable.
- NULL = current behaviour (back-compat preserved).
- No column-default changes on existing columns.
- No new table.
- No foreign keys introduced.

## Endpoints reused (no signature changes)

| Method | Path | Purpose | Today's handler |
|---|---|---|---|
| `GET` | `/api/pipeline/projects/:id/stage-settings` | Read per-stage fields | `stageSettings.getStageSettings()` |
| `PUT` | `/api/pipeline/projects/:id/stage-settings` | Upsert per-stage fields | `stageSettings.updateStageSettings()` |
| `GET` | `/api/pipeline/projects/:id/build-engine` | Read project engine + default model | `getBuildEngine()` |
| `PUT` | `/api/pipeline/projects/:id/build-engine` | Write project engine + default model | `setBuildEngine()` |
| `GET` | `/api/pipeline/projects/:id/execution-settings` | Read timeout + auto-retry | `getExecutionSettings()` |
| `PUT` | `/api/pipeline/projects/:id/execution-settings` | Write timeout + auto-retry | `updateExecutionSettings()` |
| `PATCH` | `/api/pipeline/projects/:id` | Write project fields. **Actual allowlist** at `projectService.js:258-263` covers `name, stage, status, token_budget, token_spent, slug, path, runtime_type, service_name, port, github_repo, github_push_enabled, github_push_pending, default_branch, tech_stack, ports, description, published_url, runtime_config`. Archive state mutates via the dedicated `POST /archive` + `POST /unarchive` endpoints (not this PATCH); autonomy mutates via `invokeTool('set_autonomy_mode')` (also not this PATCH). **Phase 2 extends the allowlist** to accept `reports_mode`, `qa_block_mode` — no other additions. | `updateProject()` in `projectService.js` |
| `GET` | `/api/dex/authority-rules` | List rules | `authorityService.list()` |
| `PUT` | `/api/dex/authority-rules` | Upsert by composite (ledgered) | `authorityService.upsertByCompositeKey()` |
| `DELETE` | `/api/dex/authority-rules/:id` | Remove rule (ledgered) | `authorityService.remove()` |
| existing | `updateProjectScheduling` (DexAuthorityService client) | Write scheduling policy | — |
| existing | `useDexSettings.set('danger_zone_allowlist', next)` | Write tool allowlist | — |
| existing | `createTask({task_type: 'readme', ...})` | README-update action in Integrations pill | `taskService.createTask()` |

## New endpoint (P2b)

```
POST /api/pipeline/projects/:id/apply-preset
Content-Type: application/json

{ "preset": "production" | "smoke" | "background" | "off-hours" }
```

Handler: new service method `projectService.applyPreset(projectId, presetName)`. Internally calls:

1. `stageSettings.updateStageSettings()` × 7 stages (approval_mode, qa_bug_routing, wireframe_mode-for-design)
2. `projectService.updateProject()` (autonomy, timeout, auto-retry, mode columns per Decision A)
3. `authorityService.upsertByCompositeKey()` for `auto_run_qa_fixes`
4. If A2: notification_preferences write(s) with `scope='project'`

Ledger:
- `PRESET_APPLIED` on success — payload `{preset, projectId, diff: {...applied}}`.
- `PRESET_PARTIAL` on any handler failure — payload `{preset, projectId, written: [...], failed: [...], error: ...}`. Writes that landed stay landed; CEO re-applies or adjusts manually.

Response shape:
```json
{
  "ok": true,
  "audit_id": "...",
  "partial": false,
  "applied": {
    "stages_updated": 7,
    "project_patched": true,
    "authority_upserted": 1
  }
}
```

or on partial failure:
```json
{
  "ok": false,
  "audit_id": "...",
  "partial": true,
  "applied": {...},
  "failed": [
    { "step": "authority_upsert", "error": "..." }
  ]
}
```

## New endpoint (P2a — only if existing notification-preferences endpoint is missing)

Verify first whether a write endpoint for `notification_preferences` already exists. If not, add:

```
PUT /api/dex/notification-preferences/project/:projectId
Content-Type: application/json

{ "channels_json": { "app": true, "telegram": false, "chat": false }, "muted": false, "severity_floor": null, ... }
```

Handler: upsert on `scope='project', project_id=<id>` (idempotent). Existing dispatcher `resolvePreference` reads these rows already.

## Ledger expectations

- Already ledgered today: `AUTHORITY_RULE_UPSERTED`, `AUTHORITY_RULE_DELETED` (at `server/routes/dexAuthority.js:50-64, 79-92`).
- Not ledgered today: stage-settings upserts, project patches, execution-settings patches.
- Phase 2 can optionally add `STAGE_SETTINGS_UPDATED` and `PROJECT_SETTINGS_UPDATED` audit events. Nice-to-have for observability, not a blocker. P2a decides per the implementation slice's plan.
- `PRESET_APPLIED` / `PRESET_PARTIAL` are Phase 2 additions — required for preset functionality.

## Impact on `resolveExecutionContext`

**No signature change.** The unified resolver at `server/services/stageSettings/executionContext.js:42-61` continues to read from `projects`, `project_stage_settings`, and `authority_rules` via the existing repo methods. New columns (`reports_mode`, `qa_block_mode`, optionally `notification_mode`) are:

- NOT consumed by `resolveExecutionContext` in Phase 2.
- Phase 3 sub-slices extend specific downstream services (not the resolver itself):
  - `gateService.js:138` reads `reports_mode` (#012).
  - `qaBugRoutingService.routeQaRecommendation` reads `qa_block_mode` (#001b residual).
  - `notificationDispatcher.resolvePreference` needs NO change under A2 (locked). It already reads `notification_preferences` scope='project' rows that Phase 2 writes.

Preserves the L5a invariant: the resolver is the chokepoint for dispatch decisions; other decisions that don't affect dispatch (notifications, reports, QA-block routing) stay in their own resolvers.

## Caching / invalidation

- `resolveExecutionContext` is live-read every call (confirmed no cache at `executionContext.js:42-61`).
- Authority rules: `findMostSpecific` does a fresh DB query on every authority check — no cache.
- Frontend React Query caches per-pill keys invalidate on successful writes.
- No server-side cache needed; no cache-coherence problem.
