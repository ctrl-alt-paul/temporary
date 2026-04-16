# 09c — Telegram Integration (via OC CLI)

**Scope:** Sending notifications to Telegram through OC's `openclaw message send` CLI. NOT a direct Bot API client — Paul confirmed OC is the single Telegram interface.

---

## 1. Design decision

Spec 06 §15.1 originally proposed direct Bot API calls from PS. **Overridden**: PS routes all Telegram through `openclaw message send` so the Bot token lives only in OC.

Implication: no `telegramClient.js` with Bot token + API calls. Instead, a thin `telegramSender.js` that shells out to `openclaw message send`.

## 2. OC CLI interface

```bash
openclaw message send \
  --channel telegram \
  --target 6869966788 \
  --message "Task failed: auth feature..." \
  --buttons '[
    [{"text": "Retry", "callback_data": "act:notif-123:retry:hmac"}],
    [{"text": "View", "url": "https://openclaw-linux-gui.tail14d082.ts.net:9090/projects/..."}]
  ]'
```

- `--target`: Paul's Telegram chat ID (from `telegram-default-allowFrom.json` → `6869966788`)
- `--buttons`: Telegram inline keyboard JSON (array of rows, each row array of buttons)
- `--message`: MarkdownV2 formatted text. Must escape special chars.
- `--force-document`: for file attachments (not needed for notifications)

## 3. Message formatting

Each notification type has a template:

```
[SEVERITY_EMOJI] TITLE

BODY (truncated to 4000 chars for Telegram limit)

Project: PROJECT_NAME
Time: HH:MM local

[View in PS: DEEP_LINK_URL]
```

Severity emoji: info=ℹ️, warn=⚠️, error=❌, critical=🚨

## 4. Inline buttons for actionable notifications

Notifications with `actions_json` get inline keyboard buttons:

```json
[
  [
    { "text": "✅ Approve", "callback_data": "act:NOTIF_ID:approve" },
    { "text": "❌ Reject",  "callback_data": "act:NOTIF_ID:reject" }
  ],
  [
    { "text": "⏰ Defer 1h", "callback_data": "act:NOTIF_ID:defer_1h" }
  ],
  [
    { "text": "👁 View",    "url": "PS_PUBLIC_URL/notifications/NOTIF_ID" }
  ]
]
```

`url` buttons open a link directly (no callback needed). `callback_data` buttons require OC to forward the callback to PS — **Phase C.2**. For Phase C.1, we send buttons with `url` links only (view action opens the notification in the PS web app where the CEO can resolve).

## 5. Service shape

`server/services/telegramSender.js`:

```js
export async function sendNotification({ title, body, severity, deep_link, actions, project_name }) { ... }
export async function sendDigest(digestMarkdown) { ... }
```

Both call `execFile('openclaw', ['message', 'send', ...])` with structured arguments. Async, fire-and-forget with error logging.

## 6. Configuration

- Chat ID: read from `dex_settings['telegram_chat_id']` (seed with `6869966788`).
- PS public URL: read from `dex_settings['ps_public_url']` (seed with `https://openclaw-linux-gui.tail14d082.ts.net:9090`). Used for deep-link URLs in Telegram messages.

Both configurable via Dex Settings (when spec 02 ships the UI) or via `set` in `dex_settings`.

## 7. Bundling limitation

Spec 06 §15.3 expects `editMessageText` for Telegram bundling (amend a previous message instead of sending a new one). OC's `openclaw message send` CLI does NOT support `--edit message_id`. Two options:

- **Phase C.1 (ship now):** send fresh messages with "... and N more" text. Bundle tracking stays in the DB (`bundle_key`, `bundle_count`) so the app notification center groups correctly. Telegram just gets slightly more messages during busy periods.
- **Phase C.2 (when OC supports it):** if OC adds `message edit` support, swap to `editMessageText` for true Telegram bundling.

Phase C.1 ships the first option. Not a regression from today (current system sends one message per event already).

## 8. Phase C.2 — two-way callbacks (deferred)

When OC gains `callback_query` forwarding:
1. OC forwards to `POST /api/notifications/telegram/callback`
2. PS verifies callback_data format, resolves notification_id + action_key
3. Dispatches to notification action handler (same as `/api/dex/approvals/:id/approve`)
4. Returns `answerCallbackQuery` confirmation text to OC for relay

Until then: approval buttons in Telegram link to the PS web app via URL buttons.
