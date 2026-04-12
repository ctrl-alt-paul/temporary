# Multi-Engine Support: Ideas Lab, Project Chat, Project Review

## Goal
All three chat surfaces (Ideas Lab, Project Chat, Project Review) support engine selection: OC Gateway, Claude Code, Codex CLI, Cursor CLI. Each engine has its own model list. Preferences persist per-idea and per-project.

## Current State

| Surface | Engine | Hardcoded? | Models |
|---------|--------|-----------|--------|
| Ideas Lab | OC Gateway | Yes | Gateway models |
| Project Chat | Claude Code | Yes | Hardcoded Sonnet/Opus/Haiku |
| Project Review | Claude Code | Yes | Hardcoded Sonnet/Opus/Haiku |

## Target State

All three surfaces get an **engine dropdown** + **model dropdown** in the chat header. Model list swaps based on engine.

| Engine | Command | Resume | Models | Notes |
|--------|---------|--------|--------|-------|
| OC Gateway | gatewayHttpClient | session key | From gateway API | No file access — Ideas Lab only |
| Claude Code | `claude` | `--resume <id>` | Sonnet 4.6, Opus 4.6, Haiku 4.5 | Full tool access |
| Codex CLI | `codex` | `exec resume <id>` | gpt-5.4, gpt-5.4-mini, gpt-5.3-codex, gpt-5.3-codex-spark, gpt-5.2 | Full tool access |
| Cursor CLI | `agent` | `--resume [chatId]` | cursor models | Full tool access, `-p --output-format stream-json` |

**Project Chat + Review**: OC Gateway NOT available (needs file access to project repo).
**Ideas Lab**: All four engines available.

## Changes Required

### 1. Database (migrations)

**Ideas table** — add columns:
```sql
ALTER TABLE ideas ADD COLUMN chat_engine TEXT DEFAULT 'openclaw';
ALTER TABLE ideas ADD COLUMN chat_model TEXT;
```

**Projects table** — add columns:
```sql
ALTER TABLE projects ADD COLUMN chat_engine TEXT DEFAULT 'claude-code';
ALTER TABLE projects ADD COLUMN review_engine TEXT DEFAULT 'claude-code';
```
(`chat_model` and `review_model` already exist.)

### 2. Project Settings Dialog

**StageSettingsDialog.tsx** — Engine & Model tab:
- **Chat Engine** dropdown (Claude Code / Codex / Cursor) + Chat Model dropdown
- **Review Engine** dropdown (Claude Code / Codex / Cursor) + Review Model dropdown
- Engine change resets model to default for that engine
- Persist via existing pattern (immediate mutation on change)

Backend: add `chat_engine` / `review_engine` getters and setters in `projectChatService.js` + routes.

### 3. Ideas Lab — Engine Selection

**ideasService.js / ideasLabPromptBuilder.js**:
- Currently calls `gatewayHttpClient.sendAndStream()` directly
- Add engine dispatch: if engine is CLI → use `spawnCliChatStream()` with ideas lab system prompt
- Session management: CLI engines store `cli_session_id` on the idea's chat session; OC gateway uses session keys as before

**Ideas Lab UI** (`IdeasLabPage.tsx` or equivalent):
- Add engine + model dropdowns in chat header
- Persist selection to idea row via API
- Model dropdown swaps options based on engine

### 4. Project Chat — Engine Selection

**projectChat route (stream endpoint)**:
- Currently hardcoded: `spawnCliChatStream({ ... })`
- Read `project.chat_engine` to determine backend
- If `openclaw`: NOT supported for Project Chat (return error)
- If `claude-code` / `codex` / `cursor`: dispatch to `spawnCliChatStream` with the right engine param

**ProjectChatPage.tsx**:
- Replace hardcoded model dropdown with engine + model dropdowns
- Engine options: Claude Code, Codex CLI, Cursor CLI (no OC)
- Persist engine to project via API
- Session resume uses engine-specific session ID

### 5. Project Review — Engine Selection

Same pattern as Project Chat:
- Read `project.review_engine` for dispatch
- Engine + model dropdowns in review chat header
- CLI engines only (no OC)

### 6. Cursor Engine — Chat Args

**cursorEngine.js** — add `buildChatArgs()`:
```js
export function buildChatArgs({ prompt, model, resumeSessionId, systemPrompt }) {
  const args = ['-p', '--output-format', 'stream-json']
  if (model) args.push('--model', model)
  if (resumeSessionId) args.push('--resume', resumeSessionId)
  if (systemPrompt) args.push('--append-system-prompt', systemPrompt)
  args.push(prompt)
  return args
}
```

Also add `parseStreamResult()` for JSONL parsing (same pattern as Codex).

### 7. spawnCliChatStream — Engine Dispatch

**cliEngineService.js** `spawnCliChatStream()`:
- Already accepts an `engine` param concept (builds args per engine)
- Verify it correctly dispatches to `codex` and `agent` commands
- Verify resume works for each engine (session ID format may differ)

### 8. Model Lists

**Per-engine model options:**

| Engine | Source | Models |
|--------|--------|--------|
| OC Gateway | `GET /api/models` (gateway proxy) | Dynamic — LM Studio, Claude API, etc. |
| Claude Code | Hardcoded | `claude-sonnet-4-6`, `claude-opus-4-6`, `claude-haiku-4-5` |
| Codex CLI | Hardcoded | `gpt-5.4`, `gpt-5.4-mini`, `gpt-5.3-codex`, `gpt-5.3-codex-spark`, `gpt-5.2` |
| Cursor CLI | Hardcoded | `claude-4.6-sonnet-medium` (check Cursor docs for full list) |

Frontend: `getEngineModels()` already exists in `ProjectService.ts` — returns `EngineModelsMap`. Extend to include all engines.

### 9. Session Management

Each engine produces different session IDs:
- OC Gateway: session key string (e.g., `ideas:lab:session-abc`)
- Claude Code: UUID from `result.sessionId`
- Codex: UUID from JSONL output `session_id` / `conversation_id`
- Cursor: chat ID from JSON output `session_id`

All stored in `cli_session_id` on the session row. Resume command differs per engine — handled by engine's `buildChatArgs()`.

## Files to Modify

| File | Change |
|------|--------|
| `server/db/migrations/053_*.sql` | Add engine columns |
| `server/engines/cursorEngine.js` | Add `buildChatArgs()` + `parseStreamResult()` |
| `server/services/cliEngineService.js` | Verify multi-engine dispatch in `spawnCliChatStream` |
| `server/routes/projectChat.js` | Engine dispatch in stream endpoint |
| `server/services/projectChatService.js` | Engine getters/setters |
| `server/services/ideasService.js` | CLI engine support for Ideas Lab streaming |
| `server/prompts/ideasLabPromptBuilder.js` | CLI system prompt variant |
| `src/features/project/ProjectChatPage.tsx` | Engine + model dropdowns |
| `src/features/project/StageSettingsDialog.tsx` | Chat engine + review engine settings |
| `src/features/ideas/IdeasLabPage.tsx` | Engine + model dropdowns |
| `src/services/ProjectService.ts` | Engine model lists |
| `src/services/ProjectChatService.ts` | Pass engine in stream calls |

## Not in Scope
- MCP server (deferred — CLAUDE.md + reference docs approach working)
- OC Gateway for Project Chat / Review (no file access)
- Per-message engine switching (engine is per-session)

---

_Created: 2026-04-12_
