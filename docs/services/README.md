# Services

Business logic and gateway communication. All in `src/services/`. Return shapes are `{ data, error? }` where `error` has `message` and optional `code`.

## Gateway

**GatewayService** (`GatewayService.ts`) — singleton `gateway`. WebSocket connection, RPC, auth. Use `gateway.connect()`, `gateway.request()`, `gateway.onEvent()`, `gateway.onStatusChange()`.

## Data services

| Service | File | Main exports |
|---------|------|--------------|
| **AgentService** | `AgentService.ts` | `getAgents()` → `{ agents, error? }` (each agent: `defaultModel?`, `identity?` name/emoji/theme/avatar; display name from identity.name). `getAgent(agentId)` → `{ agent, error? }` |
| **SessionService** | `SessionService.ts` | `listSessions(params?)` → `{ sessions, error? }` (params: includeGlobal?, includeUnknown?, limit?; only these are sent to gateway). Sessions have `model?`, `label?`, `displayName?`. `getSession(key)`, `abortSession(key, runId?)`, `patchSession(key, { model?, label? })` |
| **ModelService** | `ModelService.ts` | `listModels()` → `{ models, error? }` (gateway `models.list`; for Chat model dropdown) |
| **CronService** | `CronService.ts` | `listCronJobs()` → `{ jobs, error? }`, `getCronStatus()` → `{ status, error? }` |
| **LogService** | `LogService.ts` | `tailLogs(lines?)` → `{ entries, error? }`, `subscribeToLogs(callback)` |
| **ChatService** | `ChatService.ts` | `sendMessage(sessionKey, message, attachments?)`, `getChatHistory(sessionKey, limit?)` → `{ messages, error? }` (assistant messages keep usage + model from gateway), `abortChat(sessionKey, runId)` |
| **PromptsService** | `PromptsService.ts` | `getPrompts()` → `{ prompts }`, `updatePrompt(id, payload)`, `addPrompt(payload)`, `deletePrompt(id)` — server `/api/prompts` |
| **AppStateService** | `AppStateService.ts` | `getAppState()` → `{ gatewayUrl, token, chatLast }`, `putAppState(partial)` — server `/api/app-state` (no localStorage) |
| **PairingService** | `PairingService.ts` | `listPairingRequests()`, `approvePairing(requestId)`, `rejectPairing(requestId)` |
| **dateTimeFormat** | `dateTimeFormat.ts` | `formatDate()`, `formatTime()`, `formatDateTime()` — en-AU, DD/MM/YYYY, HH:MM:SS am/pm |

| **ProjectChatService** | `ProjectChatService.ts` | `getProjectChatData(projectId)`, `addMessage(projectId, role, content, meta?)`, `getPromptState(projectId)`, `parseExtractions(content, sourceMessageId?)`, `addCanvasItem(projectId, item)`, `updateCanvasItem(projectId, itemId, updates)`, `deleteCanvasItem(projectId, itemId)`, `applyCanvasItems(projectId, itemIds)` — server `/api/project-chat` |

## Other

- **deviceIdentity** — `signChallenge()` for gateway auth (used by GatewayService).
- **index.ts** — Re-exports gateway, all service functions, and dateTimeFormat.

## Usage

Use React Query in pages; call service functions inside `queryFn` / `mutationFn`. Handle `error` in returned objects for UI feedback.
