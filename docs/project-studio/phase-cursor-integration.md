# Phase: External CLI Engines for Engineering Tasks

_Depends on: Pipeline system (complete), QA routing (complete), task reset (complete)._
_Related: Phase 6a (cost tracking — Cursor + Claude Code cost data)._

---

## 1. What This Phase Delivers

Add Claude Code CLI and Cursor CLI as execution engines for engineering/build tasks. OC gateway agent remains the default for simple projects. CEO chooses per-project, can override per-task, and switch mid-pipeline.

**Core deliverables:**
1. `cliEngineService.js` — unified interface for spawning Claude Code or Cursor CLI, parsing JSON/NDJSON output, timeout/stall handling
2. `runCliEngineeringTask()` — validation retry loop using CLI engines
3. Prompt/rules generation from existing PS playbooks (per-engine format)
4. Project-level `build_engine` setting (`openclaw` | `claude-code` | `cursor` | `auto`)
5. Per-task engine + model override
6. QA test execution via Claude Code CLI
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
- **Claude Code:** System prompt via `--append-system-prompt-file`. Task prompt via `-p` flag or stdin pipe. Also reads `CLAUDE.md` from project root automatically.
- **Cursor:** All context via `.cursor/rules/task.mdc`. CLI prompt is a short trigger pointing to the rules file.

### Execution Flow

```
Pipeline enters build stage
  → executeTask() reads task.engine_override || project.build_engine
  → routes to appropriate runner:

  'openclaw'    → runEngineeringTaskWithValidation() (existing, unchanged)
  'claude-code' → runCliEngineeringTask('claude-code', ...)
  'cursor'      → runCliEngineeringTask('cursor', ...)

runCliEngineeringTask(engine, taskId, projectId, ...):
  for attempt 1..MAX_VALIDATION_ATTEMPTS (3):
    1. Generate prompt + system prompt file (engine-specific format)
    2. Ensure clean git state
    3. Call spawnCliEngine(engine, { projectPath, prompt, model, ... })
    4. Parse result JSON
    5. If is_error + rate limit → pause pipeline: "Rate limit — switch engine or wait"
    6. If is_error + other → retry
    7. If success: check git diff for file changes
    8. If changes: create deliverable from result text → run validation
    9. If validation passes → git commit → done
    10. If validation fails → write feedback prompt → retry
    11. If 3 failures → task blocked
```

### QA Test Execution

QA tasks remain OC agents for report writing. But when `build_engine` is `claude-code` or `cursor`, QA gets an enhancement: before writing the report, the system runs the project's test command via Claude Code CLI to get actual test results.

```
QA task starts (OC agent) → writes report based on code review
  PLUS: PS runs `claude -p "run npm test and report results" --allowedTools "Bash(npm test)" --output-format json`
  → test output injected into QA agent's context
  → QA agent can reference real test results in report
```

This means QA has actual pass/fail data, not just code review opinions.

---

## 5. `build_engine` Setting

### DB Migration 020

```sql
ALTER TABLE projects ADD COLUMN build_engine TEXT NOT NULL DEFAULT 'openclaw';
ALTER TABLE tasks ADD COLUMN engine_override TEXT;
```

- `projects.build_engine`: `'openclaw'` | `'claude-code'` | `'cursor'` | `'auto'`
- `tasks.engine_override`: `NULL` (use project default) | `'openclaw'` | `'claude-code'` | `'cursor'`

### Behaviour

| Value | Build tasks run via | When to use |
|---|---|---|
| `openclaw` | OC gateway agent (current) | Simple/static projects |
| `claude-code` | Claude Code CLI | Complex projects, shares Anthropic sub with OC |
| `cursor` | Cursor CLI | Complex projects, separate Cursor sub, fallback when Claude limits hit |
| `auto` | Spec agent recommends in TASK_PLAN | Spec decides based on `runtime_type` + complexity |

### Auto Logic

When `build_engine = 'auto'`:
- Spec agent includes `"build_engine": "claude-code"` or `"openclaw"` in TASK_PLAN
- PS reads it during task plan parsing and sets `project.build_engine`
- If spec doesn't include it, defaults to `openclaw`
- `static` projects → `openclaw`, `service`/`node`/`python` → `claude-code`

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

| Field | Claude Code Source | Cursor Source |
|---|---|---|
| `tokens_input` | `usage.input_tokens + usage.cache_read_input_tokens` | `usage.inputTokens + usage.cacheReadTokens` |
| `tokens_output` | `usage.output_tokens` | `usage.outputTokens` |
| `cost_usd` | `total_cost_usd` (exact) | Calculated from model pricing |
| `model_used` | From `modelUsage` keys | From `--model` flag |

No schema changes needed for `task_run_attempts`.

---

## 9. Prompt & Rules Generation

### Claude Code Projects

PS writes a **system prompt file** before each task:

```bash
# /tmp/ps-prompt-{taskId}.txt
# Contains: playbook + task description + prior task context
```

Also generates `CLAUDE.md` in project root (read automatically by Claude Code):
```markdown
# Project: {name}
## Architecture
{from docs/architecture/CURRENT.md}
## Conventions
{from playbook common.md}
## Test Command
{test_command}
```

Execution:
```bash
cd {projectPath}
claude -p "Execute the task described in the system prompt." \
  --allowedTools "Read,Write,Edit,Bash" \
  --append-system-prompt-file /tmp/ps-prompt-{taskId}.txt \
  --output-format json
```

### Cursor Projects

PS writes `.cursor/rules/task.mdc` before each task (see existing Section 7 format). Plus `.cursor/rules/project.mdc` for persistent context.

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
- Model dropdown: shows models available for selected engine
- Overrides saved to `tasks.engine_override` / `tasks.model_override` (existing field)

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
| `server/services/cliEngineService.js` | Spawn CLI, parse JSON/NDJSON, timeout, stall detect | ~250 |
| `server/db/migrations/020_build_engine.sql` | Add `build_engine` + `engine_override` columns | 2 |
| `tests/cli-engine.test.ts` | Structural + mock tests | ~100 |

### Modified Files

| File | Changes |
|---|---|
| `server/services/taskRunnerService.js` | Add `runCliEngineeringTask()`, update `executeTask()` routing, ~100 lines |
| `server/services/orchestratorService.js` | Add `buildCliPrompt(engine, task)` for prompt/rules generation, ~60 lines |
| `server/services/stageSettingsService.js` | Add `getBuildEngine(projectId)`, ~10 lines |
| `server/index.js` | Expose `build_engine` in project API responses, ~5 lines |
| `src/components/project/StageSettingsDialog.tsx` | Engine dropdown column, ~40 lines |
| `src/pages/ProjectDetail.tsx` | Engine chip in header + task cards, ~50 lines |
| `src/services/ProjectService.ts` | Include `build_engine` in types, ~5 lines |
| `docs/project-studio/playbooks/engineering/common.md` | Add test-running requirement, ~10 lines |

**Total estimated: ~630 lines new + modified.**

---

## 12. Git Integration

**Unchanged from current system.** PS handles all git operations:

- Before CLI runs: ensure clean working tree
- After CLI completes: `processEngineeringCompletion()` → git commit + validation
- Gate commits, tags, reverts — all unchanged
- CLI playbook rule: "NEVER run git commands"
- CLI file changes appear as uncommitted modifications → PS validates → PS commits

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
| Engine switched mid-pipeline | Works — each task reads engine at execution time, not pipeline start. |
| Per-task override on running task | Override only applies to `queued` tasks. Running tasks can't be changed. |
| Both CLIs hit rate limits | Pipeline pauses. CEO can switch to OC (no rate limit on own API). |
| CLI changes files then crashes | Git diff detects changes. Validation runs on current state. May still pass. |
| Session resume after timeout | Claude Code: `claude -c -p "continue"`. Cursor: `--resume {sessionId}`. Used in retry. |
| Imported project (no stage history) | CLI reads existing codebase natively. No stage history needed. CLAUDE.md generated from project scan. |
| `auto` but spec didn't recommend | Defaults to `openclaw` for `static`, `claude-code` for `service`/`node`/`python` |
| Manual Cursor editor work | Git tracks it. PS sees changes on next pipeline run. CEO can add manual task for tracking. |

---

## 14. Available Models

### Claude Code (uses Anthropic subscription)

Default model determined by subscription tier. Currently: `claude-opus-4-6` with 1M context.

### Cursor (verified 2026-03-28)

**Claude:** `claude-4.6-sonnet-medium`, `claude-4.6-sonnet-medium-thinking`, `claude-4.6-opus-high`, `claude-4.6-opus-high-thinking` (default), `claude-4.6-opus-max`, `claude-4.6-opus-max-thinking`, `claude-4.5-sonnet`, `claude-4.5-sonnet-thinking`, `claude-4.5-opus-high`, `claude-4.5-opus-high-thinking`, `claude-4-sonnet`, `claude-4-sonnet-thinking`, `claude-4-sonnet-1m`, `claude-4-sonnet-1m-thinking`

**GPT:** `gpt-5.4-*` (low/medium/high/xhigh + fast variants), `gpt-5.3-codex-*`, `gpt-5.2-*`, `gpt-5.1-*`

**Cursor Custom:** `composer-2`, `composer-2-fast`, `composer-1.5`, `auto`

**Other:** `gemini-3.1-pro`, `gemini-3-flash`, `grok-4-20`, `grok-4-20-thinking`, `kimi-k2.5`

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

1. **Structural tests:** Service exports, prompt generation, model mapping
2. **Mock tests:** Spawn with mock subprocess, verify JSON parsing, timeout handling, stall detection
3. **Integration (manual):** Pipeline run on test project with each engine
4. **Regression:** All existing OC pipeline tests must pass unchanged
5. **Edge cases:** Rate limit response parsing, auth failure, timeout with partial work

---

## 16. Rollout Plan

1. ~~Install CLIs + authenticate~~ (done)
2. ~~Manual tests to verify both CLIs~~ (done)
3. Implement `cliEngineService.js` — spawn, parse, timeout
4. Implement `runCliEngineeringTask()` — retry loop
5. Add DB migration — `build_engine` + `engine_override`
6. Add prompt generation (Claude Code system prompt + Cursor rules)
7. Update `executeTask()` routing
8. UI: Stage Settings engine dropdown
9. UI: Task card engine/model override chips
10. UI: Project header engine indicator
11. Test on Gloworm with Claude Code engine
12. Test on a service project (Bankaroo) with Claude Code engine
13. Phase 6a: integrate cost data from both CLIs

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
