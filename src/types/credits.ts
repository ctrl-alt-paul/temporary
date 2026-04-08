/** Types for /api/costs/credits response */

export interface UsageWindow {
  label: string
  utilization: number
  resetsAt: string | null
}

export interface ExtraUsage {
  isEnabled: boolean
  usedCredits: number
  monthlyLimit: number | null
  currency?: string
}

export interface CursorPlan {
  totalPercentUsed: number
  apiPercentUsed: number
  used: number
  limit: number
  bonus: number
  total: number
}

export interface CursorOnDemand {
  used: number
  limit: number
}

export interface GatewaySpend {
  todayUsd: number
  sessionCount: number
}

export interface ProviderBalance {
  amount: number
  currency: string
}

export interface ProviderErrorState {
  status: number
  body: string
  code?: number
  message?: string | null
}

export interface MiniMaxModelUsage {
  label: string
  sessionTotal: number
  sessionRemaining: number
  sessionUsed: number
  weekTotal: number
  weekRemaining: number
  weekUsed: number
  sessionReset: string | null
  weekReset: string | null
}

export interface MiniMaxData {
  windows: UsageWindow[]
  models: MiniMaxModelUsage[]
  balance: ProviderBalance | null
  source: 'api'
  plan?: string | null
  accountType?: string | null
  accountLabel?: string | null
  authProfile?: string | null
  error?: ProviderErrorState | null
}

export interface CodexCredits {
  used: number
  limit: number | null
  currency: string
  balance?: number
  hasCredits?: boolean
  unlimited?: boolean
}

export interface CodexData {
  windows: UsageWindow[]
  credits: CodexCredits | null
  source: 'oauth' | 'cli'
  plan?: string | null
  email?: string | null
}

export interface CreditsData {
  claude?: {
    windows: UsageWindow[]
    extraUsage?: ExtraUsage | null
    plan: string
  }
  cursor?: {
    plan: CursorPlan | null
    onDemand: CursorOnDemand | null
    membershipType: string | null
    billingCycleStart: string | null
    billingCycleEnd: string | null
  }
  gateway?: GatewaySpend
  codex?: CodexData
  minimax?: MiniMaxData
}
