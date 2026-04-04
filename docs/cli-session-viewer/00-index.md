# CLI Session Viewer for Chat — Feature Index

**Goal:** When Dex runs a CLI agent (Claude Code, Cursor, Codex) via the exec tool during a chat conversation, show a "Session" button that opens a live transcript viewer — the same rich UI used on the Project Detail page.

## Problem

On the Chat page, when Dex executes `claude --print "build X"`, you see a collapsed ToolCallBlock. No way to watch what the agent is actually doing. You wait minutes/hours with no visibility, then get a blob of output.

On the Project Detail page, the same CLI agents show live transcripts with tool calls expanding, text streaming, and progress visible. That UI should be available from Chat too.

## Docs

| Doc | Description |
|-----|-------------|
| [01-architecture.md](./01-architecture.md) | How it works end-to-end |
| [02-backend.md](./02-backend.md) | Transcript capture, storage, API endpoints |
| [03-frontend.md](./03-frontend.md) | Chat page UI changes, session button, dialog integration |
| [04-implementation.md](./04-implementation.md) | Task breakdown and execution order |

## Constraints

- OC gateway is a black box — we can't modify how `exec` runs commands
- Must work with the existing `setsid claude ... > /tmp/log` pattern Dex uses
- Reuse existing CliSessionDialog / SessionViewerDialog — no new dialog from scratch
- Must not break existing Chat page UX

_Created: 2026-04-04_
