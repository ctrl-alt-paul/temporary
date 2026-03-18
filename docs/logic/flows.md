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
- **Chat (desktop):** "Save to Memory", "Save to Memory & Start a New chat", "New Chat", and Edit session label (pencil) buttons; dropdown lists all prompts; "Send prompt" sends selected prompt body. "New Chat" sends `/new`, not from prompts file.
- **Chat (mobile):** Single row: Agent, Session, ⋯ (menu: New, Memory, Memory + New, Edit label), P (opens Prompts dialog). Same behaviour; layout only.

## Session label

- **Display:** Sessions have optional `label` (writable) and read-only `displayName` from the gateway. Conversations list and session dropdown show label or displayName when set, otherwise channel (e.g. "direct").
- **Edit:** Chat header has an "Edit session label" button (pencil icon); mobile ⋯ menu includes "Edit label". Opens a dialog; saving calls `sessions.patch({ key, label })`; clearing sends `label: null`.

## Model selection (Chat)

- **Per-session:** Each session has its own model (from gateway `sessions.list` → `session.model`). New sessions inherit the agent default (`agents.list` → `agent.model`).
- **Chat UI:** Model dropdown under the agent panel (desktop and mobile). Options from `models.list`. Display value: session model if set, else agent default, else first available model.
- **On change:** App calls `sessions.patch({ key: sessionKey, model: selectedModelId })`; sessions query is invalidated so the UI updates. Dropdown is disabled when no session is selected. No request is sent if the user selects the same model.

## New chat (/new)

Sending message `/new` to a session tells the gateway to clear context for that session (same key, new conversation). Used by "New chat" and after Save to Memory completes.

## Message queue (Chat)

- **When the agent is replying (streaming):** Send adds the message to a queue instead of sending immediately. Input stays enabled; placeholder indicates "Type to queue…".
- **When the current run finishes:** The first queued message is sent automatically; each subsequent run completion sends the next until the queue is empty.
- **Queue UI:** A "Queued (n)" list appears above the input. Each item can be edited (inline) or removed. Queue is cleared when switching session.
- **Send vs enqueue:** If not streaming and mutation not pending, Send sends immediately; otherwise the message is queued.
- **Failure:** If a queued send fails (e.g. network error), that message is re-inserted at the front of the queue so the user can retry or edit.
