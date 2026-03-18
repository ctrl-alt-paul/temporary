# Services

Business logic and gateway communication. All in `src/services/`. Return shapes are `{ data, error? }` where `error` has `message` and optional `code`.

## Gateway

**GatewayService** (`GatewayService.ts`) — singleton `gateway`. WebSocket connection, RPC, auth. Use `gateway.connect()`, `gateway.request()`, `gateway.onEvent()`, `gateway.onStatusChange()`.

## Data services

| Service | File | Main exports |
|---------|------|--------------|
| **AgentService** | `AgentService.ts` | `getAgents()` → `{ agents, error? }` (each agent has optional `defaultModel`), `getAgent(agentId)` → `{ agent, error? }` |
| **SessionService** | `SessionService.ts` | `listSessions()` → `{ sessions, error? }` (each session has optional `model`), `getSession(key)`, `abortSession(key, runId?)`, `patchSession(key, { model? })` |
| **ModelService** | `ModelService.ts` | `listModels()` → `{ models, error? }` (gateway `models.list`; for Chat model dropdown) |
| **CronService** | `CronService.ts` | `listCronJobs()` → `{ jobs, error? }`, `getCronStatus()` → `{ status, error? }` |
| **LogService** | `LogService.ts` | `tailLogs(lines?)` → `{ entries, error? }`, `subscribeToLogs(callback)` |
| **ChatService** | `ChatService.ts` | `sendMessage(sessionKey, message, attachments?)`, `getChatHistory(sessionKey, limit?)` → `{ messages, error? }`, `abortChat(sessionKey, runId)` |
| **PromptsService** | `PromptsService.ts` | `getPrompts()` → `{ prompts }`, `updatePrompt(id, payload)`, `addPrompt(payload)`, `deletePrompt(id)` — server `/api/prompts` |
| **AppStateService** | `AppStateService.ts` | `getAppState()` → `{ gatewayUrl, token, chatLast }`, `putAppState(partial)` — server `/api/app-state` (no localStorage) |
| **PairingService** | `PairingService.ts` | `listPairingRequests()`, `approvePairing(requestId)`, `rejectPairing(requestId)` |
| **dateTimeFormat** | `dateTimeFormat.ts` | `formatDate()`, `formatTime()`, `formatDateTime()` — en-AU, DD/MM/YYYY, HH:MM:SS am/pm |

## Other

- **deviceIdentity** — `signChallenge()` for gateway auth (used by GatewayService).
- **index.ts** — Re-exports gateway, all service functions, and dateTimeFormat.

## Usage

Use React Query in pages; call service functions inside `queryFn` / `mutationFn`. Handle `error` in returned objects for UI feedback.
