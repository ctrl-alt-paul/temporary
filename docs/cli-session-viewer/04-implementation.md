# 04 — Implementation Plan

## Phase 1: Backend (3 tasks)

| # | Task | Files | Effort |
|---|------|-------|--------|
| 1 | Create `cliWatchService.js` — session registry, JSONL/log reading, cleanup | `server/services/cliWatchService.js` | S |
| 2 | Create `routes/cliWatch.js` — 6 endpoints (POST, GET list, GET detail, GET transcript, GET log, DELETE) | `server/routes/cliWatch.js` | S |
| 3 | Register routes in `index.js`, add auto-cleanup on startup | `server/index.js` | S |

## Phase 2: Frontend (3 tasks)

| # | Task | Files | Effort |
|---|------|-------|--------|
| 4 | Add `watchSessionId` source mode to CliSessionDialog | `src/features/project/CliSessionDialog.tsx` | S |
| 5 | Add RawLogViewer component for `.log` fallback | `src/features/chat/RawLogViewer.tsx` | S |
| 6 | Add "Session" button to ToolCallBlock for CLI agent exec calls + dialog state in ChatPage | `src/features/chat/ToolCallBlock.tsx`, `src/features/chat/ChatPage.tsx` | M |

## Phase 3: Dex Integration (2 tasks)

| # | Task | Description | Effort |
|---|------|-------------|--------|
| 7 | Update AGENTS.md exec pattern | Change `setsid claude ... > /tmp/log` to `setsid claude --output-format stream-json ... > /tmp/ps-cli-sessions/ID.jsonl` + register call | S |
| 8 | Update coding-agent skill | Ensure spawned agents use the new pattern | S |

## Execution Order

```
Phase 1 (backend) → Phase 2 (frontend) → Phase 3 (integration)
```

All phases are sequential. Total: ~8 tasks, estimated 2-3 hours.

## Validation

- [ ] `POST /api/cli-watch` creates session and returns ID
- [ ] `GET /api/cli-watch/:id/transcript` returns parsed JSONL events
- [ ] `GET /api/cli-watch/:id/log` returns raw lines with offset
- [ ] CliSessionDialog renders watch session identically to task transcripts
- [ ] "Session" button appears on CLI agent tool calls in Chat
- [ ] Button opens CliSessionDialog with live-updating transcript
- [ ] RawLogViewer works for non-structured output
- [ ] Auto-cleanup removes files older than 24h
- [ ] All existing tests pass

## Future Enhancements (not in scope)

- Auto-detect CLI sessions from gateway exec events (no manual register needed)
- Inline progress preview in ToolCallBlock (mini transcript without opening dialog)
- Session history — browse past CLI sessions from Chat page

_Created: 2026-04-04_
