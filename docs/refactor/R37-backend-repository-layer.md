# R37: Backend Repository Layer

**Phase:** 4
**Effort:** L
**Risk:** High
**Dependencies:** R29, R30, R31, R32, R33, R34
**Blocked by:** None (can start incrementally, but Phase 3 splits reduce merge conflicts)
**Unblocks:** R38

## Current State
- ~286 raw `db.prepare()` / `getDb()` SQL queries scattered across 19 files
- No consistent data access layer — every service calls `getDb()` from `db/sqlite.js` and executes raw SQL directly
- `dataLayer.js` (141 lines) exists but is NOT a database layer — it handles operational config via flat JSON files only
- Same SELECT queries duplicated up to 23 times (see audit Section 4.3):
  - `SELECT * FROM projects WHERE id = ?` — 23 occurrences across 8 files
  - `SELECT path FROM projects WHERE id = ?` — 12 occurrences across 4 files
  - `SELECT * FROM tasks WHERE id = ?` — 11 occurrences across 5 files
  - `SELECT * FROM briefs WHERE id = ?` — 4 occurrences across 3 files
  - Pipeline running check (`SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'`) — 4 occurrences
  - Latest brief query — 5 near-duplicate variations with different column selections
- `logAudit` helper duplicated identically in 5 services (gateService:400, taskService:288, impactService:334, taskResetService:14, orchestratorService:1190)

## What To Do

### Step 1: Create repository directory and base pattern

1. Create `server/repos/` directory
2. Establish the repository pattern — each repo module:
   - Imports `getDb` from `../db/sqlite.js`
   - Exports named functions for each query
   - Uses prepared statements (already the existing pattern)
   - Returns plain objects (no ORM)
   - Does NOT contain business logic — only SQL and data transformation
3. Example pattern:
   ```js
   import { getDb } from '../db/sqlite.js'

   export function findById(id) {
     return getDb().prepare('SELECT * FROM projects WHERE id = ?').get(id)
   }

   export function findPathById(id) {
     const row = getDb().prepare('SELECT path FROM projects WHERE id = ?').get(id)
     return row?.path || null
   }
   ```

### Step 2: Create `server/repos/projectRepo.js`

4. Create `server/repos/projectRepo.js` — consolidates ~80 scattered project queries
5. Extract these common queries (found across 10+ services):
   - `findById(id)` — replaces 23 occurrences of `SELECT * FROM projects WHERE id = ?`
   - `findPathById(id)` — replaces 12 occurrences of `SELECT path FROM projects WHERE id = ?`
   - `updateField(id, field, value)` — replaces ad-hoc single-column updates
   - `updateFields(id, updates)` — replaces multi-column UPDATE statements
   - `updateStage(id, stage)` — replaces `UPDATE projects SET stage = ?, updated_at = datetime('now')`
   - `listAll()` — replaces `SELECT * FROM projects ORDER BY ...`
   - `listByStage(stage)` — replaces stage-filtered queries
   - `create(fields)` — replaces `INSERT INTO projects`
   - `deleteById(id)` — replaces `DELETE FROM projects WHERE id = ?`
   - `getBuildEngine(id)` — replaces `SELECT build_engine FROM projects`
   - `setBuildEngine(id, engine)` — replaces `UPDATE projects SET build_engine = ?`
   - `getChatModel(id)` — replaces inline SQL in route handler (index.js line 889)
   - `setChatModel(id, model)` — replaces inline SQL in route handler (index.js line 897)
6. Source files to update (replace raw SQL with repo calls):
   - `projectService.js` (~35 queries)
   - `orchestratorService.js` — project lookups
   - `taskRunnerService.js` — project path/build_engine lookups
   - `projectChatService.js` — project lookups and `needs_assessment` updates
   - `gateService.js` — project stage updates
   - `importService.js` — project creation and updates
   - `githubService.js` — project lookups
   - `serviceConfigService.js` — project lookups
   - `portService.js` — project port lookups
   - `index.js` (or route files) — inline SQL for chat-model and devops

### Step 3: Create `server/repos/taskRepo.js`

7. Create `server/repos/taskRepo.js` — consolidates ~40 scattered task queries
8. Extract these common queries:
   - `findById(id)` — replaces 11 occurrences of `SELECT * FROM tasks WHERE id = ?`
   - `findByProjectId(projectId, options)` — replaces queries with optional stage/status filters
   - `findByProjectAndStage(projectId, stage, status)` — replaces pipeline queries for queued tasks per stage
   - `create(fields)` — replaces `INSERT INTO tasks`
   - `updateStatus(id, status)` — replaces `UPDATE tasks SET status = ?`
   - `updateFields(id, updates)` — replaces multi-column updates
   - `deleteById(id)` — replaces `DELETE FROM tasks WHERE id = ?`
   - `deleteByProjectId(projectId)` — replaces cleanup queries in `returnToIdeas`/`deleteProject`
   - `countByProjectAndStatus(projectId, status)` — replaces inline `SELECT COUNT(*)` checks
   - `getActiveTask(projectId)` — replaces `SELECT ... WHERE status IN ('in_progress', 'validating')`
   - `getKanbanData(projectId)` — replaces the kanban aggregation query
9. Source files to update:
   - `taskService.js` (~10 queries)
   - `taskRunnerService.js` (~20+ queries referencing tasks table)
   - `orchestratorService.js` — task status checks and updates
   - `projectChatService.js` — task lookups in `processCliOperations` and `applyCanvasItems`
   - `qaBugRoutingService.js` — task status queries
   - `manualWorkService.js` — task status updates
   - `gateService.js` — task status checks
   - `validationService.js` — task lookups

### Step 4: Create `server/repos/deliverableRepo.js`

10. Create `server/repos/deliverableRepo.js` — consolidates ~15 queries
11. Extract:
    - `findById(id)` — replaces `SELECT * FROM task_deliverables WHERE id = ?`
    - `findByTaskId(taskId)` — replaces `SELECT ... FROM task_deliverables WHERE task_id = ?`
    - `findByProjectId(projectId)` — replaces project-level deliverable queries
    - `create(fields)` — replaces `INSERT INTO task_deliverables`
    - `updateStatus(id, status)` — replaces `UPDATE task_deliverables SET status = ?`
    - `deleteByProjectId(projectId)` — replaces cleanup queries
12. Source files to update:
    - `orchestratorService.js` — deliverable CRUD
    - `taskRunnerService.js` — deliverable lookups
    - `projectService.js` — deliverable queries in analytics/INDEX
    - `validationService.js` — deliverable reads
    - `manualWorkService.js` — deliverable creation

### Step 5: Create `server/repos/briefRepo.js`

13. Create `server/repos/briefRepo.js` — consolidates ~15 queries
14. Extract:
    - `findById(id)` — replaces 4 occurrences of `SELECT * FROM briefs WHERE id = ?`
    - `findLatestByProjectId(projectId)` — replaces 5 near-duplicate "latest brief" variations
    - `findLatestByIdeaId(ideaId)` — replaces idea-scoped brief lookups
    - `findByProjectId(projectId)` — replaces `SELECT ... FROM briefs WHERE project_id = ? ORDER BY version DESC`
    - `create(fields)` — replaces `INSERT INTO briefs`
    - `updateStatus(id, status)` — replaces `UPDATE briefs SET status = ?`
15. Source files to update:
    - `ideasService.js` — brief creation and lookups
    - `projectChatService.js` (or `briefService.js` after R34) — brief versioning
    - `orchestratorService.js` — brief content reads for prompt building
    - `impactService.js` — brief lookups
    - `index.js` (or route files) — inline brief SQL in dex-review route

### Step 6: Create `server/repos/pipelineRepo.js`

16. Create `server/repos/pipelineRepo.js` — consolidates ~10 queries
17. Extract:
    - `findById(id)` — replaces `SELECT * FROM pipeline_runs WHERE id = ?`
    - `findRunningByProjectId(projectId)` — replaces 4 occurrences of the pipeline running check
    - `create(fields)` — replaces `INSERT INTO pipeline_runs`
    - `updateStatus(id, status, completedAt)` — replaces status updates
    - `listByProjectId(projectId)` — replaces `SELECT ... FROM pipeline_runs WHERE project_id = ?`
    - `deleteByProjectId(projectId)` — replaces cleanup queries
18. Source files to update:
    - `taskRunnerService.js` (or `pipelineExecutor.js` after R30) — pipeline CRUD
    - `index.js` (or route files) — inline pipeline SQL in task-run and pipeline-runs routes

### Step 7: Create `server/repos/auditRepo.js`

19. Create `server/repos/auditRepo.js` — replaces 5 duplicated `logAudit` functions
20. Implement:
    ```js
    import { getDb } from '../db/sqlite.js'
    import { randomUUID } from 'node:crypto'

    export function logAudit(projectId, action, details = {}) {
      getDb().prepare(`INSERT INTO audit_log (id, project_id, action, details, created_at)
        VALUES (?, ?, ?, ?, datetime('now'))`)
        .run(randomUUID(), projectId, action, JSON.stringify(details))
    }

    export function getRecentAuditEntries(projectId, limit = 50) {
      return getDb().prepare(`SELECT * FROM audit_log WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`)
        .all(projectId, limit)
    }
    ```
21. Source files to update — remove local `logAudit` copies:
    - `gateService.js` (lines 400–405)
    - `taskService.js` (lines 288–293)
    - `impactService.js` (lines 334–339)
    - `taskResetService.js` (lines 14–19)
    - `orchestratorService.js` (lines 1190–1195)
22. If R11 has already extracted `logAudit` to `utils/audit.js`, skip this step — just ensure `auditRepo.js` wraps the DB query and `utils/audit.js` can call it.

### Step 8: Create `server/repos/canvasRepo.js`

23. Create `server/repos/canvasRepo.js` — consolidates ~20 queries across canvas tables
24. Extract:
    - For Ideas Lab (`canvas_items` table): `findByIdeaId`, `create`, `updateById`, `deleteById`
    - For Project Chat (`project_chat_canvas` table): `findByProjectId`, `findActiveByProjectId` (WHERE applied_at IS NULL), `create`, `updateById`, `deleteById`, `markApplied`
25. Source files to update:
    - `ideasService.js` — canvas_items queries
    - `projectChatService.js` — project_chat_canvas queries
    - `canvasApplyService.js` (after R34) — canvas lookups in apply transaction

### Step 9: Create `server/repos/sessionRepo.js`

26. Create `server/repos/sessionRepo.js` — consolidates ~15 queries
27. Extract:
    - `findById(id)` — replaces `SELECT * FROM project_chat_sessions WHERE id = ?`
    - `findByProjectId(projectId)` — replaces `SELECT ... ORDER BY created_at DESC`
    - `findActiveByProjectId(projectId)` — replaces `WHERE status = 'active'` queries
    - `create(fields)` — replaces `INSERT INTO project_chat_sessions`
    - `updateFields(id, updates)` — replaces session updates
    - `deleteById(id)` — replaces session deletion
    - Message queries: `addMessage`, `getMessagesBySessionId`, `getMessagesByProjectId`
28. Source files to update:
    - `projectChatService.js` — all session and message CRUD

### Step 10: Create `server/repos/ideaRepo.js`

29. Create `server/repos/ideaRepo.js` — consolidates ~15 queries
30. Extract:
    - `findById(id)`, `listAll()`, `create(fields)`, `updateFields(id, updates)`, `deleteById(id)`
    - Message queries: `addMessage(ideaId, role, content)`, `getMessages(ideaId)`
31. Source files to update:
    - `ideasService.js` — all idea CRUD

### Step 11: Create `server/repos/impactRepo.js`

32. Create `server/repos/impactRepo.js` — consolidates ~12 queries
33. Extract queries for `impact_assessments`, `impact_assessment_items`, `impact_assessment_questions` tables
34. Source files to update:
    - `impactService.js` — all impact CRUD

### Step 12: Create `server/repos/stageSettingsRepo.js`

35. Create `server/repos/stageSettingsRepo.js` — consolidates ~10 queries
36. Extract queries for `project_stage_settings` table
37. Source files to update:
    - `stageSettingsService.js` — all stage settings CRUD
    - `qaBugRoutingService.js` — `qa_bug_routing` column reads/writes

### Step 13: Create `server/repos/attemptRepo.js`

38. Create `server/repos/attemptRepo.js` — consolidates task_run_attempts queries
39. Extract:
    - `create(fields)` — replaces `INSERT INTO task_run_attempts`
    - `findByTaskId(taskId)` — replaces `SELECT ... FROM task_run_attempts WHERE task_id = ?`
    - `getLatestByTaskId(taskId)` — replaces latest attempt lookups
    - `deleteByProjectId(projectId)` — replaces cleanup queries
    - `getCostSummaryByProjectId(projectId)` — replaces cost aggregation queries
40. Source files to update:
    - `taskRunnerService.js` — attempt logging
    - `orchestratorService.js` (or `costCalcService.js` after R32) — cost aggregation
    - `projectService.js` (or `analyticsService.js` after R31) — analytics queries
    - `index.js` (or route files) — inline attempt SQL in dex-review route

### Step 14: Migrate services incrementally

41. For each repository, follow this migration pattern per consuming service:
    ```
    a. Add `import { findById } from '../repos/projectRepo.js'` to the service
    b. Find a raw SQL query: `getDb().prepare('SELECT * FROM projects WHERE id = ?').get(id)`
    c. Replace with: `findById(id)`
    d. Run tests
    e. Repeat for next query
    ```
42. Do NOT change all services at once — migrate one repo at a time, one service at a time
43. Keep `getDb()` import in services that still have unmigrated queries — remove only when all queries for that service have been moved

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/repos/projectRepo.js` | Project table queries (~80 queries consolidated) | ~120 |
| `server/repos/taskRepo.js` | Task table queries (~40 queries consolidated) | ~100 |
| `server/repos/deliverableRepo.js` | Deliverable table queries | ~60 |
| `server/repos/briefRepo.js` | Brief table queries | ~60 |
| `server/repos/pipelineRepo.js` | Pipeline run table queries | ~50 |
| `server/repos/auditRepo.js` | Audit log queries + shared `logAudit` | ~25 |
| `server/repos/canvasRepo.js` | Ideas canvas + Project Chat canvas queries | ~80 |
| `server/repos/sessionRepo.js` | Project Chat sessions + messages queries | ~70 |
| `server/repos/ideaRepo.js` | Ideas + idea_messages queries | ~60 |
| `server/repos/impactRepo.js` | Impact assessment queries | ~60 |
| `server/repos/stageSettingsRepo.js` | Stage settings queries | ~40 |
| `server/repos/attemptRepo.js` | Task run attempt queries | ~50 |

## Files Modified
| File | Change |
|------|--------|
| All 19 service files | Replace raw `db.prepare()` calls with repo function calls. Remove `getDb` import when fully migrated. |
| `server/index.js` (or route files) | Replace 12 inline SQL queries with repo calls |
| `gateService.js`, `taskService.js`, `impactService.js`, `taskResetService.js`, `orchestratorService.js` | Remove local `logAudit` copies — import from `repos/auditRepo.js` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] All CRUD operations work for every entity (projects, tasks, briefs, deliverables, sessions, canvas items, ideas, impact assessments)
- [ ] Pipeline execution works end-to-end (reads/writes pipeline_runs, tasks, attempts, deliverables)
- [ ] Dashboard stats/approvals/activity load correctly
- [ ] Project analytics load correctly
- [ ] Audit log entries created for all audited operations
- [ ] Cost calculation aggregation works correctly
- [ ] No raw `db.prepare()` calls remain in service files (excluding repos)
- [ ] No duplicate `logAudit` implementations remain
- [ ] `SELECT * FROM projects WHERE id = ?` appears only in `projectRepo.js`
- [ ] `SELECT * FROM tasks WHERE id = ?` appears only in `taskRepo.js`

## Notes
- This is the largest single refactor in the tracker. It touches every service file. Execute incrementally — one repo at a time, validated before moving to the next.
- Recommended order: `auditRepo` (smallest, most duplicated) → `projectRepo` (most impactful) → `taskRepo` → `briefRepo` → `pipelineRepo` → `deliverableRepo` → `attemptRepo` → remaining repos.
- The repos do NOT replace `taskService.js` or `projectService.js`. Services contain business logic (validation, state machine transitions, side effects). Repos contain only SQL queries. The call chain is: route → service → repo → db.
- `taskService.createTask` should be the only way to create tasks. But currently 5 services bypass it with raw INSERT (audit Section 6.3). R13 addresses this separately — the repo layer should NOT provide a `taskRepo.create()` that bypasses `taskService`. Instead, `taskService.createTask` should internally call `taskRepo.create()`.
- For queries that include JOINs or complex aggregations (e.g., `getProjectAnalytics` with ~8 queries), keep the SQL in the repo but expose it as a single function. Don't try to compose from simpler repo queries — that would add latency.
- Transactions: some service functions use `db.transaction()` (e.g., `applyCanvasItems`, `returnToIdeas`). The repo functions should accept an optional `db` parameter to participate in caller-managed transactions:
  ```js
  export function deleteByProjectId(projectId, db = getDb()) {
    db.prepare('DELETE FROM tasks WHERE project_id = ?').run(projectId)
  }
  ```
- `dataLayer.js` is NOT affected by this refactor — it handles file-based config, not SQL. It may be renamed in R12 to `configStore.js`.
