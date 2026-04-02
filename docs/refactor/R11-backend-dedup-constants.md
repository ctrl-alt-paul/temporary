# R11: Backend logAudit Dedup & Constants Consolidation

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R29, R30, R31, R32, R33, R34

## Current State
- File(s):
  - `server/services/gateService.js` (480 lines) — `logAudit` at lines 400-405
  - `server/services/taskService.js` (293 lines) — `logAudit` at lines 288-293
  - `server/services/impactService.js` (339 lines) — `logAudit` at lines 334-339
  - `server/services/taskResetService.js` (207 lines) — `logAudit` at lines 14-19
  - `server/services/orchestratorService.js` (1442 lines) — `logAudit` at lines 1190-1195
  - `server/services/canvasExtractor.js` (127 lines) — `VALID_SECTIONS` at lines 6-9
  - `server/services/ideasService.js` (345 lines) — `VALID_SECTIONS` at lines 89-92
  - `server/services/projectChatExtractor.js` (242 lines) — `VALID_SECTIONS` at lines 6-9
  - `server/services/stageSettingsService.js` (334 lines) — `VALID_ENGINES` at line 11
  - `server/services/cliEngineService.js` (1151 lines) — `VALID_ENGINES` at line 23
- Violations: Backend audit Section 6.2 (logAudit duplicated in 5 services), Section 6.4 (VALID_SECTIONS divergent in 3 files), Section 6.5 (VALID_ENGINES duplicated in 2 files).

## What To Do

### Item 1: Extract logAudit to shared utility

#### Step 1: Create the shared audit utility

Create `server/utils/audit.js`:

```js
const { randomUUID } = require('node:crypto');
const { getDb } = require('../db/sqlite');

/**
 * Insert an entry into the audit_log table.
 * @param {string} projectId
 * @param {string} action
 * @param {object} [details={}]
 */
function logAudit(projectId, action, details = {}) {
  const db = getDb();
  db.prepare(`INSERT INTO audit_log (id, project_id, action, details, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))`)
    .run(randomUUID(), projectId, action, JSON.stringify(details));
}

module.exports = { logAudit };
```

#### Step 2: Replace in all 5 services

For each of the following files, delete the local `logAudit` function definition and add `const { logAudit } = require('../utils/audit');` to the imports:

1. **`server/services/gateService.js`** — delete lines 400-405, add import at top. Also remove the local `const { randomUUID } = require('node:crypto')` import if `logAudit` was its only consumer (check other usages first).
2. **`server/services/taskService.js`** — delete lines 288-293, add import at top. Same check for `randomUUID`.
3. **`server/services/impactService.js`** — delete lines 334-339, add import at top. Same check for `randomUUID`.
4. **`server/services/taskResetService.js`** — delete lines 14-19, add import at top. Same check for `randomUUID`.
5. **`server/services/orchestratorService.js`** — delete lines 1190-1195, add import at top. Same check for `randomUUID`.

### Item 2: Consolidate VALID_SECTIONS

#### Step 3: Create shared constants file

Create `server/constants/sections.js`:

```js
/**
 * Valid canvas sections for Ideas Lab.
 * Used by canvasExtractor and ideasService.
 */
const VALID_CANVAS_SECTIONS = [
  'name', 'description', 'problem', 'users', 'features',
  'tech', 'constraints', 'risks', 'metrics', 'decisions', 'questions'
];

/**
 * Valid extraction sections for Project Chat.
 * Used by projectChatExtractor.
 */
const VALID_PROJECT_CHAT_SECTIONS = [
  'proposed_tasks', 'task_changes', 'removals',
  'brief_changes', 'decisions', 'questions'
];

module.exports = { VALID_CANVAS_SECTIONS, VALID_PROJECT_CHAT_SECTIONS };
```

#### Step 4: Fix the canvasExtractor bug and replace constants

**Bug fix:** `canvasExtractor.js` lines 6-9 is missing `'name'` compared to `ideasService.js` lines 89-92. The ideasService version includes `'name'` because the Ideas Lab canvas supports naming ideas via extraction. The canvasExtractor should also include `'name'` since it parses the same `<!--canvas:extract-->` tags. This is the bug identified in backend audit Section 6.4.

1. **`server/services/canvasExtractor.js`** — delete `VALID_SECTIONS` at lines 6-9, add `const { VALID_CANVAS_SECTIONS } = require('../constants/sections')`, replace all references from `VALID_SECTIONS` to `VALID_CANVAS_SECTIONS`.
2. **`server/services/ideasService.js`** — delete `VALID_SECTIONS` at lines 89-92, add `const { VALID_CANVAS_SECTIONS } = require('../constants/sections')`, replace all references from `VALID_SECTIONS` to `VALID_CANVAS_SECTIONS`.
3. **`server/services/projectChatExtractor.js`** — delete `VALID_SECTIONS` at lines 6-9, add `const { VALID_PROJECT_CHAT_SECTIONS } = require('../constants/sections')`, replace all references from `VALID_SECTIONS` to `VALID_PROJECT_CHAT_SECTIONS`.

### Item 3: Consolidate VALID_ENGINES

#### Step 5: Create shared engines constant

Create `server/constants/engines.js`:

```js
/**
 * Valid engine identifiers for task execution.
 */
const VALID_ENGINES = ['openclaw', 'claude-code', 'cursor', 'auto'];

module.exports = { VALID_ENGINES };
```

#### Step 6: Replace in both files

1. **`server/services/stageSettingsService.js`** — delete `const VALID_ENGINES = [...]` at line 11, add `const { VALID_ENGINES } = require('../constants/engines')`.
2. **`server/services/cliEngineService.js`** — delete `const VALID_ENGINES = [...]` at line 23, add `const { VALID_ENGINES } = require('../constants/engines')`.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/utils/audit.js` | Shared `logAudit` function for audit_log inserts | ~15 |
| `server/constants/sections.js` | `VALID_CANVAS_SECTIONS` and `VALID_PROJECT_CHAT_SECTIONS` | ~20 |
| `server/constants/engines.js` | `VALID_ENGINES` constant | ~8 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/gateService.js` | Remove local `logAudit`, import from `../utils/audit` |
| `server/services/taskService.js` | Remove local `logAudit`, import from `../utils/audit` |
| `server/services/impactService.js` | Remove local `logAudit`, import from `../utils/audit` |
| `server/services/taskResetService.js` | Remove local `logAudit`, import from `../utils/audit` |
| `server/services/orchestratorService.js` | Remove local `logAudit`, import from `../utils/audit` |
| `server/services/canvasExtractor.js` | Remove local `VALID_SECTIONS`, import `VALID_CANVAS_SECTIONS` from `../constants/sections` |
| `server/services/ideasService.js` | Remove local `VALID_SECTIONS`, import `VALID_CANVAS_SECTIONS` from `../constants/sections` |
| `server/services/projectChatExtractor.js` | Remove local `VALID_SECTIONS`, import `VALID_PROJECT_CHAT_SECTIONS` from `../constants/sections` |
| `server/services/stageSettingsService.js` | Remove local `VALID_ENGINES`, import from `../constants/engines` |
| `server/services/cliEngineService.js` | Remove local `VALID_ENGINES`, import from `../constants/engines` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Audit log entries still written correctly when: tasks transition, gates approve/reject, impact assessments change, tasks reset
- [ ] Ideas Lab canvas extractions still validate sections correctly (including `name` section)
- [ ] Project Chat canvas extractions still validate sections correctly
- [ ] Stage settings engine validation still accepts `openclaw`, `claude-code`, `cursor`, `auto`
- [ ] `grep -r "function logAudit" server/` returns only `server/utils/audit.js`
- [ ] `grep -r "VALID_SECTIONS\s*=" server/` returns zero results (all replaced with named imports)

## Notes
- The `canvasExtractor.js` missing `'name'` is likely a bug (backend audit Section 6.4). Adding `'name'` to the shared `VALID_CANVAS_SECTIONS` fixes it. Verify that canvasExtractor callers handle the `name` section correctly — `ideasService.addCanvasItem` already auto-syncs `idea.name` on the `name` section, so the parser should already produce valid extraction objects for it.
- After removing the local `logAudit` functions, check whether each file still needs its `randomUUID` import. Files that use `randomUUID` for other purposes (e.g., creating task IDs, assessment IDs) should keep the import.
- The `server/utils/` directory may not exist yet — create it before writing `audit.js`.
- The `server/constants/` directory may not exist yet — create it before writing `sections.js` and `engines.js`.
- `projectChatExtractor.js` has completely different sections from canvas — `proposed_tasks`, `task_changes`, etc. These are NOT interchangeable with canvas sections. The separate constant name `VALID_PROJECT_CHAT_SECTIONS` makes this explicit.
