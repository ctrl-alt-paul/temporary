# Project Chat — Claude CLI Architecture

## Overview

Project Chat uses Claude CLI (`claude -p`) directly instead of the OpenClaw gateway for chat turns. This gives Claude full repo access, structured JSON output, and native session resume.

## Data Flow

```
Browser → POST /api/project-chat/:id/stream (responseMode: structured | streaming; default structured)
       → PS Server spawns claude with cwd = project repo root, read-only tools, --disallowedTools Write,Edit
       → Structured: --output-format json + --json-schema (enforced { reply, operations[] })
       → Streaming: --output-format stream-json (prompt-led JSON parse on server)
       → Server → SSE → Browser; validates operations (IDs, stage, integer sort_order); apply clamps new tasks and persists task_changes (edit/reorder) to DB
```

## Key Components

| Component | Role |
|-----------|------|
| `spawnCliChatStream` | Spawns Claude CLI, streams NDJL events via callback |
| `projectChatSchema.json` | JSON schema enforcing `{ reply, operations[] }` structure |
| `buildCliSystemPrompt` | Builds turn-1 system prompt with project context and behaviour rules |
| `processCliOperations` | Validates operations (task IDs, add_task stage/sort_order, edit/reorder fields) |
| `streamChatMessage` (frontend) | Connects to SSE endpoint, parses events, updates UI |

## Session Management

- Turn 1: `--append-system-prompt-file context.txt` sends full project context
- Turn 2+: `--resume {cli_session_id}` continues the session natively — no system prompt re-sent
- `cli_session_id` stored in `project_chat_sessions` table
- New PS session = new CLI session (no --resume)

## Context Refresh

| Trigger | What's sent | Mechanism |
|---------|------------|-----------|
| Turn 1 | Full system prompt | `--append-system-prompt` |
| Manual sync button | Full state (brief + stages + tasks + canvas) | Prepended to next message with non-actionable preamble |
| After canvas apply | Compact task list update | Auto-prepended to next message |
| Unknown task ID | Task list + correction prompt | Auto-sent as follow-up turn |

## Structured output (default UI mode)

When `responseMode` is `structured`, each turn uses `--json-schema` to return:

```json
{
  "reply": "Conversational text shown in chat",
  "operations": [
    { "op": "add_task", "title": "...", "description": "...", "stage": "build", "priority": "medium", "sort_order": 5 },
    { "op": "remove_task", "task_id": "abc-123", "reason": "Superseded" },
    { "op": "edit_task", "task_id": "def-456", "updates": { "priority": "high" } }
  ]
}
```

Operations are validated server-side before being added to the canvas (including pipeline stage and integer `sort_order` when streaming skips schema). Invalid task IDs trigger an auto-correction prompt. **Apply** writes `task_changes` rows to the database via `taskService.updateTask` for **queued** tasks only (same shapes as SSE stores: `{ task_id, updates }` or `{ task_id, sort_order }`).

## Model Selection

- Chat model set in Project Settings → Engine tab
- Only Claude models (Sonnet, Opus, Haiku) available
- Default: Sonnet
- Passed via `--model` flag on turn 1; persists through `--resume`
