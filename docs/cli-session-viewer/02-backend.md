# 02 — Backend

## New Service: `cliWatchService.js`

Manages ephemeral CLI session files (not task-related — these are Dex chat exec sessions).

### Storage

- Directory: `/tmp/ps-cli-sessions/` (ephemeral, survives reboots on most Linux)
- Files: `{sessionId}.jsonl` (structured) or `{sessionId}.log` (raw)
- Auto-cleanup: delete files older than 24h on startup and hourly

### Functions

```js
/** Register a new CLI watch session. Returns session ID. */
export function createWatchSession(filename)
// Stores metadata: { id, filename, startedAt, isStructured }

/** List active watch sessions (file still being written to). */
export function listActiveSessions()

/** Read transcript events from a structured JSONL session. */
export function readWatchTranscript(sessionId)
// Same return shape as transcriptService.readTranscript()
// Parses JSONL, returns array of { type, message, timestamp }

/** Read raw log lines from a plain text session. */
export function readWatchLog(sessionId, offset = 0)
// Returns { lines: string[], offset: number, isComplete: boolean }

/** Check if session file is still being written to. */
export function isSessionActive(sessionId)
// Checks file mtime — if updated in last 30s, consider active
```

## New Routes: `routes/cliWatch.js`

```
POST   /api/cli-watch           → create watch session (body: { filename })
GET    /api/cli-watch            → list active sessions
GET    /api/cli-watch/:id        → session metadata + isActive
GET    /api/cli-watch/:id/transcript → parsed JSONL events (for CliSessionDialog)
GET    /api/cli-watch/:id/log    → raw log lines with offset (for raw viewer)
DELETE /api/cli-watch/:id        → manual cleanup
```

### Transcript Endpoint Detail

`GET /api/cli-watch/:id/transcript` returns:
```json
[
  { "type": "assistant", "message": { "content": [...] }, "timestamp": "..." },
  { "type": "tool_use", "message": { "content": [{ "type": "tool_use", "name": "Write", "input": {...} }] } },
  { "type": "tool_result", "content": "File written successfully" }
]
```

Same shape as `/api/tasks/:id/transcript` — CliSessionDialog can render it directly.

## Integration with Dex's Exec Pattern

Dex currently runs:
```bash
setsid claude --permission-mode bypassPermissions --print "prompt" > /tmp/ps-claude-xyz.log 2>&1 &
```

Change to:
```bash
setsid claude --permission-mode bypassPermissions --print --output-format stream-json "prompt" > /tmp/ps-cli-sessions/abc123.jsonl 2>&1 &
```

Then register:
```bash
curl -s -X POST localhost:9091/api/cli-watch -d '{"filename":"abc123.jsonl"}' -H 'Content-Type: application/json'
```

This can be wrapped into a helper script or Dex can do both steps in sequence.

## Security

- Only reads files in `/tmp/ps-cli-sessions/` — path traversal blocked
- No authentication needed (same as all PS local-only endpoints)

_Created: 2026-04-04_
