import gateway from './GatewayService'
import type { Agent } from '@/types'

// Gateway agents.list returns { id, name?, identity: { name, emoji, theme, avatar } }; legacy top-level identityName/identityEmoji supported
interface GatewayIdentityRaw {
  name?: string
  emoji?: string
  theme?: string
  avatar?: string
  [key: string]: unknown
}

interface GatewayAgentRaw {
  id: string
  name?: string
  identity?: GatewayIdentityRaw
  identityName?: string
  identityEmoji?: string
  workspace?: string
  model?: string
  isDefault?: boolean
  bindings?: number
  [key: string]: unknown
}

function mapGatewayAgentToAgent(raw: GatewayAgentRaw): Agent {
  const identity = raw.identity
  const name =
    identity?.name ?? raw.name ?? raw.identityName ?? raw.id ?? 'Unnamed'
  const avatar =
    identity?.avatar ?? identity?.emoji ?? raw.identityEmoji
  return {
    id: raw.id ?? '',
    name,
    avatar: typeof avatar === 'string' ? avatar : undefined,
    status: 'offline', // gateway doesn't return live status
    sessionCount: 0, // would need to aggregate from sessions.list
    tokenUsage: { input: 0, output: 0, total: 0 },
    lastActiveAt: '',
    defaultModel: typeof raw.model === 'string' ? raw.model : undefined,
    identity: identity
      ? {
          name: identity.name,
          emoji: identity.emoji,
          theme: identity.theme,
          avatar: identity.avatar,
        }
      : undefined,
  }
}

export async function getAgents(): Promise<{ agents: Agent[]; error?: { message: string; code?: string } }> {
  try {
    const result = await gateway.request<{ agents?: GatewayAgentRaw[] }>('agents.list', {})
    const rawList = result?.agents ?? []
    const agents = rawList.map(mapGatewayAgentToAgent)
    return { agents }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[AgentService] Failed to get agents:', serviceError)
    return { agents: [], error: serviceError }
  }
}

export async function getAgent(agentId: string): Promise<{ agent: Agent | null; error?: { message: string; code?: string } }> {
  try {
    const agent = await gateway.request<Agent>('agent.identity.get', { agentId })
    return { agent }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[AgentService] Failed to get agent:', serviceError)
    return { agent: null, error: serviceError }
  }
}
