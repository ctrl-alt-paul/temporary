# R29: Split Backend index.js into Route Files

**Phase:** 3
**Effort:** L
**Risk:** High
**Dependencies:** R11
**Blocked by:** None
**Unblocks:** R30, R31, R32, R33, R34, R37, R38

## Current State
- File(s): `server/index.js` (2,449 lines, 159 routes)
- Violations: Single monolithic file containing all HTTP routing (159 routes in one `if/else if` chain), 13 helper functions (~300 lines) mixed into the route file, 12 inline SQL queries across 9 route handlers, WebSocket/PTY multiplexing, no router abstraction, no middleware pipeline, manual regex-based URL parameter extraction, `readBody()` and `sendCors()` called per-route instead of as middleware

## What To Do

### Step 1: Create a lightweight router utility

1. Create `server/router.js` (~80 lines) that provides:
   - `router.get(pattern, handler)`, `.post()`, `.put()`, `.patch()`, `.delete()` registration
   - Named parameter extraction from URL patterns (e.g., `/api/tasks/:id` extracts `req.params.id`) to replace the current manual regex matching
   - `router.handle(req, res)` method that matches incoming requests against registered routes
   - Built-in `readBody()` as `req.body` (lines 312-327 of current index.js)
   - Built-in CORS preflight handling (lines 351-359) and `sendCors()` response helper (lines 329-337)
   - Global error wrapper: each handler wrapped in try/catch that returns 500 on unhandled error (replaces lines 2124-2127)

### Step 2: Extract 13 helper functions to services

Extract the following from `server/index.js` into new service files:

**To `server/services/memoryService.js` (new file):**
2. Move `qmdCmd()` (lines 68-72)
3. Move `resolveWorkspacePath()` (lines 75-84)
4. Move `parseQmdStatus()` (lines 87-120)
5. Move `parseQmdSearch()` (lines 123-143)
6. Move `listMemoryFiles()` (lines 146-183)

**To `server/services/devopsService.js` (new file):**
7. Move `systemctlUser()` (lines 210-225)
8. Move `parseServiceState()` (lines 228-235)
9. Move `isServiceEnabled()` (lines 239-250)
10. Move `setServiceAutoStart()` (lines 253-265)
11. Move `getServiceLogs()` (lines 267-277)
12. Move `getGitStatus()` (lines 280-309)

**To `server/services/dexReviewService.js` (new file):**
13. Move `buildDexReviewPrompt()` (lines 2342-2410)
14. Move `parseDexReviewResponse()` (lines 2412-2444)

### Step 3: Extract inline SQL from 9 route handlers into services

15. **Chat drafts** (lines 391-407): Move `SELECT draft_text FROM chat_drafts` (line 392) and `INSERT INTO chat_drafts ... ON CONFLICT DO UPDATE` / `DELETE` (lines 401-402) into a new `server/services/chatDraftService.js` with `getDraft(key)` and `saveDraft(key, text)` methods
16. **Project chat model** (lines 888-899): Move `SELECT chat_model, default_model FROM projects` (line 889) and `UPDATE projects SET chat_model = ?` (lines 897-898) into `projectChatService.getChatModel(projectId)` and `projectChatService.setChatModel(projectId, model)`
17. **Dex review** (lines 1260-1307): Move `SELECT content_json FROM briefs` (line 1277) and `SELECT ... FROM task_run_attempts` (lines 1278-1287) into `dexReviewService.runDexReview(projectId)`
18. **Task attempts** (lines 1311-1317): Move `SELECT ... FROM task_run_attempts` (lines 1313-1316) into `taskService.getTaskAttempts(taskId)`
19. **Task run validation** (lines 1765-1795): Move 3 validation queries (pipeline_runs check at line 1771, tasks in_progress at line 1775, preceding tasks at line 1783) into `taskRunnerService.validateTaskRun(taskId)`
20. **Pipeline start validation** (lines 1809-1828): Move 2 validation queries (pipeline_runs at line 1816, tasks in_progress at line 1818) into `taskRunnerService.validatePipelineStart(projectId)`
21. **Pipeline runs** (lines 1864-1871): Move `SELECT ... FROM pipeline_runs` (lines 1865-1869) + JSON parse into `taskRunnerService.getPipelineRuns(projectId)`

### Step 4: Extract fat route handlers

22. **`POST /api/project-chat/:id/stream`** (lines 923-1121, 199 lines): Extract into `server/routes/projectChat.js` as a dedicated handler function `handleProjectChatStream(req, res)`. Keep SSE setup, CLI spawn, session management, canvas ops, and message storage together in the handler but call through to `projectChatService` and `cliEngineService`
23. **`GET /api/costs/credits`** (lines 2069-2121, 53 lines): Move the 4 parallel calls + response shaping into `costService.getCreditsOverview()`
24. **`GET /preview/:projectId/*`** (lines 2132-2178, 47 lines): Extract to `server/routes/preview.js` with the inline static file server + MIME logic

### Step 5: Create 25 route files

25. Create the `server/routes/` directory and the following files, each importing its service dependencies and registering routes with the router:

| Route File | Routes | Source Lines | Service Imports |
|-----------|--------|-------------|-----------------|
| `routes/health.js` | 1 | 368-369 | none |
| `routes/psLogs.js` | 1 | 373-388 | (inline journalctl or logsService) |
| `routes/chatDrafts.js` | 2 | 391-407 | `chatDraftService` |
| `routes/models.js` | 1 | 408-423 | `cliEngineService` |
| `routes/prompts.js` | 4 | 424-444 | `dataLayer` |
| `routes/appState.js` | 2 | 446-453 | `dataLayer` |
| `routes/devops.js` | 4 | 456-511 | `devopsService` |
| `routes/memory.js` | 6 | 513-593 | `memoryService` |
| `routes/ideas.js` | 17 | 597-723 | `ideasService`, `canvasExtractor` |
| `routes/projectChat.js` | 24 | 726-968 + 923-1121 | `projectChatService`, `projectChatExtractor`, `cliEngineService` |
| `routes/dashboard.js` | 3 | 1125-1139 | `projectService` |
| `routes/pipeline.js` | 20 | 1143-1362 | `projectService`, `stageSettingsService`, `dexReviewService` |
| `routes/tasks.js` | 9 | 1311-1666 | `taskService`, `cliEngineService` |
| `routes/orchestrator.js` | 5 | 1365-1459 | `orchestratorService` |
| `routes/deliverables.js` | 4 | 1400-1448 | `orchestratorService`, `projectService` |
| `routes/validation.js` | 2 | 1463-1483 | `validationService` |
| `routes/engineering.js` | 5 | 1487-1534 | `orchestratorService` |
| `routes/impact.js` | 9 | 1538-1606 | `impactService` |
| `routes/gates.js` | 8 | 1670-1726 | `gateService` |
| `routes/departments.js` | 5 | 1730-1760 | `departmentService` |
| `routes/taskRunner.js` | 8 | 1765-1888 | `taskRunnerService`, `qaBugRoutingService` |
| `routes/github.js` | 6 | 1892-1933 | `githubService` |
| `routes/import.js` | 5 | 1937-2015 | `importService` |
| `routes/manualWork.js` | 6 | 2019-2064 | `manualWorkService` |
| `routes/costs.js` | 1 | 2069-2121 | `costService` |
| `routes/preview.js` | 1 | 2132-2178 | none (inline fs) |

26. Each route file exports a function `register(router)` that calls `router.get()`, `router.post()`, etc. Example structure:
    ```js
    const ideasService = require('../services/ideasService');
    module.exports = function register(router) {
      router.get('/api/ideas', async (req, res) => { ... });
      router.post('/api/ideas', async (req, res) => { ... });
      // ...
    };
    ```

### Step 6: Create WebSocket module

27. Extract WebSocket handling (lines 2186-2337) into `server/ws/gateway.js`:
    - `/gateway-ws` upgrade handler
    - PTY terminal multiplexing logic
    - `terminalService` integration
    - Export a `handleUpgrade(server)` function called from the slimmed-down `index.js`

### Step 7: Slim down index.js

28. Reduce `server/index.js` to ~60 lines:
    - Import `router.js` and create router instance
    - Import all 25 route files and call `register(router)` for each
    - Create `http.createServer((req, res) => router.handle(req, res))`
    - Import `ws/gateway.js` and call `handleUpgrade(server)`
    - Bind to port 9091 (lines 2446-2449)
    - Keep constants `DB_PATH`, `WORKSPACE`, `QMD_BIN` (lines 42-67) — move to `server/config.js` or keep inline

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/router.js` | Lightweight HTTP router with named params, body parsing, CORS | ~80 |
| `server/config.js` | Constants: DB_PATH, WORKSPACE, QMD_BIN, etc. | ~30 |
| `server/services/memoryService.js` | qmdCmd, resolveWorkspacePath, parseQmdStatus, parseQmdSearch, listMemoryFiles | ~120 |
| `server/services/devopsService.js` | systemctlUser, parseServiceState, isServiceEnabled, setServiceAutoStart, getServiceLogs, getGitStatus | ~110 |
| `server/services/dexReviewService.js` | buildDexReviewPrompt, parseDexReviewResponse, runDexReview | ~120 |
| `server/services/chatDraftService.js` | getDraft, saveDraft | ~30 |
| `server/ws/gateway.js` | WebSocket upgrade handler, PTY multiplexing | ~160 |
| `server/routes/health.js` | GET /api/health | ~15 |
| `server/routes/psLogs.js` | GET /api/ps-logs | ~25 |
| `server/routes/chatDrafts.js` | Chat draft CRUD | ~30 |
| `server/routes/models.js` | GET /api/models | ~25 |
| `server/routes/prompts.js` | Prompt CRUD | ~35 |
| `server/routes/appState.js` | App state get/put | ~20 |
| `server/routes/devops.js` | DevOps project routes | ~80 |
| `server/routes/memory.js` | Memory status/search/files | ~100 |
| `server/routes/ideas.js` | Ideas Lab + briefs | ~150 |
| `server/routes/projectChat.js` | Project Chat (24 routes incl. stream) | ~350 |
| `server/routes/dashboard.js` | Dashboard stats/approvals/activity | ~25 |
| `server/routes/pipeline.js` | Pipeline/project CRUD | ~250 |
| `server/routes/tasks.js` | Task CRUD + transitions | ~80 |
| `server/routes/orchestrator.js` | Task prompt/generation/costs | ~50 |
| `server/routes/deliverables.js` | Deliverable CRUD + review | ~70 |
| `server/routes/validation.js` | Validation run/files | ~30 |
| `server/routes/engineering.js` | Engineering completion/approve/reject/scaffold | ~50 |
| `server/routes/impact.js` | Impact assessment CRUD | ~80 |
| `server/routes/gates.js` | Gate validate/request/approve/reject/advance | ~80 |
| `server/routes/departments.js` | Department CRUD + playbook | ~45 |
| `server/routes/taskRunner.js` | Task run/abort, pipeline start/cancel/status, SSE events | ~120 |
| `server/routes/github.js` | GitHub create/link/disconnect/push | ~50 |
| `server/routes/import.js` | Import check/scan/github/local | ~80 |
| `server/routes/manualWork.js` | Manual work detect/sync/check/claim/unclaim/complete | ~60 |
| `server/routes/costs.js` | GET /api/costs/credits | ~60 |
| `server/routes/preview.js` | GET /preview/:projectId/* static file serving | ~55 |

## Files Modified
| File | Change |
|------|--------|
| `server/index.js` | Reduced from 2,449 lines to ~60 lines: router setup, route registration, server listen |
| `server/services/costService.js` | Add `getCreditsOverview()` method (absorbs 53-line handler from index.js lines 2069-2121) |
| `server/services/projectChatService.js` | Add `getChatModel(projectId)` and `setChatModel(projectId, model)` methods |
| `server/services/taskService.js` | Add `getTaskAttempts(taskId)` method |
| `server/services/taskRunnerService.js` | Add `validateTaskRun(taskId)`, `validatePipelineStart(projectId)`, `getPipelineRuns(projectId)` methods |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] All 159 routes respond identically to before (same status codes, same response bodies)
- [ ] WebSocket `/gateway-ws` upgrade still works (terminal multiplexing)
- [ ] SSE `/api/pipeline/events` stream still works
- [ ] `POST /api/project-chat/:id/stream` SSE streaming still works end-to-end
- [ ] Static preview serving at `/preview/:projectId/*` still works
- [ ] CORS preflight (OPTIONS) returns 204 for all `/api/` paths
- [ ] Named URL parameters extract correctly (test with `:id`, `:slug`, `:sid`, `:itemId`, `:key`, `:model`)
- [ ] Body parsing works for POST/PUT/PATCH routes
- [ ] 404 fallback still returns for unmatched routes
- [ ] Global error handler returns 500 with error message on unhandled exceptions

## Notes
- The router does NOT need to be Express. A simple ~80-line module with a Map of `method+pattern` -> handler is sufficient. The key requirement is named parameter extraction (replacing the current manual `url.split('/')` approach throughout).
- `routes/projectChat.js` is the largest route file (~350 lines) because of the 199-line `POST /stream` handler. This is acceptable for now; the handler logic will be further cleaned up in R34 when `projectChatService` is split.
- The `POST /api/pipeline/projects/:id/dex-review` route (lines 1260-1307) has 48 lines of inline business logic including 2 SQL queries, prompt building, and a gateway HTTP call. All of this moves into `dexReviewService.runDexReview()` so the route handler becomes a thin wrapper.
- `readBody()` and `sendCors()` are consumed by every route. They must be integrated into the router as middleware/helpers, not left as standalone functions that each route file re-imports.
- The constants at lines 42-67 (`DB_PATH`, `WORKSPACE`, `QMD_BIN`, etc.) are used by multiple helper functions that move to new services. Extract to `server/config.js` so both services and routes can import them.
- Watch for the `POST /api/project-chat/:id/stream` handler (lines 923-1121) which uses SSE response format. It writes headers directly and streams events. The router must not interfere with this (no automatic `res.end()` after handler returns).
- The two SSE setup blocks (lines 979-983 for project chat stream, lines 1880-1884 for pipeline events) are identical boilerplate. Consider extracting to a `utils/sse.js` helper during this refactor or leaving for a later pass.
