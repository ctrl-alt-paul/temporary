# Pages

Route-level screens in `src/pages/`. Each exports a default component used in `App.tsx` routes.

| Route | Page | Purpose |
|-------|------|---------|
| `/` | Dashboard | Overview: agents, tokens, cron, sessions, logs, top issues |
| `/activity` | Activity | Gateway logs feed (grouped by date) |
| `/chat` | Chat | Agent/session selection, thread, send; mobile has dropdowns and default to main agent’s latest |
| `/sessions` | Sessions | List sessions; resume opens Chat with agent/session params |
| `/memory` | Memory | Journals and long-term memory (placeholder content) |
| `/projects` | Projects | Placeholder |
| `/settings` | Settings | Gateway URL, token, connection |

See [Phase docs](../phase_docs/README.md) for per-phase details (Dashboard, Activity, Chat, etc.).
