import gateway from './GatewayService'
import type { Session } from '@/types'

// OpenClaw sessions.list returns this shape per item (key, label, displayName, kind, etc.)
interface GatewaySessionRaw {
  key: string
  agentId?: string
  updatedAt?: number
  ageMs?: number
  kind?: string
  model?: string
  label?: string | null
  displayName?: string | null
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  totalTokensFresh?: boolean
  contextTokens?: number
  [key: string]: unknown
}

function mapGatewaySessionToSession(raw: GatewaySessionRaw): Session {
  const updatedAtMs = typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
  const ageMs = typeof raw.ageMs === 'number' ? raw.ageMs : 0
  const createdAtMs = updatedAtMs - ageMs
  const status = raw.totalTokensFresh === true ? 'active' : (ageMs < 5 * 60 * 1000 ? 'idle' : 'completed')
  return {
    key: raw.key ?? '',
    agentId: raw.agentId ?? '',
    channel: raw.kind ?? 'direct',
    createdAt: new Date(createdAtMs).toISOString(),
    updatedAt: new Date(updatedAtMs).toISOString(),
    status,
    messageCount: 0, // not returned by gateway
    tokenUsage: {
      input: raw.inputTokens ?? 0,
      output: raw.outputTokens ?? 0,
      total: raw.totalTokens ?? 0,
    },
    contextTokens: typeof raw.contextTokens === 'number' ? raw.contextTokens : undefined,
    model: typeof raw.model === 'string' ? raw.model : undefined,
    label: raw.label != null ? raw.label : undefined,
    displayName: raw.displayName != null ? raw.displayName : undefined,
  }
}

/** Optional params for sessions.list (includeGlobal, includeUnknown, limit). */
export interface ListSessionsParams {
  includeGlobal?: boolean
  includeUnknown?: boolean
  limit?: number
}

// Build only gateway-allowed params so we never forward React Query context (queryKey, signal, client)
function buildSessionsListParams(params?: ListSessionsParams): Record<string, unknown> {
  if (params == null || typeof params !== 'object' || 'queryKey' in params || 'signal' in params) {
    return {}
  }
  const out: Record<string, unknown> = {}
  if (typeof params.includeGlobal === 'boolean') out.includeGlobal = params.includeGlobal
  if (typeof params.includeUnknown === 'boolean') out.includeUnknown = params.includeUnknown
  if (typeof params.limit === 'number') out.limit = params.limit
  return out
}

export async function listSessions(
  params?: ListSessionsParams
): Promise<{ sessions: Session[]; error?: { message: string; code?: string } }> {
  try {
    const requestParams = buildSessionsListParams(params)
    const result = await gateway.request<{ sessions?: GatewaySessionRaw[] }>('sessions.list', requestParams)
    const rawList = result?.sessions ?? []
    const sessions = rawList.map(mapGatewaySessionToSession)
    return { sessions }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[SessionService] Failed to list sessions:', serviceError)
    return { sessions: [], error: serviceError }
  }
}

// Gateway sessions.resolve takes { key }, returns { ok, key } (minimal); full session from sessions.list
export async function getSession(sessionKey: string): Promise<{ session: Session | null; error?: { message: string; code?: string } }> {
  if (!sessionKey?.trim()) return { session: null }
  try {
    const resolved = await gateway.request<{ ok?: boolean; key?: string }>('sessions.resolve', { key: sessionKey.trim() })
    if (!resolved?.ok) return { session: null }
    const { sessions } = await listSessions()
    const session = sessions.find((s) => s.key === sessionKey) ?? null
    return { session }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[SessionService] Failed to get session:', serviceError)
    return { session: null, error: serviceError }
  }
}

export async function abortSession(sessionKey: string, runId?: string): Promise<{ success: boolean; error?: { message: string; code?: string } }> {
  try {
    await gateway.request('chat.abort', { sessionKey, runId })
    return { success: true }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[SessionService] Failed to abort session:', serviceError)
    return { success: false, error: serviceError }
  }
}

/** Patch session (e.g. set model or label). Uses gateway sessions.patch. */
export async function patchSession(
  sessionKey: string,
  params: { model?: string; label?: string | null }
): Promise<{ success: boolean; error?: { message: string; code?: string } }> {
  if (!sessionKey?.trim()) {
    return { success: false, error: { message: 'Session key is required' } }
  }
  try {
    await gateway.request('sessions.patch', { key: sessionKey.trim(), ...params })
    return { success: true }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[SessionService] Failed to patch session:', serviceError)
    return { success: false, error: serviceError }
  }
}
