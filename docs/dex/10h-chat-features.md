# 10h — Chat Features

Mentions, commands, toolbar, system events, attachments.

---

## 1. @mentions

**Trigger:** typing `@` in the input shows an autocomplete popup.

**Sources:**
- Projects: from `GET /api/dex/read/projects` (cached in useDexChat hook)
- Agents: hardcoded roster — `Rift`, `Nova`, `Knox`, `Stitch`, `Stride`, `Echo`

**Behaviour:**
- `@ProjectName` → scopes the message to that project. If current session is Global, auto-routes reply to the project's session (creating it if needed). If current session is already that project's, just adds context.
- `@AgentName` → addresses a sub-agent. Dex may relay or respond on their behalf. Inserted as `@knox` in the message body; the system prompt instructs Dex to dispatch to that agent when mentioned.

**Implementation:** Autocomplete component positioned above the input bar. Filter-as-you-type. Arrow keys to navigate, Enter/Tab to select. Insert `@{name}` into the input text.

**File:** `src/features/dex/components/MentionAutocomplete.tsx`

---

## 2. /commands

**Trigger:** typing `/` at the start of a line shows command autocomplete.

| Command | Action | Implementation |
|---|---|---|
| `/pause` | Pause current project's autonomy | `set_autonomy_mode` → `manual` via toolbelt |
| `/resume` | Resume it to previous mode | `set_autonomy_mode` → restore saved mode |
| `/status` | One-liner status on current scope | Inject as user message; Dex responds from context |
| `/approve-all` | Resolve all pending approvals | `ConfirmDialog` → batch `POST /api/dex/approvals/:id/approve` |
| `/stop-all` | STOP equivalent | Same as pulse strip STOP button (`dex_stop` tool) |
| `/sleep {duration}` | Sleep Dex | Parse duration, call `POST /api/dex/sleep` |
| `/report` | Generate summary report | Inject as user message requesting report |

Commands that are client-side actions (approve-all, stop-all, sleep) are intercepted before send. Commands that need Dex's reasoning (status, report) are sent as regular messages.

---

## 3. Click-insertable toolbar

Below the input area, a row of chip buttons for common actions:

```
[@Project ▾] [@Agent ▾] [/status] [/report] [/approve-all] [/sleep ▾]
```

Each chip inserts the corresponding text into the input. Dropdown chips (`▾`) show a picker. This provides no-keyboard access per spec §7.1.

**File:** `src/features/dex/components/ChatToolbar.tsx`

---

## 4. System events (inline)

When notable events occur (task completes, gate advances, sub-agent finishes), the heartbeat service detects them and writes `dex_messages` rows with `role = 'system'`. These render as centred muted text in the message stream.

Format: `"{Agent} completed `{task_type}: {name}` · {duration} · ${cost}"`

System events are written by the backend heartbeat on detection (not by the frontend). The chat polls/refreshes messages to pick them up.

---

## 5. Attachments

Per spec §2.3: images only, not files (files belong to projects). Same implementation as ChatPage — paste or file picker, base64 encoded, max 5MB, max 5 attachments.

Only supported when engine is OC Gateway (CLI engines don't accept image attachments).

---

## 6. Input area

Reuse `ChatInputBar` component (`src/features/chat/ChatInputBar.tsx`) with Dex-specific props. Add the mention/command autocomplete and toolbar below it.

Send: button or Ctrl/Cmd+Enter. Desktop: Enter sends, Shift+Enter newline. Mobile: Enter newline, Ctrl+Enter sends.

_Last updated: 2026-04-16_
