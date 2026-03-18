# Services

Business logic and data services layer.

## Overview

Services abstract gateway communication from UI components. All data fetching and business logic lives here.

## Core Services

### GatewayService

**File:** `src/services/GatewayService.ts`

- Manages WebSocket connection
- Handles authentication
- Provides RPC request/response
- Emits events to subscribers

### AgentService

**File:** `src/services/AgentService.ts`

```typescript
getAgents(): Promise<Agent[]>
getAgent(agentId: string): Promise<Agent>
getAgentStats(agentId: string): Promise<AgentStats>
```

### SessionService

**File:** `src/services/SessionService.ts`

```typescript
listSessions(): Promise<Session[]>
getSession(sessionKey: string): Promise<Session>
abortSession(sessionKey: string, runId?: string): Promise<void>
```

### CronService

**File:** `src/services/CronService.ts`

```typescript
listJobs(): Promise<CronJob[]>
getJobStatus(jobId: string): Promise<CronStatus>
```

### LogService

**File:** `src/services/LogService.ts`

```typescript
tailLogs(lines: number, filter?: LogFilter): Promise<LogEntry[]>
subscribeToLogs(callback: (entry: LogEntry) => void): Unsubscribe
```

### ChatService

**File:** `src/services/ChatService.ts`

```typescript
sendMessage(sessionKey: string, message: string, attachments?: Attachment[]): Promise<string>
getHistory(sessionKey: string, limit?: number): Promise<ChatMessage[]>
abort(sessionKey: string, runId: string): Promise<void>
```

### dateTimeFormat

**File:** `src/services/dateTimeFormat.ts`

Central formatting for all user-visible dates and times. Uses the browser locale and timezone (e.g. Australia: DD/MM/YYYY, HH:MM:SS am/pm). Use these everywhere instead of `toLocaleDateString` / `toLocaleTimeString` / `toLocaleString`.

```typescript
formatDate(input): string   // date only, e.g. DD/MM/YYYY
formatTime(input): string   // time only, e.g. HH:MM:SS am/pm
formatDateTime(input): string  // date + time
```

Input: `string | number | Date | null | undefined`. Returns `''` for invalid/missing.

### MemoryService

**File:** `src/services/MemoryService.ts`

```typescript
getDailyJournals(): Promise<Journal[]>
getAgentMemory(agentId: string): Promise<MemoryEntry[]>
getLongTermMemory(): Promise<MemoryEntry[]>
```

## Service Pattern

1. Services are classes instantiated once
2. Use React Query for caching
3. Return typed data
4. Handle errors with typed exceptions

## Adding a New Service

1. Create `src/services/NewService.ts`
2. Implement methods
3. Export singleton instance
4. Add to service barrel export
5. Document here
