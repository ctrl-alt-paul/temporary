# R39: Backend Engine Abstraction

**Phase:** 4
**Effort:** M
**Risk:** Medium
**Dependencies:** R32, R33
**Blocked by:** None
**Unblocks:** None

## Current State
- `spawnCliEngine` (lines 312–536, 225 lines) and `spawnCliChatStream` (lines 560–714, 155 lines) in `cliEngineService.js` share ~60% structure but are separate functions. Both handle: argument building, process spawning, output buffering, timeout/stall detection, abort handling, and result parsing — with per-engine branches for Claude Code vs Cursor throughout (audit Section 3.3).
- Claude Code and Cursor have clean per-engine branches for arg building and output parsing, but the spawning/monitoring/timeout logic is duplicated between the two spawn functions (audit Section 3.3).
- Prompt construction is scattered across 5 files (audit Section 9.7):
  - `orchestratorService.js`: `buildEngineeringPrompt` (144 lines), `buildStandardPrompt` (124 lines) — moved to `server/prompts/taskPromptBuilder.js` in R32
  - `projectChatService.js`: `buildCliSystemPrompt` (99 lines) — moved to `server/prompts/projectChatPromptBuilder.js` in R34
  - `canvasExtractor.js`: `buildIdeasLabSystemPrompt` (45 lines)
  - `projectChatExtractor.js`: `buildProjectChatSystemPrompt` (117 lines, deprecated)
  - `index.js`: `buildDexReviewPrompt` (68 lines) — moved to `dexReviewService.js` in R29
- No engine interface/abstraction — adding a new engine (e.g., Codex, Windsurf) requires modifying `spawnCliEngine` and `spawnCliChatStream` with new branches.

## What To Do

### Step 1: Define engine interface in `server/engines/engineInterface.js`

1. Create `server/engines/` directory
2. Create `server/engines/engineInterface.js` defining the shared contract:
   ```js
   /**
    * Engine interface — each engine (Claude Code, Cursor) implements:
    *
    * buildTaskArgs(options) → string[]
    *   Returns CLI argument array for task execution (spawnCliEngine path).
    *   options: { projectPath, prompt, systemPromptFile, model, timeout, allowedTools, mode, resumeSessionId }
    *
    * buildChatArgs(options) → string[]
    *   Returns CLI argument array for chat streaming (spawnCliChatStream path).
    *   options: { projectPath, prompt, systemPromptFile, jsonSchema, model, resumeSessionId, allowedTools, responseMode }
    *
    * parseResult(stdout, stderr, exitCode) → { result, usage, cost, sessionId, error, timedOut, isRateLimit }
    *   Parses CLI output into a normalized result object.
    *
    * parseChatResult(stdout, stderr, exitCode) → { result, structuredOutput, usage, cost, sessionId, error, timedOut }
    *   Parses chat CLI output into a normalized result object.
    *
    * getCommand() → string
    *   Returns the CLI command name (e.g., 'claude', 'agent').
    *
    * cleanup(taskId, engine, projectPath)
    *   Post-task cleanup (temp files, cursor .mdc, etc.).
    */
   ```
3. This is a documentation/contract file — no runtime enforcement needed in plain JS. The implementations just follow the pattern.

### Step 2: Create `server/engines/claudeCodeEngine.js`

4. Create `server/engines/claudeCodeEngine.js`
5. Extract from `spawnCliEngine` (lines 312–536) — the Claude Code branches:
   - `getCommand()` → returns `'claude'`
   - `buildTaskArgs(options)` — extracts the Claude Code arg-building logic:
     - `-p` flag for non-interactive
     - `--model` flag
     - `--output-format stream-json`
     - `--max-turns 50`
     - `--system-prompt-file` flag
     - `--allowedTools` flag
     - `--mode` flag (plan mode for analysis)
     - `--resume` flag
   - `parseResult(stdout, stderr, exitCode)` — extracts Claude Code result parsing:
     - NDJL event stream parsing
     - `result` event extraction
     - `usage` calculation from `result.usage` fields
     - `cost_usd` extraction
     - `session_id` extraction
     - Rate limit detection from stderr
     - Error/timeout detection
6. Extract from `spawnCliChatStream` (lines 560–714) — the Claude Code chat branches:
   - `buildChatArgs(options)` — extracts chat-specific arg building:
     - `--output-format stream-json` (streaming mode) or `--output-format json` (structured mode)
     - `--json-schema` flag (structured mode)
     - `--append-system-prompt-file` flag
     - `--resume` flag with session ID
   - `parseChatResult(stdout, stderr, exitCode)` — extracts chat result parsing:
     - Streaming mode: NDJL events, final result text
     - Structured mode: JSON output with `structuredOutput` field
7. Extract `cleanup(taskId, engine, projectPath)` — Claude Code cleanup:
   - Delete system prompt temp file (`/tmp/ps-system-${taskId}.txt`)

### Step 3: Create `server/engines/cursorEngine.js`

8. Create `server/engines/cursorEngine.js`
9. Extract from `spawnCliEngine` — the Cursor branches:
   - `getCommand()` → returns `'agent'`
   - `buildTaskArgs(options)` — extracts Cursor arg-building logic:
     - `--model` flag
     - `--print-response` flag
     - `--input` flag (or stdin piping — check implementation)
     - Task prompt file writing (`.cursor/rules/task.mdc`)
   - `parseResult(stdout, stderr, exitCode)` — extracts Cursor result parsing:
     - Plain text output parsing
     - Cost estimation from token counts
     - Error detection
10. Extract `cleanup(taskId, engine, projectPath)` — Cursor cleanup:
    - Delete `.cursor/rules/task.mdc`

### Step 4: Create shared spawn runner in `server/engines/spawnRunner.js`

11. Create `server/engines/spawnRunner.js`
12. Extract the shared spawning/monitoring logic that both `spawnCliEngine` and `spawnCliChatStream` duplicate:
    ```js
    import { spawn } from 'node:child_process'

    /**
     * Spawn a CLI process with timeout, stall detection, abort handling, and output buffering.
     *
     * @param {string} command - CLI command name
     * @param {string[]} args - Argument array
     * @param {Object} options
     * @param {string} options.cwd - Working directory
     * @param {number} options.timeout - Hard timeout in ms
     * @param {number} options.stallWarnMs - Stall warning threshold
     * @param {number} options.stallKillMs - Stall kill threshold
     * @param {AbortController} options.abortController - For cancellation
     * @param {function} options.onStdout - Per-chunk stdout handler
     * @param {function} options.onStderr - Per-chunk stderr handler
     * @param {object} options.env - Additional environment variables
     * @returns {Promise<{ stdout, stderr, exitCode, timedOut, aborted, stalled }>}
     */
    export async function spawnWithMonitoring(command, args, options) {
      // Shared logic:
      // 1. spawn(command, args, { cwd, env, ... })
      // 2. Hard timeout timer
      // 3. Stall detection timer (reset on stdout)
      // 4. Abort signal handling
      // 5. stdout/stderr buffering
      // 6. Return normalized result
    }
    ```
13. Move these shared concerns from `cliEngineService.js`:
    - Hard timeout logic (`DEFAULT_HARD_TIMEOUT_MS`, timeout timer setup)
    - Stall detection logic (`STALL_WARN_MS`, `STALL_KILL_MS` — warn then kill on no output)
    - Abort/cancel handling (AbortController signal → `process.kill()`)
    - stdout/stderr buffering
    - Exit code handling
14. Move constants to `spawnRunner.js`:
    - `DEFAULT_HARD_TIMEOUT_MS = 600_000` (line 18)
    - `STALL_WARN_MS = 90_000` (line 19)
    - `STALL_KILL_MS = 180_000` (line 20)

### Step 5: Refactor `spawnCliEngine` to use engine + spawnRunner

15. Rewrite `spawnCliEngine` in `cliEngineService.js` as a thin orchestrator:
    ```js
    import { claudeCodeEngine } from '../engines/claudeCodeEngine.js'
    import { cursorEngine } from '../engines/cursorEngine.js'
    import { spawnWithMonitoring } from '../engines/spawnRunner.js'

    const engines = {
      'claude-code': claudeCodeEngine,
      'cursor': cursorEngine,
    }

    export async function spawnCliEngine(engine, options) {
      const eng = engines[engine]
      if (!eng) throw new EngineError(`Unknown engine: ${engine}`, engine)

      // 1. Build args
      const args = eng.buildTaskArgs(options)
      const command = eng.getCommand()

      // 2. Spawn with monitoring
      const raw = await spawnWithMonitoring(command, args, {
        cwd: options.projectPath,
        timeout: options.timeout || DEFAULT_HARD_TIMEOUT_MS,
        abortController: options.abortController,
        onStdout: options.onProgress ? chunk => options.onProgress('output', chunk) : null,
      })

      // 3. Parse result
      const result = eng.parseResult(raw.stdout, raw.stderr, raw.exitCode)
      result.timedOut = raw.timedOut
      result.aborted = raw.aborted

      // 4. Cleanup
      eng.cleanup(options.taskId, engine, options.projectPath)

      return result
    }
    ```
16. Apply same pattern to `spawnCliChatStream`:
    ```js
    export function spawnCliChatStream(options) {
      const eng = engines['claude-code']  // Chat is Claude Code only currently

      const args = eng.buildChatArgs(options)
      const command = eng.getCommand()

      // Spawn with streaming event handler
      return spawnWithMonitoring(command, args, {
        cwd: options.projectPath,
        timeout: options.timeout,
        abortController: options.abortController,
        onStdout: options.onEvent ? chunk => {
          // Parse NDJL events and forward to onEvent callback
          // (This event-forwarding logic is engine-specific — keep in claudeCodeEngine)
        } : null,
      })
    }
    ```

### Step 6: Consolidate prompt builders in `server/prompts/`

17. After R32 and R34, the `server/prompts/` directory should contain:
    - `taskPromptBuilder.js` (from R32) — `buildEngineeringPrompt`, `buildStandardPrompt`, `buildCliTaskPrompt`
    - `projectChatPromptBuilder.js` (from R34) — `buildCliSystemPrompt`, task/canvas/brief builders
18. Move remaining prompt builders:
    - `canvasExtractor.js:buildIdeasLabSystemPrompt` (45 lines) → `server/prompts/ideasLabPromptBuilder.js`
    - `dexReviewService.js:buildDexReviewPrompt` (68 lines, extracted from index.js in R29) → `server/prompts/dexReviewPromptBuilder.js` (or keep in dexReviewService since it's small and focused)
19. Remove deprecated `projectChatExtractor.js:buildProjectChatSystemPrompt` (117 lines):
    - Verify no callers remain: search for `buildProjectChatSystemPrompt` across the codebase
    - If no callers, delete the function and its associated constants
    - If callers exist, update them to use `buildCliSystemPrompt` from `projectChatPromptBuilder.js`
20. Final `server/prompts/` directory structure:
    ```
    server/prompts/
    ├── taskPromptBuilder.js       (~320 lines — from R32)
    ├── projectChatPromptBuilder.js (~260 lines — from R34)
    ├── ideasLabPromptBuilder.js   (~50 lines — new)
    └── dexReviewPromptBuilder.js  (~70 lines — optional, small)
    ```

### Step 7: Update consuming files

21. Update `server/services/taskRunnerService.js` (or `cliTaskRunner.js` after R30):
    - `spawnCliEngine` import unchanged (still from `cliEngineService`)
    - Prompt builder imports now from `prompts/taskPromptBuilder.js` (done in R32)
22. Update `server/index.js` (or `routes/projectChat.js`):
    - `spawnCliChatStream` import unchanged (still from `cliEngineService`)
23. Update `server/services/ideasService.js` (or `routes/ideas.js`):
    - `buildIdeasLabSystemPrompt` import from `prompts/ideasLabPromptBuilder.js` instead of `canvasExtractor.js`
    - `canvasExtractor.js` retains only `parseCanvasExtractions()` — the parsing function
24. Update `canvasExtractor.js`:
    - Remove `buildIdeasLabSystemPrompt` function
    - Keep `parseCanvasExtractions` — this is parsing, not prompt building

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/engines/engineInterface.js` | Documentation/contract for engine implementations | ~40 |
| `server/engines/claudeCodeEngine.js` | Claude Code CLI: arg building, result parsing, cleanup | ~180 |
| `server/engines/cursorEngine.js` | Cursor CLI: arg building, result parsing, cleanup | ~100 |
| `server/engines/spawnRunner.js` | Shared spawn + timeout + stall detection + abort handling | ~120 |
| `server/prompts/ideasLabPromptBuilder.js` | `buildIdeasLabSystemPrompt` extracted from canvasExtractor | ~50 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/cliEngineService.js` | Replace `spawnCliEngine` (225 lines) and `spawnCliChatStream` (155 lines) with thin orchestrators that delegate to engine implementations + spawnRunner. Remove inline arg building, result parsing, and timeout/stall logic. Remove constants (`DEFAULT_HARD_TIMEOUT_MS`, `STALL_WARN_MS`, `STALL_KILL_MS`). Target: ~400 lines (down from ~780 after R33). |
| `server/services/canvasExtractor.js` | Remove `buildIdeasLabSystemPrompt` (~45 lines). Keep `parseCanvasExtractions`. Target: ~80 lines. |
| `server/services/projectChatExtractor.js` | Remove deprecated `buildProjectChatSystemPrompt` (~117 lines) if no callers remain. Target: ~125 lines. |
| `server/services/ideasService.js` (or `routes/ideas.js`) | Update import: `buildIdeasLabSystemPrompt` from `../prompts/ideasLabPromptBuilder.js` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Claude Code task execution works end-to-end (engineering + generic + QA tasks)
- [ ] Cursor task execution works end-to-end (engineering + generic tasks)
- [ ] Project Chat streaming works with Claude Code (`POST /api/project-chat/:id/stream`)
- [ ] Project Chat structured mode works (JSON schema output)
- [ ] Project Chat resume works (`--resume` with cli_session_id)
- [ ] Task abort/cancel works for both engines (AbortController → process.kill)
- [ ] Hard timeout kills stalled processes (test with a long-running task)
- [ ] Stall detection triggers warning then kill (90s warn, 180s kill)
- [ ] Ideas Lab prompt state returns correct system prompt (`GET /api/ideas/:id/prompt-state`)
- [ ] Dex review prompt builds correctly (`POST /api/pipeline/projects/:id/dex-review`)
- [ ] Deprecated `buildProjectChatSystemPrompt` is removed and no callers remain
- [ ] Rate limit detection works for Claude Code (stderr parsing)
- [ ] Cursor `.cursor/rules/task.mdc` cleanup works after task completion
- [ ] Engine availability check works (`checkEngineAvailability` — unchanged)
- [ ] Engine auth check works (`checkEngineAuth` — unchanged)
- [ ] Engine resolution works (`getEffectiveEngine` — unchanged)

## Notes
- The engine abstraction does NOT require a class hierarchy or interface enforcement. Plain JS objects with the same method signatures are sufficient. Avoid overengineering — the goal is to isolate per-engine logic, not build a plugin framework.
- `spawnCliChatStream` is currently Claude Code-only. Cursor does not support the chat streaming path. The engine abstraction should handle this gracefully — `cursorEngine` can omit `buildChatArgs`/`parseChatResult` and `spawnCliChatStream` can check for support:
  ```js
  if (!eng.buildChatArgs) throw new EngineError('Chat streaming not supported', engine)
  ```
- The `onEvent` callback in `spawnCliChatStream` forwards NDJL events to the SSE response. This event-forwarding logic is Claude Code-specific (NDJL format). Keep it in `claudeCodeEngine.js` as a `parseStreamEvent` method.
- The `spawnWithMonitoring` runner handles the process lifecycle; the engine handles interpretation. This separation means adding a new engine (e.g., Codex) requires only a new `server/engines/codexEngine.js` — no changes to the runner or the orchestrator.
- `buildIdeasLabSystemPrompt` in `canvasExtractor.js` is small (45 lines) but is a prompt, not an extractor. Moving it to `prompts/` aligns with the naming convention. `canvasExtractor.js` should only contain `parseCanvasExtractions()` after this refactor.
- `buildDexReviewPrompt` (68 lines) is used only by the dex-review route handler. If R29 extracted it to `dexReviewService.js`, it can stay there — it's small and focused. Moving to `prompts/` is optional.
- After this refactor, `cliEngineService.js` at ~400 lines becomes a thin orchestration layer: engine resolution (`getEffectiveEngine`, `getEffectiveModel`), availability/auth checks, `spawnCliEngine` (thin orchestrator), `spawnCliChatStream` (thin orchestrator), `writeCliSystemPrompt`, and `cleanupTaskFiles`. All complex logic lives in `engines/` and `prompts/`.
