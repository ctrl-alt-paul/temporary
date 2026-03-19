# Pages

Route-level screens in `src/pages/`. Each exports a default component used in `App.tsx` routes.

| Route | Page | Purpose |
|-------|------|---------|
| `/` | Dashboard | Overview: agents, tokens, cron, sessions, logs, top issues |
| `/activity` | Activity | Gateway logs feed (grouped by date) |
| `/chat` | Chat | Agent/session selection, **model selector**, **Edit session label** (pencil; dialog). Conversations list and session dropdown show label when set. Thread, send, message queue. **Copy button** (top-right of each message bubble): copies plain text for user, markdown for assistant; tool call copy only when details expanded. **Assistant messages** render markdown (bold, lists, tables, inline code) via OpenClaw pipeline; **stats row** under each assistant message: agent name, time (AM/PM), input/output tokens, ctx %, model (ctx in red when ≥100%). Desktop: prompts dropdown + send. Mobile: ⋯ (New, Memory, Memory+New, Edit label), P for prompts. First open: agent main + most recent session. Return: restore from server app-state. |
| `/sessions` | Sessions | Table: Name (label/displayName), Session, Channel, Status, Messages, Tokens, Updated, Actions. Resume opens Chat with agent/session params. |
| `/memory` | Memory | Journals and long-term memory (placeholder content) |
| `/projects` | Projects | Placeholder |
| `/prompts` | Prompts | Table of prompts (add, edit, delete). Fixed button prompts editable only. |
| `/settings` | Settings | Gateway URL, token (saved to server app-state) |

See [Phase docs](../phase_docs/README.md) for per-phase details (Dashboard, Activity, Chat, etc.).
