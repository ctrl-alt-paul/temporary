# Mission Control

A lightweight, Linear-style dashboard for managing **OpenClaw** locally. A fast command centre for monitoring agents, sessions, cron jobs, logs, and chat — without the weight of the full Control UI.

## Purpose

Mission Control gives you a premium, focused interface to:

- **Monitor** agents, sessions, cron jobs, and gateway logs
- **Chat** with OpenClaw agents, manage sessions, and use prompts (Save to Memory, New chat)
- **Configure** gateway connection, auth token, and reusable prompts
- **Resume** sessions from a list and keep last-used agent/session across restarts

All persistence (settings, prompts, last chat state) lives in the app folder; the browser uses no localStorage for core data.

## Features and functions

| Area | Features |
|------|----------|
| **Dashboard** | Overview: agents, tokens, cron, sessions, logs, top issues |
| **Activity** | Gateway logs feed, grouped by date |
| **Chat** | Agent/session selection, thread view, send messages. Prompts dropdown (desktop) or prompts dialog (mobile). Save to Memory, Save to Memory & New chat, New chat. Slash commands (e.g. `/new`, `/status`) via gateway. |
| **Sessions** | List sessions; resume opens Chat with agent/session params |
| **Prompts** | Table of prompts (add, edit, delete). Fixed prompts for Chat buttons are editable but not deletable. |
| **Settings** | Gateway URL and auth token (saved to server app-state) |
| **Memory / Projects** | Placeholder screens for future use |

First time opening Chat uses agent `main` (or first from list) and that agent’s most recent session. Returning restores last agent/session from server app-state. URL params (e.g. from Sessions “Resume”) override stored state.

## Communicating with OpenClaw

Mission Control talks to OpenClaw through a **WebSocket RPC** gateway.

- **Connection**
  - **Local:** Direct WebSocket to the URL from Settings (e.g. `ws://127.0.0.1:18789`).
  - **Remote:** The app talks to a **local proxy** (`/gateway-ws`). The proxy (in `server/`) holds the WebSocket to OpenClaw so the browser avoids cross-origin and HTTPS issues. The gateway URL in Settings is stored in app state; non-localhost `ws://` URLs are upgraded to `wss://` for remote hosts.

- **Authentication**
  - **Token:** Stored in app state; sent in the connect payload. Set in Settings.
  - **Challenge/sign:** If the gateway sends a challenge (nonce), the client signs it (Ed25519, device payload) and sends the signature for pairing/device auth.

- **Protocol**
  - **Requests:** JSON `{ id, method, params }`; responses `{ id, result }` or `{ id, error }`.
  - **Events:** Gateway pushes `{ event, payload }`. App subscribes via `gateway.onEvent()`.
  - **Status:** Connection state (`disconnected` | `connecting` | `connected` | `error`); subscribe with `gateway.onStatusChange()`.

- **Methods (summary)**  
  Agents, sessions, cron, logs, chat (send, history, abort), device pairing. See [docs/api](docs/api/README.md).

- **Events (summary)**  
  `chat` (streaming/result), `agent`, `session`, `exec.approval.requested`.

Reconnect uses backoff on disconnect (max 5 attempts). Implementation: `src/services/GatewayService.ts`.

## Mobile view

- **Breakpoint:** 768px (Tailwind `md`). Below that, mobile layout is used.

- **App shell**
  - **Desktop (≥768px):** Sidebar + main content.
  - **Mobile (<768px):** No sidebar. Top bar with logo and “Mission Control”; tap opens a dropdown with full nav (Dashboard, Activity, Chat, Sessions, Memory, Projects, Settings). Main content is full width below.

- **Default route**
  - **Mobile:** `/` redirects to **Chat** (primary mobile screen).
  - **Desktop:** `/` shows Dashboard.

- **Chat on mobile**
  - Single compact top row: Agent dropdown, Session dropdown, ⋯ (menu: New, Memory, Memory + New), P (prompts). Same behaviour as desktop; layout and touch targets (e.g. 40px) tuned for small screens.
  - **P** opens a dialog with scrollable prompts list and “Send prompt”.

## Tech stack

- React 18, Vite, TypeScript
- Tailwind CSS, Framer Motion
- React Router, React Query
- Lucide React (icons)
- Gateway WebSocket (RPC); optional local proxy in Node for remote gateways

## Run and build

```bash
# Install
npm install

# Dev (starts proxy on 9091, Vite on 9090)
npm run dev

# Build
npm run build

# Preview production build (port 9093)
npm run preview
```

Frontend: default `http://localhost:9090`. API and WebSocket proxy: `http://localhost:9091`. In dev, Vite proxies `/api` to the backend.

## Testing

- **Run tests (watch):** `npm run test`
- **Run tests once:** `npm run test:run`

Stack: Vitest, jsdom, React Testing Library. Use tests to verify app logic, flows, and OpenClaw communication (e.g. gateway RPC, message handling) without a live gateway. See [docs/testing](docs/testing/README.md).

## Documentation

Detailed docs live under **[docs/](docs/README.md)**:

- [Architecture](docs/architecture/README.md) — System design, data flow
- [UI](docs/ui/README.md) — Theme, components, [mobile layout](docs/ui/mobile-layout.md)
- [Pages](docs/pages/README.md) — Route screens
- [OpenClaw](docs/openclaw/README.md) — Connection, auth, [communication](docs/openclaw/communication.md)
- [API](docs/api/README.md) — Gateway WebSocket, RPC methods, HTTP API
- [Commands](docs/commands/README.md) — OpenClaw slash commands
- [Logic](docs/logic/README.md) — Key flows (sessions, prompts, Save to Memory, etc.)
- [Testing](docs/testing/README.md) — Test stack, running tests, where to add tests
