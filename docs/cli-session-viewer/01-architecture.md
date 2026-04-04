# 01 — Architecture

## Current Flow (no visibility)

```
Chat Page → sendMessage → OC Gateway → LLM responds → exec tool call
  → gateway spawns: setsid claude --print "prompt" > /tmp/log 2>&1 &
  → gateway polls/waits for exit → returns tool_result → LLM continues
```

You see: collapsed ToolCallBlock with command text. Nothing until it finishes.

## Problem: Gateway is a Black Box

The OC gateway handles exec internally. PS can't intercept or modify the exec tool. The gateway doesn't expose a session key or transcript stream for exec'd processes.

## Two-Layer Approach

### Layer 1: Log File Tailing (works today)

Dex already writes CLI output to `/tmp/*.log` files via `setsid`. PS can tail these files and serve them as a transcript stream.

```
Dex runs: setsid claude --print "task" > /tmp/ps-claude-xyz.log 2>&1 &
PS Backend: watches /tmp/ps-claude-*.log via fs.watch + readline
PS API: GET /api/cli-watch/:filename → SSE stream of log lines
Chat UI: "Watch" button → opens viewer tailing the log
```

**Pros:** Works immediately, no gateway changes, leverages existing pattern.
**Cons:** Raw text output, not structured stream-json events. No tool call expansion.

### Layer 2: Structured Transcript Capture (richer)

When Dex spawns Claude Code, use `--output-format stream-json` and capture structured events to a JSONL file. PS can then serve these exactly like task run transcripts.

```
Dex runs: setsid claude --print --output-format stream-json "task" > /tmp/ps-cli-xyz.jsonl 2>&1 &
PS Backend: tails JSONL file, parses events
PS API: GET /api/cli-watch/:id/transcript → returns parsed events (same shape as task transcripts)
Chat UI: "Session" button → opens CliSessionDialog pointing at this endpoint
```

**Pros:** Full rich UI — tool calls, text blocks, structured view. Reuses CliSessionDialog.
**Cons:** Requires Dex to use `--output-format stream-json` in exec commands. The JSONL output goes to the file instead of human-readable text.

## Recommended: Layer 2 with Layer 1 Fallback

- When log file is `.jsonl` → structured viewer (CliSessionDialog)
- When log file is `.log` → raw text viewer (simple terminal-style output)
- Detection: check file extension or first line for JSON

## Session Lifecycle

1. Dex exec's a CLI command → output goes to `/tmp/ps-cli-{id}.jsonl`
2. PS detects new file via periodic scan or Dex notifies via a lightweight API call
3. Chat ToolCallBlock shows "Session" button while file is actively being written to
4. User clicks → CliSessionDialog opens, polls `/api/cli-watch/:id/transcript`
5. CLI command finishes → file stops growing → dialog shows final state
6. Files auto-cleaned after 24h

_Created: 2026-04-04_
