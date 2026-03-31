# API

Gateway communication and RPC protocol.

## Gateway Connection

- **URL:** `wss://openclaw-linux-gui.tail14d082.ts.net/`
- **Protocol:** WebSocket RPC
- **Auth:** Bearer token in connection params

## WebSocket Client

Located: `src/services/GatewayService.ts`

```typescript
class GatewayClient {
  connect(): Promise<void>
  disconnect(): void
  request<T>(method: string, params: object): Promise<T>
  onEvent(handler: (event: GatewayEvent) => void): void
}
```

## Authentication

Token sent in connect payload:
```json
{
  "auth": {
    "token": "336c8bc3f58170117d76c5dd9b091f2cb2f80245c06bc194"
  }
}
```

## Supported Methods

| Method | Description |
|--------|-------------|
| `agents.list` | List all agents (each: id, name?, model?, identity?: { name, emoji, theme, avatar }) |
| `sessions.list` | List active sessions. Params (optional): `includeGlobal`, `includeUnknown`, `limit`. Each session has `key`, `label`, `displayName`, `model`, token fields. |
| `sessions.resolve` | Get session details |
| `sessions.patch` | Patch session: `{ key, model? }` or `{ key, label? }` (set/clear session model or human-readable label) |
| `models.list` | List configured models (for model selector dropdown) |
| `cron.list` | List cron jobs |
| `cron.status` | Cron status |
| `logs.tail` | Fetch log entries |
| `chat.send` | Send chat message |
| `chat.history` | Get chat history (assistant messages may include usage, model) |
| `chat.abort` | Abort running chat |
| `device.pair.list` | List pairing requests |

## Events

| Event | Payload |
|-------|---------|
| `chat` | Chat message update |
| `agent` | Agent status change |
| `session` | Session state change |
| `exec.approval.requested` | Approval needed |

## Polling Intervals

- Sessions: 5 seconds
- Logs: 2 seconds
- Cron: 30 seconds
- Agents: 10 seconds

## Error Handling

- Connection errors trigger reconnect with backoff
- Request errors throw with code and message
- Auth errors prompt reconnection

## HTTP API (server)

The Node server (port 9091) exposes HTTP endpoints. The frontend uses relative `/api`; in dev Vite proxies `/api` to the backend.

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/prompts` | GET | List prompts (seed fixed prompts if missing) |
| `/api/prompts/:id` | PATCH | Update one prompt |
| `/api/prompts` | POST | Add prompt |
| `/api/prompts/:id` | DELETE | Delete prompt (rejected for fixed) |
| `/api/app-state` | GET | Settings (gatewayUrl, token) and chatLast (agent, session) |
| `/api/app-state` | PUT | Merge and save app-state (partial) |

### Project Chat

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/project-chat/:projectId` | GET | Get messages + canvas state |
| `/api/project-chat/:projectId/messages` | POST | Store a message (user or assistant) |
| `/api/project-chat/:projectId/prompt-state` | GET | Get system prompt with project context |
| `/api/project-chat/parse-extractions` | POST | Parse assistant response for ps:extract tags |
| `/api/project-chat/:projectId/canvas` | POST | Add canvas item |
| `/api/project-chat/:projectId/canvas/:itemId` | PATCH | Update canvas item |
| `/api/project-chat/:projectId/canvas/:itemId` | DELETE | Delete canvas item |
| `/api/project-chat/:projectId/apply` | POST | Apply selected canvas items (create/update/remove tasks) |

Data is stored under `server/data/` (prompts.json, app-state.json). No user data in browser localStorage; all persistence in app folder.

## See Also

- [OpenClaw](../openclaw/README.md) — Connection, auth, proxy
- [Logic flows](../logic/flows.md) — Prompts, chat last
- [Services](../services/README.md)
- [Types](../types/README.md)
