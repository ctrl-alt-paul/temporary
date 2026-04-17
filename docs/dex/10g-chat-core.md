# 10g — Chat Core (Dual Transport)

Centre panel. Supports OC Gateway (WebSocket) and CLI engines (SSE) with session resumption.

---

## 1. Component

**File:** `src/features/dex/components/ChatPanel.tsx`

Renders: message list, streaming indicator, message queue, input bar. Layout follows ChatPage pattern (flex-col, scroll container, fixed input at bottom).

---

## 2. Dual-transport architecture

**Hook:** `src/features/dex/hooks/useDexChat.ts`

The hook abstracts transport selection. Session `engine` field (or global default from `dex_settings['dex_chat_engine']`) determines which path:

### Path A — OC Gateway (WebSocket)

Same pattern as ChatPage (`src/features/chat/ChatPage.tsx`):

1. `sendMessage(sessionKey, message)` via `@/services/ChatService`
2. Listen for `gateway.onEvent()` with `event === 'chat'`
3. On `state === 'final'` → persist assistant response to `dex_messages` via `POST /api/dex/sessions/:id/messages`
4. Session key format: `dex-hq:{sessionId}`

Model selection: read from `dex_sessions.model` or fallback to `dex_settings['dex_chat_model']`. Push model to OC session via `patchSession(sessionKey, { model })` (same as ChatPage).

### Path B — CLI Engine (SSE)

Same pattern as ProjectChatPage (`src/features/project/ProjectChatPage.tsx`):

1. `POST /api/dex/chat/stream` with `{ sessionId, message, engine, model }`
2. Server resolves `projectPath` from session's `project_id` (or `dex_settings['dex_global_project_path']` for global)
3. Server calls `spawnCliChatStream()` with `resumeSessionId` from `dex_sessions.cli_session_id`
4. SSE events streamed back: `{ type: 'text', text }`, `{ type: 'tool', ... }`, `{ type: 'done', ... }`, `{ type: 'error', ... }`
5. On done: persist to `dex_messages`, store `cli_session_id` back to `dex_sessions`

### Backend route

**File:** `server/routes/dexChat.js`

```
POST /api/dex/chat/stream    → SSE endpoint for CLI engine chat
```

Mirrors `server/routes/projectChat.js` stream endpoint logic:
- Resolve project path (from session's project_id or global setting)
- Resolve CLI session ID for `--resume`
- Build context prefix (full on first turn, gap-line on resume)
- Spawn CLI, stream events, store CLI session ID on completion

---

## 3. Header controls

Top of chat panel, below pulse strip:

```
[ Session: Global ▾ ]  [ Engine: OC Gateway ▾ ]  [ Model: default ▾ ]
```

- Session selector: mirrors left rail selection (sync both ways)
- Engine dropdown: openclaw / claude-code / codex / cursor
- Model dropdown: populated per engine (`listModels()` for OC, `getEngineModels()` for CLI)
- When CLI engine selected + Global session: show info banner "Using PS codebase for CLI access" (or the configured global path)
- When CLI engine selected + project session: uses that project's path

Changes to engine/model are persisted to `dex_sessions.engine` / `dex_sessions.model` via `PATCH /api/dex/sessions/:id`.

---

## 4. Message rendering

**File:** `src/features/dex/components/DexMessage.tsx`

Five message types per spec §2.3:

| Type | Alignment | Style |
|---|---|---|
| CEO message | Right | `bg-accent-cyan text-bg-primary` (same as ChatPage user bubbles) |
| Dex response | Left | `bg-bg-tertiary text-text-primary`, rendered via `AssistantMarkdown` |
| Dex-initiated | Left | Same as response + `↗ Dex reached out` badge (small `accent-purple` chip above bubble) |
| System event | Centre | Muted inline text, no bubble: "Knox completed `feature: auth` · 14m · $0.08" |
| Approval ref | Inline chip | Clickable chip that switches canvas to Approvals tab and highlights the item |

Dex-initiated messages: `dex_messages` rows where `role = 'dex'` and `meta_json` contains `{ initiated: true }`.

---

## 5. Message queue

Same pattern as ChatPage: when Dex is processing, new sends queue locally. Displayed as faded bubbles below the active stream. Queue drains automatically when the current response completes.

---

## 6. Idle state

When no messages and Dex is watching (heartbeat status = `'watching'`):

```tsx
<EmptyState
  icon={<Eye className="w-8 h-8 text-accent-cyan" />}
  message="Dex is watching"
  description="All systems nominal. Ask a question or check the canvas for activity."
/>
```

_Last updated: 2026-04-16_
