# R38: Backend Error Handling

**Phase:** 4
**Effort:** M
**Risk:** Medium
**Dependencies:** R29, R37
**Blocked by:** None (R29 needed for router/middleware; R37 reduces query-level error surface)
**Unblocks:** None

## Current State
- **Zero custom error classes** — all errors use plain `new Error(string)`. No way to programmatically distinguish "not found" from "validation" from "conflict" errors (audit Section 5.1).
- **Single global try/catch** wrapping all routes in `index.js` (lines 2124–2127). Returns 500 for any uncaught error.
- **No global error handler middleware** — the app uses raw `http.createServer` with manual routing (audit Section 5.3).
- **Errors returned as HTTP 200** in several routes: `index.js:387` (log read failure), `index.js:422` (model list failure), `index.js:518-519` and `index.js:536` (memory endpoints returning `200` with `{ ok: false }`) (audit Section 5.4).
- **Inconsistent status codes**: "not found" errors use both 400 and 404 interchangeably. The overwhelming majority of catch blocks return 400 regardless of error type. Only a handful of routes correctly return 500 for internal errors (audit Section 5.4).
- **~12 fire-and-forget `.catch()` blocks** that only log — silent failures where upstream callers never learn of the error (audit Section 5.5).
- **~100+ bare `catch {}` blocks** that completely swallow exceptions with no logging. Major concentrations in `cliEngineService.js` (~21), `projectService.js` (~20), `orchestratorService.js` (~13), `validationService.js` (~12), `costService.js` (~7) (audit Section 5.6).
- **~25 identical `if (!thing) throw new Error('X not found')` guards** scattered across services (audit Section 6.10).

## What To Do

### Step 1: Create custom error classes in `server/utils/errors.js`

1. Create `server/utils/errors.js`
2. Define custom error classes:
   ```js
   export class AppError extends Error {
     constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
       super(message)
       this.name = this.constructor.name
       this.statusCode = statusCode
       this.code = code
     }
   }

   export class NotFoundError extends AppError {
     constructor(entity, id) {
       super(`${entity} not found${id ? `: ${id}` : ''}`, 404, 'NOT_FOUND')
       this.entity = entity
       this.entityId = id
     }
   }

   export class ValidationError extends AppError {
     constructor(message, details = null) {
       super(message, 400, 'VALIDATION_ERROR')
       this.details = details
     }
   }

   export class ConflictError extends AppError {
     constructor(message) {
       super(message, 409, 'CONFLICT')
     }
   }

   export class PipelineRunningError extends ConflictError {
     constructor(projectId) {
       super(`Pipeline is running for project ${projectId}. Stop the pipeline first.`)
       this.projectId = projectId
     }
   }

   export class EngineError extends AppError {
     constructor(message, engine) {
       super(message, 503, 'ENGINE_ERROR')
       this.engine = engine
     }
   }
   ```
3. Export all classes

### Step 2: Create global error handler middleware

4. Create `server/middleware/errorHandler.js`
5. Implement a global error handler that maps error types to HTTP responses:
   ```js
   import { AppError } from '../utils/errors.js'

   export function errorHandler(err, req, res) {
     // Already sent headers — can't respond
     if (res.headersSent) {
       console.error('[ErrorHandler] Headers already sent:', err.message)
       return
     }

     // Known application errors — use their status code
     if (err instanceof AppError) {
       const body = {
         error: err.message,
         code: err.code,
       }
       if (err.details) body.details = err.details
       sendJson(res, err.statusCode, body)
       return
     }

     // Unknown errors — always 500
     console.error('[ErrorHandler] Unhandled error:', err)
     sendJson(res, 500, { error: 'Internal server error', code: 'INTERNAL_ERROR' })
   }
   ```
6. If R29 has been done (route file split with router), integrate as router-level error middleware
7. If R29 has NOT been done, wrap the existing route handler in `index.js` with the error handler:
   ```js
   // Replace lines 2124-2127 global catch with:
   } catch (err) {
     errorHandler(err, null, res)
   }
   ```

### Step 3: Standardize error response shape

8. Define a standard error response shape:
   ```json
   {
     "error": "Human-readable message",
     "code": "MACHINE_READABLE_CODE"
   }
   ```
9. Optional fields: `details` (for validation errors), `entity` / `entityId` (for not-found errors)
10. Update `sendCors` helper (or router response helper) to use this shape consistently

### Step 4: Replace `throw new Error('X not found')` with `NotFoundError`

11. Search for the pattern `throw new Error.*not found` across all service files
12. Replace each with the appropriate `NotFoundError`:
    ```js
    // Before:
    if (!project) throw new Error('Project not found')
    // After:
    if (!project) throw new NotFoundError('Project', projectId)
    ```
13. Files with the most "not found" guards (~25 total):
    - `projectService.js` — project lookups
    - `projectChatService.js` — project and session lookups
    - `orchestratorService.js` — task, project, deliverable lookups
    - `taskRunnerService.js` — task and project lookups
    - `gateService.js` — project lookups
    - `ideasService.js` — idea and brief lookups
    - `impactService.js` — assessment lookups
14. After this step, the global error handler maps `NotFoundError` → HTTP 404 automatically

### Step 5: Replace validation `throw new Error(...)` with `ValidationError`

15. Search for common validation error patterns: `throw new Error('Missing...`)`, `throw new Error('Invalid...')`, `throw new Error('...required')`
16. Replace with `ValidationError`:
    ```js
    // Before:
    if (!body.title) throw new Error('Title is required')
    // After:
    if (!body.title) throw new ValidationError('Title is required')
    ```
17. Key files:
    - `taskService.js` — task creation validation
    - `projectChatService.js` — canvas apply validation, operation validation
    - `ideasService.js` — brief generation validation (e.g., "requires >= 4 canvas sections")
    - `importService.js` — import validation
    - `gateService.js` — advancement validation

### Step 6: Replace conflict errors with `ConflictError` / `PipelineRunningError`

18. Search for pipeline-running checks that throw plain errors:
    ```js
    // Before:
    if (activePipeline) throw new Error('Pipeline is already running')
    // After:
    if (activePipeline) throw new PipelineRunningError(projectId)
    ```
19. Files: `taskRunnerService.js`, `projectChatService.js` (or `canvasApplyService.js` after R34)

### Step 7: Fix errors returned as HTTP 200

20. Fix `index.js:387` (or `routes/psLogs.js`): `GET /api/ps-logs` — log read failure currently returns `200` with `{ logs: err.message }`. Change to `500`:
    ```js
    // Before:
    sendCors(res, 200, { logs: err.message })
    // After:
    throw new AppError('Failed to read logs', 500)
    ```
21. Fix `index.js:422` (or `routes/models.js`): `GET /api/models` — model fetch failure returns `200` with `{ models: [] }`. This one may be intentional (graceful degradation). Add a comment if keeping as-is, or return 200 with an `error` field:
    ```js
    sendCors(res, 200, { models: [], warning: 'Model fetch failed' })
    ```
22. Fix `index.js:518-519` (or `routes/memory.js`): memory status failure returns `200` with `{ ok: false }`. Change to let the error propagate to the error handler.
23. Fix `index.js:536` (or `routes/memory.js`): memory search failure — same fix as above.

### Step 8: Standardize catch blocks in route handlers

24. Audit remaining per-route `try/catch` blocks that return `400` regardless of error type
25. Remove per-route catch blocks where the global error handler would produce the correct response:
    ```js
    // Before (typical pattern):
    try {
      const result = await someService.doThing(id)
      sendCors(res, 200, result)
    } catch (err) {
      sendCors(res, 400, { error: err.message })  // Always 400!
    }

    // After (let error handler decide):
    const result = await someService.doThing(id)
    sendCors(res, 200, result)
    // Global error handler maps NotFoundError→404, ValidationError→400, unknown→500
    ```
26. Keep per-route catch blocks ONLY where the route needs custom error handling (e.g., SSE streams that must send an error event before closing)

### Step 9: Audit and classify bare `catch {}` blocks

27. For each bare `catch {}` block (~100+), classify as:
    - **Intentional fallback** — JSON parse, best-effort filesystem, optional feature. Add a comment: `catch { /* best-effort: [reason] */ }`
    - **Bug** — swallowed error that hides real failures. Add `console.warn`:
      ```js
      catch (err) { console.warn('[Service] Operation failed:', err.message) }
      ```
28. Priority files (highest concentration):
    - `cliEngineService.js` (~21 bare catches) — many are intentional (filesystem ops, git checks). Verify each.
    - `projectService.js` (~20 bare catches) — mix of intentional (directory exists check) and suspicious
    - `orchestratorService.js` (~13 bare catches) — several in prompt building are suspicious
    - `validationService.js` (~12 bare catches) — many in validation checks may hide real errors
29. Do NOT attempt to fix all 100+ in one pass. Classify and comment the top 4 files first; file follow-ups for the rest.

### Step 10: Audit fire-and-forget `.catch()` blocks

30. Review the 12 fire-and-forget `.catch()` locations (audit Section 5.5):
    - `index.js:721` — `gitInit` failure: This should at minimum log a warning. If git init fails, the project will be broken.
    - `index.js:964-966` — schema file read: Acceptable (optional feature).
    - `index.js:1433` — git commit after deliverable review: Should log warning — delivery may appear committed but isn't.
    - `index.js:1441` — INDEX.md update: Acceptable (cosmetic).
    - `index.js:1713` — phase doc/INDEX update: Same as above.
    - `orchestratorService.js:668` — auto-advance failure: **Critical** — silent failure means stage won't advance. Add error event emission or retry.
    - `gateService.js:192,216,345,431,439,463` — `gitCommitGate` failures: Acceptable (git commit is best-effort auxiliary).
    - `taskRunnerService.js:2046` — recovery file save: Should log warning.
    - `projectService.js:1026,1148` — directory removal: Acceptable (cleanup).
31. For critical ones (`orchestratorService.js:668`), add proper error handling:
    ```js
    // Before:
    gateService.directAdvance(projectId).catch(err => console.error('Auto-advance failed:', err))
    // After:
    gateService.directAdvance(projectId).catch(err => {
      console.error('[Orchestrator] Auto-advance failed for project', projectId, err.message)
      // TODO: emit event or queue retry
    })
    ```

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/utils/errors.js` | `AppError`, `NotFoundError`, `ValidationError`, `ConflictError`, `PipelineRunningError`, `EngineError` | ~60 |
| `server/middleware/errorHandler.js` | Global error handler mapping error types to HTTP responses | ~40 |

## Files Modified
| File | Change |
|------|--------|
| `server/index.js` (or router setup) | Replace global try/catch (lines 2124-2127) with `errorHandler`. Remove per-route catch blocks where redundant. Fix 200-status error responses. |
| All service files (~19) | Replace `throw new Error('X not found')` with `throw new NotFoundError(...)`. Replace validation errors with `ValidationError`. Replace conflict errors with `ConflictError`. |
| `cliEngineService.js` | Classify ~21 bare catch blocks. Add comments or logging. |
| `projectService.js` | Classify ~20 bare catch blocks. |
| `orchestratorService.js` | Classify ~13 bare catch blocks. Fix auto-advance silent failure (line 668). |
| `validationService.js` | Classify ~12 bare catch blocks. |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] 404 responses returned for all "not found" scenarios (test with invalid project/task/idea IDs)
- [ ] 400 responses returned for validation errors (test with missing required fields)
- [ ] 409 responses returned for conflict errors (test running pipeline + try to apply canvas)
- [ ] 500 responses returned for genuine internal errors (mock a DB failure)
- [ ] Error response shape is consistent: `{ error, code }` on all error responses
- [ ] No errors returned as HTTP 200 (except intentional graceful degradation with comments)
- [ ] SSE streams still handle errors correctly (send error event before closing)
- [ ] Auto-advance failure in `orchestratorService` is no longer silent
- [ ] All bare catch blocks in top 4 files are classified and documented

## Notes
- This refactor has the widest blast radius after R37. Every service file is touched. Execute in order: Step 1 (error classes) → Step 2 (error handler) → Step 4-6 (service-by-service error replacement) → Step 7-8 (route fixes) → Step 9-10 (catch audit).
- The custom error classes are intentionally simple. Do NOT add i18n, error codes registries, or serialization. Just extend `Error` with a `statusCode` and `code` property.
- `PipelineRunningError` extends `ConflictError` (409) because it represents a state conflict — the pipeline is running and the requested operation conflicts with that state.
- `EngineError` (503) is for CLI engine failures (engine not installed, auth failed, rate limited). The frontend should show a retry prompt for these.
- The ~100+ bare catch blocks should NOT all be converted to throw in one pass. Many are defensive (JSON.parse fallbacks, fs.existsSync alternatives, best-effort cleanup). The goal is to classify and comment — not to remove all catch blocks.
- SSE streams (`POST /api/project-chat/:id/stream`, `GET /api/pipeline/events`) cannot use the standard error handler once headers are sent. These routes must keep their own error handling that sends an SSE error event before closing the stream.
- The `{ ok: false, error: ... }` pattern in memory routes (`index.js:518, 536`) is a frontend contract. Verify the frontend handles both the old 200 + `{ ok: false }` and the new 500 + `{ error }` before switching. Or keep the 200 pattern and add a comment explaining why.
