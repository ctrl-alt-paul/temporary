# Key logic flows

## Session keys

Format: `agent:<agentId>:<channel>`. Examples: `agent:main:main`, `agent:main:<uuid>`. Channel can be a UUID for "new" conversations. Used in URL params and when creating or resuming a session.

## Default agent and session (Chat)

- **First time opening Chat** (no URL params, no stored state): Use agent `main` (or first from `agents.list` if no `main`). Once sessions load, select that agent's most recent session. Same on desktop and mobile.
- **Returning to Chat** (no URL params): Restore last selected agent and session from server app-state (`server/data/app-state.json`). Survives tab close and reopen.
- **URL params** (e.g. from Sessions "Resume"): Agent and session come from `?agent=...&session=...` and override stored value.
- **Persistence:** Whenever both agent and session are selected, they are written to server app-state (app folder; no localStorage).

## Save to Memory & New chat

1. User taps "Save to Memory & Start a New chat". App sends the prompt body from server (editable in Prompts page).
2. App waits for the last assistant message to contain "Memory Saved" (case-insensitive, trailing punctuation allowed).
3. After that, app waits 10s then sends `/new` to the same session key to start a new chat in place.
4. If "Memory Saved" is not seen within 90s, a red alert is shown and `/new` is **not** sent.

The prompt text is editable; the flow rules (detect "Memory Saved", 10s delay, then `/new`; 90s timeout and alert) are enforced in `Chat.tsx` regardless of prompt content. No separate memory RPC; the agent performs the action via chat.

## Prompts

- Stored in **app folder**: `server/data/prompts.json`. Seeded with two fixed prompts (`save_to_memory`, `save_to_memory_and_new`) if missing.
- **Prompts page** (`/prompts`): Table of prompts; add, edit, delete. Fixed prompts (used by Chat buttons) are editable but not deletable.
- **Chat (desktop):** "Save to Memory" and "Save to Memory & Start a New chat" buttons; dropdown lists all prompts; "Send prompt" sends selected prompt body. "New Chat" sends `/new`, not from prompts file.
- **Chat (mobile):** Single row: Agent, Session, ⋯ (menu: New, Memory, Memory + New), P (opens Prompts dialog with list + Send prompt). Same behaviour; layout only.

## New chat (/new)

Sending message `/new` to a session tells the gateway to clear context for that session (same key, new conversation). Used by "New chat" and after Save to Memory completes.
