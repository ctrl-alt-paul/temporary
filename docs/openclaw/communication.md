# OpenClaw communication

How the app connects to and talks to an OpenClaw gateway.

## Connection

- **Local gateway** (localhost / 127.0.0.1): app connects directly via WebSocket to the URL from Settings (e.g. `ws://127.0.0.1:18789`).
- **Remote gateway**: app connects to a **local proxy** (`/gateway-ws` on the same host). The proxy holds the WebSocket connection to OpenClaw so the browser avoids cross-origin and HTTPS requirements. Proxy lives in `server/`.

URL from Settings is stored in localStorage. Non-localhost `ws://` URLs are upgraded to `wss://` for remote hosts.

## Authentication

- **Token:** Stored in localStorage; sent in the connect payload. Configurable in Settings.
- **Challenge/sign:** If the gateway responds with a challenge (nonce), the client signs it via `deviceIdentity.signChallenge()` (Ed25519, device payload) and sends the signature. Required for pairing/device auth.

## WebSocket RPC

- **Request:** JSON `{ id, method, params }`. Response: `{ id, result }` or `{ id, error }`.
- **Events:** Gateway pushes `{ event, payload }`. App subscribes with `gateway.onEvent(handler)`.
- **Status:** Connection state (`disconnected` | `connecting` | `connected` | `error`). Subscribe with `gateway.onStatusChange()`.

Implemented in `src/services/GatewayService.ts`. Reconnect with backoff on disconnect; max attempts 5.

## Methods (summary)

Agents, sessions (list, resolve, patch for model), models list, cron, logs, chat (send, history, abort), device pairing. See [API](../api/README.md).

## Events (summary)

`chat` (streaming/result), `agent`, `session`, `exec.approval.requested`. See [API](../api/README.md).

## Shared formatting (Chat)

Assistant message text uses the same tag-stripping and markdown pipeline as OpenClaw Control UI: `shared/text` (code-regions, reasoning-tags, assistant-visible-text) + `ui/markdown` (marked). Strips `<think>`, `<final>`, `<relevant_memories>` outside code; renders tables, lists, bold, inline code.
