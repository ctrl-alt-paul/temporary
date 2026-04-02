# R31: Split Backend projectService.js

**Phase:** 3
**Effort:** L
**Risk:** High
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R37

## Current State
- File(s): `server/services/projectService.js` (1,458 lines, 36 exported functions, 5 internal functions)
- Violations: Single file handling project CRUD, git operations (~220 lines), file browsing (~150 lines), INDEX.md generation (~225 lines), analytics (~175 lines), dashboard aggregation (~100 lines), brief formatting, design doc saving, systemd service management, project reviews. Queries 11 different database tables directly with ~35 raw SQL queries. `returnToIdeas` and `deleteProject` share near-identical systemd cleanup + disk cleanup + DB transaction logic. `getBuildEngine`/`setBuildEngine`/`getExecutionSettings`/`updateExecutionSettings` are in `stageSettingsService` but operate on the `projects` table.

## What To Do

### Step 1: Extract git operations to `server/utils/git.js`

1. Create `server/utils/git.js` as a shared git utility (will also be used by `cliEngineService` in R33)
2. Move from `projectService.js`:
   - `gitInit` (lines 429-470, ~42 lines) — initializes git repo, creates .gitignore, initial commit
   - `gitCommitAll` (lines 472-496, ~25 lines) — stages all + commits with message
   - `gitCommitGate` (lines 498-525, ~28 lines) — commits with gate-specific message
   - `gitCreateBranch` (lines 527-552, ~26 lines) — creates and checks out branch
   - `getGitLog` (lines 1178-1210, ~33 lines) — returns git log for a project
   - `getLatestGitCommit` (lines 1212-1232, ~21 lines) — returns latest commit info
   - `getGitDiff` (lines 1234-1249, ~16 lines) — returns diff between commits
3. All functions take `projectPath` as first argument (they currently resolve it internally via `resolveProjectPath`). Adjust callers to pass the resolved path.
4. Export all functions from `server/utils/git.js`
5. Update `projectService.js` to import from `../utils/git`:
   ```js
   const { gitInit, gitCommitAll, gitCommitGate, gitCreateBranch, getGitLog, getLatestGitCommit, getGitDiff } = require('../utils/git');
   ```

### Step 2: Extract file browser to `server/services/fileBrowserService.js`

6. Create `server/services/fileBrowserService.js`
7. Move from `projectService.js`:
   - `resolveProjectPath` (lines 384-423, ~40 lines) — resolves project ID to filesystem path with validation
   - `getProjectFileTree` (lines 647-719, ~73 lines) — recursive directory listing with ignore patterns
   - `getProjectFileContent` (lines 721-755, ~35 lines) — reads file content with size limits
8. `resolveProjectPath` is used by many functions in projectService. After extracting, import it back:
   ```js
   const { resolveProjectPath, getProjectFileTree, getProjectFileContent } = require('./fileBrowserService');
   ```
9. Re-export `resolveProjectPath` from `projectService.js` for backward compatibility with any callers:
   ```js
   module.exports.resolveProjectPath = resolveProjectPath;
   ```

### Step 3: Extract INDEX.md generation to `server/services/indexService.js`

10. Create `server/services/indexService.js`
11. Move from `projectService.js`:
    - `updateProjectIndex` (lines 757-927, ~171 lines) — generates INDEX.md from project state (tasks, deliverables, brief, stage)
    - `describeFile` (lines 765-822, ~58 lines) — generates description of a file for INDEX using LLM or heuristics (internal helper called by `updateProjectIndex`)
12. These functions depend on:
    - `resolveProjectPath` — import from `fileBrowserService`
    - `getDb()` — for reading tasks, deliverables, briefs
    - `formatBriefAsMarkdown` (lines 559-606) — keep in projectService or extract to a brief utility
13. Import dependencies:
    ```js
    const { resolveProjectPath } = require('./fileBrowserService');
    const { getDb } = require('../db/sqlite');
    ```
14. Export: `updateProjectIndex`, `describeFile`

### Step 4: Extract analytics to `server/services/analyticsService.js`

15. Create `server/services/analyticsService.js`
16. Move from `projectService.js`:
    - `getProjectAnalytics` (lines 1251-1425, 170 lines) — complex SQL aggregation for project analytics: task counts by stage/status, cost summaries, timeline data, deliverable stats
17. This function has ~8 SQL queries against `tasks`, `task_run_attempts`, `task_deliverables`, `pipeline_runs`, `projects`. Move all queries with the function.
18. Import: `const { getDb } = require('../db/sqlite');`
19. Export: `getProjectAnalytics`

### Step 5: Extract dashboard aggregation to `server/services/dashboardService.js`

20. Create `server/services/dashboardService.js`
21. Move from `projectService.js`:
    - `getDashboardStats` (lines 234-254, ~21 lines) — aggregate project counts by stage
    - `getPendingApprovals` (lines 256-268, ~13 lines) — projects awaiting gate approval
    - `getRecentActivity` (lines 285-336, ~52 lines) — cross-entity recent activity feed
22. Import: `const { getDb } = require('../db/sqlite');`
23. Export: `getDashboardStats`, `getPendingApprovals`, `getRecentActivity`
24. Update route files (or `index.js`) to import from `dashboardService` instead of `projectService`:
    ```js
    // routes/dashboard.js
    const dashboardService = require('../services/dashboardService');
    ```

### Step 6: DRY `returnToIdeas` and `deleteProject`

25. Both `returnToIdeas` (lines 990-1053, 64 lines) and `deleteProject` (lines 1108-1171, 64 lines) share this near-identical pattern:
    - Check project exists (SQL)
    - Stop systemd service (`execSync('systemctl --user stop ps-project-...')`) (lines 998-1017 / 1122-1139)
    - Disable systemd service
    - Remove systemd unit file
    - DB transaction: delete tasks, delete deliverables, delete attempts, delete pipeline runs, update/delete project record
    - Remove project directory from disk (`rm -rf`)
26. Extract a shared internal helper `cleanupProject(projectId, options)` (~40 lines):
    ```js
    async function cleanupProject(projectId, { deleteFromDb = false, resetToIdea = false }) {
      // 1. Stop + disable + remove systemd service
      // 2. DB transaction: delete tasks, deliverables, attempts, pipeline_runs
      // 3. If deleteFromDb: DELETE FROM projects
      //    If resetToIdea: UPDATE projects SET stage = null, path = null, ...
      // 4. Remove project directory from disk
    }
    ```
27. Simplify `returnToIdeas` to: validate project, call `cleanupProject(id, { resetToIdea: true })`, restore idea status
28. Simplify `deleteProject` to: validate project, call `cleanupProject(id, { deleteFromDb: true })`

### Step 7: Move build engine / execution settings from stageSettingsService

29. In `server/services/stageSettingsService.js`, the following functions operate on the `projects` table (not `project_stage_settings`):
    - `getBuildEngine(projectId)` — `SELECT build_engine FROM projects WHERE id = ?`
    - `setBuildEngine(projectId, engine)` — `UPDATE projects SET build_engine = ? WHERE id = ?`
    - `getExecutionSettings(projectId)` — `SELECT default_model, auto_retry, ... FROM projects WHERE id = ?`
    - `updateExecutionSettings(projectId, settings)` — `UPDATE projects SET ... WHERE id = ?`
30. Move these 4 functions from `stageSettingsService.js` into `projectService.js`
31. Update imports in consuming files:
    - `server/index.js` (or `routes/pipeline.js`): lines 1206-1233 currently call `stageSettings.getBuildEngine()` etc. — update to call `projects.getBuildEngine()`
    - `server/services/taskRunnerService.js`: if it imports `getBuildEngine` from stageSettingsService, update the import

### Step 8: Extract project reviews

32. Move `getProjectReview` (lines 1427-1458, ~32 lines) — keep in `projectService.js` (it's small and closely related to project data) OR move to `analyticsService.js` since it aggregates review/quality data. Decision: keep in `projectService.js` since it's under 50 lines.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/utils/git.js` | Shared git operations: init, commit, branch, log, diff | ~190 |
| `server/services/fileBrowserService.js` | resolveProjectPath, getProjectFileTree, getProjectFileContent | ~150 |
| `server/services/indexService.js` | updateProjectIndex, describeFile (INDEX.md generation) | ~230 |
| `server/services/analyticsService.js` | getProjectAnalytics | ~180 |
| `server/services/dashboardService.js` | getDashboardStats, getPendingApprovals, getRecentActivity | ~90 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/projectService.js` | Remove ~865 lines (git ops, file browser, INDEX generation, analytics, dashboard). Add `cleanupProject` shared helper. Add `getBuildEngine`, `setBuildEngine`, `getExecutionSettings`, `updateExecutionSettings` from stageSettingsService. Import `resolveProjectPath` from fileBrowserService and re-export. Target: ~650 lines. |
| `server/services/stageSettingsService.js` | Remove `getBuildEngine`, `setBuildEngine`, `getExecutionSettings`, `updateExecutionSettings` (~60 lines). Target: ~274 lines. |
| `server/index.js` (or `server/routes/pipeline.js`) | Update imports: `getBuildEngine`/`setBuildEngine` from `projectService` instead of `stageSettingsService`. Import `dashboardService` for dashboard routes. Import `fileBrowserService` for file tree/content routes. Import `analyticsService` for analytics route. |
| `server/index.js` (or `server/routes/deliverables.js`) | Update import for `updateProjectIndex` from `indexService` (lines 1433-1441 call it after deliverable review) |
| `server/services/gateService.js` | Update git imports: `gitCommitGate` from `../utils/git` instead of `projectService` |
| `server/services/orchestratorService.js` | Update imports if it calls `resolveProjectPath` or git functions |
| `server/services/validationService.js` | If it uses `resolveProjectPath`, update import from `fileBrowserService` |
| `server/services/importService.js` | If it uses `resolveProjectPath`, update import from `fileBrowserService` |
| `server/services/cliEngineService.js` | If it uses project path resolution, update import |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Project creation from brief works end-to-end (`POST /api/pipeline/projects`)
- [ ] Project file tree loads correctly (`GET /api/pipeline/projects/:id/files`)
- [ ] Project file content loads correctly (`GET /api/pipeline/projects/:id/file-content`)
- [ ] INDEX.md generation works after deliverable review
- [ ] Project analytics load correctly (`GET /api/pipeline/projects/:id/analytics`)
- [ ] Dashboard stats/approvals/activity load correctly
- [ ] Return-to-ideas works (`POST /api/pipeline/projects/:id/return-to-ideas`) — systemd cleanup, DB cleanup, disk cleanup
- [ ] Delete project works (`DELETE /api/pipeline/projects/:id/delete`) — same cleanup flow
- [ ] Build engine get/set works (`GET/PUT /api/pipeline/projects/:id/build-engine`)
- [ ] Execution settings get/set works (`GET/PUT /api/pipeline/projects/:id/execution-settings`)
- [ ] Git init on brief approval works (creates repo, .gitignore, initial commit)
- [ ] Gate advancement git commits work (`gitCommitGate` called from gateService)
- [ ] `resolveProjectPath` backward compatibility — any file importing from `projectService` still works

## Notes
- `resolveProjectPath` (lines 384-423) is the most widely-used function being moved. It's called by almost every function in `projectService.js` and potentially by other services. The re-export from `projectService` ensures backward compatibility, but new code should import from `fileBrowserService` directly.
- `server/utils/git.js` will be shared between `projectService`, `gateService`, and later `cliEngineService` (R33 moves its git operations here too). Design the API to take `projectPath` as first argument, not `projectId` — callers resolve the path themselves.
- `formatBriefAsMarkdown` (lines 559-606) is used by `updateProjectIndex` and by `createProjectFromBrief`. Keep it in `projectService.js` for now. If it's needed by `indexService`, pass the formatted markdown as an argument rather than creating a circular dependency.
- The `cleanupProject` shared helper replaces ~50 lines of duplicated code between `returnToIdeas` and `deleteProject`. The key difference between them is: `returnToIdeas` keeps the project record (sets stage=null, clears path) while `deleteProject` removes the project record entirely. The shared helper should accept a flag to distinguish.
- `getProjectAnalytics` (170 lines) is the largest function being extracted. It contains ~8 SQL queries and complex aggregation logic. Move it as-is; do not attempt to refactor the SQL in this ticket.
- The dashboard functions (`getDashboardStats`, `getPendingApprovals`, `getRecentActivity`) query across multiple tables (projects, tasks, audit_log). They're read-only aggregation queries, making them safe to extract without risk of transaction issues.
- `getProjectReview` (lines 1427-1458) queries `project_reviews` table. It's small (32 lines) and tightly coupled to project data, so it stays in `projectService.js`.
