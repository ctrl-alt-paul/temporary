# R33: Split Backend cliEngineService.js

**Phase:** 3
**Effort:** M
**Risk:** Medium
**Dependencies:** R11
**Blocked by:** None
**Unblocks:** R37, R39

## Current State
- File(s): `server/services/cliEngineService.js` (1,151 lines, 21 exported functions, 12 internal functions)
- Violations: Single file handling CLI process spawning, model registry/catalog (lines 79–147), live model fetching via HTTP (lines 153–195), git safety operations (lines 1050–1151), project test runner (lines 1031–1043), Cursor gitignore management (lines 1004–1018), transcript JSONL file I/O (lines 29–69). `spawnCliEngine` (225 lines) and `spawnCliChatStream` (155 lines) share ~60% structure but are separate functions. `VALID_ENGINES` duplicated with `stageSettingsService.js` (line 23 vs stageSettingsService line 11).

## What To Do

### Step 1: Extract transcript management to `server/services/transcriptService.js`

1. Create `server/services/transcriptService.js`
2. Move from `cliEngineService.js`:
   - `CLI_LOGS_DIR` constant (line 26)
   - `ensureCliLogsDir` (lines 29–31) — creates the logs directory
   - `getTranscriptPath` (lines 34–36) — returns JSONL file path for a task attempt
   - `deleteTaskTranscripts` (lines 39–49) — deletes all transcript files for a task
   - `readTranscript` (lines 52–61) — reads and parses JSONL transcript events
   - `buildTranscriptSummary` (lines 64–69) — builds compact summary from events
3. Import dependencies:
   ```js
   import { existsSync, mkdirSync, readFileSync, unlinkSync, readdirSync } from 'node:fs'
   import { join } from 'node:path'
   import { homedir } from 'node:os'
   ```
4. Export: `getTranscriptPath`, `deleteTaskTranscripts`, `readTranscript`, `buildTranscriptSummary`, `ensureCliLogsDir`, `CLI_LOGS_DIR`
5. Update `cliEngineService.js` to import from `transcriptService.js`:
   ```js
   import { ensureCliLogsDir, CLI_LOGS_DIR, buildTranscriptSummary } from './transcriptService.js'
   ```
6. Update `server/index.js` (or `routes/tasks.js`): the `GET /api/tasks/:id/transcript` route (line 1321) calls `readTranscript` — update import from `transcriptService` instead of `cliEngineService`
7. Update `server/services/taskResetService.js`: if it calls `deleteTaskTranscripts`, update import

### Step 2: Extract model registry to `server/services/modelRegistryService.js`

8. Create `server/services/modelRegistryService.js`
9. Move from `cliEngineService.js`:
   - `CLAUDE_CODE_MODELS` array (lines 79–83) — static Claude Code model list
   - `CURSOR_MODELS_FALLBACK` array (lines 86–136) — static Cursor model fallback list
   - `_cachedCursorModels` and `_cursorModelsFetchedAt` cache variables (lines 138–141)
   - `CURSOR_CACHE_TTL_MS` constant (line 141)
   - `ENGINE_MODELS` getter object (lines 143–147) — maps engine name to model list
   - `fetchCursorModels` (lines 153–195) — live model fetch via `agent --list-models` with caching
10. Import dependencies:
    ```js
    import { exec as execCb } from 'node:child_process'
    import { promisify } from 'node:util'
    const execAsync = promisify(execCb)
    ```
11. Export: `ENGINE_MODELS`, `fetchCursorModels`, `CLAUDE_CODE_MODELS`
12. Update `cliEngineService.js`: remove model registry code, import from `modelRegistryService`:
    ```js
    import { ENGINE_MODELS } from './modelRegistryService.js'
    ```
13. Update `server/index.js` (or `routes/engines.js`): the `GET /api/engines/models` route (line 1237) returns `ENGINE_MODELS` — update import from `modelRegistryService`
14. Update `server/index.js` (or `routes/models.js`): the `GET /api/models` route (lines 408–423) may reference `fetchCursorModels` — update import

### Step 3: Extract git safety operations to `server/utils/git.js`

15. If `server/utils/git.js` already exists from R31, add to it. Otherwise create it.
16. Move from `cliEngineService.js`:
    - `hasUncommittedChanges` (lines 1050–1057) — checks `git status --porcelain`
    - `discardChanges` (lines 1066–1081) — hard reset to baseline + checkout + clean
    - `getHeadHash` (lines 1089–1096) — returns `git rev-parse HEAD`
    - `findBaselineHash` (lines 1102–1116) — walks git log for PS system/task commits
    - `getGitDiffSummary` (lines 1124–1151) — checks unstaged/staged/untracked/HEAD-moved changes
17. All functions take `projectPath` as first argument (they already do). No signature changes needed.
18. Import dependencies:
    ```js
    import { exec as execCb } from 'node:child_process'
    import { promisify } from 'node:util'
    const execAsync = promisify(execCb)
    ```
19. Export all 5 functions from `server/utils/git.js`
20. Update `cliEngineService.js` to import from `../utils/git.js`:
    ```js
    import { hasUncommittedChanges, discardChanges, getHeadHash, findBaselineHash, getGitDiffSummary } from '../utils/git.js'
    ```
21. Re-export from `cliEngineService.js` for backward compatibility:
    ```js
    export { hasUncommittedChanges, discardChanges, getHeadHash, findBaselineHash, getGitDiffSummary } from '../utils/git.js'
    ```
22. Update `server/services/projectChatService.js` (line 18): imports `getHeadHash` from `cliEngineService` — update to import from `../utils/git.js`
23. Update `server/services/taskRunnerService.js` (or `cliTaskRunner.js` after R30): uses `discardChanges`, `getHeadHash`, `findBaselineHash`, `hasUncommittedChanges`, `getGitDiffSummary` — update imports

### Step 4: Extract project test runner to `server/utils/testRunner.js`

24. Create `server/utils/testRunner.js`
25. Move from `cliEngineService.js`:
    - `TEST_TIMEOUT_MS` constant (line 21)
    - `runProjectTests` (lines 1031–1043) — executes test command via `child_process.exec`
26. Import dependencies:
    ```js
    import { exec as execCb } from 'node:child_process'
    import { promisify } from 'node:util'
    const execAsync = promisify(execCb)
    ```
27. Export: `runProjectTests`, `TEST_TIMEOUT_MS`
28. Update `cliEngineService.js`: remove test runner, import if still needed internally (it is not — `runProjectTests` is called by `taskRunnerService`)
29. Update `server/services/taskRunnerService.js` (or `cliTaskRunner.js` after R30): update import from `../utils/testRunner.js`

### Step 5: Extract Cursor gitignore management

30. Move `ensureCursorGitignore` (lines 1004–1018) from `cliEngineService.js` into `server/utils/git.js` — it is a git-related filesystem operation
31. Update callers: `ensureCursorGitignore` is called from `spawnCliEngine` (within `cliEngineService.js`) — import from `../utils/git.js`

### Step 6: Clean up `cleanupTaskFiles`

32. The `cleanupTaskFiles` function (lines 988–998) handles post-task cleanup (deleting system prompt temp file and Cursor task.mdc). Keep it in `cliEngineService.js` — it is tightly coupled to CLI spawning. No move needed.

### Step 7: Update imports in consuming files

33. Update `server/index.js` (or route files):
    - `readTranscript` → import from `transcriptService`
    - `ENGINE_MODELS` / `fetchCursorModels` → import from `modelRegistryService`
    - `getHeadHash`, `hasUncommittedChanges` etc. → still available via `cliEngineService` re-exports
34. Verify no other files import the moved functions directly from `cliEngineService`

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/services/transcriptService.js` | Transcript JSONL I/O: read, write, delete, summarize | ~60 |
| `server/services/modelRegistryService.js` | `ENGINE_MODELS`, `fetchCursorModels`, `CLAUDE_CODE_MODELS`, `CURSOR_MODELS_FALLBACK` | ~140 |
| `server/utils/testRunner.js` | `runProjectTests` — exec wrapper for project test commands | ~25 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/cliEngineService.js` | Remove ~370 lines: transcript mgmt (~40), model registry (~120), git ops (~100), test runner (~15), cursor gitignore (~15). Add imports from extracted modules. Re-export git functions for backward compat. Target: ~780 lines. |
| `server/utils/git.js` | Add `hasUncommittedChanges`, `discardChanges`, `getHeadHash`, `findBaselineHash`, `getGitDiffSummary`, `ensureCursorGitignore` (~120 lines). If created in R31, merge with existing git functions. |
| `server/services/projectChatService.js` | Update `getHeadHash` import from `../utils/git.js` (line 18) |
| `server/services/taskRunnerService.js` (or `cliTaskRunner.js`) | Update imports: git ops from `../utils/git.js`, `runProjectTests` from `../utils/testRunner.js` |
| `server/index.js` (or route files) | Update imports for `readTranscript`, `ENGINE_MODELS`, `fetchCursorModels` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] CLI task execution works end-to-end for Claude Code engine
- [ ] CLI task execution works end-to-end for Cursor engine
- [ ] Project Chat streaming works (`POST /api/project-chat/:id/stream`)
- [ ] `GET /api/engines/models` returns correct model lists for all engines
- [ ] `GET /api/models` returns model list (if Cursor model fetch is used)
- [ ] `GET /api/tasks/:id/transcript` returns transcript data correctly
- [ ] Task reset cleans up transcripts (`deleteTaskTranscripts` called from `taskResetService`)
- [ ] Git discard/revert works during task failure in CLI engineering path
- [ ] `hasUncommittedChanges` returns correct status
- [ ] `runProjectTests` works from task runner for QA validation
- [ ] Cursor gitignore management works (`ensureCursorGitignore` called during Cursor tasks)
- [ ] Engine availability check still works (`checkEngineAvailability`)
- [ ] Engine auth check still works (`checkEngineAuth`)
- [ ] Engine resolution works (`getEffectiveEngine`, `getEffectiveModel`)

## Notes
- `cliEngineService.js` at ~780 lines after this refactor is still above the 700-line hard cap. The remaining bulk is `spawnCliEngine` (225 lines) and `spawnCliChatStream` (155 lines). Further reduction requires R39 (engine abstraction) which unifies shared structure between these two spawn functions.
- `server/utils/git.js` will be shared between `projectService` (R31), `cliEngineService` (this ticket), `gateService`, and `githubService`. Design the API to take `projectPath` as first argument. The R31 git functions (`gitInit`, `gitCommitAll`, etc.) are write operations; the R33 git functions (`hasUncommittedChanges`, `discardChanges`, etc.) are read/safety operations. Both belong in the same utility.
- The `VALID_ENGINES` constant duplication (cliEngineService line 23, stageSettingsService line 11) is addressed in R11 (backend dedup constants). If R11 is not yet done, leave the duplicate for now and add a `// TODO: R11 — consolidate VALID_ENGINES` comment.
- The re-exports from `cliEngineService.js` for git operations are a backward-compatibility bridge. New code should import from `../utils/git.js` directly. Add `// @deprecated — import from ../utils/git.js` on each re-export.
- `buildTranscriptSummary` is only used internally by `spawnCliEngine` (for resume prompts). After extraction, `cliEngineService` imports it from `transcriptService`.
- `fetchCursorModels` shells out to `agent --list-models` with a 15s timeout. This is the only HTTP/CLI call in the model registry. The static fallback (`CURSOR_MODELS_FALLBACK`) ensures the UI always has models to display even if the fetch fails.
