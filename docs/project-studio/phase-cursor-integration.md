# Phase: External CLI Engines for Engineering Tasks

_Depends on: Pipeline system (complete), QA routing (complete), task reset (complete)._
_Related: Phase 6a (cost tracking — Cursor + Claude Code cost data)._

---

## 1. What This Phase Delivers

Add Claude Code CLI and Cursor CLI as execution engines for engineering/build tasks. OC gateway agent remains the default for simple projects. CEO chooses per-project, can override per-task, and switch mid-pipeline.

**Core deliverables:**
1. `cliEngineService.js` — unified interface for spawning Claude Code or Cursor CLI, parsing JSON/NDJSON output, timeout/stall handling, test runner, model registry
2. `runCliEngineeringTask()` — validation retry loop using CLI engines
3. Prompt/rules generation from existing PS playbooks (per-engine format), with CLI-specific filtering
4. Project-level `build_engine` setting (`openclaw` | `claude-code` | `cursor` | `auto`)
5. Per-task engine + model override
6. QA test execution via direct `child_process.exec` of project test command
7. UI: engine dropdown in Stage Settings + per-task override chips + engine indicator in project header

**What does NOT change:** Pipeline orchestration, gates, QA routing, bug consolidation, task reset, send back, deliverable system, git management, all non-build OC agent tasks (spec, design, ops).

---

## 2. Prerequisites

- [x] Install Cursor CLI: `curl https://cursor.com/install -fsSL | bash` (v2026.03.25)
- [x] Cursor authenticated via `agent login`
- [x] Created `~/.cursor/cli-config.json` with `{"permissions":{"allow":["*"],"deny":[]}}`
- [x] Cursor manual test passed — JSON output with token usage confirmed
- [x] Install Claude Code CLI: `npm install -g @anthropic-ai/claude-code` (v2.1.86)
- [x] Claude Code authenticated via Claude Max subscription (`claude auth status` confirmed)
- [x] Claude Code manual test passed — JSON output with token usage + cost confirmed

---

## 3. CLI Engine Comparison

| Feature | Claude Code CLI | Cursor CLI |
|---|---|---|
| Command | `claude -p "prompt"` | `agent -p -f "prompt"` |
| Auth | Claude Max subscription (shared with OC) | Cursor Pro+ subscription (separate) |
| JSON output | `--output-format json` | `--output-format json` |
| Stream output | `--output-format stream-json` | `--output-format stream-json` |
| Token usage | ✅ `input_tokens`, `output_tokens`, cache tokens | ✅ `inputTokens`, `outputTokens`, cache tokens |
| Cost in output | ✅ `total_cost_usd` + per-model breakdown | ❌ Must calculate from tokens |
| Model selection | Default from subscription (Opus 4.6) | `--model {id}` flag |
| System prompt file | `--append-system-prompt-file` | Via `.cursor/rules/*.mdc` |
| Tool permissions | `--allowedTools "Read,Write,Edit,Bash"` | `-f` (trust all) |
| Stdin pipe | ✅ `cat file \| claude -p` | ❌ Must use `"$(cat file)"` |
| Session resume | `claude -c -p "continue"` | `--resume [chatId]` |
| Bare/fast mode | `--bare` (skips auto-discovery, but skips auth too) | No equivalent |
| Known hang bug | Not reported | ✅ `--print` may not exit |
| CLAUDE.md / rules | Auto-reads `CLAUDE.md` in project root | Auto-reads `.cursor/rules/*.mdc` |
| Plan mode | `--mode plan` (read-only analysis) | `--mode plan` |

### Key differences for PS integration

- **Claude Code** shares your Anthropic token budget with OC — no extra subscription cost, but uses the same rate limits
- **Cursor** is a separate subscription — independent rate limits, useful as fallback when Claude limits hit
- **Claude Code** returns `total_cost_usd` directly — no calculation needed
- **Cursor** supports explicit `--model` flag — Claude Code uses subscription default (override via settings TBD)

---

## 4. Architecture

### Unified CLI Engine Service (`cliEngineService.js`)

Single service handles both CLIs. Caller specifies engine, service handles the differences.

> **Implementation note:** `cliEngineService.js` uses Node.js `child_process.spawn()` directly — it runs server-side in the PS backend process. This is NOT the agent's `exec` tool and is not subject to OpenClaw capability restrictions.

```javascript
// Returns: { result, usage, cost, sessionId, error, timedOut, filesChanged }
async function spawnCliEngine(engine, {
  projectPath, prompt, systemPromptFile, model, timeout, abortController
})
```

**Engine-specific command building:**

```
Claude Code:
  claude -p "prompt" \
    --allowedTools "Read,Write,Edit,Bash" \
    --append-system-prompt-file {playbook.txt} \
    --output-format json

Cursor:
  agent -p -f \
    --model {model} \
    --output-format json \
    "$(cat prompt.txt)"
```

**Prompt delivery differs:**
- **Claude Code:** System prompt via `--append-system-prompt-file`. Task prompt via `-p` flag or stdin pipe. Also reads `CLAUDE.md` from project root automatically (if one exists — PS does NOT generate or overwrite this file; see Section 9).
- **Cursor:** All context via `.cursor/rules/task.mdc`. CLI prompt is a short trigger pointing to the rules file.

**Post-execution cleanup:**
- **Cursor:** Delete `.cursor/rules/task.mdc` after CLI process exits (before validation/git commit). This file is task-specific and must not be committed. `.cursor/rules/project.mdc` (persistent project context) is kept.
- **Claude Code:** Delete `/tmp/ps-system-{taskId}.txt` after CLI process exits.

```javascript
// In spawnCliEngine(), after process exits:
if (engine === 'cursor') {
  const taskMdc = join(projectPath, '.cursor', 'rules', 'task.mdc')
  try { unlinkSync(taskMdc) } catch { /* already gone */ }
}
// Always clean up temp prompt files
try { unlinkSync(systemPromptFile) } catch { /* already gone */ }
```

### Execution Flow

```
Pipeline enters build stage
  → executeTask() calls getEffectiveEngine(projectId, taskId)
  → routes to appropriate runner:

  'openclaw'    → runEngineeringTaskWithValidation() (existing, unchanged)
  'claude-code' → runCliEngineeringTask('claude-code', ...)
  'cursor'      → runCliEngineeringTask('cursor', ...)

getEffectiveEngine(projectId, taskId):
  1. Check task.engine_override → use if set
  2. Check project.build_engine → use if not 'auto'
  3. If 'auto': resolve from runtime_type (static → openclaw, service/node/python → claude-code)

runCliEngineeringTask(engine, taskId, projectId, ...):
  for attempt 1..MAX_VALIDATION_ATTEMPTS (3):
    1. If attempt > 1: git checkout -- . (discard failed changes, restore to last commit)
    2. Generate prompt + system prompt file (engine-specific format, CLI-filtered)
    3. Ensure clean git state
    4. Call spawnCliEngine(engine, { projectPath, prompt, model, ... })
    5. Cleanup temp files (task.mdc / system prompt)
    6. Parse result JSON
    7. If is_error + rate limit → pause pipeline: "Rate limit — switch engine or wait"
    8. If is_error + other → retry
    9. If success: check git diff for file changes
    10. If changes: create deliverable from result text → run validation
    11. If validation passes → git commit → done
    12. If validation fails → retry with feedback prompt
    13. If 3 failures → git checkout -- . (clean up broken state) → task blocked
```

### QA Test Injection

QA tasks remain OC agents for report writing. But when `build_engine` is `claude-code` or `cursor`, QA gets an enhancement: before the QA agent starts, PS runs the project's test command directly and injects real test results into the QA prompt.

```
QA task starts:
  1. PS checks: is build_engine CLI-based AND project has test_command?
  2. If yes: runProjectTests(projectPath, test_command) via child_process.exec (60s timeout)
  3. Test stdout/stderr captured as testResultsBlock
  4. testResultsBlock prepended to QA agent prompt as "## Automated Test Results" section
  5. QA agent (OC) runs with real test data in context → writes report

runProjectTests() lives in cliEngineService.js — simple child_process.exec wrapper:
  exec(testCommand, { cwd: projectPath, timeout: 60000 }, callback)
  Returns stdout + stderr as plain text. Not a full CLI engine spawn.
```

This means QA has actual pass/fail data, not just code review opinions.

---

## 5. `build_engine` Setting

### DB Migration 020

```sql
ALTER TABLE projects ADD COLUMN build_engine TEXT NOT NULL DEFAULT 'openclaw';
ALTER TABLE tasks ADD COLUMN engine_override TEXT;
ALTER TABLE tasks ADD COLUMN model_override TEXT;
```

- `projects.build_engine`: `'openclaw'` | `'claude-code'` | `'cursor'` | `'auto'`
- `tasks.engine_override`: `NULL` (use project default) | `'openclaw'` | `'claude-code'` | `'cursor'`
- `tasks.model_override`: `NULL` (use engine/stage default) | model ID string

### Model Resolution Order

```
task.model_override → stage_settings.model_override → engine default
```

`resolveTaskModel()` in `stageSettingsService.js` already handles the last two tiers — updated to check `task.model_override` first.

### Behaviour

| Value | Build tasks run via | When to use |
|---|---|---|
| `openclaw` | OC gateway agent (current) | Simple/static projects |
| `claude-code` | Claude Code CLI | Complex projects, shares Anthropic sub with OC |
| `cursor` | Cursor CLI | Complex projects, separate Cursor sub, fallback when Claude limits hit |
| `auto` | Resolved at task execution time | Runtime-based: `static` → OC, `service`/`node`/`python` → Claude Code |

### Auto Logic

When `build_engine = 'auto'`:
- Resolution happens at **task execution time** via `getEffectiveEngine()`, not at spec parse time
- `static` projects → `openclaw`, `service`/`node`/`python` → `claude-code`
- Spec agent MAY include `"build_engine": "claude-code"` or `"openclaw"` in TASK_PLAN — if present, PS updates `project.build_engine` from `auto` to the specific value
- If spec doesn't include it, `auto` stays and runtime resolution applies on every task
- This means `auto` works correctly whether set at project creation, during spec, or mid-pipeline by the CEO

---

## 6. Rate Limit Detection

**Claude Code:** Returns JSON with `is_error: true` and `result` containing "API Error: Rate limit reached" or "Rate limit". The `subtype` field may still say `"success"` (confirmed from bug reports — check `is_error` field, not `subtype`).

**Cursor:** Returns JSON with `is_error: true` and upstream API error (HTTP 429). Error text includes "rate limit" or "quota exceeded".

**PS detection logic:**
```javascript
if (result.is_error) {
  const msg = (result.result || '').toLowerCase()
  if (msg.includes('rate limit') || msg.includes('quota') || msg.includes('429')) {
    // Pause pipeline with engine-switch option
    return { error: 'rate_limit', message: 'Rate limit reached — switch engine or wait' }
  }
  // Other error — retry
  return { error: 'agent_error', message: result.result }
}
```

**UI on rate limit pause:** Pipeline log shows: "⚠️ Rate limit reached on Claude Code. Switch engine in Stage Settings or wait for reset." The Stage Settings dropdown is accessible from the paused state.

---

## 7. Timeout & Stall Detection

Same approach for both CLIs. Configurable, generous defaults.

| Parameter | Default | Notes |
|---|---|---|
| Hard timeout | 600s (10 min) | Configurable per project in `runtime_config` |
| Stall warning | 90s no output | Emits progress warning to UI |
| Stall kill | 180s no output | Kills process, checks git diff |

**After timeout/stall kill:**
1. `git diff --stat` — files changed?
2. If yes → validation on current state (work may be done, CLI just hung)
3. If no → genuine failure, retry
4. Progress event: "Engine timed out — checking for partial work..."

Cursor's known hang bug makes this especially important for Cursor engine. Claude Code doesn't have this reported issue but timeouts protect against any CLI failure.

---

## 8. Cost Tracking

### Claude Code JSON (verified 2026-03-28)

```json
{
  "type": "result",
  "subtype": "success",
  "is_error": false,
  "duration_ms": 5874,
  "total_cost_usd": 0.06565625,
  "num_turns": 2,
  "result": "Response text...",
  "session_id": "uuid",
  "usage": {
    "input_tokens": 4,
    "output_tokens": 102,
    "cache_creation_input_tokens": 8309,
    "cache_read_input_tokens": 22310
  },
  "modelUsage": {
    "claude-opus-4-6[1m]": {
      "inputTokens": 4,
      "outputTokens": 102,
      "cacheReadInputTokens": 22310,
      "cacheCreationInputTokens": 8309,
      "costUSD": 0.06565625,
      "contextWindow": 1000000,
      "maxOutputTokens": 64000
    }
  }
}
```

### Cursor JSON (verified 2026-03-28)

```json
{
  "type": "result",
  "subtype": "success",
  "is_error": false,
  "duration_ms": 9400,
  "result": "Response text...",
  "session_id": "uuid",
  "usage": {
    "inputTokens": 4,
    "outputTokens": 127,
    "cacheReadTokens": 13620,
    "cacheWriteTokens": 16354
  }
}
```

### Mapping to `task_run_attempts`

> **Note:** `tokens_input` represents total tokens processed (input + cache reads), not billable input tokens. Accurate cost comes from `total_cost_usd` (Claude Code) or calculated from model pricing (Cursor). This field is for display/analytics.

| Field | Claude Code Source | Cursor Source |
|---|---|---|
| `tokens_input` | `usage.input_tokens + usage.cache_read_input_tokens` | `usage.inputTokens + usage.cacheReadTokens` |
| `tokens_output` | `usage.output_tokens` | `usage.outputTokens` |
| `cost_usd` | `total_cost_usd` (exact) | Calculated from model pricing |
| `model_used` | From `modelUsage` keys | From `--model` flag |

No schema changes needed for `task_run_attempts`.

---

## 9. Prompt & Rules Generation

### CLI Prompt Filtering

CLI engines do NOT use the `<!--TASK_COMPLETE-->` marker protocol — their "done" signal is process exit + JSON output. When assembling CLI prompts from playbooks:

1. Strip any `TASK_COMPLETE` marker instructions from the assembled playbook text
2. Prepend this CLI-specific preamble to the system prompt:

```
When you have completed all work, simply finish your response. Do not include any completion markers or special tags.
```

This keeps playbook source files universal (shared with OC engine) while ensuring CLI agents don't waste tokens producing unused markers.

### Prompt Assembly — `buildCliTaskPrompt()`

A new function in `orchestratorService.js` — separate from `buildTaskPrompt()` to avoid side effects:

```javascript
// orchestratorService.js
export function buildCliTaskPrompt(taskId, engine) {
  // Same query + playbook assembly as buildTaskPrompt
  // But: NO validation_attempts increment, NO session key generation
  // Filters out TASK_COMPLETE marker instructions from playbook text
  // Returns: { prompt, systemPromptContent, model, projectPath, taskType, runtimeType }
}
```

`buildTaskPrompt()` stays untouched for OC tasks (it increments `validation_attempts` and generates a session key — both OC-specific). Both functions share the internal `buildEngineeringPrompt()` / `assemblePlaybook()` helpers.

### Claude Code Projects

PS writes a **system prompt file** before each task:

```bash
# /tmp/ps-system-{taskId}.txt
# Contains: CLI preamble + filtered playbook + task description + prior task context
```

PS does **NOT** generate or modify `CLAUDE.md` in the project root. If the project already has a `CLAUDE.md` (e.g., from import or manual creation), Claude Code reads it automatically — PS context goes exclusively through `--append-system-prompt-file` to avoid collisions.

Execution:
```bash
cd {projectPath}
claude -p "Execute the task described in the system prompt." \
  --allowedTools "Read,Write,Edit,Bash" \
  --append-system-prompt-file /tmp/ps-system-{taskId}.txt \
  --output-format json
```

### Cursor Projects

PS writes `.cursor/rules/task.mdc` before each task (task-specific, deleted after completion — see Section 4). Plus `.cursor/rules/project.mdc` for persistent context.

Safety net: `.cursor/rules/task.mdc` is added to the project's `.gitignore` to prevent accidental commits if cleanup fails.

Execution:
```bash
cd {projectPath}
agent -p -f --output-format json --model {model} \
  "$(cat /tmp/ps-trigger-{taskId}.txt)"
```

### Engineering Tasks Must Run Tests

Added to playbook rules for both engines:
- "Run ALL project tests (`{test_command}`) before completing"
- "If tests fail, fix the failures before finishing"
- "Do NOT complete with failing tests"

This means by the time the CLI returns, tests should already pass. PS validation confirms independently.

---

## 10. UI & UX Changes

### Project Detail Header (new element)

```
🏗 Bankaroo    Stage: Build    Engine: ⚡ Claude Code  [Change ▾]
```

Small chip showing current engine. Click opens the engine dropdown inline. Changes take effect on next task.

### Stage Settings Dialog (modified)

Build stage row gets an "Engine" column:

```
Stage    | Approval    | Engine              | Model Override
─────────┼─────────────┼─────────────────────┼──────────────
Build    | Auto ✅     | ⚡ Claude Code  [▾]  | (default)
```

Dropdown options: `🤖 OpenClaw` | `⚡ Claude Code` | `⚡ Cursor` | `🔄 Auto`

### Task Card — Per-Task Override (new element)

When a task is `queued` and expanded, shows override chips:

```
┌─────────────────────────────────────────────────────┐
│ 📋 CDR API integration                High          │
│ Engineering · Build                                  │
│                                                      │
│ Engine: ⚡ Claude Code [▾]   Model: Opus 4.6 [▾]    │
│                                                      │
│ [Run]  [Edit]  [Reset]  [Delete]                     │
└─────────────────────────────────────────────────────┘
```

- Engine dropdown: `(project default)` | `🤖 OpenClaw` | `⚡ Claude Code` | `⚡ Cursor`
- Model dropdown: shows models available for selected engine (from curated `ENGINE_MODELS` registry)
- Overrides saved to `tasks.engine_override` / `tasks.model_override`

### Task Card — Running State

```
┌─────────────────────────────────────────────────────┐
│ 📋 CDR API integration        ⚡ Claude Code         │
│ ████████████░░░░░░░  Running...                      │
│ [Session]  [Stop]                                    │
└─────────────────────────────────────────────────────┘
```

Engine icon shows which CLI is executing.

### Task Card — Done State

```
┌─────────────────────────────────────────────────────┐
│ ✅ CDR API integration        ⚡ Claude Code          │
│ 22.4K tokens · $0.07 · 5.8s · Opus 4.6              │
│ [Session]  [Deliverable]  [Reset]                    │
└─────────────────────────────────────────────────────┘
```

Cost shown directly from `total_cost_usd` (Claude Code) or calculated (Cursor/OC).

### Pipeline Log

```
10:14:02  ▶ Running: Project scaffolding (build) via Claude Code [Opus 4.6]
10:16:30  ✓ Validated (attempt 1, 2m 28s, $0.18)
10:16:31  ▶ Running: CDR API routes (build) via Claude Code [Sonnet 4.6]
10:19:45  ✗ Validation failed (attempt 1) — tests failing
10:19:46  ▶ Retrying via Claude Code [Sonnet 4.6] (attempt 2)
10:22:01  ✓ Validated (attempt 2, $0.31)
...
10:45:00  ⚠ Rate limit reached on Claude Code
          CEO switched engine → Cursor
10:45:30  ▶ Running: Payment processing (build) via Cursor [sonnet-4.6]
```

---

## 11. Backend Changes

### New Files

| File | Purpose | Est. Lines |
|---|---|---|
| `server/services/cliEngineService.js` | Spawn CLI, parse JSON/NDJSON, timeout, stall detect, cleanup, test runner, model registry | ~300 |
| `server/db/migrations/020_build_engine.sql` | Add `build_engine`, `engine_override`, `model_override` columns | 3 |
| `tests/cli-engine.test.ts` | Structural + mock tests | ~150 |

### Modified Files

| File | Changes |
|---|---|
| `server/services/taskRunnerService.js` | Add `runCliEngineeringTask()`, `getEffectiveEngine()`, update `executeTask()` routing, git checkout on retry/failure, QA test injection in `runQaTaskWithValidation()`, ~150 lines |
| `server/services/orchestratorService.js` | Add `buildCliTaskPrompt(engine, task)` for prompt/rules generation with CLI filtering, ~80 lines |
| `server/services/stageSettingsService.js` | Update `resolveTaskModel()` to check `task.model_override` first, add `getBuildEngine(projectId)`, ~15 lines |
| `server/index.js` | Expose `build_engine` in project API responses, add `/api/engines/models` endpoint, ~15 lines |
| `src/components/project/StageSettingsDialog.tsx` | Engine dropdown column, ~40 lines |
| `src/pages/ProjectDetail.tsx` | Engine chip in header + task cards + model dropdown, ~60 lines |
| `src/services/ProjectService.ts` | Include `build_engine`, `engine_override`, `model_override` in types, ~10 lines |
| `docs/project-studio/playbooks/engineering/common.md` | Add test-running requirement, ~10 lines |

**Total estimated: ~900–1000 lines new + modified.**

---

## 12. Git Integration

**Unchanged from current system.** PS handles all git operations:

- Before CLI runs: ensure clean working tree
- After CLI completes: `processEngineeringCompletion()` → git commit + validation
- Gate commits, tags, reverts — all unchanged
- CLI playbook rule: "NEVER run git commands"
- CLI file changes appear as uncommitted modifications → PS validates → PS commits

**CLI retry git safety:**
- Before each retry (attempt > 1): `git checkout -- .` to discard failed changes and restore to last commit
- After final failure (task blocked): `git checkout -- .` to clean up broken state
- No stash needed — project is always in a clean committed state before the first attempt

---

## 13. Edge Cases

| Edge Case | Handling |
|---|---|
| CLI not installed | Check at pipeline start. Missing + selected → clear error, pipeline pauses |
| Claude Code auth expired | `is_error: true` with "Not logged in". Pause: "Re-authenticate Claude Code" |
| Cursor auth expired | Same pattern. Pause with clear message. |
| Rate limit (either CLI) | Detect from `is_error` + "rate limit" text. Pause with engine-switch option. |
| Cursor hang bug | Stall detector kills after 180s. Git diff checks for partial work. |
| Claude Code `--bare` skips auth | Don't use `--bare`. Normal mode includes auth. |
| Engine switched mid-pipeline | Works — each task reads engine at execution time via `getEffectiveEngine()`, not pipeline start. |
| Per-task override on running task | Override only applies to `queued` tasks. Running tasks can't be changed. |
| Both CLIs hit rate limits | Pipeline pauses. CEO can switch to OC (no rate limit on own API). |
| CLI changes files then crashes | Git diff detects changes. Validation runs on current state. May still pass. |
| CLI changes files, validation fails 3x | `git checkout -- .` on final failure — broken files cleaned up, project restored to last good commit. |
| Retry after validation failure | Always a fresh CLI spawn — no session resume. Retry prompt includes validation feedback + "the project directory contains your previous work — fix the issues." Fresh context avoids polluted conversation state. |
| Imported project (no stage history) | CLI reads existing codebase natively. No stage history needed. If project has existing `CLAUDE.md`, Claude Code reads it automatically. |
| Project already has `CLAUDE.md` | PS does NOT touch it. All PS context goes via `--append-system-prompt-file`. Existing `CLAUDE.md` is additive context. |
| Cursor `task.mdc` left behind | `.cursor/rules/task.mdc` added to `.gitignore` as safety net. Cleanup also runs post-process in `spawnCliEngine()`. |
| `auto` set mid-pipeline (after spec) | Resolved at task execution time via runtime_type fallback. No spec re-run needed. |
| `auto` but spec didn't recommend | Falls through to runtime_type resolution: `static` → OC, `service`/`node`/`python` → Claude Code. |
| `TASK_COMPLETE` marker in CLI prompt | Stripped during `buildCliTaskPrompt()` — CLI agents don't use this protocol. |
| Manual Cursor editor work | Git tracks it. PS sees changes on next pipeline run. CEO can add manual task for tracking. |
| Session resume (manual) | `claude -c` / `--resume` are manual CEO tools for recovery, NOT used in automated pipeline retries. |

---

## 14. Available Models

### Claude Code (uses Anthropic subscription)

Default model determined by subscription tier. Currently: `claude-opus-4-6` with 1M context.

### Cursor (verified 2026-03-28)

**Claude:** `claude-4.6-sonnet-medium`, `claude-4.6-sonnet-medium-thinking`, `claude-4.6-opus-high`, `claude-4.6-opus-high-thinking` (default), `claude-4.6-opus-max`, `claude-4.6-opus-max-thinking`, `claude-4.5-sonnet`, `claude-4.5-sonnet-thinking`, `claude-4.5-opus-high`, `claude-4.5-opus-high-thinking`, `claude-4-sonnet`, `claude-4-sonnet-thinking`, `claude-4-sonnet-1m`, `claude-4-sonnet-1m-thinking`

**GPT:** `gpt-5.4-*` (low/medium/high/xhigh + fast variants), `gpt-5.3-codex-*`, `gpt-5.2-*`, `gpt-5.1-*`

**Cursor Custom:** `composer-2`, `composer-2-fast`, `composer-1.5`, `auto`

**Other:** `gemini-3.1-pro`, `gemini-3-flash`, `grok-4-20`, `grok-4-20-thinking`, `kimi-k2.5`

### Model Registry (`ENGINE_MODELS`)

`cliEngineService.js` exports a curated model registry for UI dropdowns:

```javascript
export const ENGINE_MODELS = {
  'openclaw': [],  // Uses stage settings model — no separate picker needed
  'claude-code': [
    { id: 'subscription-default', label: 'Subscription Default (Opus 4.6)' }
    // Claude Code uses subscription model — no selection needed
  ],
  'cursor': [
    { id: 'claude-4.6-sonnet-medium', label: 'Sonnet 4.6' },
    { id: 'claude-4.6-sonnet-medium-thinking', label: 'Sonnet 4.6 (thinking)' },
    { id: 'claude-4.6-opus-high-thinking', label: 'Opus 4.6 (thinking)' },
    { id: 'composer-2', label: 'Composer 2' },
    { id: 'composer-2-fast', label: 'Composer 2 Fast' },
    { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro' },
  ]
}
```

Exposed via `/api/engines/models` endpoint. UI fetches on mount. Curated to 6–8 options per engine — CEO can override with any model ID via per-task `model_override` text input for exotic models not in the curated list.

### Recommended Defaults

| Task Type | Claude Code | Cursor |
|---|---|---|
| Scaffolding | (subscription default) | `composer-2` |
| Feature (simple) | (subscription default) | `claude-4.6-sonnet-medium` |
| Feature (complex) | (subscription default) | `claude-4.6-sonnet-medium-thinking` |
| Integration | (subscription default) | `claude-4.6-opus-high-thinking` |
| Bug fix | (subscription default) | `claude-4.6-sonnet-medium` |

---

## 15. Testing Plan

1. **Structural tests:** Service exports, prompt generation, model mapping, CLI filtering
2. **Mock tests:** Spawn with mock subprocess, verify JSON parsing, timeout handling, stall detection, temp file cleanup
3. **Integration (manual):** Pipeline run on test project with each engine
4. **Regression:** All existing OC pipeline tests must pass unchanged
5. **Edge cases:** Rate limit response parsing, auth failure, timeout with partial work, git checkout on retry, `TASK_COMPLETE` stripping
6. **QA injection:** Verify test results appear in QA prompt when CLI engine is active

---

## 16. Rollout Plan

1. ~~Install CLIs + authenticate~~ (done)
2. ~~Manual tests to verify both CLIs~~ (done)
3. Implement `cliEngineService.js` — spawn, parse, timeout, cleanup, test runner, model registry
4. Implement `buildCliTaskPrompt()` — prompt assembly with CLI filtering
5. Implement `runCliEngineeringTask()` — retry loop with git checkout safety
6. Add DB migration — `build_engine` + `engine_override` + `model_override`
7. Add `getEffectiveEngine()` and update `executeTask()` routing
8. Add QA test injection in `runQaTaskWithValidation()`
9. UI: Stage Settings engine dropdown
10. UI: Task card engine/model override chips
11. UI: Project header engine indicator
12. Add `/api/engines/models` endpoint
13. Test on Gloworm with Claude Code engine
14. Test on a service project (Bankaroo) with Claude Code engine
15. Phase 6a: integrate cost data from both CLIs

---

## Appendix A: Verified CLI Reference

### Claude Code CLI (v2.1.86)

```bash
claude -p "prompt" \
  --allowedTools "Read,Write,Edit,Bash" \
  --append-system-prompt-file {file} \
  --output-format json
```

| Flag | Purpose |
|---|---|
| `-p` / `--print` | Non-interactive, output to stdout |
| `--allowedTools` | Auto-approve specified tools |
| `--append-system-prompt-file` | Inject playbook as system prompt |
| `--output-format json\|stream-json\|text` | Output format |
| `--json-schema` | Force structured output schema |
| `-c` / `--continue` | Continue last session |
| `-r` / `--resume` | Resume specific session by ID |
| `--mode plan\|ask` | Read-only modes |
| `--bare` | Skip auto-discovery (⚠️ also skips auth — don't use) |
| `--add-dir` | Add additional directories |

### Cursor CLI (v2026.03.25)

```bash
agent -p -f --output-format json --model {model} "prompt"
```

| Flag | Purpose |
|---|---|
| `-p` / `--print` | Non-interactive, output to stdout |
| `-f` | Trust workspace, auto-apply changes |
| `--output-format json\|stream-json\|text` | Output format |
| `--model {id}` | Select model |
| `--workspace {path}` | Working directory |
| `--resume [chatId]` | Resume session |
| `--mode plan\|ask` | Read-only modes |

### JSON Output Comparison

**Claude Code** returns: `total_cost_usd`, `modelUsage` with per-model cost breakdown, `num_turns`, `usage` with `input_tokens`/`output_tokens`/`cache_creation_input_tokens`/`cache_read_input_tokens`.

**Cursor** returns: `duration_ms`, `duration_api_ms`, `session_id`, `request_id`, `usage` with `inputTokens`/`outputTokens`/`cacheReadTokens`/`cacheWriteTokens`.

---

_Last updated: 2026-03-28_
