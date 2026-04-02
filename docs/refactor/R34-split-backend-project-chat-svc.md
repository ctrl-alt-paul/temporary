# R34: Split Backend projectChatService.js

**Phase:** 3
**Effort:** M
**Risk:** Medium
**Dependencies:** R19
**Blocked by:** None
**Unblocks:** R37, R39

## Current State
- File(s): `server/services/projectChatService.js` (1,080 lines, 33 exported functions, 9 internal functions)
- Violations: Single file handling session CRUD, message storage, canvas CRUD, brief versioning (lines 244–311), code analysis orchestration (lines 313–390), CLI system prompt construction (~256 lines, lines 392–648), task sort-order normalization (lines 401–434), direct task DB queries bypassing `taskService` (lines 438–493), direct project DB updates bypassing `projectService` (lines 1041, 1057–1066), `applyCanvasItems` at 223 lines (lines 830–1052). Queries 7 different tables directly with ~25 raw `db.prepare()` calls.

## What To Do

### Step 1: Extract prompt builder to `server/prompts/projectChatPromptBuilder.js`

1. Create `server/prompts/projectChatPromptBuilder.js` (or add to `server/prompts/` directory created in R32)
2. Move from `projectChatService.js`:
   - `TASK_SORT_PLACEMENT_RULES` constant (lines 395–399) — sort order rules text block
   - `getMaxTaskSortOrder` (lines 402–408) — internal helper, queries `MAX(sort_order)` from tasks
   - `getNextRecommendedSortOrder` (lines 411–414) — exported, returns next available sort_order
   - `normalizeSortOrderForNewTask` (lines 420–434) — exported, clamps sort_order for canvas apply
   - `buildTasksTextForPrompt` (lines 437–478) — internal, builds full task table with placement rules
   - `buildCompactTaskList` (lines 481–493) — internal, builds compact task list for mid-session refresh
   - `buildCanvasTextForPrompt` (lines 496–520) — internal, builds canvas text for prompt injection
   - `buildBriefSummary` (lines 523–547) — internal, extracts brief summary from latest brief JSON
   - `buildCliSystemPrompt` (lines 550–648) — internal, builds the full Dex persona system prompt (99 lines)
3. Import dependencies:
   ```js
   import { getDb } from '../db/sqlite.js'
   import { VALID_SECTIONS, SECTION_LABELS } from '../services/projectChatExtractor.js'
   import { PROJECT_STAGES } from '../services/projectService.js'
   ```
4. Export: `buildCliSystemPrompt`, `buildTasksTextForPrompt`, `buildCompactTaskList`, `buildCanvasTextForPrompt`, `buildBriefSummary`, `getNextRecommendedSortOrder`, `normalizeSortOrderForNewTask`, `TASK_SORT_PLACEMENT_RULES`
5. Update `projectChatService.js` to import from `../prompts/projectChatPromptBuilder.js`:
   ```js
   import {
     buildCliSystemPrompt, buildTasksTextForPrompt, buildCompactTaskList,
     buildCanvasTextForPrompt, buildBriefSummary,
     getNextRecommendedSortOrder, normalizeSortOrderForNewTask,
   } from '../prompts/projectChatPromptBuilder.js'
   ```
6. Re-export `getNextRecommendedSortOrder` and `normalizeSortOrderForNewTask` from `projectChatService.js` for backward compatibility
7. Update `getPromptState` (line 652) and `getProjectContextRefresh` (line 678) in `projectChatService.js` — these call the extracted prompt builders, now via imports
8. Update `getPostApplyContext` (line 707) — calls `buildCompactTaskList` and `getNextRecommendedSortOrder`, now via imports

### Step 2: Extract brief versioning to `server/services/briefService.js`

9. Create `server/services/briefService.js`
10. Move from `projectChatService.js`:
    - `getBriefVersions` (lines 245–252) — exported, queries all brief versions for a project
    - `createBriefVersion` (lines 258–283) — exported, creates a new brief version with auto-incrementing version number
    - `buildBriefFromChanges` (lines 290–311) — internal, merges canvas brief_changes into latest brief to produce updated document
11. Import dependencies:
    ```js
    import { getDb } from '../db/sqlite.js'
    import { randomUUID } from 'node:crypto'
    import { getProject } from './projectService.js'
    ```
12. Export: `getBriefVersions`, `createBriefVersion`, `buildBriefFromChanges`
13. Update `projectChatService.js` to import from `briefService.js`:
    ```js
    import { getBriefVersions, createBriefVersion, buildBriefFromChanges } from './briefService.js'
    ```
14. Re-export `getBriefVersions` and `createBriefVersion` from `projectChatService.js` for backward compatibility (routes call `projectChat.getBriefVersions()` and `projectChat.createBriefVersion()`)
15. Update `applyCanvasItems` (line 1031): calls `buildBriefFromChanges` and `createBriefVersion` — now via imports

### Step 3: Extract code analysis to `server/services/codeAnalysisService.js`

16. Create `server/services/codeAnalysisService.js`
17. Move from `projectChatService.js`:
    - `ANALYSIS_CACHE_TTL_MS` constant (line 315)
    - `ANALYSIS_TIMEOUT_MS` constant (line 316)
    - `analyseProject` (lines 322–390, 69 lines) — exported, spawns Claude Code in `--mode plan` for read-only analysis, checks cache, stores results
18. Import dependencies:
    ```js
    import { getDb } from '../db/sqlite.js'
    import { randomUUID } from 'node:crypto'
    import { getProject } from './projectService.js'
    import { spawnCliEngine } from './cliEngineService.js'
    import { getHeadHash } from '../utils/git.js'  // or from cliEngineService re-export
    ```
19. Export: `analyseProject`
20. Update `projectChatService.js` to import from `codeAnalysisService.js`:
    ```js
    import { analyseProject } from './codeAnalysisService.js'
    ```
21. Re-export `analyseProject` from `projectChatService.js` for backward compatibility (route calls `projectChat.analyseProject()`)

### Step 4: Extract `applyCanvasItems` to `server/services/canvasApplyService.js`

22. Create `server/services/canvasApplyService.js`
23. Move from `projectChatService.js`:
    - `isValidIntegerSortOrder` (lines 718–722) — internal validation helper
    - `applyCanvasItems` (lines 830–1052, 223 lines) — exported, the core transaction that converts canvas items into real task/brief mutations
24. `applyCanvasItems` depends on:
    - `getProject` from `projectService.js`
    - `taskService.createTask`, `taskService.getTask`, `taskService.updateTask`, `taskService.getActiveTask`, `taskService.deleteTask`
    - `PROJECT_STAGES` from `projectService.js`
    - `VALID_CHAT_PRIORITIES` constant (line 17)
    - `normalizeSortOrderForNewTask` — from `projectChatPromptBuilder.js` (after Step 1)
    - `buildBriefFromChanges`, `createBriefVersion` — from `briefService.js` (after Step 2)
    - `clearCanvasItems` — remains in `projectChatService.js` (or move to canvas module from R19)
    - `getDb()` — for raw SQL queries on `project_chat_canvas` and direct `tasks` table access
25. Import dependencies:
    ```js
    import { getDb } from '../db/sqlite.js'
    import { getProject, PROJECT_STAGES } from './projectService.js'
    import * as taskService from './taskService.js'
    import { normalizeSortOrderForNewTask } from '../prompts/projectChatPromptBuilder.js'
    import { buildBriefFromChanges, createBriefVersion } from './briefService.js'
    import { clearCanvasItems } from './projectChatService.js'
    ```
26. Move `VALID_CHAT_PRIORITIES` constant (line 17) to `canvasApplyService.js` (or to a shared constants file)
27. Export: `applyCanvasItems`
28. Update `projectChatService.js` to import and re-export:
    ```js
    import { applyCanvasItems } from './canvasApplyService.js'
    export { applyCanvasItems }
    ```

### Step 5: Clean up `clearNeedsAssessment`

29. `clearNeedsAssessment` (lines 1057–1058) directly updates the `projects` table with `UPDATE projects SET needs_assessment = 0`. This should use `projectService` instead of raw SQL. For now, keep it in `projectChatService.js` and add a comment:
    ```js
    // TODO: R37 — move to projectRepo or call projectService.updateProject()
    ```

### Step 6: Update route-level imports

30. Update `server/index.js` (or `server/routes/projectChat.js`):
    - Routes calling `projectChat.getBriefVersions()` and `projectChat.createBriefVersion()` — still work via re-exports
    - Route calling `projectChat.analyseProject()` — still works via re-export
    - Route calling `projectChat.applyCanvasItems()` — still works via re-export
    - No route import changes needed if using re-exports
31. If R29 has been done (route file split), new route files should import directly from the extracted modules:
    ```js
    // routes/projectChat.js
    import { applyCanvasItems } from '../services/canvasApplyService.js'
    import { analyseProject } from '../services/codeAnalysisService.js'
    import { getBriefVersions, createBriefVersion } from '../services/briefService.js'
    ```

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/prompts/projectChatPromptBuilder.js` | CLI system prompt construction, task table builder, brief summary, canvas text, sort-order helpers | ~260 |
| `server/services/briefService.js` | Brief versioning: `getBriefVersions`, `createBriefVersion`, `buildBriefFromChanges` | ~75 |
| `server/services/codeAnalysisService.js` | `analyseProject` — Claude Code `--mode plan` read-only analysis with caching | ~80 |
| `server/services/canvasApplyService.js` | `applyCanvasItems` — transaction that converts canvas items into task/brief mutations | ~230 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/projectChatService.js` | Remove ~625 lines: prompt builder (~260), brief versioning (~70), code analysis (~80), applyCanvasItems (~230). Add imports from extracted modules. Re-export for backward compatibility. Retains session CRUD, message CRUD, canvas CRUD, `getPromptState`, `getProjectContextRefresh`, `getPostApplyContext`, `processCliOperations`, `writeSystemPromptFile`, `cleanupPromptFile`, `clearNeedsAssessment`, `getProjectChatData`. Target: ~455 lines. |
| `server/index.js` (or `server/routes/projectChat.js`) | No changes if using re-exports; update to direct imports if R29 is done |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Project Chat streaming works end-to-end (`POST /api/project-chat/:id/stream`)
- [ ] System prompt contains brief, tasks table, canvas state, Dex persona rules
- [ ] Canvas item creation works (`POST /api/project-chat/:id/canvas`)
- [ ] Canvas apply works end-to-end (`POST /api/project-chat/:id/apply`):
  - proposed_tasks → creates real tasks via `taskService.createTask()`
  - task_changes → updates tasks via `taskService.updateTask()`
  - removals → deletes queued/blocked tasks
  - brief_changes → creates new brief version
  - Stage regression detected and applied
- [ ] Brief versioning works (`GET/POST /api/project-chat/:id/briefs`)
- [ ] Code analysis works (`POST /api/project-chat/:id/analyse`)
- [ ] Analysis caching works (same scope + commit hash returns cached result)
- [ ] Project context refresh works (`GET /api/project-chat/:id/sync-context`)
- [ ] Post-apply context refresh works (`GET /api/project-chat/:id/post-apply-context`)
- [ ] `processCliOperations` validates operations correctly (task_id exists, stage valid, priority valid)
- [ ] Sort-order normalization clamps correctly (never below `next_recommended_sort_order`)
- [ ] Session CRUD unaffected (list, create, update, delete)
- [ ] Message CRUD unaffected (add, get by session)

## Notes
- `buildCliSystemPrompt` (99 lines) is the largest prompt builder. It constructs the full Dex persona prompt with behaviour rules, task description standard, operation format instructions, and project context. When moving to `projectChatPromptBuilder.js`, move it as-is — do not attempt to refactor the prompt text in this ticket.
- `applyCanvasItems` (223 lines) is the most complex function being extracted. It runs in a DB transaction with 6 switch cases (proposed_tasks, task_changes, removals, brief_changes, decisions, questions). The transaction includes brief versioning, stage regression detection, and canvas cleanup. Move it as-is; do not restructure the switch/case logic.
- `applyCanvasItems` has a circular-ish dependency: it calls `clearCanvasItems` which remains in `projectChatService.js`. To avoid a circular import, either (a) pass `clearCanvasItems` as a callback, (b) move `clearCanvasItems` to the canvas module from R19, or (c) move it into `canvasApplyService.js` directly. Option (c) is simplest — `clearCanvasItems` is only used by `applyCanvasItems`.
- The prompt builder functions (`buildTasksTextForPrompt`, `buildCanvasTextForPrompt`, `buildBriefSummary`) all query the database directly. A future refactor (R37) would have them accept pre-fetched data. For now, keep the DB queries inline.
- `VALID_CHAT_PRIORITIES` (line 17) is used by both `processCliOperations` (stays in projectChatService) and `applyCanvasItems` (moves to canvasApplyService). Move it to a shared location (e.g., `server/config.js` or the constants file from R11) to avoid duplication.
- `getProjectChatData` (not shown in audit — small function that composes session + messages + canvas for a project) stays in `projectChatService.js` as it's the primary data-fetching entry point.
- The direct `UPDATE projects` SQL in `applyCanvasItems` (line 1041 — stage regression) and `clearNeedsAssessment` (line 1057) bypass `projectService`. These are flagged as `// TODO: R37` for the repository layer.
