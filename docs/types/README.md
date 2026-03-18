# Types

Shared TypeScript interfaces and contracts.

## Core Types

### Agent

```typescript
interface Agent {
  id: string
  name: string
  avatar?: string
  status: 'active' | 'idle' | 'offline'
  sessionCount: number
  tokenUsage: TokenUsage
  lastActiveAt: string
}
```

### Session

```typescript
interface Session {
  key: string
  agentId: string
  channel: string
  createdAt: string
  updatedAt: string
  status: 'active' | 'idle' | 'completed'
  messageCount: number
  tokenUsage: TokenUsage
}
```

### CronJob

```typescript
interface CronJob {
  id: string
  name: string
  schedule: string
  enabled: boolean
  lastRun?: string
  nextRun?: string
  status: 'ok' | 'error' | 'disabled'
}
```

### LogEntry

```typescript
interface LogEntry {
  timestamp: string
  level: 'debug' | 'info' | 'warn' | 'error'
  subsystem: string
  message: string
  data?: object
}
```

### ChatMessage

```typescript
interface ChatMessage {
  role: 'user' | 'assistant' | 'system'
  content: ContentBlock[]
  timestamp: number
}

interface ContentBlock {
  type: 'text' | 'image'
  text?: string
  mimeType?: string
  data?: string
}
```

### PairingRequest

```typescript
interface PairingRequest {
  id: string
  deviceId: string
  displayName: string
  platform: string
  requestedAt: string
}
```

## Theme Tokens

```typescript
interface ThemeTokens {
  colors: {
    bgPrimary: string
    bgSecondary: string
    textPrimary: string
    textSecondary: string
    accentCyan: string
    accentPurple: string
    accentGreen: string
    accentRed: string
  }
  spacing: { xs: number; sm: number; md: number; lg: number; xl: number }
  radius: { sm: number; md: number; lg: number; full: number }
}
```

## See Also

- [API](../api/README.md)
- [Theme](./theme.md)
