// Agent types
export interface Agent {
  id: string
  name: string
  avatar?: string
  status: 'active' | 'idle' | 'offline'
  sessionCount: number
  tokenUsage: TokenUsage
  lastActiveAt: string
}

export interface TokenUsage {
  input: number
  output: number
  total: number
}

// Session types
export interface Session {
  key: string
  agentId: string
  channel: string
  createdAt: string
  updatedAt: string
  status: 'active' | 'idle' | 'completed'
  messageCount: number
  tokenUsage: TokenUsage
  /** Max context window for this session's model (from gateway sessions.list) */
  contextTokens?: number
}

// Cron types
export interface CronJob {
  id: string
  name: string
  schedule: string
  enabled: boolean
  lastRun?: string
  nextRun?: string
  status: 'ok' | 'error' | 'disabled'
}

// Log types
export interface LogEntry {
  timestamp: string
  level: 'debug' | 'info' | 'warn' | 'error'
  subsystem: string
  message: string
  /** Full raw log line (JSON string or original) for expand view */
  raw?: string
  data?: Record<string, unknown>
}

// Chat types
/** Payload for chat.send attachments. Gateway accepts image/* only (base64 data). */
export interface ChatAttachmentPayload {
  mimeType: string
  data: string
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system'
  content: ContentBlock[]
  timestamp: number
}

export interface ContentBlock {
  type: 'text' | 'image' | 'tool_call'
  text?: string
  mimeType?: string
  data?: string
  /** True when gateway stripped image data from history (payload size); no data to display */
  omitted?: boolean
  bytes?: number
  /** For type 'tool_call': tool name and optional input/result for expandable details */
  toolName?: string
  input?: unknown
  result?: unknown
}

// Pairing types
export interface PairingRequest {
  id: string
  deviceId: string
  displayName: string
  platform: string
  requestedAt: string
}

// Memory types
export interface JournalEntry {
  id: string
  date: string
  content: string
  agentId?: string
}

export interface MemoryEntry {
  id: string
  key: string
  content: string
  createdAt: string
  agentId?: string
}

// Gateway types
export interface GatewayHealth {
  ok: boolean
  agents: number
  sessions: number
  timestamp: string
}

export interface GatewayEvent {
  event: string
  payload?: unknown
}

/** Payload for gateway 'chat' event. When state is final/aborted/error, the run is done. */
export interface ChatEventPayload {
  runId: string
  sessionKey: string
  state: 'delta' | 'final' | 'aborted' | 'error'
  message?: unknown
  errorMessage?: string
  usage?: unknown
  stopReason?: string
}

// Prompts (server-backed; app folder)
export interface Prompt {
  id: string
  title: string
  description: string
  body: string
  fixed?: boolean
}

// App state (settings + chat last; server-backed)
export interface AppState {
  gatewayUrl: string
  token: string
  chatLast: { agent: string; session: string }
}
