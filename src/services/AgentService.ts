import gateway from './GatewayService'
import type { Agent } from '@/types'

// Gateway RPC agents.list returns minimal { id, name }; CLI may expose identityName, identityEmoji, etc.
interface GatewayAgentRaw {
  id: string
  name?: string
  identityName?: string
  identityEmoji?: string
  workspace?: string
  model?: string
  isDefault?: boolean
  bindings?: number
  [key: string]: unknown
}

function mapGatewayAgentToAgent(raw: GatewayAgentRaw): Agent {
  return {
    id: raw.id ?? '',
    name: raw.name ?? raw.identityName ?? raw.id ?? 'Unnamed',
    avatar: raw.identityEmoji,
    status: 'offline', // gateway doesn't return live status
    sessionCount: 0, // would need to aggregate from sessions.list
    tokenUsage: { input: 0, output: 0, total: 0 },
    lastActiveAt: '',
  }
}

export async function getAgents(): Promise<{ agents: Agent[]; error?: { message: string; code?: string } }> {
  try {
    const result = await gateway.request<{ agents?: GatewayAgentRaw[] }>('agents.list', {})
    const rawList = result?.agents ?? []
    const agents = rawList.map(mapGatewayAgentToAgent)
    return { agents }
  } catch (error: any) {
    const serviceError = {
      message: error?.message || 'Failed to get agents',
      code: error?.code,
    }
    console.error('[AgentService] Failed to get agents:', serviceError)
    return { agents: [], error: serviceError }
  }
}

export async function getAgent(agentId: string): Promise<{ agent: Agent | null; error?: { message: string; code?: string } }> {
  try {
    const agent = await gateway.request<Agent>('agent.identity.get', { agentId })
    return { agent }
  } catch (error: any) {
    const serviceError = {
      message: error?.message || 'Failed to get agent',
      code: error?.code,
    }
    console.error('[AgentService] Failed to get agent:', serviceError)
    return { agent: null, error: serviceError }
  }
}
