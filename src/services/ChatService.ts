import gateway from './GatewayService'
import { fetchJson } from './apiClient'
import type { ChatMessage, ContentBlock, MessageUsage } from '@/types'

/** Gateway may return different shapes; normalize to ContentBlock[] and filter debug noise */
function normalizeContent(raw: unknown): ContentBlock[] {
  if (raw == null) return []
  if (typeof raw === 'string') {
    return raw.trim() ? [{ type: 'text', text: raw }] : []
  }
  if (!Array.isArray(raw)) return []
  const blocks: ContentBlock[] = []
  for (const item of raw) {
    if (item && typeof item === 'object') {
      const it = item as Record<string, unknown>
      const blockType = it.type as string
      const toolName = it.toolName ?? it.name ?? (it.function as Record<string, unknown>)?.name ?? it.tool_call_id
      const hasTool = blockType === 'tool_call' || blockType === 'tool_use' || blockType === 'function_call' || blockType === 'tool_result' || (blockType === 'function' && toolName)
      if (hasTool) {
        const name = toolName ? String(toolName) : (blockType === 'tool_result' ? 'Tool result' : 'tool')
        let input = it.input ?? it.arguments
        if (input === undefined && (it.function as Record<string, unknown>)?.arguments != null) {
          const arg = (it.function as Record<string, unknown>).arguments
          input = typeof arg === 'string' ? (() => { try { return JSON.parse(arg) } catch { return arg } })() : arg
        }
        const result = it.result ?? it.output ?? it.content
        blocks.push({
          type: 'tool_call',
          toolName: name,
          input,
          result,
        })
      } else if (blockType === 'image' && (it.data != null || it.mimeType != null || it.omitted === true)) {
        blocks.push({
          type: 'image',
          mimeType: it.mimeType as string | undefined,
          data: it.data as string | undefined,
          omitted: it.omitted === true,
          bytes: typeof it.bytes === 'number' ? it.bytes : undefined,
        })
      } else {
        const text = it.text ?? it.content ?? (typeof it === 'string' ? it : null)
        if (text != null && typeof text === 'string' && text.trim()) {
          blocks.push({ type: 'text', text })
        } else {
          // Unknown object (e.g. raw log/JSON from gateway): show as expandable tool/response
          blocks.push(rawToToolBlock(it))
        }
      }
    } else if (typeof item === 'string' && item.trim()) {
      const toolName = extractToolNameFromRaw(item)
      if (toolName) {
        blocks.push({ type: 'tool_call', toolName, result: item })
      } else {
        blocks.push({ type: 'text', text: item })
      }
    } else if (typeof item === 'number' || typeof item === 'boolean') {
      blocks.push({ type: 'text', text: String(item) })
    }
  }
  return blocks
}

/** Convert Option A (toolCalls array on message) into tool_call content blocks. Supports OpenAI-style function. */
function toolCallsToBlocks(toolCalls: unknown): ContentBlock[] {
  if (!Array.isArray(toolCalls)) return []
  const blocks: ContentBlock[] = []
  for (const t of toolCalls) {
    if (!t || typeof t !== 'object') continue
    const rec = t as Record<string, unknown>
    const fn = rec.function as Record<string, unknown> | undefined
    const name = rec.toolName ?? rec.name ?? fn?.name
    if (!name) continue
    let input = rec.input ?? rec.arguments ?? fn?.arguments
    if (typeof input === 'string') {
      try {
        input = JSON.parse(input)
      } catch {
        // keep as string
      }
    }
    blocks.push({
      type: 'tool_call',
      toolName: String(name),
      input,
      result: rec.result ?? rec.output,
    })
  }
  return blocks
}

/** True if content looks like raw JSON or log line (hide or shorten in UI) */
function isDebugContent(s: string): boolean {
  const t = s.trim()
  return t.startsWith('{') || t.startsWith('[') || t.startsWith('["') || /^\[.*\]\s/.test(t) || t.includes('"requestId"') || t.includes('"deviceId"')
}

/** Extract tool/method name from raw log/JSON (e.g. "res device.pair.list 165ms" or method field) */
function extractToolNameFromRaw(obj: unknown): string | null {
  if (obj == null) return null
  if (typeof obj === 'string') {
    const resMatch = obj.match(/\bres\s+([a-zA-Z0-9_.]+)\s+\d+\s*ms\b/)
    if (resMatch) return resMatch[1]
    const methodMatch = obj.match(/"method"\s*:\s*"([^"]+)"/)
    if (methodMatch) return methodMatch[1]
    if (obj.includes('device.pair.list')) return 'device.pair.list'
    if (obj.includes('sessions.list')) return 'sessions.list'
    if (obj.includes('agents.list')) return 'agents.list'
    return null
  }
  if (typeof obj === 'object' && obj !== null) {
    const r = obj as Record<string, unknown>
    const method = r.method ?? r.tool ?? r.name ?? r.tool_name ?? (r.function as Record<string, unknown>)?.name
    if (method && typeof method === 'string') return method
    for (const v of Object.values(r)) {
      const fromChild = extractToolNameFromRaw(v)
      if (fromChild) return fromChild
    }
  }
  return null
}

/** Turn a raw object or string into a tool_call block so it shows as expandable instead of blank */
function rawToToolBlock(item: unknown): ContentBlock {
  const name = extractToolNameFromRaw(item) ?? 'Response'
  return {
    type: 'tool_call',
    toolName: name,
    input: undefined,
    result: item,
  }
}

function normalizeMessage(raw: Record<string, unknown>): ChatMessage | null {
  const role = raw.role as string
  if (role !== 'user' && role !== 'assistant' && role !== 'system') return null
  // Content can be in content, parts, message, or text (string)
  let contentRaw = raw.content ?? raw.parts ?? (typeof raw.message === 'string' ? raw.message : null) ?? (typeof raw.text === 'string' ? raw.text : null)
  // If content is a single object (raw log/JSON), wrap so we can treat it as one block
  if (contentRaw != null && typeof contentRaw === 'object' && !Array.isArray(contentRaw)) {
    contentRaw = [contentRaw]
  }
  let blocks = normalizeContent(contentRaw)
  const toolCalls = raw.toolCalls ?? raw.tool_calls
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    blocks = [...blocks, ...toolCallsToBlocks(toolCalls)]
  }
  // If we still have no blocks, try top-level and raw array
  if (blocks.length === 0 && role === 'assistant') {
    const fallback = raw.output ?? raw.message ?? raw.text
    if (typeof fallback === 'string' && fallback.trim()) {
      const toolName = extractToolNameFromRaw(fallback)
      if (toolName || isDebugContent(fallback)) {
        blocks = [{ type: 'tool_call', toolName: toolName ?? 'Response', result: fallback }]
      } else {
        blocks = [{ type: 'text', text: fallback.trim() }]
      }
    } else if (Array.isArray(contentRaw) && contentRaw.length > 0) {
      // Content was array but we parsed nothing - treat each item as expandable response/tool
      blocks = contentRaw.map((item) => rawToToolBlock(item))
    }
  }
  const timestamp = typeof raw.timestamp === 'number' ? raw.timestamp : typeof raw.ts === 'number' ? raw.ts : Date.now()
  const finalBlocks: ContentBlock[] = blocks.map((b) => {
    if (b.type === 'text' && b.text && isDebugContent(b.text)) {
      const toolName = extractToolNameFromRaw(b.text) ?? 'Response'
      return { type: 'tool_call' as const, toolName, input: undefined, result: b.text }
    }
    return b
  })

  // Preserve usage and model for assistant messages (gateway chat.history shape)
  let usage: MessageUsage | undefined
  const rawUsage = raw.usage
  if (rawUsage != null && typeof rawUsage === 'object' && role === 'assistant') {
    const u = rawUsage as Record<string, unknown>
    const input = typeof u.input === 'number' ? u.input : typeof u.inputTokens === 'number' ? u.inputTokens : 0
    const output = typeof u.output === 'number' ? u.output : typeof u.outputTokens === 'number' ? u.outputTokens : 0
    const totalTokens = typeof u.totalTokens === 'number' ? u.totalTokens : input + output
    if (input > 0 || output > 0 || totalTokens > 0) {
      usage = { input, output, totalTokens }
    }
  }
  const model = typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : undefined

  return {
    role: role as 'user' | 'assistant' | 'system',
    content: finalBlocks,
    timestamp,
    ...(usage && { usage }),
    ...(model && { model }),
  }
}


// UUID generation with fallback for non-secure contexts (plain HTTP on LAN)
function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}

/**
 * Normalize attachments to the format OpenClaw gateway expects:
 * { type: "image", mimeType: string, content: string (raw base64) }
 *
 * Accepts various input shapes from the UI:
 * - { mimeType, data }           (PendingAttachment style — data is raw base64)
 * - { mimeType, data, url }      (old payload style)
 * - { mimeType, content }        (already correct)
 * - { dataUrl }                  (data URL string — extract mimeType + content)
 */
function normalizeAttachments(attachments: unknown[]): Array<{ type: string; mimeType: string; content: string }> {
  const result: Array<{ type: string; mimeType: string; content: string }> = []
  for (const att of attachments) {
    if (!att || typeof att !== 'object') continue
    const a = att as Record<string, unknown>
    let mimeType = typeof a.mimeType === 'string' ? a.mimeType : ''
    let content = ''

    // Try 'content' first (already in gateway format), then 'data' (raw base64)
    if (typeof a.content === 'string' && a.content) {
      content = a.content
    } else if (typeof a.data === 'string' && a.data) {
      // Strip data URL prefix if present (shouldn't be, but defensive)
      content = a.data.replace(/^data:[^;]+;base64,/, '')
    } else if (typeof a.dataUrl === 'string' && a.dataUrl) {
      const match = /^data:([^;]+);base64,(.+)$/.exec(a.dataUrl)
      if (match) {
        if (!mimeType) mimeType = match[1]
        content = match[2]
      }
    } else if (typeof a.url === 'string' && a.url.startsWith('data:')) {
      const match = /^data:([^;]+);base64,(.+)$/.exec(a.url)
      if (match) {
        if (!mimeType) mimeType = match[1]
        content = match[2]
      }
    }

    if (!content || !mimeType) continue
    result.push({ type: 'image', mimeType, content })
  }
  return result
}

export async function sendMessage(
  sessionKey: string,
  message: string,
  attachments?: unknown[]
): Promise<{ runId: string; error?: { message: string; code?: string } }> {
  try {
    const idempotencyKey = generateId()
    // Normalize attachments to gateway-expected format: { type, mimeType, content }
    const normalizedAttachments = attachments?.length
      ? normalizeAttachments(attachments)
      : undefined
    const result = await gateway.request<{ runId: string }>('chat.send', {
      sessionKey,
      message,
      attachments: normalizedAttachments?.length ? normalizedAttachments : undefined,
      deliver: false,
      idempotencyKey,
    })
    return { runId: result?.runId ?? '' }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[ChatService] Failed to send message:', serviceError)
    return { runId: '', error: serviceError }
  }
}

export async function getChatHistory(sessionKey: string, limit: number = 200): Promise<{ messages: ChatMessage[]; error?: { message: string; code?: string } }> {
  try {
    const result = await gateway.request<{ messages?: unknown[] }>('chat.history', {
      sessionKey,
      limit,
    })
    const rawList = result?.messages ?? []
    const messages: ChatMessage[] = []
    for (const raw of rawList) {
      if (raw && typeof raw === 'object') {
        const msg = normalizeMessage(raw as Record<string, unknown>)
        if (msg && (msg.role === 'user' || msg.role === 'assistant')) {
          messages.push(msg)
        }
      }
    }
    return { messages }
  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : String(error)
    const errCode = error instanceof Error ? (error as { code?: string }).code : undefined
    const friendly = toFriendlyError(errMsg, errCode)
    const serviceError = { message: friendly, code: errCode }
    console.error('[ChatService] Failed to get chat history:', serviceError)
    return { messages: [], error: serviceError }
  }
}

function toFriendlyError(message?: string, _code?: string): string {
  if (!message) return 'Something went wrong. Please try again.'
  const m = String(message).toLowerCase()
  if (m.includes('not connected') || m.includes('gateway not connected')) return 'Not connected. Check your connection and try again.'
  if (m.includes('1008') || m.includes('control ui')) return 'Connection was refused. Open the app from the same machine as the gateway or allow remote access in gateway settings.'
  if (m.includes('timeout')) return 'Request timed out. Please try again.'
  if (m.includes('reject')) return 'Request was rejected. Check your gateway URL and token in Settings.'
  return message.length > 120 ? `${message.slice(0, 120)}…` : message
}

export async function abortChat(sessionKey: string, runId: string): Promise<{ success: boolean; error?: { message: string; code?: string } }> {
  try {
    await gateway.request('chat.abort', { sessionKey, runId })
    return { success: true }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[ChatService] Failed to abort chat:', serviceError)
    return { success: false, error: serviceError }
  }
}

// ─── Draft persistence ──────────────────────────────────────────────────

/** Save a chat draft to the server. */
export async function saveDraft(key: string, text: string): Promise<void> {
  await fetchJson(`/chat-draft/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ draft: text }),
  })
}

/** Load a chat draft from the server. Returns empty string if none found. */
export async function loadDraft(key: string): Promise<string> {
  try {
    const data = await fetchJson<{ draft?: string }>(`/chat-draft/${encodeURIComponent(key)}`)
    return typeof data.draft === 'string' ? data.draft : ''
  } catch {
    return ''
  }
}
