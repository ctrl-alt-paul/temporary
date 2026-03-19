# Logic

Application and business logic: rules, defaults, and key flows. Not UI.

## Contents

- [Key flows](./flows.md) — Session keys, session label (display, edit), default agent/session, Save to Memory & New chat, message queue (Chat)

## Where logic lives

- **Services** (`src/services/`) — Gateway RPC, data shape, auth. See [Services](../services/README.md).
- **Pages** — Defaults (e.g. main agent, latest session on mobile), flow orchestration (e.g. Chat Save to Memory).
- **Hooks** — `useGatewayStatus`, `useMediaQuery` for layout. See [Shared / hooks](../shared/hooks.md).

A dedicated `logic/` folder in code (if added) would hold shared rules and flows used by multiple pages or services.
