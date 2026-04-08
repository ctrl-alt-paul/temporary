import { cn } from '@/lib/utils'
import type { CreditsData, UsageWindow } from '@/types/credits'
import { MiniProviderCard } from './MiniProviderCard'
import { formatCountdown, thresholdTone, thresholdBar } from './utils'
import { tokens } from '@/theme/tokens'

function MiniProgressRail({ value, tone }: { value: number; tone: string }) {
  return (
    <div className="h-1.5 rounded-full bg-bg-tertiary/80 overflow-hidden">
      <div
        className={cn('h-full rounded-full bg-gradient-to-r', tone)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  )
}

function WindowRow({ w }: { w: UsageWindow }) {
  const pct = Math.round(w.utilization)
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-text-tertiary">{w.label}</span>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-text-tertiary">{formatCountdown(w.resetsAt)}</span>
          <span className={cn('text-[11px] font-bold tabular-nums', thresholdTone(pct))}>{pct}%</span>
        </div>
      </div>
      <MiniProgressRail value={pct} tone={thresholdBar(pct)} />
    </div>
  )
}

export function ClaudeMiniCard({ claude }: { claude: NonNullable<CreditsData['claude']> }) {
  const extra = claude.extraUsage
  const used = Number(extra?.usedCredits ?? 0)
  const limit = extra?.monthlyLimit != null ? Number(extra.monthlyLimit) : null
  const extraPct = limit ? Math.round((used / limit) * 100) : null
  const sym = extra?.currency === 'USD' ? '$' : 'A$'

  return (
    <MiniProviderCard
      title="Claude Max"
      accentClass="from-accent-purple via-accent-blue to-accent-cyan"
      glowColor={tokens.colors.accent.purple}
    >
      <div className="space-y-2">
        {claude.windows.map((w) => (
          <WindowRow key={w.label} w={w} />
        ))}
        {extra?.isEnabled && (
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40">
            <span className="text-[11px] text-text-tertiary">Extra Spend</span>
            <span className="text-[11px] font-semibold text-accent-yellow tabular-nums">
              {limit != null ? `${sym}${used.toFixed(2)} / ${sym}${limit.toFixed(2)}` : `${sym}${used.toFixed(2)}`}
              {extraPct != null && (
                <span className={cn('ml-1', thresholdTone(extraPct))}>{extraPct}%</span>
              )}
            </span>
          </div>
        )}
      </div>
    </MiniProviderCard>
  )
}

export function CursorMiniCard({ cursor }: { cursor: NonNullable<CreditsData['cursor']> }) {
  const plan = cursor.plan
  const pct = plan ? Math.round(plan.totalPercentUsed) : null

  return (
    <MiniProviderCard
      title="Cursor"
      accentClass="from-accent-blue via-accent-cyan to-accent-green"
      glowColor={tokens.colors.accent.cyan}
    >
      <div className="space-y-2">
        {plan && (
          <>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-text-tertiary">Plan used</span>
                <span className={cn('text-[11px] font-bold tabular-nums', thresholdTone(pct!))}>{pct}%</span>
              </div>
              <MiniProgressRail value={pct!} tone={thresholdBar(pct!)} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-text-tertiary">API usage</span>
              <span className={cn('text-[11px] font-bold tabular-nums', thresholdTone(Math.round(plan.apiPercentUsed)))}>
                {Math.round(plan.apiPercentUsed)}%
              </span>
            </div>
          </>
        )}
        {cursor.billingCycleEnd && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-text-tertiary">Cycle resets</span>
            <span className="text-[10px] text-text-tertiary">{formatCountdown(cursor.billingCycleEnd)}</span>
          </div>
        )}
      </div>
    </MiniProviderCard>
  )
}

export function CodexMiniCard({ codex }: { codex: NonNullable<CreditsData['codex']> }) {
  const sym = codex.credits?.currency === 'AUD' ? 'A$' : '$'
  const balance = Number(codex.credits?.balance ?? 0)

  return (
    <MiniProviderCard
      title="Codex"
      accentClass="from-accent-cyan via-accent-blue to-accent-purple"
      glowColor={tokens.colors.accent.cyan}
    >
      <div className="space-y-2">
        {codex.windows.map((w) => (
          <WindowRow key={w.label} w={w} />
        ))}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40">
          <span className="text-[11px] text-text-tertiary">Credits</span>
          <span className="text-[11px] font-semibold text-accent-cyan tabular-nums">
            {codex.credits?.unlimited ? '∞' : `${sym}${balance.toFixed(2)}`}
          </span>
        </div>
      </div>
    </MiniProviderCard>
  )
}

export function GatewayMiniCard({ todayUsd, sessionCount }: { todayUsd: number; sessionCount: number }) {
  const tone = todayUsd > 10 ? 'text-accent-red' : todayUsd > 5 ? 'text-accent-amber' : 'text-accent-green'

  return (
    <MiniProviderCard
      title="Gateway"
      accentClass="from-accent-green via-accent-amber to-accent-red"
      glowColor={tokens.colors.accent.amber}
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-text-tertiary">Spend today</span>
          <span className={cn('text-sm font-bold tabular-nums', tone)}>${todayUsd.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-text-tertiary">Sessions</span>
          <span className="text-[11px] font-semibold text-text-primary tabular-nums">{sessionCount}</span>
        </div>
      </div>
    </MiniProviderCard>
  )
}


export function MiniMaxMiniCard({ minimax }: { minimax: NonNullable<CreditsData['minimax']> }) {
  const primaryModels = minimax.models.filter((m) => m.sessionTotal > 0).slice(0, 2)
  const primaryWindow = minimax.windows[0]

  return (
    <MiniProviderCard
      title="MiniMax"
      accentClass="from-accent-magenta via-accent-purple to-accent-cyan"
      glowColor={tokens.colors.accent.purple}
    >
      <div className="space-y-2">
        {primaryModels.length > 0 ? (
          primaryModels.map((model) => {
            const pct = model.sessionTotal > 0 ? Math.round((model.sessionUsed / model.sessionTotal) * 100) : 0
            return (
              <div key={model.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-text-tertiary">{model.label}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-text-tertiary">{model.sessionRemaining}/{model.sessionTotal}</span>
                    <span className={cn('text-[11px] font-bold tabular-nums', thresholdTone(pct))}>{pct}%</span>
                  </div>
                </div>
                <MiniProgressRail value={pct} tone={thresholdBar(pct)} />
              </div>
            )
          })
        ) : primaryWindow ? (
          <WindowRow w={primaryWindow} />
        ) : (
          <div className="text-[11px] text-text-tertiary">No MiniMax quota exposed</div>
        )}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40">
          <span className="text-[11px] text-text-tertiary">Plan</span>
          <span className="text-[11px] font-semibold text-accent-purple">{minimax.plan ?? 'Connected'}</span>
        </div>
      </div>
    </MiniProviderCard>
  )
}

