# Pages

Route-level screens in `src/pages/`. Each exports a default component used in `App.tsx` routes.

| Route | Page | Purpose |
|-------|------|---------|
| `/` | Dashboard | Overview: agents, tokens, cron, sessions, logs, top issues |
| `/activity` | Activity | Gateway logs feed (grouped by date) |
| `/chat` | Chat | Agent/session selection, **model selector** (dropdown under agent; per-session via `sessions.patch`), thread, send. Message queue when agent is replying (edit/remove queued items). Desktop: prompts dropdown + send. Mobile: ⋯ menu (New, Memory, Memory+New), P opens prompts dialog. First open: agent main + most recent session. Return: restore from server app-state. |
| `/sessions` | Sessions | List sessions; resume opens Chat with agent/session params |
| `/memory` | Memory | Journals and long-term memory (placeholder content) |
| `/projects` | Projects | Placeholder |
| `/prompts` | Prompts | Table of prompts (add, edit, delete). Fixed button prompts editable only. |
| `/settings` | Settings | Gateway URL, token (saved to server app-state) |

See [Phase docs](../phase_docs/README.md) for per-phase details (Dashboard, Activity, Chat, etc.).
