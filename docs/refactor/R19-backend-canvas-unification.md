# R19: Backend Canvas CRUD Unification

**Phase:** 2
**Effort:** M
**Risk:** Medium
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R34

## Current State
- File(s):
  - `server/services/ideasService.js` (345 lines) -- canvas CRUD at lines 89-232, `VALID_SECTIONS` at lines 89-92, `addCanvasItem` at line 115, `getCanvasItems` at line 94, `getCanvasState` at line 103, `updateCanvasItem` at line 146, `deleteCanvasItem` at line 182, `buildCanvasStateForPrompt` at line 194
  - `server/services/projectChatService.js` (1,080 lines) -- canvas CRUD at lines 160-240, `VALID_SECTIONS` imported from `projectChatExtractor.js`, `addCanvasItem` at line 191, `getCanvasItems` at line ~160, `getCanvasState` at line ~175, `updateCanvasItem` at line 211, `deleteCanvasItem` at line 229, `clearCanvasItems` at line 235
  - `server/services/projectChatExtractor.js` (242 lines) -- `VALID_SECTIONS` defined at line 6, exported at line 242
  - `server/services/canvasExtractor.js` (127 lines) -- separate extractor for Ideas Lab canvas
- Violations: `addCanvasItem()`, `getCanvasState()`, `updateCanvasItem()`, `deleteCanvasItem()` are structurally duplicated between ideasService.js and projectChatService.js. Both follow the same pattern: validate section, generate UUID, compute next sort_order, INSERT, return created row. `buildXxxForPrompt()` helpers use the same iteration pattern. See backend audit Section 8.6.

Key differences to preserve:
| Aspect | Ideas Lab (ideasService) | Project Chat (projectChatService) |
|--------|-------------------------|-----------------------------------|
| Table | `canvas_items` | `project_chat_canvas` |
| Foreign key | `idea_id` | `project_id` |
| VALID_SECTIONS | 15 sections: name, description, problem, users, features, design, tech, scale, monetisation, competitive, constraints, risks, metrics, decisions, questions | 6 sections: proposed_tasks, task_changes, removals, brief_changes, decisions, questions |
| Extra columns (add) | priority, severity, blocking, rationale, sourceMessageId | sourceMessageId only |
| Extra columns (update) | priority, severity, blocking, rationale | (none beyond content, section, sort_order) |
| Side effects (add) | Syncs idea `name` when canvas `name` section has 1 item; touches `ideas.updated_at` | No side effects beyond INSERT |
| Side effects (update) | Syncs idea name; touches `ideas.updated_at` | No side effects |
| Side effects (delete) | Touches `ideas.updated_at` | No side effects |
| Soft-archive | None | `applied_at` timestamp via `clearCanvasItems()` |
| getCanvasState return | `{ sections, completionPct, filledSections, totalSections }` | `{ sections, actionableCount, totalItems, appliedItems }` |

## What To Do

1. **Create `server/services/canvasService.js`** with a factory function that generates canvas CRUD for a given configuration:

   ```js
   /**
    * createCanvasCrud(config) -- factory for table-specific canvas CRUD operations.
    *
    * @param {Object} config
    * @param {string} config.table        -- 'canvas_items' or 'project_chat_canvas'
    * @param {string} config.foreignKey   -- 'idea_id' or 'project_id'
    * @param {string[]} config.validSections
    * @param {string[]} config.extraInsertCols  -- e.g. ['priority','severity','blocking','rationale']
    * @param {string[]} config.extraUpdateCols  -- e.g. ['priority','severity','blocking','rationale']
    * @param {Object} config.hooks        -- optional { afterAdd, afterUpdate, afterDelete }
    */
   export function createCanvasCrud(config) { ... }
   ```

2. **Implement core CRUD in the factory:**

   a. **`getItems(parentId)`:**
      - `SELECT * FROM ${table} WHERE ${foreignKey} = ? ORDER BY section, sort_order ASC`
      - For `project_chat_canvas`, add `AND applied_at IS NULL` filter (configurable via `config.activeFilter`).

   b. **`getItem(id)`:**
      - `SELECT * FROM ${table} WHERE id = ?`

   c. **`addItem(parentId, fields)`:**
      - Validate `fields.section` against `config.validSections`.
      - Generate UUID, compute next `sort_order` for `(parentId, section)`.
      - Build INSERT with base columns (`id`, `${foreignKey}`, `section`, `content`, `sort_order`, `source_message_id`, `created_at`, `updated_at`) plus `config.extraInsertCols`.
      - Call `config.hooks.afterAdd?.(parentId, item)` if defined.
      - Return the inserted row.

   d. **`updateItem(id, updates)`:**
      - Allowed keys: `['content', 'section', 'sort_order', ...config.extraUpdateCols]`.
      - Build dynamic SET clause (same pattern as both services).
      - Handle boolean conversion for `blocking` column if present in `extraUpdateCols`.
      - Call `config.hooks.afterUpdate?.(id, updates)` if defined.
      - Return updated row.

   e. **`deleteItem(id)`:**
      - Optionally look up `parentId` from the row before deletion (for hook use).
      - `DELETE FROM ${table} WHERE id = ?`.
      - Call `config.hooks.afterDelete?.(parentId)` if defined.

3. **Refactor `server/services/ideasService.js`:**
   - Add import: `import { createCanvasCrud } from './canvasService.js'`
   - Create the Ideas Lab canvas instance at module level:
     ```js
     const VALID_SECTIONS = [
       'name', 'description', 'problem', 'users', 'features', 'tech',
       'constraints', 'risks', 'metrics', 'decisions', 'questions'
     ]

     const ideasCanvas = createCanvasCrud({
       table: 'canvas_items',
       foreignKey: 'idea_id',
       validSections: VALID_SECTIONS,
       extraInsertCols: ['priority', 'severity', 'blocking', 'rationale'],
       extraUpdateCols: ['priority', 'severity', 'blocking', 'rationale'],
       hooks: {
         afterAdd: (ideaId, item) => { syncIdeaName(ideaId, item); touchIdeaUpdatedAt(ideaId) },
         afterUpdate: (id, updates) => { syncIdeaNameOnUpdate(id, updates); touchIdeaUpdatedAtFromItem(id) },
         afterDelete: (ideaId) => { touchIdeaUpdatedAt(ideaId) },
       },
     })
     ```
   - Extract the idea name sync logic (lines 134-141 in `addCanvasItem`, lines 167-178 in `updateCanvasItem`) into private helpers `syncIdeaName(ideaId, item)` and `syncIdeaNameOnUpdate(id, updates)`.
   - Extract `touchIdeaUpdatedAt(ideaId)` helper (line 142: `db.prepare("UPDATE ideas SET updated_at = datetime('now') WHERE id = ?").run(ideaId)`).
   - Replace `getCanvasItems` (line 94) with `ideasCanvas.getItems`.
   - Replace `addCanvasItem` (line 115) with `ideasCanvas.addItem`.
   - Replace `updateCanvasItem` (line 146) with `ideasCanvas.updateItem`.
   - Replace `deleteCanvasItem` (line 182) with `ideasCanvas.deleteItem`.
   - Keep `getCanvasState` (line 103) as a wrapper around `ideasCanvas.getItems` that computes `completionPct`, `filledSections`, `totalSections` -- this is Ideas-specific aggregation.
   - Keep `buildCanvasStateForPrompt` (line 194) as-is -- it calls `getCanvasState` and formats for prompt injection.
   - Continue exporting `VALID_SECTIONS` (line 345) for backward compatibility.

4. **Refactor `server/services/projectChatService.js`:**
   - Add import: `import { createCanvasCrud } from './canvasService.js'`
   - Create the Project Chat canvas instance at module level:
     ```js
     const projectChatCanvas = createCanvasCrud({
       table: 'project_chat_canvas',
       foreignKey: 'project_id',
       validSections: VALID_SECTIONS,  // imported from projectChatExtractor.js
       extraInsertCols: [],
       extraUpdateCols: [],
       activeFilter: 'applied_at IS NULL',
     })
     ```
   - Replace `getCanvasItems` with `projectChatCanvas.getItems`.
   - Replace `addCanvasItem` (line 191) with `projectChatCanvas.addItem`.
   - Replace `updateCanvasItem` (line 211) with `projectChatCanvas.updateItem`.
   - Replace `deleteCanvasItem` (line 229) with `projectChatCanvas.deleteItem`.
   - Keep `clearCanvasItems` (line 235) in projectChatService -- it uses `UPDATE ... SET applied_at = datetime('now')`, which is a Project Chat-specific soft-archive pattern, not generic CRUD.
   - Keep `getCanvasState` as a wrapper that computes `actionableCount`, `totalItems`, `appliedItems` -- this is Project Chat-specific aggregation.

5. **Keep VALID_SECTIONS definitions in their current locations:**
   - Ideas Lab: `VALID_SECTIONS` stays in `ideasService.js` (line 89) and is passed to the factory.
   - Project Chat: `VALID_SECTIONS` stays in `projectChatExtractor.js` (line 6) and is imported by projectChatService.js.
   - Do NOT merge the two VALID_SECTIONS lists -- they are intentionally different (11 sections vs 6 sections).

6. **Update route handlers in `server/index.js`** (if any call the old function names directly):
   - Lines 642-674 (Ideas canvas routes): verify they call `ideas.getCanvasState()`, `ideas.addCanvasItem()`, etc. -- these should still work as the ideasService re-exports through the same function names.
   - Lines 810-834 (Project Chat canvas routes): verify they call `projectChat.addCanvasItem()`, etc.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/services/canvasService.js` | Factory function `createCanvasCrud()` for table-agnostic canvas CRUD | ~90 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/ideasService.js` | Replace inline canvas CRUD (lines 94-189) with `ideasCanvas` instance from `createCanvasCrud()`; extract name-sync and touch-updated helpers |
| `server/services/projectChatService.js` | Replace inline canvas CRUD (lines 160-232) with `projectChatCanvas` instance from `createCanvasCrud()` |
| `server/index.js` | No changes expected (routes call service-level exports which maintain the same API) |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Ideas Lab canvas: add, update, delete items works
- [ ] Ideas Lab canvas: section validation rejects invalid sections
- [ ] Ideas Lab canvas: idea name syncs when canvas `name` section has exactly 1 item
- [ ] Ideas Lab canvas: `ideas.updated_at` is touched on add/update/delete
- [ ] Ideas Lab canvas: `getCanvasState` returns correct `completionPct` and `filledSections`
- [ ] Ideas Lab canvas: `buildCanvasStateForPrompt` produces correct prompt text
- [ ] Project Chat canvas: add, update, delete items works
- [ ] Project Chat canvas: section validation rejects invalid sections
- [ ] Project Chat canvas: `getCanvasItems` filters out `applied_at IS NOT NULL` rows
- [ ] Project Chat canvas: `clearCanvasItems` sets `applied_at` timestamp correctly
- [ ] Project Chat canvas: `getCanvasState` returns correct `actionableCount` and `totalItems`
- [ ] API routes for Ideas canvas (GET/POST/PATCH/DELETE `/api/ideas/:id/canvas`) all work
- [ ] API routes for Project Chat canvas (POST/PATCH/DELETE `/api/project-chat/:id/canvas`) all work

## Notes
- The `blocking` column in `canvas_items` is stored as integer (0/1) but accepted as boolean in the API. The factory's `addItem` and `updateItem` must handle the boolean-to-integer conversion for columns that need it. Pass a `booleanCols: ['blocking']` config option or handle it in the hook.
- `ideasService.js` has additional canvas-related functions beyond CRUD: `buildCanvasStateForPrompt` (line 194), `getBriefFromCanvas` (if it exists). These are domain-specific and should NOT be moved to the shared service.
- The `projectChatExtractor.js` also exports `SECTION_LABELS` alongside `VALID_SECTIONS`. The shared canvas service does not need to know about labels -- those remain in the extractor.
- Risk is Medium because the canvas CRUD is called during LLM streaming (both Ideas Lab and Project Chat extract canvas operations from LLM responses and call `addCanvasItem` in real-time). Any regression here would break the core chat-to-canvas flow. Test thoroughly with actual LLM interactions.
- The `canvasExtractor.js` (127 lines) and `projectChatExtractor.js` (242 lines) are the LLM response parsers. They are NOT part of this refactor -- they remain separate because their parsing logic (tag formats, section schemas, content types) is fundamentally different between Ideas Lab and Project Chat (see backend audit Section 8.5).
