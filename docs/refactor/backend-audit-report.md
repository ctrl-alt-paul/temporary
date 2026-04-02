# Backend Audit Report — Project Studio Server

**Generated:** 2026-04-02
**Scope:** `server/` directory — 29 `.js` files, 17,427 total lines of code

---

## 1. File Size Violations

| # | File Path | Lines | Flag |
|---|-----------|-------|------|
| 1 | `index.js` | 2,449 | :red_circle: |
| 2 | `services/taskRunnerService.js` | 2,103 | :red_circle: |
| 3 | `services/projectService.js` | 1,458 | :red_circle: |
| 4 | `services/orchestratorService.js` | 1,442 | :red_circle: |
| 5 | `services/cliEngineService.js` | 1,151 | :red_circle: |
| 6 | `services/projectChatService.js` | 1,080 | :red_circle: |
| 7 | `services/validationService.js` | 769 | :red_circle: |
| 8 | `services/importService.js` | 538 | :yellow_circle: |
| 9 | `services/qaBugRoutingService.js` | 533 | :yellow_circle: |
| 10 | `services/gateService.js` | 480 | :yellow_circle: |
| 11 | `services/manualWorkService.js` | 402 | :yellow_circle: |
| 12 | `services/githubService.js` | 375 | :white_check_mark: |
| 13 | `services/costService.js` | 353 | :white_check_mark: |
| 14 | `services/ideasService.js` | 345 | :white_check_mark: |
| 15 | `services/impactService.js` | 339 | :white_check_mark: |
| 16 | `services/stageSettingsService.js` | 334 | :white_check_mark: |
| 17 | `services/taskService.js` | 293 | :white_check_mark: |
| 18 | `services/serviceConfigService.js` | 262 | :white_check_mark: |
| 19 | `services/projectChatExtractor.js` | 242 | :white_check_mark: |
| 20 | `services/taskResetService.js` | 207 | :white_check_mark: |
| 21 | `dataLayer.js` | 141 | :white_check_mark: |
| 22 | `services/canvasExtractor.js` | 127 | :white_check_mark: |
| 23 | `services/gatewayHttpClient.js` | 119 | :white_check_mark: |
| 24 | `services/gatewayWsUtil.js` | 112 | :white_check_mark: |
| 25 | `services/departmentService.js` | 110 | :white_check_mark: |
| 26 | `services/portService.js` | 93 | :white_check_mark: |
| 27 | `deviceIdentity.js` | 89 | :white_check_mark: |
| 28 | `db/sqlite.js` | 86 | :white_check_mark: |
| 29 | `services/terminalService.js` | 60 | :white_check_mark: |

**Summary:** 7 files over 700-line hard cap (total: 10,452 lines — 60% of the codebase). 4 files over 400-line target. 18 files under 400.

---

## 2. Route File Analysis (`index.js`)

### 2.1 File Structure

| Section | Lines | Description |
|---------|-------|-------------|
| Imports | 1–41 | 30+ imports from services, Node built-ins, libraries |
| Constants & Config | 42–67 | DB_PATH, WORKSPACE, QMD_BIN, etc. |
| Helper Functions | 68–337 | `qmdCmd`, `resolveWorkspacePath`, `parseQmdStatus`, `parseQmdSearch`, `listMemoryFiles`, `systemctlUser`, `parseServiceState`, `isServiceEnabled`, `setServiceAutoStart`, `getServiceLogs`, `getGitStatus`, `readBody`, `sendCors` |
| HTTP Server + Routes | 342–2184 | Single `http.createServer` callback with all routes |
| WebSocket Handling | 2186–2337 | `/gateway-ws` upgrade + PTY terminal multiplexing |
| Dex Review Helpers | 2340–2444 | `buildDexReviewPrompt`, `parseDexReviewResponse` |
| Server Listen | 2446–2449 | Binds to port 9091 |

### 2.2 Route Count by Method

| Method | Count |
|--------|-------|
| GET | 62 |
| POST | 68 |
| PUT | 12 |
| PATCH | 11 |
| DELETE | 6 |
| **Total** | **159** |

### 2.3 Middleware Patterns

- **CORS preflight** (lines 351–359): `OPTIONS` returns 204 with CORS headers for any `/api/` path
- **CORS response headers** via `sendCors()` (lines 329–337): Applied on every response — not middleware, but a helper wrapping `res.writeHead` + `res.end`
- **Body parsing** via `readBody()` (lines 312–327): Manual JSON body reading; called per-route, not globally
- **Global error catch** (lines 2124–2127): Single `try/catch` wrapping all routes; logs and returns 500
- **404 fallback** (line 2123): `sendCors(res, 404, ...)` if no route matched
- **No authentication middleware** on any route
- **No rate limiting**
- **No request logging middleware**
- **No input validation middleware** — validation is ad-hoc per handler

### 2.4 All Route Handlers

#### A. Health / System (2 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/health` | 368–369 | No (trivial) | N/A | `routes/health.js` |
| GET | `/api/ps-logs` | 373–388 | **YES** — inline journalctl exec + regex | logsService | `routes/psLogs.js` |

#### B. Chat Drafts (2 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/chat-draft/:key` | 391–393 | **YES** — inline SQL | chatDraftService | `routes/chatDrafts.js` |
| PUT | `/api/chat-draft/:key` | 397–407 | **YES** — inline SQL INSERT/DELETE | chatDraftService | `routes/chatDrafts.js` |

#### C. Models (1 route)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/models` | 408–423 | **YES** — reads config, builds model list | modelService | `routes/models.js` |

#### D. Prompts (4 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/prompts` | 424–426 | No | `data.getPrompts()` | `routes/prompts.js` |
| PATCH | `/api/prompts/:id` | 428–433 | No | `data.updatePrompt()` | `routes/prompts.js` |
| POST | `/api/prompts` | 435–438 | No | `data.addPrompt()` | `routes/prompts.js` |
| DELETE | `/api/prompts/:id` | 440–444 | No | `data.deletePrompt()` | `routes/prompts.js` |

#### E. App State (2 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/app-state` | 446–448 | No | `data.getAppState()` | `routes/appState.js` |
| PUT | `/api/app-state` | 450–453 | No | `data.putAppState()` | `routes/appState.js` |

#### F. DevOps (4 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/devops/projects` | 456–477 | **YES** — DB query + fan-out to systemctl/git | devopsService | `routes/devops.js` |
| POST | `/api/devops/projects/:slug/action` | 479–491 | **Moderate** — orchestration | devopsService | `routes/devops.js` |
| GET | `/api/devops/projects/:slug/logs` | 493–498 | No (thin) | `getServiceLogs()` | `routes/devops.js` |
| POST | `/api/devops/projects/:slug/auto-start` | 502–511 | No (thin) | `setServiceAutoStart()` | `routes/devops.js` |

#### G. Memory (6 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/memory/status` | 513–520 | **YES** — inline exec + parse | memoryService | `routes/memory.js` |
| GET | `/api/memory/search` | 524–537 | **YES** — inline exec + parse | memoryService | `routes/memory.js` |
| GET | `/api/memory/files` | 541–543 | No | `listMemoryFiles()` | `routes/memory.js` |
| GET | `/api/memory/file` | 547–561 | **YES** — inline fs read + stat | memoryService | `routes/memory.js` |
| PUT | `/api/memory/file` | 564–582 | **YES** — inline path check + fs write | memoryService | `routes/memory.js` |
| POST | `/api/memory/reindex` | 585–593 | **YES** — inline double exec | memoryService | `routes/memory.js` |

#### H. Ideas Lab (14 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/ideas` | 597–598 | No | `ideas.listIdeas()` | `routes/ideas.js` |
| POST | `/api/ideas` | 601–605 | No | `ideas.createIdea()` | `routes/ideas.js` |
| GET | `/api/ideas/:id` | 608–614 | No | `ideas.*` | `routes/ideas.js` |
| PATCH | `/api/ideas/:id` | 617–621 | No | `ideas.updateIdea()` | `routes/ideas.js` |
| DELETE | `/api/ideas/:id` | 624–626 | No | `ideas.deleteIdea()` | `routes/ideas.js` |
| GET | `/api/ideas/:id/messages` | 629–630 | No | `ideas.getMessages()` | `routes/ideas.js` |
| POST | `/api/ideas/:id/messages` | 633–639 | No | `ideas.addMessage()` | `routes/ideas.js` |
| GET | `/api/ideas/:id/canvas` | 642–643 | No | `ideas.getCanvasState()` | `routes/ideas.js` |
| POST | `/api/ideas/:id/canvas` | 646–662 | No | `ideas.addCanvasItem()` | `routes/ideas.js` |
| PATCH | `/api/ideas/:id/canvas/:itemId` | 665–669 | No | `ideas.updateCanvasItem()` | `routes/ideas.js` |
| DELETE | `/api/ideas/:id/canvas/:itemId` | 672–674 | No | `ideas.deleteCanvasItem()` | `routes/ideas.js` |
| GET | `/api/ideas/:id/prompt-state` | 677–682 | No | `ideas.*` + builder | `routes/ideas.js` |
| POST | `/api/ideas/parse-extractions` | 685–689 | No | `parseCanvasExtractions()` | `routes/ideas.js` |
| POST | `/api/ideas/:id/brief` | 692–698 | No | `ideas.generateBrief()` | `routes/ideas.js` |

#### I. Briefs (3 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/briefs/:id` | 701–704 | No | `ideas.getBrief()` | `routes/ideas.js` |
| POST | `/api/briefs/:id/retract` | 707–713 | No | `ideas.retractBrief()` | `routes/ideas.js` |
| POST | `/api/briefs/:id/approve` | 716–723 | **Moderate** — async `gitInit()` side-effect | `ideas.approveBrief()` | `routes/ideas.js` |

#### J. Project Chat (24 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/project-chat/:projectId` | 726–733 | No | `projectChat.getProjectChatData()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/messages` | 736–742 | No | `projectChat.addMessage()` | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/sessions` | 745–747 | No | `projectChat.listSessions()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/sessions` | 750–756 | No | `projectChat.createSession()` | `routes/projectChat.js` |
| PATCH | `/api/project-chat/:id/sessions/:sid` | 759–766 | No | `projectChat.updateSession()` | `routes/projectChat.js` |
| DELETE | `/api/project-chat/:id/sessions/:sid` | 769–775 | No | `projectChat.deleteSession()` | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/sessions/:sid/messages` | 778–781 | No | `projectChat.*` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/ensure-session` | 784–786 | No | `projectChat.ensureActiveSession()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/clear-assessment` | 789–791 | No | `projectChat.clearNeedsAssessment()` | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/prompt-state` | 794–800 | No | `projectChat.getPromptState()` | `routes/projectChat.js` |
| POST | `/api/project-chat/parse-extractions` | 803–807 | No | `parseProjectChatExtractions()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/canvas` | 810–822 | No | `projectChat.addCanvasItem()` | `routes/projectChat.js` |
| PATCH | `/api/project-chat/:id/canvas/:itemId` | 825–829 | No | `projectChat.updateCanvasItem()` | `routes/projectChat.js` |
| DELETE | `/api/project-chat/:id/canvas/:itemId` | 832–834 | No | `projectChat.deleteCanvasItem()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/apply` | 837–847 | No | `projectChat.applyCanvasItems()` | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/briefs` | 851–857 | No | `projectChat.getBriefVersions()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/briefs` | 860–871 | No | `projectChat.createBriefVersion()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/analyse` | 874–885 | No | `projectChat.analyseProject()` | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/chat-model` | 888–893 | **YES** — inline SQL | projectChatService | `routes/projectChat.js` |
| PUT | `/api/project-chat/:id/chat-model` | 895–899 | **YES** — inline SQL | projectChatService | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/sync-context` | 903–909 | No | `projectChat.getProjectContextRefresh()` | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/post-apply-context` | 913–919 | No | `projectChat.getPostApplyContext()` | `routes/projectChat.js` |
| POST | `/api/project-chat/:id/stream` | 923–1121 | **YES — 199 lines** | Extract to stream handler | `routes/projectChat.js` |
| GET | `/api/project-chat/:id/schema` | 957–968 | **Moderate** — inline fs read | projectChatService | `routes/projectChat.js` |

#### K. Dashboard (3 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/dashboard/stats` | 1125–1127 | No | `projects.getDashboardStats()` | `routes/dashboard.js` |
| GET | `/api/dashboard/approvals` | 1131–1133 | No | `projects.getPendingApprovals()` | `routes/dashboard.js` |
| GET | `/api/dashboard/activity` | 1137–1139 | No | `projects.getRecentActivity()` | `routes/dashboard.js` |

#### L. Pipeline / Projects (20 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/pipeline/projects` | 1143–1145 | No | `projects.listProjects()` | `routes/pipeline.js` |
| GET | `/api/pipeline/projects/:id` | 1149–1152 | No | `projects.getProjectWithDetails()` | `routes/pipeline.js` |
| GET | `/api/pipeline/projects/:id/files` | 1156–1159 | No | `projects.getProjectFileTree()` | `routes/pipeline.js` |
| GET | `/api/pipeline/projects/:id/file-content` | 1163–1168 | No | `projects.getProjectFileContent()` | `routes/pipeline.js` |
| POST | `/api/pipeline/projects` | 1172–1180 | No | `projects.createProjectFromBrief()` | `routes/pipeline.js` |
| PATCH | `/api/pipeline/projects/:id` | 1184–1188 | No | `projects.updateProject()` | `routes/pipeline.js` |
| GET | `/api/pipeline/projects/:id/stage-settings` | 1192–1194 | No | `stageSettings.getStageSettings()` | `routes/pipeline.js` |
| PUT | `/api/pipeline/projects/:id/stage-settings` | 1198–1201 | No | `stageSettings.updateStageSettings()` | `routes/pipeline.js` |
| GET | `/api/pipeline/projects/:id/build-engine` | 1206–1208 | No | `getBuildEngine()` | `routes/pipeline.js` |
| PUT | `/api/pipeline/projects/:id/build-engine` | 1212–1220 | No | `setBuildEngine()` | `routes/pipeline.js` |
| GET | `/api/pipeline/projects/:id/execution-settings` | 1224–1226 | No | `stageSettings.getExecutionSettings()` | `routes/pipeline.js` |
| PUT | `/api/pipeline/projects/:id/execution-settings` | 1230–1233 | No | `stageSettings.updateExecutionSettings()` | `routes/pipeline.js` |
| GET | `/api/engines/models` | 1237–1245 | **Moderate** — inline object | cliEngineService | `routes/engines.js` |
| GET | `/api/pipeline/projects/:id/analytics` | 1248–1250 | No | `projects.getProjectAnalytics()` | `routes/pipeline.js` |
| GET | `/api/pipeline/projects/:id/review` | 1254–1256 | No | `projects.getProjectReview()` | `routes/pipeline.js` |
| POST | `/api/pipeline/projects/:id/dex-review` | 1260–1307 | **YES — 48 lines** — inline SQL + prompt + gateway call | dexReviewService | `routes/pipeline.js` |
| POST | `/api/pipeline/projects/:id/return-to-ideas` | 1330–1333 | No | `projects.returnToIdeas()` | `routes/pipeline.js` |
| POST | `/api/pipeline/projects/:id/archive` | 1337–1340 | No | `projects.archiveProject()` | `routes/pipeline.js` |
| POST | `/api/pipeline/projects/:id/unarchive` | 1344–1347 | No | `projects.unarchiveProject()` | `routes/pipeline.js` |
| DELETE | `/api/pipeline/projects/:id/delete` | 1351–1354 | No | `projects.deleteProject()` | `routes/pipeline.js` |
| PUT | `/api/pipeline/projects/:id/published-url` | 1358–1362 | No | `projects.updatePublishedUrl()` | `routes/pipeline.js` |

#### M. Tasks (9 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/tasks/:id/attempts` | 1311–1317 | **YES** — inline SQL | taskService | `routes/tasks.js` |
| GET | `/api/tasks/:id/transcript` | 1321–1326 | No | `readTranscript()` | `routes/tasks.js` |
| GET | `/api/tasks` | 1610–1612 | No | `tasks.getKanbanData()` | `routes/tasks.js` |
| POST | `/api/tasks` | 1616–1623 | No | `tasks.createTask()` | `routes/tasks.js` |
| GET | `/api/tasks/:id` | 1627–1630 | No | `tasks.getTask()` | `routes/tasks.js` |
| PATCH | `/api/tasks/:id` | 1634–1638 | No | `tasks.updateTask()` | `routes/tasks.js` |
| POST | `/api/tasks/:id/reset` | 1642–1645 | No | `resetTask()` | `routes/tasks.js` |
| POST | `/api/tasks/:id/transition` | 1649–1656 | No | `tasks.transitionTask()` | `routes/tasks.js` |
| DELETE | `/api/tasks/:id` | 1660–1666 | No | `tasks.deleteTask()` | `routes/tasks.js` |

#### N. Orchestrator (5 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/orchestrator/task-prompt/:id` | 1365–1375 | **Moderate** — inline git init side-effect | `orchestrator.buildTaskPrompt()` | `routes/orchestrator.js` |
| GET | `/api/orchestrator/generate-prompt/:id` | 1379–1385 | No | `orchestrator.buildTaskGenerationPrompt()` | `routes/orchestrator.js` |
| POST | `/api/orchestrator/create-tasks` | 1389–1396 | No | `orchestrator.createTasksFromGeneration()` | `routes/orchestrator.js` |
| GET | `/api/orchestrator/costs/:id` | 1452–1453 | No | `orchestrator.getProjectCostSummary()` | `routes/orchestrator.js` |
| GET | `/api/orchestrator/pricing/:model` | 1457–1459 | No | `orchestrator.getModelPricing()` | `routes/orchestrator.js` |

#### O. Deliverables (4 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| POST | `/api/deliverables` | 1400–1407 | No | `orchestrator.createDeliverable()` | `routes/deliverables.js` |
| GET | `/api/deliverables/task/:id` | 1411–1413 | No | `orchestrator.getTaskDeliverable()` | `routes/deliverables.js` |
| GET | `/api/deliverables/project/:id` | 1417–1418 | No | `orchestrator.getProjectDeliverables()` | `routes/deliverables.js` |
| POST | `/api/deliverables/:id/review` | 1422–1448 | **YES — 27 lines** — inline git commit + INDEX update | deliverableReviewService | `routes/deliverables.js` |

#### P. Validation (2 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| POST | `/api/validation/run/:id` | 1463–1472 | No | `validation.validateTaskCompletion()` | `routes/validation.js` |
| GET | `/api/validation/files/:id` | 1475–1483 | No | `validation.getFileManifest()` | `routes/validation.js` |

#### Q. Engineering (5 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| POST | `/api/engineering/complete/:id` | 1487–1496 | No | `orchestrator.processEngineeringCompletion()` | `routes/engineering.js` |
| POST | `/api/engineering/approve/:id` | 1499–1505 | No | `orchestrator.approveEngineeringTask()` | `routes/engineering.js` |
| POST | `/api/engineering/reject-revert/:id` | 1508–1515 | No | `orchestrator.rejectEngineeringTaskWithRevert()` | `routes/engineering.js` |
| POST | `/api/engineering/reject-notes/:id` | 1518–1525 | No | `orchestrator.rejectEngineeringTaskWithNotes()` | `routes/engineering.js` |
| POST | `/api/engineering/scaffold/:id` | 1528–1534 | No | `orchestrator.setupProjectScaffolding()` | `routes/engineering.js` |

#### R. Impact (9 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/impact/staleness/:id` | 1538–1539 | No | `impact.checkBriefStaleness()` | `routes/impact.js` |
| POST | `/api/impact/assessments` | 1543–1550 | No | `impact.createAssessment()` | `routes/impact.js` |
| GET | `/api/impact/assessments/:id` | 1554–1557 | No | `impact.getAssessment()` | `routes/impact.js` |
| GET | `/api/impact/active/:id` | 1561–1563 | No | `impact.getActiveAssessment()` | `routes/impact.js` |
| POST | `/api/impact/assessments/status/:id` | 1567–1574 | No | `impact.updateAssessmentStatus()` | `routes/impact.js` |
| PATCH | `/api/impact/items/:id` | 1578–1581 | No | `impact.updateAssessmentItem()` | `routes/impact.js` |
| POST | `/api/impact/items/decide/:id` | 1585–1592 | No | `impact.decideOnItem()` | `routes/impact.js` |
| POST | `/api/impact/questions/:id` | 1596–1599 | No | `impact.addQuestion()` | `routes/impact.js` |
| POST | `/api/impact/questions/answer/:id` | 1603–1606 | No | `impact.answerQuestion()` | `routes/impact.js` |

#### S. Gates (8 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/gates/validate/:id` | 1670–1671 | No | `gates.validateAdvancement()` | `routes/gates.js` |
| POST | `/api/gates/request/:id` | 1675–1678 | No | `gates.requestAdvancement()` | `routes/gates.js` |
| POST | `/api/gates/approve/:id` | 1682–1685 | No | `gates.approveAdvancement()` | `routes/gates.js` |
| POST | `/api/gates/reject/:id` | 1689–1692 | No | `gates.rejectAdvancement()` | `routes/gates.js` |
| POST | `/api/gates/sendback/:id` | 1696–1699 | No | `gates.sendBack()` | `routes/gates.js` |
| POST | `/api/gates/advance/:id` | 1702–1717 | **Moderate** — inline phase doc + git side effects | gateService | `routes/gates.js` |
| GET | `/api/gates/pending` | 1720–1721 | No | `gates.getPendingGates()` | `routes/gates.js` |
| GET | `/api/gates/history/:id` | 1725–1726 | No | `gates.getGateHistory()` | `routes/gates.js` |

#### T. Departments (5 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/departments` | 1730–1731 | No | `departments.listDepartments()` | `routes/departments.js` |
| GET | `/api/departments/:id` | 1735–1739 | No | `departments.*` | `routes/departments.js` |
| PATCH | `/api/departments/:id` | 1743–1747 | No | `departments.updateDepartment()` | `routes/departments.js` |
| GET | `/api/departments/:id/playbook` | 1751–1753 | No | `departments.getPlaybook()` | `routes/departments.js` |
| PUT | `/api/departments/:id/playbook` | 1757–1760 | No | `departments.updatePlaybook()` | `routes/departments.js` |

#### U. Task Runner / Pipeline Execution (8 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| POST | `/api/tasks/:id/run` | 1765–1795 | **YES — 31 lines** — 3 inline validation SQL queries | taskRunnerService | `routes/taskRunner.js` |
| POST | `/api/tasks/:id/abort` | 1799–1805 | No | `taskRunner.abortTask()` | `routes/taskRunner.js` |
| POST | `/api/projects/:id/pipeline/start` | 1809–1828 | **YES** — inline SQL validation | taskRunnerService | `routes/taskRunner.js` |
| POST | `/api/projects/:id/pipeline/cancel` | 1832–1838 | No | `taskRunner.cancelPipeline()` | `routes/taskRunner.js` |
| GET | `/api/projects/:id/pipeline/status` | 1842–1844 | No | `taskRunner.getPipelineStatus()` | `routes/taskRunner.js` |
| GET/PUT | `/api/projects/:id/qa-routing` | 1848–1861 | No | `getQaBugRouting/setQaBugRouting` | `routes/taskRunner.js` |
| GET | `/api/projects/:id/pipeline/runs` | 1864–1871 | **YES** — inline SQL + JSON parse | taskRunnerService | `routes/taskRunner.js` |
| GET | `/api/pipeline/events` (SSE) | 1875–1888 | **Moderate** — SSE setup inline | taskRunnerService | `routes/taskRunner.js` |

#### V. GitHub (6 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| POST | `/api/github/create/:id` | 1892–1898 | No | `github.createGithubRepo()` | `routes/github.js` |
| POST | `/api/github/link/:id` | 1902–1909 | No | `github.linkGithubRepo()` | `routes/github.js` |
| POST | `/api/github/disconnect/:id` | 1913–1914 | No | `github.disconnectGithub()` | `routes/github.js` |
| POST | `/api/github/push/:id` | 1918–1920 | No | `github.pushToGithub()` | `routes/github.js` |
| POST | `/api/github/auto-push/:id` | 1924–1926 | No | `github.setGithubPushEnabled()` | `routes/github.js` |
| GET | `/api/github/branch/:id` | 1930–1933 | No | `github.*` | `routes/github.js` |

#### W. Import (5 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| POST | `/api/import/check-duplicate` | 1937–1939 | No | `importService.checkDuplicate()` | `routes/import.js` |
| POST | `/api/import/scan-github` | 1943–1965 | **YES — 23 lines** — inline slug + clone | importService | `routes/import.js` |
| POST | `/api/import/scan` | 1969–1977 | No | `importService.scanCodebase()` | `routes/import.js` |
| POST | `/api/import/github` | 1981–1996 | **Moderate** — inline flag setting | importService | `routes/import.js` |
| POST | `/api/import/local` | 2000–2015 | **Moderate** — inline flag setting | importService | `routes/import.js` |

#### X. Manual Work (6 routes)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/manual-work/detect/:id` | 2019–2021 | No | `manualWork.detectManualCommits()` | `routes/manualWork.js` |
| POST | `/api/manual-work/sync/:id` | 2025–2028 | **Moderate** | manualWork | `routes/manualWork.js` |
| GET | `/api/manual-work/check/:id` | 2032–2034 | No | `manualWork.checkUncommittedChanges()` | `routes/manualWork.js` |
| POST | `/api/tasks/:id/claim` | 2038–2044 | No | `manualWork.claimTask()` | `routes/manualWork.js` |
| POST | `/api/tasks/:id/unclaim` | 2048–2053 | No | `manualWork.unclaimTask()` | `routes/manualWork.js` |
| POST | `/api/tasks/:id/complete-manual` | 2058–2064 | No | `manualWork.completeManualTask()` | `routes/manualWork.js` |

#### Y. Costs (1 route)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/api/costs/credits` | 2069–2121 | **YES — 53 lines** — 4 parallel calls + response shaping | costService | `routes/costs.js` |

#### Z. Static Preview (1 non-API route)

| Method | Path | Lines | Has Business Logic? | Should Be In Service | Proposed Route File |
|--------|------|-------|---------------------|---------------------|-------------------|
| GET | `/preview/:projectId/*` | 2132–2178 | **YES — 47 lines** — file serving + MIME | staticPreviewService | `routes/preview.js` |

### 2.5 Inline SQL in Route Handlers

| Route | Line(s) | SQL |
|-------|---------|-----|
| GET `/api/chat-draft/:key` | 392 | `SELECT draft_text FROM chat_drafts` |
| PUT `/api/chat-draft/:key` | 401–402 | `INSERT INTO chat_drafts ... ON CONFLICT DO UPDATE` / `DELETE` |
| GET `/api/project-chat/:id/chat-model` | 889 | `SELECT chat_model, default_model FROM projects` |
| PUT `/api/project-chat/:id/chat-model` | 897–898 | `UPDATE projects SET chat_model = ?` |
| POST `/api/pipeline/projects/:id/dex-review` | 1277–1287 | `SELECT content_json FROM briefs` + `SELECT ... FROM task_run_attempts` |
| GET `/api/tasks/:id/attempts` | 1313–1316 | `SELECT ... FROM task_run_attempts` |
| POST `/api/tasks/:id/run` | 1771–1783 | 3 queries: pipeline_runs, tasks in_progress, preceding tasks |
| POST `/api/projects/:id/pipeline/start` | 1816–1818 | 2 queries: pipeline_runs, tasks in_progress |
| GET `/api/projects/:id/pipeline/runs` | 1865–1869 | `SELECT ... FROM pipeline_runs` |

**Total: 9 route handlers with inline SQL (12 distinct queries)**

### 2.6 Fat vs Thin Handler Summary

~120 of 159 handlers are thin (validate, call service, return). The fattest handlers:

| Priority | Route | Lines | Issue |
|----------|-------|-------|-------|
| P0 | `POST /api/project-chat/:id/stream` | ~199 (923–1121) | SSE streaming, CLI spawn, session management, canvas ops, message storage |
| P1 | `GET /api/costs/credits` | ~53 (2069–2121) | 4 parallel calls + heavy response shaping |
| P1 | `POST .../dex-review` | ~48 (1260–1307) | 2 SQL queries + prompt building + gateway call |
| P1 | `GET /preview/*` | ~47 (2132–2178) | Inline static file server |
| P2 | `POST /api/tasks/:id/run` | ~31 (1765–1795) | 3 inline validation SQL queries |
| P2 | `POST /api/deliverables/:id/review` | ~27 (1422–1448) | Git commit + INDEX update |
| P2 | `POST /api/import/scan-github` | ~23 (1943–1965) | Slug + clone + scan |

### 2.7 Helper Functions to Extract from index.js

| Function | Lines | Should Move To |
|----------|-------|---------------|
| `qmdCmd()` | 68–72 | `services/memoryService.js` |
| `resolveWorkspacePath()` | 75–84 | `services/memoryService.js` |
| `parseQmdStatus()` | 87–120 | `services/memoryService.js` |
| `parseQmdSearch()` | 123–143 | `services/memoryService.js` |
| `listMemoryFiles()` | 146–183 | `services/memoryService.js` |
| `systemctlUser()` | 210–225 | `services/devopsService.js` |
| `parseServiceState()` | 228–235 | `services/devopsService.js` |
| `isServiceEnabled()` | 239–250 | `services/devopsService.js` |
| `setServiceAutoStart()` | 253–265 | `services/devopsService.js` |
| `getServiceLogs()` | 267–277 | `services/devopsService.js` |
| `getGitStatus()` | 280–309 | `services/devopsService.js` |
| `buildDexReviewPrompt()` | 2342–2410 | `services/dexReviewService.js` |
| `parseDexReviewResponse()` | 2412–2444 | `services/dexReviewService.js` |

**Total: 13 functions (~300 lines) that should be extracted**

### 2.8 Proposed Route File Split

| Route File | Routes | Est. Lines |
|-----------|--------|-----------|
| `routes/health.js` | 1 | 15 |
| `routes/psLogs.js` | 1 | 25 |
| `routes/chatDrafts.js` | 2 | 30 |
| `routes/models.js` | 1 | 25 |
| `routes/prompts.js` | 4 | 35 |
| `routes/appState.js` | 2 | 20 |
| `routes/devops.js` | 4 | 80 |
| `routes/memory.js` | 6 | 100 |
| `routes/ideas.js` | 17 (incl. briefs) | 150 |
| `routes/projectChat.js` | 24 | 350 |
| `routes/dashboard.js` | 3 | 25 |
| `routes/pipeline.js` | 20 | 250 |
| `routes/tasks.js` | 9 | 80 |
| `routes/orchestrator.js` | 5 | 50 |
| `routes/deliverables.js` | 4 | 70 |
| `routes/validation.js` | 2 | 30 |
| `routes/engineering.js` | 5 | 50 |
| `routes/impact.js` | 9 | 80 |
| `routes/gates.js` | 8 | 80 |
| `routes/departments.js` | 5 | 45 |
| `routes/taskRunner.js` | 8 | 120 |
| `routes/github.js` | 6 | 50 |
| `routes/import.js` | 5 | 80 |
| `routes/manualWork.js` | 6 | 60 |
| `routes/costs.js` | 1 | 60 |
| `routes/preview.js` | 1 | 55 |

---

## 3. Service Responsibility Analysis

### 3.1 taskRunnerService.js (2,103 lines)

**Primary responsibility:** Task and pipeline execution engine. Runs single tasks and multi-stage pipelines, routing to either the OC gateway (HTTP streaming) or CLI engines (child_process.spawn).

**Secondary responsibilities (shouldn't be here):**
- **Direct SQL everywhere** — 60+ raw `db.prepare()` calls for task status, pipeline runs, attempts, deliverables, costs
- **SSE client management** (lines 97–145) — infrastructure concern
- **QA test injection** (lines 1371–1385) — running project test commands
- **Git branch management** (lines 1604–1618) — creating/finding stage branches
- **Manual work ingestion** (lines 1587–1602) — calling `ingestManualWorkFile`
- **Duplicate auto-retry logic** (lines 307–350 AND 1714–1763) — different versions for single task vs pipeline
- **Recovery file saving** (lines 2031–2048) — filesystem I/O for crash recovery
- **Pipeline status querying** (lines 1969–1999) — read-only queries

**Function count:** 7 exported, 20 internal

**Exported functions:**
| Function | Lines | Size |
|----------|-------|------|
| `addSseClient` | 135–145 | 11 |
| `runTask` | 281–351 | 71 |
| `runPipeline` | 1507–1539 | 33 |
| `abortTask` | 1889–1929 | 41 |
| `cancelPipeline` | 1935–1962 | 28 |
| `getPipelineStatus` | 1969–1999 | 31 |
| `recoverRunningPipelines` | 2056–2103 | 48 |

**Functions over 50 lines:**
| Function | Lines | Size | Notes |
|----------|-------|------|-------|
| `runTask` | 281–351 | 71 | Includes auto-retry logic |
| `sendWithStallDetection` | 204–272 | 69 | Stall + nudge loop |
| `executeTaskInner` | 402–483 | 82 | Engine routing + OC gateway path |
| `runStandardTask` | 490–576 | 87 | Non-eng validation loop |
| `runEngineeringTaskWithValidation` | 581–720 | 140 | OC gateway eng validation loop |
| `runQaTaskWithValidation` | 1361–1466 | 106 | QA report validation loop |
| `runCliEngineeringTask` | 738–1190 | **453** | CLI eng task — MASSIVE |
| `runCliGenericTask` | 1197–1358 | 162 | CLI generic task |
| `executePipeline` | 1544–1882 | **339** | Full pipeline loop |

**DB access:** Direct SQL throughout (`getDb()` + raw `db.prepare()`). No data layer.

**Dependencies:** `db/sqlite.js`, `gatewayHttpClient.js`, `gatewayWsUtil.js`, `orchestratorService.js`, `validationService.js`, `taskService.js`, `stageSettingsService.js`, `qaBugRoutingService.js`, `gateService.js`, `githubService.js`, `manualWorkService.js`, `cliEngineService.js` (17 functions imported), `taskResetService.js` (dynamic).

**Overlap:** Bidirectional dependency with orchestratorService. `MAX_VALIDATION_ATTEMPTS = 3` defined in both files. Both manage validation loops and task status transitions via direct SQL, creating unclear ownership.

### 3.2 orchestratorService.js (1,442 lines)

**Primary responsibility:** Prompt construction, playbook assembly, deliverable CRUD, cost calculation, engineering completion validation.

**Secondary responsibilities (shouldn't be here):**
- **Task creation from LLM output** (lines 903–961) — `createTasksFromGeneration`
- **Task plan parsing and creation from spec** (lines 1025–1188) — 163 lines of project planning
- **Project metadata parsing** (lines 978–1023) — updating project records from assessment tasks
- **Deliverable review + auto-task creation** (lines 711–815) — one 105-line function with 5+ responsibilities
- **Auto-advance gate logic** (lines 646–672) — side effect inside `createDeliverable`
- **Cost calculation with config file reading** (lines 833–899) — reads `openclaw.json` for pricing

**Function count:** 23 exported, 7 internal

**Exported functions:**
| Function | Lines | Size |
|----------|-------|------|
| `assemblePlaybook` | 44–100 | 57 |
| `buildTaskPrompt` | 124–155 | 32 |
| `buildCliTaskPrompt` | 1394–1442 | 49 |
| `createDeliverable` | 584–674 | 91 |
| `reviewDeliverable` | 711–815 | 105 |
| `calculateCost` | 833–837 | 5 |
| `getModelPricing` | 839–865 | 27 |
| `getProjectCostSummary` | 867–899 | 33 |
| `createTasksFromGeneration` | 903–962 | 60 |
| `createTasksFromPlan` | 1052–1188 | 137 |
| `processEngineeringCompletion` | 1212–1291 | 80 |
| `approveEngineeringTask` | 1297–1318 | 22 |
| `rejectEngineeringTaskWithRevert` | 1324–1348 | 25 |
| `rejectEngineeringTaskWithNotes` | 1353–1370 | 18 |
| `setupProjectScaffolding` | 1376–1380 | 5 |

**Functions over 50 lines:**
| Function | Lines | Size |
|----------|-------|------|
| `assemblePlaybook` | 44–100 | 57 |
| `buildEngineeringPrompt` | 159–302 | 144 |
| `buildStandardPrompt` | 306–429 | 124 |
| `createDeliverable` | 584–674 | 91 |
| `reviewDeliverable` | 711–815 | 105 |
| `createTasksFromGeneration` | 903–962 | 60 |
| `createTasksFromPlan` | 1052–1188 | 137 |
| `processEngineeringCompletion` | 1212–1291 | 80 |

**DB access:** Direct SQL throughout.

**Dependencies:** `db/sqlite.js`, `validationService.js`, `projectService.js`, `stageSettingsService.js`, `gateService.js`, `serviceConfigService.js`.

### 3.3 cliEngineService.js (1,151 lines)

**Primary responsibility:** Unified interface for spawning Claude Code and Cursor CLI processes.

**Secondary responsibilities (shouldn't be here):**
- **Model registry / catalog** (lines 79–147) — hardcoded model lists and cache
- **Live model fetching** (lines 153–195) — HTTP calls to Cursor CLI
- **Git operations** (lines 1050–1151) — `hasUncommittedChanges`, `discardChanges`, `getHeadHash`, `findBaselineHash`, `getGitDiffSummary`
- **Project test runner** (lines 1031–1043) — `runProjectTests`
- **Cursor gitignore management** (lines 1004–1018)
- **Transcript management** (lines 29–69) — JSONL file I/O

**Function count:** 21 exported, 12 internal

**Functions over 50 lines:**
| Function | Lines | Size | Notes |
|----------|-------|------|-------|
| `spawnCliEngine` | 312–536 | **225** | Core task process spawner |
| `spawnCliChatStream` | 560–714 | **155** | Project Chat process spawner |

**Are Claude Code and Cursor cleanly separated?** Partially. Arg building and output parsing have clean per-engine branches. But `spawnCliEngine` (225 lines) handles both engines with conditionals. `spawnCliChatStream` is Claude Code only but shares ~60% structure with `spawnCliEngine` — no shared base.

**DB access:** None. Pure child_process and filesystem.

**Dependencies:** `node:child_process`, `node:fs`. No other service imports — leaf dependency.

### 3.4 projectChatService.js (1,080 lines)

**Primary responsibility:** Canvas-based project chat: sessions, messages, canvas items, applying canvas operations.

**Secondary responsibilities (shouldn't be here):**
- **Brief versioning** (lines 244–311) — belongs in briefService
- **Code analysis orchestration** (lines 313–390) — `analyseProject` spawns CLI, manages cache
- **CLI system prompt construction** (lines 392–648) — ~256 lines of prompt engineering
- **Task sort-order normalization** (lines 401–434) — belongs in taskService
- **Direct task DB queries** (lines 438–493) — bypasses taskService
- **Direct project DB updates** (lines 1041, 1057–1066) — bypasses projectService

**Function count:** 33 exported, 9 internal

**Functions over 50 lines:**
| Function | Lines | Size |
|----------|-------|------|
| `buildCliSystemPrompt` | 550–648 | 99 |
| `processCliOperations` | 725–803 | 79 |
| `analyseProject` | 322–390 | 69 |
| `applyCanvasItems` | 830–1052 | **223** |

**DB access:** Direct SQL. Queries `project_chat_sessions`, `project_chat_messages`, `project_chat_canvas`, `briefs`, `tasks`, `projects`, `project_analysis_cache`.

**Dependencies:** `db/sqlite.js`, `projectChatExtractor.js`, `projectService.js`, `taskService.js`, `cliEngineService.js`.

### 3.5 projectService.js (1,458 lines)

**Primary responsibility:** Project CRUD, lifecycle management, and detail aggregation.

**Secondary responsibilities (shouldn't be here):**
- **Git operations** (lines 429–552, 1178–1249) — ~220 lines of git shell-out
- **File system operations** (lines 384–423, 647–755) — directory creation, file trees, content browsing
- **Project index generation** (lines 757–981) — ~225 lines of INDEX.md generation
- **Dashboard aggregation** (lines 234–336) — cross-entity queries for dashboard
- **Brief formatting** (lines 559–606) — `formatBriefAsMarkdown`
- **Design doc saving** (lines 628–645)
- **Systemd service management** (lines 998–1017, 1066–1075, 1122–1139)
- **Analytics** (lines 1251–1425) — ~175 lines of complex SQL aggregation
- **Project reviews** (lines 1427–1458)

**Function count:** 36 exported, 5 internal

**Functions over 50 lines:**
| Function | Lines | Size |
|----------|-------|------|
| `getProjectAnalytics` | 1256–1425 | **170** |
| `updateProjectIndex` | 827–927 | 101 |
| `returnToIdeas` | 990–1053 | 64 |
| `deleteProject` | 1108–1171 | 64 |
| `createProjectFromBrief` | 82–143 | 62 |
| `describeFile` | 765–822 | 58 |
| `getProjectFileTree` | 667–719 | 53 |
| `getRecentActivity` | 285–336 | 52 |

**DB access:** Direct SQL. Queries **11 different tables** directly.

**Dependencies:** `db/sqlite.js`, `node:child_process`, `node:fs`. No other service imports — leaf dependency.

**Note:** `returnToIdeas` and `deleteProject` share nearly identical systemd cleanup + disk cleanup + DB transaction logic — clear duplication within the file.

### 3.6 validationService.js (769 lines)

**Primary responsibility:** Automated validation checks for task completion.

**Function count:** 8 exported, 11 private

**Functions over 50 lines:** `validateTaskCompletion` (85), `checkArchitectureDocUpdated` (70), `validateDeliverable` (73).

**DB access:** Direct SQL. Reads `tasks`, `projects`, `task_deliverables`.

**Overlap:** Own `resolvePath` (line 494) duplicates `projectService.resolveProjectPath`. `checkQaReportExists` overlaps with `qaBugRoutingService.findLatestQaReport`.

### 3.7 Remaining Services (Summary)

| Service | Lines | Primary Responsibility | Key Issues |
|---------|-------|----------------------|------------|
| `importService.js` | 538 | Scan/import existing projects | `basicScan` is 153 lines; creates tasks directly bypassing taskService |
| `qaBugRoutingService.js` | 533 | QA completion processing | `processQaCompletion` is 152 lines; dual ownership of `project_stage_settings.qa_bug_routing` with stageSettingsService |
| `gateService.js` | 480 | Stage advancement lifecycle | `approveAdvancement` (102 lines) and `directAdvance` (73 lines) share ~40 lines of near-identical branch merge logic |
| `manualWorkService.js` | 402 | Manual commit detection, task claiming | Bypasses `taskService.createTask` and `transitionTask` everywhere |
| `githubService.js` | 375 | Git branch ops, GitHub integration | Clean, focused |
| `costService.js` | 353 | Usage/cost data from Claude/Cursor/Codex | Hardcoded Firefox profile path; reads Firefox cookies.sqlite directly |
| `ideasService.js` | 345 | Ideas Lab CRUD, brief generation | `VALID_SECTIONS` differs from canvasExtractor version |
| `impactService.js` | 339 | Brief diff analysis, impact assessment | Clean |
| `stageSettingsService.js` | 334 | Per-project stage config | `getBuildEngine`/`setBuildEngine` operate on `projects` table — belongs in projectService |
| `taskService.js` | 293 | Task CRUD, state machine | Clean, but widely bypassed by other services |
| `serviceConfigService.js` | 262 | Systemd units, runtime config | Hardcoded NODE_BIN path |
| `projectChatExtractor.js` | 242 | Parse `<!--ps:extract-->` tags | `buildProjectChatSystemPrompt` marked @deprecated |
| `taskResetService.js` | 207 | Reset task to queued with cleanup | Clean |
| `canvasExtractor.js` | 127 | Parse `<!--canvas:extract-->` tags | Parallel structure to projectChatExtractor — could share base parser |
| `gatewayHttpClient.js` | 119 | SSE streaming to OC Gateway | Clean |
| `gatewayWsUtil.js` | 112 | WebSocket RPC to OC Gateway | Clean |
| `departmentService.js` | 110 | Department CRUD | Clean |
| `portService.js` | 93 | Port allocation | Clean |
| `terminalService.js` | 60 | PTY spawning | Clean |

---

## 4. Data Access Patterns

### 4.1 Is There a Repository Layer?

**No.** There is no consistent data/repository layer. Every service calls `getDb()` from `db/sqlite.js` and executes raw SQL directly.

`dataLayer.js` (141 lines) exists but is NOT a database access layer — it handles only operational config via flat JSON files (gateway settings, prompts). Only 3 consumers use it: `index.js`, `gatewayHttpClient.js`, `gatewayWsUtil.js`.

### 4.2 Raw SQL Query Count Per File

| File | Raw SQL Queries | Tables Accessed |
|------|----------------|-----------------|
| `taskRunnerService.js` | ~60 | tasks, pipeline_runs, task_run_attempts, task_deliverables, projects |
| `orchestratorService.js` | ~40 | tasks, projects, task_deliverables, briefs, audit_log |
| `projectService.js` | ~35 | projects, briefs, ideas, tasks, task_deliverables, task_run_attempts, departments, audit_log, project_stage_settings, project_reviews, idea_messages |
| `projectChatService.js` | ~25 | project_chat_sessions, project_chat_messages, project_chat_canvas, briefs, tasks, projects, project_analysis_cache |
| `gateService.js` | ~20 | projects, audit_log, tasks, pipeline_runs, task_deliverables, task_run_attempts |
| `index.js` | 12 | chat_drafts, projects, briefs, task_run_attempts, pipeline_runs, tasks |
| `qaBugRoutingService.js` | ~10 | tasks, project_stage_settings |
| `manualWorkService.js` | ~10 | tasks, task_deliverables |
| `validationService.js` | ~8 | tasks, projects, task_deliverables |
| `ideasService.js` | ~15 | ideas, idea_messages, canvas_items, briefs |
| `impactService.js` | ~12 | impact_assessments, impact_assessment_items, impact_assessment_questions, briefs, tasks, ideas, canvas_items, audit_log |
| `taskService.js` | ~10 | tasks, audit_log |
| `importService.js` | ~8 | projects, audit_log, tasks |
| `stageSettingsService.js` | ~8 | project_stage_settings, projects |
| `taskResetService.js` | ~6 | tasks, task_deliverables, task_run_attempts, audit_log |
| `departmentService.js` | ~6 | departments, tasks, projects |
| `githubService.js` | ~5 | projects |
| `serviceConfigService.js` | ~3 | projects |
| `portService.js` | ~3 | projects |
| **Total** | **~286** | |

### 4.3 Are Queries Duplicated?

Yes, extensively:

- **`SELECT * FROM projects WHERE id = ?`**: 23 occurrences across 8 files. `projectService.getProject()` wraps this exact query but is mostly ignored.
- **`SELECT path FROM projects WHERE id = ?`**: 12 occurrences across 4 files.
- **`SELECT * FROM tasks WHERE id = ?`**: 11 occurrences across 5 files. `taskService.getTask()` exists but is bypassed.
- **`SELECT * FROM briefs WHERE id = ?`**: 4 occurrences across 3 files.
- **Pipeline running check** (`SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'`): 4 occurrences.
- **Latest brief query**: 5 near-duplicate variations with different column selections.

### 4.4 Proposed Repository Layer

A repository layer would consolidate all database access into focused modules:

| Repository | Tables | Replaces |
|-----------|--------|----------|
| `repos/projectRepo.js` | `projects` | ~80 queries scattered across 10+ services |
| `repos/taskRepo.js` | `tasks`, `task_run_attempts` | ~40 queries across 8 services |
| `repos/deliverableRepo.js` | `task_deliverables` | ~15 queries across 5 services |
| `repos/briefRepo.js` | `briefs` | ~15 queries across 5 services |
| `repos/pipelineRepo.js` | `pipeline_runs` | ~10 queries across 3 files |
| `repos/auditRepo.js` | `audit_log` | `logAudit` duplicated in 5 services |
| `repos/canvasRepo.js` | `canvas_items`, `project_chat_canvas` | ~20 queries across 3 services |
| `repos/sessionRepo.js` | `project_chat_sessions`, `project_chat_messages` | ~15 queries in projectChatService |
| `repos/ideaRepo.js` | `ideas`, `idea_messages` | ~15 queries in ideasService |
| `repos/impactRepo.js` | `impact_*` tables | ~12 queries in impactService |
| `repos/stageSettingsRepo.js` | `project_stage_settings` | ~10 queries across 2 services |

---

## 5. Error Handling Patterns

### 5.1 Error Creation

All errors use plain `new Error(string)`. There are **zero custom error classes** anywhere in the codebase. This means no way to programmatically distinguish "not found" from "validation" from "permission" errors.

### 5.2 Error Catching in Route Handlers

The route handler in `index.js` uses a single global `try/catch` wrapping all routes (lines 2124–2127). Individual route handlers also have their own `try/catch` blocks with inconsistent response patterns.

### 5.3 No Global Error Handler

No Express-style `app.use((err, req, res, next))` middleware. The app uses raw `http.createServer` with manual routing.

### 5.4 Error Response Inconsistencies

**Errors returned as HTTP 200:**
- `index.js:387` — log read failure: `200` with `{ logs: err.message }`
- `index.js:422` — model list failure: `200` with `{ models: [] }`
- `index.js:518-519` — `200` with `{ ok: false, error: err.message }`
- `index.js:536` — `200` with `{ ok: false, results: [], error: err.message }`

**Inconsistent status codes:**
- "not found" errors use both `400` and `404` interchangeably
- The **overwhelming majority** of catch blocks return `400` regardless of whether the error is validation, not-found, or internal server error
- Only a handful of routes correctly return `500` for internal errors

### 5.5 Silent Failures

**Fire-and-forget `.catch()` that only log:**
| File | Line | Context |
|------|------|---------|
| `index.js` | 721 | `gitInit` failure |
| `index.js` | 964–966 | Schema file read |
| `index.js` | 1091 | Canvas add during SSE |
| `index.js` | 1433 | Git commit after deliverable review |
| `index.js` | 1441 | INDEX.md update |
| `index.js` | 1713 | Phase doc/INDEX update |
| `orchestratorService.js` | 668 | Auto-advance failure |
| `orchestratorService.js` | 1101 | Service config failure |
| `gateService.js` | 192, 216, 345, 431, 439, 463 | `gitCommitGate` failures |
| `ideasService.js` | 293 | Impact assessment creation |
| `taskRunnerService.js` | 2046 | Recovery file save |
| `projectService.js` | 1026, 1148 | Directory removal |

### 5.6 Bare `catch {}` Blocks

**~100+ bare `catch` blocks** that completely swallow exceptions with no logging. Major concentrations:

| File | Approximate Count | Examples |
|------|-------------------|---------|
| `cliEngineService.js` | ~21 | lines 45, 47, 58, 210, 464, 498, 521, 657, 728, 793, 841, 992, 1054 |
| `projectService.js` | ~20 | lines 209, 227, 546, 679, 705, 752, 851, 866, 1007, 1071, 1130, 1199 |
| `orchestratorService.js` | ~13 | lines 35, 229, 245, 343, 359, 478, 737, 765, 794, 862 |
| `taskRunnerService.js` | ~7 | lines 785, 1030, 1179, 1913, 1925, 1954, 2100 |
| `validationService.js` | ~12 | lines 198, 206, 241, 359, 398, 457, 553, 671, 700, 766 |
| `costService.js` | ~7 | lines 104, 116, 131, 171, 292, 319, 350 |
| `githubService.js` | ~8 | lines 50, 106, 147, 166, 339, 346, 354 |
| `projectChatService.js` | ~8 | lines 299, 334, 511, 544, 674, 874, 886, 919 |
| `importService.js` | ~8 | lines 171, 184, 193, 202, 213, 252, 270 |

Many of these are defensible (JSON parse fallbacks, best-effort filesystem operations), but the sheer volume makes it impossible to distinguish intentional fallbacks from bugs.

---

## 6. Duplicate Logic

### 6.1 Duplicated SQL Queries

See Section 4.3 for full details. Most significant:
- `SELECT * FROM projects WHERE id = ?` — 23 occurrences (8 files)
- `SELECT path FROM projects WHERE id = ?` — 12 occurrences (4 files)
- `SELECT * FROM tasks WHERE id = ?` — 11 occurrences (5 files)
- Pipeline running check — 4 occurrences (2 files)
- Latest brief query — 5 variations (4 files)

### 6.2 Duplicated `logAudit` Helper

Identical 6-line function copy-pasted into **5 services**:
- `gateService.js:400–405`
- `taskService.js:288–293`
- `impactService.js:334–339`
- `taskResetService.js:14–19`
- `orchestratorService.js:1190–1195`

```js
function logAudit(projectId, action, details = {}) {
  const db = getDb();
  db.prepare(`INSERT INTO audit_log (id, project_id, action, details, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))`)
    .run(randomUUID(), projectId, action, JSON.stringify(details));
}
```

**Recommendation:** Extract to `repos/auditRepo.js` or `utils/audit.js`.

### 6.3 Bypassed `taskService.createTask` / `transitionTask`

Multiple services create tasks with raw `INSERT INTO tasks` instead of using `taskService.createTask`:
- `gateService.approveAdvancement` (line 232) — README task
- `importService.importProject` (lines 409–427) — assessment/plan tasks
- `manualWorkService.createRetroactiveTasks` (line 128)
- `manualWorkService.ingestManualWorkFile` (line 238)
- `qaBugRoutingService.createBugFixTasksAndRetest` (line 339)

Services that bypass `taskService.transitionTask`:
- `manualWorkService.claimTask/unclaimTask/completeManualTask` — update status directly
- `taskResetService.resetTask` — sets status directly
- `gateService.sendBack` — resets tasks directly

### 6.4 `VALID_SECTIONS` — 3 Divergent Copies

```
canvasExtractor.js:6-9:    ['description', 'problem', 'users', 'features', 'tech', 'constraints', 'risks', 'metrics', 'decisions', 'questions']
ideasService.js:89-92:     ['name', 'description', 'problem', 'users', 'features', 'tech', 'constraints', 'risks', 'metrics', 'decisions', 'questions']
projectChatExtractor.js:6-9: ['proposed_tasks', 'task_changes', 'removals', 'brief_changes', 'decisions', 'questions']
```

canvasExtractor and ideasService differ only by `'name'` — likely a bug. These must be kept in sync manually.

### 6.5 `VALID_ENGINES` — 2 Identical Copies

```
stageSettingsService.js:11:  const VALID_ENGINES = ['openclaw', 'claude-code', 'cursor', 'auto']
cliEngineService.js:23:      const VALID_ENGINES = ['openclaw', 'claude-code', 'cursor', 'auto']
```

### 6.6 SSE Setup Boilerplate

Identical SSE header setup at `index.js:979-983` and `index.js:1880-1884`.

### 6.7 Post-Task-Completion Flow (3 copies)

The pattern (create deliverable → run validation → handle pass/fail → manage transitions) is repeated across:
1. Gateway-based task runner (~lines 391–720 in taskRunnerService.js)
2. CLI engineering task runner (~lines 748–1190)
3. CLI generic task runner (~lines 1197–1358)

Each contains its own copy of deliverable creation, validation invocation, pass/fail branching, abort/cancel handling, and `emitProgress` calls.

### 6.8 `approveAdvancement` / `directAdvance` Code Duplication

In `gateService.js`, lines 172–218 and 420–465 share ~40 lines of nearly identical branch merge + git commit + push + tagging logic.

### 6.9 `returnToIdeas` / `deleteProject` Duplication

In `projectService.js`, these two functions share nearly identical systemd cleanup + disk cleanup + DB transaction logic.

### 6.10 "Not Found" Guard Pattern

~25 identical `if (!thing) throw new Error('X not found')` checks scattered across services for projects and tasks.

---

## 7. Pipeline & Task Execution Flow

### 7.1 Task State Machine

```
queued ──────────────> in_progress ──> validating ──> pending_review ──> done
  ^                     |    |          |                 |
  |                     |    v          v                 v
  +── blocked <─────────+  review     blocked          in_progress
  |                        |  |                        (retry)
  +── queued <─────────────+  v
                            done

  queued ──> manual_in_progress ──> done
```

### 7.2 Service Handoff Sequence

```
API Route (index.js)
     |
     v
taskRunnerService.runTask(taskId)                      [line 281]
     |
     +──> taskService.startTask(taskId)                [queued → in_progress]
     +──> executeTask(taskId, projectId, abort)        [line 360]
           |
           +──> executeTaskInner()                     [line 402]
                 |
                 +──> stageSettingsService.resolveStageEngine()
                 +──> cliEngineService.getEffectiveEngine()
                 |
                 +─── [engine = 'openclaw'] ──────────> OC Gateway Path
                 |     |
                 |     +──> orchestratorService.buildTaskPrompt()
                 |     +──> runEngineeringTaskWithValidation()    [engineering]
                 |     |    OR runQaTaskWithValidation()          [QA]
                 |     |    OR runStandardTask()                  [other]
                 |     |
                 |     +──> gatewayHttpClient.sendAndStream()
                 |     +──> orchestratorService.createDeliverable()
                 |     +──> orchestratorService.processEngineeringCompletion()
                 |
                 +─── [engine != 'openclaw'] ─────────> CLI Engine Path
                       |
                       +──> orchestratorService.buildCliTaskPrompt()
                       +──> runCliEngineeringTask()              [engineering]
                       |    OR runCliGenericTask()                [other]
                       |
                       +──> cliEngineService.checkEngineAvailability()
                       +──> cliEngineService.checkEngineAuth()
                       +──> cliEngineService.writeCliSystemPrompt()
                       +──> cliEngineService.spawnCliEngine()
                       +──> orchestratorService.createDeliverable()
                       +──> orchestratorService.processEngineeringCompletion()
```

### 7.3 Pipeline Loop

```
taskRunnerService.runPipeline(projectId)               [line 1507]
     |
     +──> executePipeline(pipelineId, projectId, startIdx, abort)  [line 1544]
           |
           FOR each stage in STAGE_ORDER[startIdx..]:
           |
           +──> isAutoApproval(projectId, stage)?
           |     NO ──> pipeline_runs.status='paused', RETURN
           |     YES ─> continue
           |
           +──> Fetch queued tasks for stage (ORDER BY sort_order)
           |     No tasks ──> stage_skipped, CONTINUE
           |
           +──> githubService.createStageBranch()
           +──> manualWorkService.ingestManualWorkFile()
           |
           +──> FOR each task:
           |     |
           |     +──> [manual_in_progress?] pipeline='paused', RETURN
           |     +──> [wireframe & disabled?] task='done', SKIP
           |     +──> taskService.startTask() + executeTask()
           |     |
           |     +──> Post-execution check:
           |           blocked → auto-retry OR pipeline_error
           |           review/pending_review → pipeline_paused
           |           done → continue
           |
           |     +──> [QA task?] qaBugRoutingService.processQaCompletion()
           |           'pause' → pipeline paused (CEO reviews)
           |           'auto_resume' → loop back to build stage
           |           'ship' → gateService.directAdvance() to launch
           |
           +──> stagesProcessed++
           |
           END FOR
           |
           +──> pipeline_runs.status = 'completed'
```

### 7.4 Where Logic Is Tangled

1. **Validation ownership split**: `orchestratorService.processEngineeringCompletion()` manages status transitions (validating → pending_review/blocked/in_progress), while `taskRunnerService` wraps this in retry loops that ALSO manage status transitions. Both write task status via direct SQL.

2. **`createDeliverable` side effects**: Creates deliverable AND auto-approves AND calls `directAdvance` (gate advancement) as a side effect. This means deliverable creation can trigger a stage transition — a surprising coupling.

3. **Auto-retry at two levels**: `runTask()` has auto-retry (lines 307–350) for single tasks. `executePipeline()` has separate auto-retry (lines 1714–1757) with slightly different logic. Both call `taskResetService.resetTask()` then re-execute.

4. **`runCliEngineeringTask` at 453 lines**: This single function handles engine checks, auth, prompt writing, spawning, output parsing, deliverable creation, validation loops, resume logic, retry logic, discard/revert, git operations. It is the single most complex function in the codebase.

5. **Cost calculation location**: `calculateCost` lives in orchestratorService but is exclusively called by taskRunnerService. The config reading (`getModelPricing`) has no relation to prompt building.

### 7.5 Gate Checkpoints

| Transition | Gate | Validation |
|-----------|------|-----------|
| spec → design | Spec Approval | >= 1 done task |
| design → build | Design Approval | >= 1 done task |
| build → test | Implementation Review | ALL tasks done |
| test → launch | Release Approval | >= 1 done task |
| launch → maintain | Launch Complete | Always OK |

Auto-advance: After `createDeliverable()` with auto-approve, if all stage tasks are done, `directAdvance()` is called (except QA tasks which have separate routing).

### 7.6 SSE Events

| Event | Meaning |
|-------|---------|
| `task_started` | Task begins execution |
| `task_progress` | Intermediate progress, tool calls |
| `task_validating` | Validation begins |
| `task_validated` | Validation passed |
| `task_complete` | Task finished successfully |
| `task_blocked` | Task cannot proceed |
| `task_failed` | Task errored |
| `task_cancelled` | Task aborted |
| `task_validation_failed` | Validation failed (retrying) |
| `task_skipped` | Wireframe disabled |
| `pipeline_started` | Pipeline begins |
| `pipeline_paused` | Needs manual action |
| `pipeline_error` | Stopped on error |
| `pipeline_complete` | All stages done |
| `pipeline_cancelled` | Pipeline aborted |
| `stage_advanced` | Stage transition |
| `stage_skipped` | No tasks in stage |
| `qa_bugs_found` | QA routing result |

---

## 8. Ideas Lab & Project Chat Flow

### 8.1 Ideas Lab Flow

```
User Message
     |
     v
POST /api/ideas/:id/messages
     +──> ideasService.addMessage(ideaId, 'user', content)
     |
GET /api/ideas/:id/prompt-state
     +──> ideasService.buildCanvasStateForPrompt(ideaId)
     +──> canvasExtractor.buildIdeasLabSystemPrompt()
     +──> Returns: { systemPrompt, canvasText }
     |
[Frontend sends to OC Gateway via WebSocket]
     |
     +──> Gateway streams response
     |
POST /api/ideas/parse-extractions
     +──> canvasExtractor.parseCanvasExtractions(rawContent, messageId)
     |     - Regex: <!--canvas:extract ... -->
     |     - Parses key:value fields (section, action, content, priority, etc.)
     |     - Returns { displayText, extractions[] }
     |
POST /api/ideas/:id/canvas  (per extraction)
     +──> ideasService.addCanvasItem(ideaId, { section, content, ... })
     |     - Validates against VALID_SECTIONS
     |     - Auto-syncs idea.name on 'name' section
     |
POST /api/ideas/:id/brief
     +──> ideasService.generateBrief(ideaId)
     |     - Requires >= 4 canvas sections
     |     - Blocks on blocking questions
     |     - Builds briefContent JSON from canvas
     |     - Creates impact assessment if v2+ with existing project
     |
POST /api/briefs/:id/approve
     +──> ideasService.approveBrief(briefId)
     +──> projectService.createProjectFromBrief(briefId)
           (Creates project at 'spec' stage)
```

### 8.2 Project Chat Flow (CLI Mode)

```
POST /api/project-chat/:projectId/stream            [index.js:923]
     |
     +──> projectChat.getSession(sessionId)
     +──> [No CLI session?] projectChat.getPromptState(projectId)
     |     - buildBriefSummary()
     |     - buildTasksTextForPrompt()
     |     - buildCanvasTextForPrompt()
     |     - buildCliSystemPrompt()    (Dex persona, behaviour rules, ops format)
     |
     +──> [Has CLI session?] Skip system prompt (--resume)
     +──> projectChat.addMessage(projectId, 'user', message, null, sessionId)
     |
     +──> SSE headers set on response
     +──> cliEngineService.spawnCliChatStream({
     |      projectPath, prompt, systemPrompt,
     |      jsonSchema (structured mode),
     |      model, resumeSessionId,
     |      onEvent: forward text/tool_use blocks as SSE
     |    })
     |
     +──> Result arrives:
     |     [structured] Parse structuredOutput → reply + operations
     |     [streaming]  Parse result as JSON → reply + operations
     |
     +──> projectChat.processCliOperations(projectId, operations)
     |     - Validates op types: add_task, remove_task, edit_task,
     |       reorder, add_decision, add_question, brief_change
     |     - Validates task IDs exist, stages valid, priorities valid
     |     - Returns { valid[], rejected[], needsRetry }
     |
     +──> For each valid op: projectChat.addCanvasItem(projectId, ...)
     +──> projectChat.addMessage(projectId, 'assistant', reply, meta, sessionId)
     +──> SSE 'done' event
     |
POST /api/project-chat/:id/apply                    [index.js:837]
     |
     +──> projectChat.applyCanvasItems(projectId, itemIds)
           |
           +──> [Blocks if pipeline running]
           +──> Transaction:
           |     proposed_tasks  → taskService.createTask()
           |     task_changes    → taskService.updateTask()
           |     removals        → taskService.deleteTask() (queued only)
           |     brief_changes   → createBriefVersion()
           |     decisions       → informational (cleared)
           |     questions       → informational (cleared)
           |
           +──> Stage regression check
           +──> clearCanvasItems(ids)
           +──> Returns { tasksCreated, tasksModified, tasksRemoved,
                          briefChanges, warnings, stageRegressed }
```

### 8.3 Session Management

**Ideas Lab:** No formal sessions. Messages in `idea_messages` table. State is the canvas.

**Project Chat:**
- Sessions stored in `project_chat_sessions` table
- One `active` session per project at a time
- `cli_session_id` stored for Claude Code `--resume` continuity
- New session creation archives the previous active session
- Session `title` auto-set from first user message

### 8.4 Draft Persistence

**Ideas Lab:** Canvas items in `canvas_items` table. Briefs in `briefs` table with versions.

**Project Chat:** Canvas items in `project_chat_canvas` table. On apply, items get `applied_at` timestamp (soft-archive). `getCanvasItems()` filters `WHERE applied_at IS NULL`.

### 8.5 Canvas Extractor Architecture

| | Ideas Lab | Project Chat |
|---|---|---|
| File | `canvasExtractor.js` | `projectChatExtractor.js` |
| Tag format | `<!--canvas:extract-->` | `<!--ps:extract-->` |
| Sections | 10 content sections | 6 operation sections |
| Content type | Plain text + metadata | JSON for tasks, text for others |
| Parse function | `parseCanvasExtractions()` | `parseProjectChatExtractions()` |
| System prompt | `buildIdeasLabSystemPrompt()` | `buildCliSystemPrompt()` (active) |

**Note:** Project Chat has TWO prompt systems:
1. **Legacy** (`projectChatExtractor.js:125-241`): `buildProjectChatSystemPrompt()` marked `@deprecated`
2. **Current** (`projectChatService.js:550-648`): `buildCliSystemPrompt()` using structured JSON operations

### 8.6 Overlap Between Ideas Lab and Project Chat

**Shared patterns:**
- Canvas-based staging (propose → review → apply/approve)
- Section-based item storage
- LLM response extraction (regex tag parsing)
- Brief generation/versioning
- Message persistence per entity

**Structurally duplicated code:**
- `addCanvasItem()` in both `ideasService.js:115` and `projectChatService.js:191`
- `getCanvasState()` in both services
- `updateCanvasItem()` / `deleteCanvasItem()` duplicated
- `buildXxxForPrompt()` helpers with same patterns

**Key differences:**
- Ideas Lab uses OC Gateway (WebSocket); Project Chat uses Claude Code CLI
- Ideas Lab produces briefs; Project Chat produces tasks
- Project Chat has session management and `applyCanvasItems()` transaction
- Project Chat has code analysis (`analyseProject`)

---

## 9. Missing Abstractions

### 9.1 Route File Separation

**Current:** 159 routes in a single `if/else if` chain inside one `http.createServer` callback. No router, no named parameters, O(n) matching.

**Needed:** Split into ~25 route files (see Section 2.8). Add a lightweight router (or use Express) with named parameter extraction, middleware support, and route grouping.

### 9.2 Middleware

**Missing middleware:**
- **Error handling**: Global error handler that maps error types to HTTP status codes
- **Request validation**: Schema-based input validation (body, params, query)
- **Request logging**: Access logging, timing, audit trail
- **Auth**: Currently zero authentication on any route
- **Body parsing**: Currently manual `readBody()` called per-route
- **CORS**: Currently applied via `sendCors()` helper on every response

### 9.3 Repository / Data-Access Layer

**Current:** ~286 raw SQL queries scattered across 19 files. Same queries duplicated 5–23 times.

**Needed:** ~11 repository modules (see Section 4.4). Each would own all queries for its tables, providing a typed interface to services.

### 9.4 Shared Utilities

**Missing utilities:**
- `utils/audit.js` — `logAudit` function (currently duplicated 5x)
- `utils/errors.js` — Custom error classes (`NotFoundError`, `ValidationError`, `ConflictError`)
- `utils/sse.js` — SSE setup and event formatting (currently duplicated 2x in index.js, plus in taskRunnerService)
- `utils/response.js` — Standard response shapes
- `utils/git.js` — Git operations (currently split between cliEngineService, projectService, githubService, gateService)

### 9.5 Event / Notification Layer

**Current:** SSE broadcasting is managed inside `taskRunnerService.js` (lines 97–145). Other files emit events by calling `emitProgress` through import.

**Needed:** A standalone event emitter/bus that services publish to. Decouples event emission from task execution.

### 9.6 Engine Abstraction

**Current:** `spawnCliEngine` (225 lines) and `spawnCliChatStream` (155 lines) share ~60% structure but are separate functions. Claude Code and Cursor have per-engine branches throughout.

**Needed:** An `Engine` interface/base with shared spawning, abort handling, and output parsing. Claude Code and Cursor implement engine-specific argument building and result parsing.

### 9.7 Prompt Builder Module

**Current:** Prompt construction is scattered across:
- `orchestratorService.js`: `buildEngineeringPrompt` (144 lines), `buildStandardPrompt` (124 lines)
- `projectChatService.js`: `buildCliSystemPrompt` (99 lines)
- `canvasExtractor.js`: `buildIdeasLabSystemPrompt` (45 lines)
- `projectChatExtractor.js`: `buildProjectChatSystemPrompt` (117 lines, deprecated)
- `index.js`: `buildDexReviewPrompt` (68 lines)

**Needed:** A `prompts/` directory with focused prompt builders.

---

## 10. Priority-Ordered Refactor List

### Critical

| # | Item | Est. Effort | Dependencies | Independent? |
|---|------|-------------|--------------|-------------|
| C1 | **Split `index.js` (2,449 lines) into route files** — 159 routes in a single if/else chain. Extract into ~25 route files with a proper router. Extract 13 helper functions (~300 lines) to new services. | L | None | Yes |
| C2 | **Split `taskRunnerService.js` (2,103 lines)** — Extract SSE management, pipeline orchestration (executePipeline at 339 lines), CLI engineering runner (runCliEngineeringTask at 453 lines), recovery/restart. Unify the 3 copies of post-task-completion flow. | L | C1 (reduces merge conflicts) | Yes |
| C3 | **Split `projectService.js` (1,458 lines)** — Extract git operations (~220 lines) to gitService, file browser (~150 lines) to fileBrowserService, INDEX generation (~225 lines) to indexService, analytics (~175 lines) to analyticsService, dashboard (~100 lines) to dashboardService. DRY returnToIdeas/deleteProject. | L | None | Yes |
| C4 | **Split `orchestratorService.js` (1,442 lines)** — Extract prompt builders (~270 lines) to prompts module, task plan creation (~165 lines) to planService, cost calculation (~70 lines) to costService, deliverable review to deliverableService. Resolve bidirectional dependency with taskRunnerService. | L | C2 | No |
| C5 | **Split `cliEngineService.js` (1,151 lines)** — Extract model registry, git utilities, test runner, transcript management. Unify spawnCliEngine/spawnCliChatStream shared structure. | M | None | Yes |
| C6 | **Split `projectChatService.js` (1,080 lines)** — Extract prompt builder (~256 lines), brief versioning (~70 lines), code analysis (~78 lines), applyCanvasItems (223 lines could be its own module). | M | None | Yes |

### High

| # | Item | Est. Effort | Dependencies | Independent? |
|---|------|-------------|--------------|-------------|
| H1 | **Extract `logAudit` to shared utility** — duplicated in 5 services. Create `utils/audit.js` or `repos/auditRepo.js`. | S | None | Yes |
| H2 | **Consolidate `VALID_SECTIONS` and `VALID_ENGINES`** — 3 copies of VALID_SECTIONS (2 divergent), 2 copies of VALID_ENGINES. Single source of truth. | S | None | Yes |
| H3 | **Unify duplicated pre-flight checks** — Pipeline running + active task checks duplicated between index.js routes and service functions. Move validation entirely to services. | S | C1 | No |
| H4 | **Route through `taskService.createTask` / `transitionTask`** — 5 services bypass createTask, 3 bypass transitionTask. All task creation/status changes should go through taskService. | M | None | Yes |
| H5 | **Resolve bidirectional dependency: taskRunnerService ↔ orchestratorService** — Shared `MAX_VALIDATION_ATTEMPTS`, overlapping validation loops, both manage task status via direct SQL. Clarify ownership. | M | C2, C4 | No |
| H6 | **Resolve dual ownership of `project_stage_settings.qa_bug_routing`** — Both qaBugRoutingService and stageSettingsService read/write the same column. | S | None | Yes |
| H7 | **DRY `approveAdvancement` / `directAdvance` in gateService.js** — ~40 lines of near-identical branch merge logic. Extract shared helper. | S | None | Yes |
| H8 | **Unify post-task-completion flow in taskRunnerService.js** — 3 copies of deliverable creation → validation → pass/fail branching. Extract to shared function. | M | C2 | No |
| H9 | **Move `getBuildEngine`/`setBuildEngine`/`getExecutionSettings`/`updateExecutionSettings` from stageSettingsService to projectService** — These operate on `projects` table, not `project_stage_settings`. | S | C3 | No |
| H10 | **Extract inline SQL from route handlers** — 9 handlers with 12 SQL queries. Move all DB access to services. | S | C1 | No |

### Medium

| # | Item | Est. Effort | Dependencies | Independent? |
|---|------|-------------|--------------|-------------|
| M1 | **Create repository/data-access layer** — ~286 raw SQL queries across 19 files. Same SELECT duplicated up to 23 times. Create ~11 repos. | L | C1–C6 (easier after splits) | Partially |
| M2 | **Create custom error classes** — All errors are plain `new Error(string)`. Create `NotFoundError`, `ValidationError`, `ConflictError` etc. Map to HTTP status codes in error middleware. | M | C1 (need router/middleware) | No |
| M3 | **Standardise error responses** — Errors returned as 200 in several routes. Most catch blocks blindly return 400. Consistent shape + correct status codes. | M | M2 | No |
| M4 | **Audit and classify bare `catch {}` blocks** — ~100+ silent catch blocks. Classify each as intentional (add comment) or bug (add logging). | M | None | Yes |
| M5 | **Add global error handler middleware** — Replace per-route try/catch with centralised error handling. | S | C1, M2 | No |
| M6 | **Create shared SSE utility** — SSE header setup duplicated. SSE client management embedded in taskRunnerService. Extract to `utils/sse.js`. | S | C2 | No |
| M7 | **Unify canvas CRUD between Ideas Lab and Project Chat** — `addCanvasItem`, `getCanvasState`, `updateCanvasItem`, `deleteCanvasItem` duplicated. Extract shared canvas module. | M | C6 | No |
| M8 | **Extract prompt builders to `prompts/` directory** — ~600 lines of prompt construction scattered across 5 files. | M | C4, C5, C6 | No |

### Low

| # | Item | Est. Effort | Dependencies | Independent? |
|---|------|-------------|--------------|-------------|
| L1 | **Remove hardcoded paths** — Firefox profile in costService.js, NODE_BIN in serviceConfigService.js. Use config/env vars. | S | None | Yes |
| L2 | **Remove unused `mission-control.db`** — 0-byte database file in `server/data/`. | S | None | Yes |
| L3 | **Reconcile canvas extractor parallel structure** — canvasExtractor.js and projectChatExtractor.js share the same architecture. Could share a base parser. | S | M7 | No |
| L4 | **Remove deprecated `buildProjectChatSystemPrompt`** — Marked @deprecated in projectChatExtractor.js, replaced by buildCliSystemPrompt. Verify no callers remain. | S | None | Yes |
| L5 | **Add request logging middleware** — No access logging, timing, or audit trail for API requests. | S | C1 | No |
| L6 | **Create engine abstraction interface** — Shared base for Claude Code and Cursor spawning. | M | C5 | No |
| L7 | **Rename `dataLayer.js`** — Name implies general data access layer, but it only handles operational config (gateway settings, prompts). Rename to `configStore.js` or similar. | S | None | Yes |
