# R12: Backend Gate Service DRY & Small Cleanups

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R34

## Current State
- File(s):
  - `server/services/gateService.js` (480 lines) — `approveAdvancement` at lines 172-218, `directAdvance` at lines 420-465, sharing ~40 lines of near-identical branch merge + git commit + push logic
  - `server/services/projectChatExtractor.js` (242 lines) — `buildProjectChatSystemPrompt` marked @deprecated
  - `server/data/mission-control.db` (0 bytes) — unused placeholder file
  - `server/dataLayer.js` (141 lines) — misleading name, only handles operational config (gateway settings, prompts)
- Violations: Backend audit Section 6.8 (approveAdvancement/directAdvance duplication), L4 (deprecated function), L2 (unused 0-byte file), L7 (misleading filename).

## What To Do

### Item 1: DRY approveAdvancement / directAdvance in gateService.js

#### Step 1: Identify the shared logic

In `server/services/gateService.js`, both `approveAdvancement` (lines 172-218) and `directAdvance` (lines 420-465) contain near-identical branch merge logic:

- Get the project path and current stage
- Determine source branch (stage branch) and target branch (main or next stage)
- Merge the stage branch into the target
- Git commit with a gate-related message
- Push to remote if GitHub is configured
- Tag the merge commit
- Call `gitCommitGate` with fire-and-forget `.catch()`

#### Step 2: Extract shared helper

Create an internal helper function `mergeAndAdvanceStage` within `gateService.js` (not exported):

```js
/**
 * Merge a stage branch into target, commit, tag, and push.
 * @param {object} params
 * @param {object} params.project - project record
 * @param {string} params.fromStage - stage being completed
 * @param {string} params.toStage - stage being entered
 * @param {string} params.commitMessage - git commit message
 * @returns {Promise<void>}
 */
async function mergeAndAdvanceStage({ project, fromStage, toStage, commitMessage }) {
  // ~20-25 lines: shared branch merge, commit, tag, push logic
  // extracted from approveAdvancement lines ~185-218 and directAdvance lines ~435-465
}
```

#### Step 3: Refactor both callers

- In `approveAdvancement` (around lines 185-218): replace the inline branch merge/commit/push/tag block with a call to `mergeAndAdvanceStage({ project, fromStage: currentStage, toStage: nextStage, commitMessage: `Gate approved: ${currentStage} → ${nextStage}` })`.
- In `directAdvance` (around lines 435-465): replace the inline branch merge/commit/push/tag block with a call to `mergeAndAdvanceStage({ project, fromStage: currentStage, toStage: nextStage, commitMessage: `Auto-advance: ${currentStage} → ${nextStage}` })`.
- Both callers keep their own pre-merge validation and post-merge DB updates (stage transition, audit log) — only the git operations are shared.

### Item 2: Remove deprecated buildProjectChatSystemPrompt

#### Step 4: Verify no callers remain

Search the entire `server/` directory for references to `buildProjectChatSystemPrompt`:

```bash
grep -r "buildProjectChatSystemPrompt" server/
```

Expected: only the definition in `projectChatExtractor.js` and possibly a comment. The function is marked `@deprecated` and was replaced by `buildCliSystemPrompt` (per backend audit L4).

#### Step 5: Remove the function

In `server/services/projectChatExtractor.js`:
- Delete the `buildProjectChatSystemPrompt` function definition
- Remove it from the `module.exports` object
- If there is a `@deprecated` JSDoc comment above it, delete that too

### Item 3: Remove unused 0-byte database file

#### Step 6: Delete the file

Delete `server/data/mission-control.db`. Per backend audit L2, this is a 0-byte file — it is not the active database (the active DB is managed by `server/db/sqlite.js` which uses the `DB_PATH` constant from `index.js`, typically pointing to `~/.openclaw/` or a workspace path).

Verify before deleting:
```bash
wc -c server/data/mission-control.db  # should be 0
grep -r "data/mission-control.db" server/  # should find no imports or references
```

If the `server/data/` directory becomes empty after deletion, remove the directory as well.

### Item 4: Rename dataLayer.js to configStore.js

#### Step 7: Identify all consumers

Search for all imports of `dataLayer`:
```bash
grep -r "dataLayer" server/
```

Per backend audit Section 4.1, `dataLayer.js` has only 3 consumers: `index.js`, `gatewayHttpClient.js`, `gatewayWsUtil.js`.

#### Step 8: Rename the file

Rename `server/dataLayer.js` to `server/configStore.js`.

#### Step 9: Update all imports

In each consumer file, update the require path:

1. **`server/index.js`** — change `require('./dataLayer')` to `require('./configStore')`
2. **`server/services/gatewayHttpClient.js`** — change `require('../dataLayer')` to `require('../configStore')`
3. **`server/services/gatewayWsUtil.js`** — change `require('../dataLayer')` to `require('../configStore')`

Keep the local variable name as `data` (or whatever the existing destructured name is) to minimize churn in the consuming code. Only the file path changes.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| (none — `configStore.js` is a rename, not a new file) | | |

## Files Modified
| File | Change |
|------|--------|
| `server/services/gateService.js` | Extract `mergeAndAdvanceStage` helper, refactor `approveAdvancement` and `directAdvance` to use it |
| `server/services/projectChatExtractor.js` | Remove deprecated `buildProjectChatSystemPrompt` function and its export |
| `server/dataLayer.js` | Rename to `server/configStore.js` |
| `server/index.js` | Update require path from `./dataLayer` to `./configStore` |
| `server/services/gatewayHttpClient.js` | Update require path from `../dataLayer` to `../configStore` |
| `server/services/gatewayWsUtil.js` | Update require path from `../dataLayer` to `../configStore` |

## Files Deleted
| File | Reason |
|------|--------|
| `server/data/mission-control.db` | 0-byte unused placeholder (backend audit L2) |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Gate approval flow works: approve advancement from ProjectDetail stage view, verify stage transitions correctly
- [ ] Direct/auto advance works: run pipeline, verify auto-advance gates merge and transition stages
- [ ] Git operations (branch merge, commit, tag, push) still execute correctly during gate advancement
- [ ] Gateway HTTP streaming still connects (configStore import works)
- [ ] Gateway WebSocket still connects (configStore import works)
- [ ] Prompts CRUD still works (configStore handles prompt storage)
- [ ] `grep -r "buildProjectChatSystemPrompt" server/` returns zero results
- [ ] `grep -r "dataLayer" server/` returns zero results
- [ ] `ls server/data/mission-control.db` returns "not found"

## Notes
- The `mergeAndAdvanceStage` helper should remain an internal (non-exported) function within `gateService.js`. It is specific to gate advancement and should not be used by other services.
- The fire-and-forget `.catch()` pattern on `gitCommitGate` calls (backend audit Section 5.5, gateService.js lines 192, 216, 345, 431, 439, 463) is a known silent failure issue. This refactor preserves the existing behavior — fixing error handling is a separate concern.
- When renaming `dataLayer.js` to `configStore.js`, also check for any references in documentation, scripts, or configuration files outside of `server/`. A `grep -r "dataLayer" .` at the repo root will catch these.
- The `server/data/` directory may contain other files — check before deleting the directory. Only delete the directory if it is empty after removing the 0-byte DB file.
- For the deprecated `buildProjectChatSystemPrompt` removal, if any test files reference it, update those tests as well. The replacement function `buildCliSystemPrompt` should already have test coverage.
