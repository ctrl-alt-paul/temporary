# Key logic flows

## Session keys

Format: `agent:<agentId>:<channel>`. Examples: `agent:main:main`, `agent:main:<uuid>`. Channel can be a UUID for “new” conversations. Used in URL params and when creating or resuming a session.

## Default agent and session

- **Agent:** If none selected and no URL param, use agent with `id === 'main'` if present, else first agent from `agents.list`.
- **Session (mobile only):** If no session in URL and agent is set, default to that agent’s latest session (first in list sorted by `updatedAt` desc). Desktop does not auto-select a session.

## Save to Memory & New chat

1. User taps “Save to Memory”. App sends a fixed prompt asking the agent to log the session and update memory, then reply with “Memory Saved”.
2. App waits for the last assistant message to contain “Memory Saved” (case-insensitive).
3. After that, app waits 10s then sends `/new` to the same session key to start a new chat in place.
4. If “Memory Saved” is not seen within 90s, an alert is shown and the flow is cancelled.

Prompt and timeouts are in `Chat.tsx`. No separate memory RPC; the agent performs the action via chat.

## New chat (/new)

Sending message `/new` to a session tells the gateway to clear context for that session (same key, new conversation). Used by “New chat” and after Save to Memory completes.
