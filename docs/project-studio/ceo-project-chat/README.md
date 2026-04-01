# CEO Project Chat

Persistent conversation panel for directing active projects — discuss features, plan tasks, modify scope, analyse code — with a Change Canvas that stages all decisions for review before execution.

Uses Claude CLI directly for multi-turn conversation with full repo access. Structured JSON output populates the canvas automatically.

## Phases

- [Phase A: Chat Panel + Canvas](./phase-a-chat-and-canvas.md) — Foundation: chat, canvas, extraction, apply flow (**complete**)
- [Phase B: Briefs, Analysis & Intelligence](./phase-b-briefs-and-intelligence.md) — Brief versioning, code analysis, AGENTS.md mode, model selection (**complete**)
- [Phase C: Sessions, Mobile & Polish](./phase-c-sessions-and-polish.md) — Session management, history, mobile layout, edge case hardening (**complete**)
- Phase D: Claude CLI Integration — Replace gateway with Claude CLI SSE streaming, structured operations, task ID-based management (**complete**)

## Architecture

See [Project Chat CLI Architecture](../../architecture/project-chat-cli.md) for data flow, session management, and structured output details.

## Key Decisions

| Decision | Answer |
|----------|--------|
| Architecture | Claude CLI via SSE (replaced gateway in Phase D) |
| UI layout | Dedicated page `/projects/:id/chat`, split-panel like Ideas Lab |
| Canvas sections | Proposed Tasks, Task Changes, Removals, Brief Changes, Decisions, Questions |
| Apply flow | Review confirmation dialog, then batch execute |
| Stage regression | Auto-regress project stage when applying earlier-stage tasks |
| Pipeline during Apply | Block Apply while pipeline running; CEO stops first |
| Done tasks | Cannot remove — use chat to identify what needs re-doing |
| Brief storage | Add `project_id` to `briefs` table for direct project-level briefs |
| Brief versioning | Full briefs (v1.0, v1.1) not fragments; offer v1.0 from code analysis for imported projects |
| Model selection | In StageSettingsDialog, Claude models only (Sonnet default) |
| Structured output | `--json-schema` enforces `{ reply, operations[] }` every turn |
| Session continuity | `--resume {cli_session_id}` — system prompt sent once on turn 1 |
| Context refresh | Manual sync button + auto-sync after canvas apply |
| Operation validation | Server validates task IDs, auto-corrects on unknown |
| Undo | Not included |
