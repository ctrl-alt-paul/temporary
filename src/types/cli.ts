// CLI session types — events, attempts, and display items for the CLI session viewer.

export interface CliEvent {
  type: string
  subtype?: string
  message?: {
    role?: string
    content?: Array<{
      type: string
      text?: string
      name?: string
      input?: Record<string, unknown>
      id?: string
    }>
    model?: string
    usage?: Record<string, number>
  }
  result?: string
  total_cost_usd?: number
  duration_ms?: number
  session_id?: string
  is_error?: boolean
  [key: string]: unknown
}

export interface AttemptInfo {
  attempt: number
  status: string
  cost_usd: number
  tokens_output: number
  result_text: string | null
  session_key: string
}

export interface DisplayItem {
  type: 'assistant' | 'tool' | 'result' | 'system'
  text?: string
  html?: string
  toolName?: string
  toolInput?: Record<string, unknown>
  model?: string
  cost?: number
  duration?: number
}
