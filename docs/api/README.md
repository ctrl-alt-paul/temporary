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
| `agents.list` | List all agents |
| `sessions.list` | List active sessions |
| `sessions.resolve` | Get session details |
| `cron.list` | List cron jobs |
| `cron.status` | Cron status |
| `logs.tail` | Fetch log entries |
| `chat.send` | Send chat message |
| `chat.history` | Get chat history |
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

## See Also

- [OpenClaw](../openclaw/README.md) — Connection, auth, proxy
- [Services](../services/README.md)
- [Types](../types/README.md)
