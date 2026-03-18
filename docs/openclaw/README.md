# OpenClaw

How Mission Control communicates with OpenClaw (gateway): connection, auth, RPC, and events.

## Contents

- [Communication](./communication.md) — Connection (local vs remote, proxy), auth, WebSocket RPC, events
- [API](../api/README.md) — Supported methods and event payloads
- [Commands](../commands/README.md) — Slash commands the gateway/agents understand

## Code

- **Gateway client:** `src/services/GatewayService.ts` (singleton `gateway`)
- **Auth / device signing:** `src/services/deviceIdentity.ts`
- **Proxy (remote gateways):** `server/` — browser connects to proxy; proxy connects to OpenClaw
