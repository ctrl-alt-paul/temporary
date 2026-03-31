# CEO Project Chat

Persistent conversation panel for directing active projects — discuss features, plan tasks, modify scope, analyse code — with a Change Canvas that stages all decisions for review before execution.

Replaces the "Discuss" button (which navigated back to Ideas Lab) with an in-project chat that follows the same architectural pattern as Ideas Lab but operates on live projects.

## Phases

- [Phase A: Chat Panel + Canvas](./phase-a-chat-and-canvas.md) — Foundation: chat, canvas, extraction, apply flow (**complete**)
- [Phase B: Briefs, Analysis & Intelligence](./phase-b-briefs-and-intelligence.md) — Brief versioning, code analysis, AGENTS.md mode, model selection (**complete**)
- [Phase C: Sessions, Mobile & Polish](./phase-c-sessions-and-polish.md) — Session management, history, mobile layout, edge case hardening (**complete**)

## Key Decisions

| Decision | Answer |
|----------|--------|
| Architecture | Follow Ideas Lab pattern (browser-direct gateway) |
| UI layout | Dedicated page `/projects/:id/chat`, split-panel like Ideas Lab |
| Canvas sections | Proposed Tasks, Task Changes, Removals, Brief Changes, Decisions, Questions |
| Apply flow | Review confirmation dialog, then batch execute |
| Stage regression | Auto-regress project stage when applying earlier-stage tasks |
| Pipeline during Apply | Block Apply while pipeline running; CEO stops first |
| Done tasks | Cannot remove — use chat to identify what needs re-doing |
| Brief storage | Add `project_id` to `briefs` table for direct project-level briefs |
| Brief versioning | Full briefs (v1.0, v1.1) not fragments; offer v1.0 from code analysis for imported projects |
| Model selection | In StageSettingsDialog (project settings), not chat header |
| Undo | Not included |
| AGENTS.md | Add Project Chat Mode under Operating Modes |
