/**
 * Plan canvas tab — shows pending bulk plans proposed by Dex.
 * Approve all, reject, or cherry-pick individual steps.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.4, docs/dex/10k-canvas-plan-history.md
 * @module features/dex/components/PlanTab
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle, XCircle, Clock, Loader2 } from 'lucide-react'
import { Button, EmptyState } from '@/components/ui'
import { cn } from '@/lib/utils'
import { listMessages, invokeTool, addMessage } from '@/services/DexHqService'
import type { DexPlan, DexPlanStep } from '@/types/dex'

interface Props {
  activeSessionId?: string | null
}

export function PlanTab({ activeSessionId }: Props) {
  const queryClient = useQueryClient()
  const [executing, setExecuting] = useState(false)
  const [stepResults, setStepResults] = useState<Record<number, 'pending' | 'executed' | 'failed' | 'skipped'>>({})

  // Fetch latest plan message for this session
  const { data } = useQuery({
    queryKey: ['dex-plan', activeSessionId],
    queryFn: () => listMessages(activeSessionId!, { has_plan: true, limit: 1 }),
    enabled: !!activeSessionId,
    refetchInterval: 10_000,
  })

  const planMsg = data?.messages?.[0]
  // Two shapes can arrive here:
  //   1. Legacy DexPlan (bulk plan of tool invocations) — has `steps`.
  //   2. Phase E DraftPlan (from propose_plan / plan_project_schedule) —
  //      has `tasks` and is presented in chat, not here.
  // The Gloworm test crashed reading `plan.steps.length` on a Phase E
  // plan. Discriminate by shape; for non-bulk-plan messages render the
  // empty state so this tab only handles its legacy flow.
  const plan: DexPlan | null = planMsg?.plan_json ? (() => {
    try {
      const parsed = JSON.parse(planMsg.plan_json) as Partial<DexPlan>
      if (!parsed || !Array.isArray((parsed as { steps?: unknown }).steps)) return null
      return parsed as DexPlan
    } catch { return null }
  })() : null

  const handleApproveAll = async () => {
    if (!plan || !activeSessionId) return
    setExecuting(true)
    const results: Record<number, 'executed' | 'failed'> = {}

    for (let i = 0; i < plan.steps.length; i++) {
      const step = plan.steps[i]
      setStepResults(prev => ({ ...prev, [i]: 'pending' }))
      try {
        const result = await invokeTool(step.tool, step.input as Record<string, unknown>)
        results[i] = result.ok ? 'executed' : 'failed'
        setStepResults(prev => ({ ...prev, [i]: results[i] }))
      } catch {
        results[i] = 'failed'
        setStepResults(prev => ({ ...prev, [i]: 'failed' }))
      }
    }

    // Update plan status
    const allOk = Object.values(results).every(r => r === 'executed')
    await addMessage(activeSessionId, {
      role: 'system',
      body: allOk
        ? `Plan "${plan.title}" fully applied (${plan.steps.length} steps)`
        : `Plan "${plan.title}" partially applied — some steps failed`,
    }).catch(() => {})

    queryClient.invalidateQueries({ queryKey: ['dex-plan', activeSessionId] })
    queryClient.invalidateQueries({ queryKey: ['dex-messages', activeSessionId] })
    setExecuting(false)
  }

  const handleReject = async () => {
    if (!activeSessionId || !plan) return
    await addMessage(activeSessionId, {
      role: 'system',
      body: `Plan "${plan.title}" rejected by CEO`,
    }).catch(() => {})
    queryClient.invalidateQueries({ queryKey: ['dex-plan', activeSessionId] })
    queryClient.invalidateQueries({ queryKey: ['dex-messages', activeSessionId] })
  }

  if (!plan) {
    return (
      <EmptyState
        message="No plan pending"
        description="Dex will propose plans when operating in supervised or autonomous mode."
      />
    )
  }

  const stepIcon = (status: string) => {
    switch (status) {
      case 'executed': return <CheckCircle className="w-3.5 h-3.5 text-accent-green" />
      case 'failed': return <XCircle className="w-3.5 h-3.5 text-accent-red" />
      case 'pending': return <Loader2 className="w-3.5 h-3.5 text-accent-cyan animate-spin" />
      default: return <Clock className="w-3.5 h-3.5 text-text-tertiary" />
    }
  }

  return (
    <div className="space-y-4">
      <div className="border border-border rounded-lg p-4 bg-bg-tertiary/30">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-text-primary">{plan.title}</h3>
            {plan.description && (
              <p className="text-xs text-text-tertiary mt-0.5">{plan.description}</p>
            )}
          </div>
          <span className="text-[10px] text-text-tertiary shrink-0">
            {plan.steps.length} step{plan.steps.length !== 1 ? 's' : ''}
          </span>
        </div>

        {/* Steps list */}
        <div className="space-y-2 mb-4">
          {plan.steps.map((step: DexPlanStep, i: number) => {
            const status = stepResults[i] ?? step.status ?? 'pending'
            return (
              <div key={i} className={cn(
                'flex items-start gap-2 py-1.5 px-2 rounded-md',
                status === 'executed' && 'bg-accent-green/5',
                status === 'failed' && 'bg-accent-red/5',
              )}>
                {stepIcon(status)}
                <div className="min-w-0">
                  <p className="text-xs text-text-primary">{step.description || step.tool}</p>
                  <p className="text-[10px] text-text-tertiary font-mono mt-0.5">{step.tool}</p>
                </div>
              </div>
            )
          })}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={handleApproveAll}
            disabled={executing}
          >
            {executing ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
            Approve All
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleReject}
            disabled={executing}
          >
            Reject
          </Button>
        </div>
      </div>
    </div>
  )
}
