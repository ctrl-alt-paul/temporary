import { useQuery } from '@tanstack/react-query'
import { Activity, RefreshCw, ShieldAlert, Wallet, Zap } from 'lucide-react'
import { PageContainer, PageHeader } from '@/components/layout'
import { DexBudgetBanner } from '@/features/dex/components/DexBudgetBanner'
import { ListSkeleton } from '@/components/ui/ListSkeleton'
import { cn } from '@/lib/utils'
import type { CreditsData, MiniMaxModelUsage, UsageWindow } from '@/types/credits'
import {
  formatCountdown,
  formatResetDate,
  formatShortDate,
  thresholdTone,
  thresholdBar,
} from '@/features/status-bar/utils'

const WINDOW_BAR: Record<string, string> = {
  Session: 'from-accent-cyan to-accent-blue',
  Week: 'from-accent-purple to-accent-blue',
  Sonnet: 'from-accent-blue to-accent-cyan',
  Opus: 'from-accent-amber to-accent-red',
  Review: 'from-accent-green to-accent-cyan',
  'MiniMax-M* · 5h': 'from-accent-magenta to-accent-purple',
  'MiniMax-M* · Week': 'from-accent-purple to-accent-cyan',
  'speech-hd · 5h': 'from-accent-magenta to-accent-purple',
  'speech-hd · Week': 'from-accent-purple to-accent-cyan',
  'image-01 · 5h': 'from-accent-magenta to-accent-purple',
  'image-01 · Week': 'from-accent-purple to-accent-cyan',
}

function ProgressRail({ value, tone }: { value: number; tone: string }) {
  return (
    <div className="h-2.5 rounded-full bg-bg-tertiary/80 overflow-hidden border border-border/60">
      <div
        className={cn('h-full rounded-full bg-gradient-to-r shadow-[0_0_18px_rgba(0,229,255,0.18)]', tone)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  )
}

function LimitRow({ label, utilization, resetsAt }: UsageWindow) {
  const tone = WINDOW_BAR[label] ?? thresholdBar(utilization)

  return (
    <div className="rounded-xl border border-border/70 bg-bg-primary/30 px-4 py-3">
      <div className="flex items-center gap-3 mb-2">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-text-primary">{label}</div>
          <div className="text-[11px] text-text-tertiary">{formatCountdown(resetsAt)} · {formatResetDate(resetsAt)}</div>
        </div>
        <div className={cn('text-lg font-bold tabular-nums', thresholdTone(utilization))}>{Math.round(utilization)}%</div>
      </div>
      <ProgressRail value={utilization} tone={tone} />
    </div>
  )
}

function MetricChip({ icon: Icon, label, value, toneClass }: { icon: typeof Activity; label: string; value: string; toneClass?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-bg-secondary/70 px-4 py-3">
      <div className="flex items-center gap-2 text-text-tertiary text-xs mb-1">
        <Icon className={cn('w-3.5 h-3.5', toneClass)} />
        <span>{label}</span>
      </div>
      <div className="text-lg font-bold text-text-primary tabular-nums">{value}</div>
    </div>
  )
}

function HeroCard({
  title,
  subtitle,
  accentClass,
  glowClass,
  highlight,
  children,
}: {
  title: string
  subtitle: string
  accentClass: string
  glowClass: string
  highlight: string
  children: React.ReactNode
}) {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-border/80 bg-bg-secondary/85 p-5 sm:p-6">
      <div className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', accentClass)} />
      <div className={cn('absolute -right-16 -top-16 h-36 w-36 rounded-full blur-3xl opacity-20', glowClass)} />
      <div className="flex flex-col gap-5 relative">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-xl font-bold text-text-primary">{title}</div>
            <div className="text-sm text-text-tertiary mt-1">{subtitle}</div>
          </div>
          <div className="rounded-2xl border border-border/70 bg-bg-primary/35 px-4 py-3 self-start">
            <div className="text-[11px] uppercase tracking-[0.18em] text-text-tertiary">Primary signal</div>
            <div className="text-3xl font-extrabold text-text-primary tabular-nums mt-1">{highlight}</div>
          </div>
        </div>
        {children}
      </div>
    </section>
  )
}

function SummaryStrip({ data }: { data: CreditsData }) {
  const providerCount = [data.claude, data.cursor, data.codex, data.minimax].filter(Boolean).length
  const allWindows = [
    ...(data.claude?.windows ?? []),
    ...(data.codex?.windows ?? []),
  ]
  const hottest = allWindows.sort((a, b) => b.utilization - a.utilization)[0]
  const nextReset = allWindows
    .filter((w) => w.resetsAt)
    .sort((a, b) => new Date(a.resetsAt!).getTime() - new Date(b.resetsAt!).getTime())[0]

  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-5">
      <MetricChip icon={Activity} label="Providers live" value={`${providerCount}`} toneClass="text-accent-cyan" />
      <MetricChip icon={Wallet} label="Gateway today" value={`$${(data.gateway?.todayUsd ?? 0).toFixed(2)}`} toneClass="text-accent-amber" />
      <MetricChip icon={ShieldAlert} label="Highest pressure" value={hottest ? `${hottest.label} ${Math.round(hottest.utilization)}%` : '—'} toneClass="text-accent-red" />
      <MetricChip icon={Zap} label="Next reset" value={nextReset ? formatCountdown(nextReset.resetsAt) : '—'} toneClass="text-accent-purple" />
    </div>
  )
}

function ClaudeCard({ claude }: { claude: NonNullable<CreditsData['claude']> }) {
  const extra = claude.extraUsage
  const used = Number(extra?.usedCredits ?? 0)
  const limit = extra?.monthlyLimit != null ? Number(extra.monthlyLimit) : null
  const extraPct = limit ? (used / limit) * 100 : null
  const symbol = extra?.currency === 'USD' ? '$' : 'A$'

  return (
    <HeroCard
      title="Claude Max"
      subtitle="Primary AI runway · weekly windows, model windows, extra spend"
      accentClass="from-accent-purple via-accent-blue to-accent-cyan"
      glowClass="bg-accent-purple"
      highlight={extraPct != null ? `${Math.round(extraPct)}%` : 'Live'}
    >
      <div className="grid gap-3">
        {claude.windows.map((w) => <LimitRow key={w.label} {...w} />)}
      </div>
      {extra && (
        <div className="rounded-xl border border-border/70 bg-bg-primary/35 p-4">
          <div className="flex items-center justify-between gap-3 mb-2">
            <div>
              <div className="text-sm font-semibold text-text-primary">Extra Spend</div>
              <div className="text-[11px] text-text-tertiary">
                {limit != null ? `${symbol}${used.toFixed(2)} / ${symbol}${limit.toFixed(2)} limit` : `${symbol}${used.toFixed(2)} used · No limit`}
              </div>
            </div>
            {extraPct != null && <div className={cn('text-lg font-bold tabular-nums', thresholdTone(extraPct))}>{Math.round(extraPct)}%</div>}
          </div>
          {extraPct != null && <ProgressRail value={extraPct} tone={thresholdBar(extraPct)} />}
        </div>
      )}
    </HeroCard>
  )
}

function CursorCard({ cursor }: { cursor: NonNullable<CreditsData['cursor']> }) {
  const label = cursor.membershipType === 'pro_plus' ? 'Pro+' : cursor.membershipType ?? 'Pro'
  const cycle = cursor.billingCycleStart && cursor.billingCycleEnd
    ? `${formatShortDate(cursor.billingCycleStart)} – ${formatShortDate(cursor.billingCycleEnd)}`
    : 'Billing cycle unavailable'

  return (
    <HeroCard
      title={`Cursor ${label}`}
      subtitle={`Billing cycle ${cycle}`}
      accentClass="from-accent-blue via-accent-cyan to-accent-green"
      glowClass="bg-accent-cyan"
      highlight={cursor.plan ? `${Math.round(cursor.plan.totalPercentUsed)}%` : '—'}
    >
      <div className="grid gap-3">
        {cursor.plan && (
          <>
            <LimitRow label="Included" utilization={cursor.plan.totalPercentUsed} resetsAt={cursor.billingCycleEnd} />
            <LimitRow label="API Usage" utilization={cursor.plan.apiPercentUsed} resetsAt={cursor.billingCycleEnd} />
          </>
        )}
      </div>
      {cursor.plan && (
        <div className="grid sm:grid-cols-2 gap-3">
          <MetricChip icon={Activity} label="Plan total" value={`${cursor.plan.used.toLocaleString()} / ${cursor.plan.total.toLocaleString()}`} />
          <MetricChip icon={Wallet} label="On-demand" value={cursor.onDemand ? `${cursor.onDemand.used.toLocaleString()} / ${cursor.onDemand.limit.toLocaleString()}` : '—'} toneClass="text-accent-amber" />
        </div>
      )}
    </HeroCard>
  )
}

function CodexCard({ codex }: { codex: NonNullable<CreditsData['codex']> }) {
  const symbol = codex.credits?.currency === 'AUD' ? 'A$' : '$'
  const balance = Number(codex.credits?.balance ?? 0)

  return (
    <HeroCard
      title="Codex"
      subtitle={`${codex.plan ?? 'Unknown plan'} · ${codex.source} source`}
      accentClass="from-accent-cyan via-accent-blue to-accent-purple"
      glowClass="bg-accent-cyan"
      highlight={codex.windows[0] ? `${Math.round(codex.windows[0].utilization)}%` : 'Live'}
    >
      <div className="grid gap-3">
        {codex.windows.length > 0
          ? codex.windows.map((w) => <LimitRow key={w.label} {...w} />)
          : <div className="rounded-xl border border-border/70 bg-bg-primary/35 p-4 text-sm text-text-tertiary">No Codex windows exposed yet</div>}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <MetricChip icon={Wallet} label="Credits" value={codex.credits?.unlimited ? '∞' : `${symbol}${balance.toFixed(2)}`} toneClass="text-accent-cyan" />
        <MetricChip icon={Activity} label="Account" value={codex.email ?? 'Unknown'} toneClass="text-accent-purple" />
      </div>
    </HeroCard>
  )
}


function ModelRow({ model }: { model: MiniMaxModelUsage }) {
  const sessionPercent = model.sessionTotal > 0 ? (model.sessionUsed / model.sessionTotal) * 100 : 0

  return (
    <div className="rounded-xl border border-border/70 bg-bg-primary/30 px-4 py-3">
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-text-primary">{model.label}</div>
          <div className="text-[11px] text-text-tertiary">{model.sessionRemaining.toLocaleString()} / {model.sessionTotal.toLocaleString()} left this window</div>
        </div>
        <div className={cn('text-lg font-bold tabular-nums', thresholdTone(sessionPercent))}>{Math.round(sessionPercent)}%</div>
      </div>
      <ProgressRail value={sessionPercent} tone={thresholdBar(sessionPercent)} />
    </div>
  )
}

function MiniMaxCard({ minimax }: { minimax: NonNullable<CreditsData['minimax']> }) {
  const balance = minimax.balance
  const symbol = balance?.currency === 'AUD' ? 'A$' : '$'
  const accountTypeLabel = minimax.accountType === 'token-plan'
    ? 'Token Plan'
    : minimax.accountType === 'payg'
      ? 'Pay-as-you-go'
      : minimax.accountType ?? 'Connected'
  const primaryWindow = minimax.windows[0]
  const topModels = minimax.models.filter((m) => m.sessionTotal > 0).slice(0, 3)

  return (
    <HeroCard
      title="MiniMax"
      subtitle={`${accountTypeLabel} · ${minimax.plan ?? 'Plan unavailable'} · ${minimax.source} source`}
      accentClass="from-accent-magenta via-accent-purple to-accent-cyan"
      glowClass="bg-accent-magenta"
      highlight={primaryWindow ? `${Math.round(primaryWindow.utilization)}%` : balance ? `${symbol}${balance.amount.toFixed(2)}` : 'Live'}
    >
      <div className="grid gap-3">
        {topModels.length > 0
          ? topModels.map((model) => <ModelRow key={model.label} model={model} />)
          : minimax.windows.length > 0
            ? minimax.windows.map((w) => <LimitRow key={`${w.label}-${w.resetsAt ?? 'none'}`} {...w} />)
            : <div className="rounded-xl border border-border/70 bg-bg-primary/35 p-4 text-sm text-text-tertiary">No MiniMax quota windows exposed yet</div>}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <MetricChip
          icon={Wallet}
          label={topModels[0]?.sessionTotal ? 'Session quota left' : balance ? 'Available balance' : 'Billing signal'}
          value={topModels[0]?.sessionTotal ? `${topModels[0].sessionRemaining}/${topModels[0].sessionTotal}` : balance ? `${symbol}${balance.amount.toFixed(2)}` : accountTypeLabel}
          toneClass="text-accent-magenta"
        />
        <MetricChip
          icon={Activity}
          label="Account"
          value={minimax.accountLabel ?? minimax.plan ?? 'Connected'}
          toneClass="text-accent-purple"
        />
      </div>
      {minimax.error && (
        <div className="rounded-xl border border-accent-red/35 bg-accent-red/10 px-4 py-3 text-xs text-text-secondary">
          MiniMax error: {minimax.error.message ?? minimax.error.body}
        </div>
      )}
    </HeroCard>
  )
}

function GatewayCard({ gateway }: { gateway: NonNullable<CreditsData['gateway']> }) {
  const tone = gateway.todayUsd > 10 ? 'text-accent-red' : gateway.todayUsd > 5 ? 'text-accent-amber' : 'text-accent-green'

  return (
    <section className="rounded-2xl border border-border/80 bg-bg-secondary/85 p-5 sm:p-6 relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent-green via-accent-amber to-accent-red" />
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="text-xl font-bold text-text-primary">Gateway Spend Today</div>
          <div className="text-sm text-text-tertiary mt-1">{gateway.sessionCount} sessions routed through OpenClaw today</div>
        </div>
        <div className={cn('text-4xl font-extrabold tabular-nums', tone)}>${gateway.todayUsd.toFixed(2)}</div>
      </div>
    </section>
  )
}

function SkeletonBlock() {
  return <div className="h-72 rounded-2xl border border-border bg-bg-secondary/70 animate-pulse p-6"><ListSkeleton rows={3} /></div>
}

export default function Credits() {
  const { data, isLoading, dataUpdatedAt, refetch, isFetching } = useQuery<CreditsData>({
    queryKey: ['credits'],
    queryFn: () => fetch('/api/costs/credits').then((r) => r.json()),
    refetchInterval: 120_000,
    staleTime: 60_000,
  })

  const ago = dataUpdatedAt
    ? (() => {
        const mins = Math.round((Date.now() - dataUpdatedAt) / 60_000)
        return mins < 1 ? 'just now' : `${mins}m ago`
      })()
    : null

  return (
    <PageContainer className="bg-gradient-to-b from-bg-primary via-bg-primary to-bg-secondary/40">
      <PageHeader
        title="AI Credits & Usage"
        description={ago ? `Updated ${ago}` : 'Provider runway, spend pressure, and reset windows'}
        actions={
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className={cn(
              'flex items-center gap-1.5 rounded-xl border border-border/80 bg-bg-secondary/80 px-3 py-2',
              'text-xs text-text-tertiary hover:text-text-secondary transition-colors',
              isFetching && 'opacity-50 cursor-not-allowed'
            )}
          >
            <RefreshCw size={12} className={isFetching ? 'animate-spin' : ''} />
            Refresh
          </button>
        }
      />

      <DexBudgetBanner />

      {isLoading || !data ? (
        <div className="grid gap-4">
          <SkeletonBlock />
          <div className="grid xl:grid-cols-2 gap-4">
            <SkeletonBlock />
            <SkeletonBlock />
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <SummaryStrip data={data} />
          {data.gateway && <GatewayCard gateway={data.gateway} />}
          <div className="grid xl:grid-cols-2 gap-4">
            {data.claude && <ClaudeCard claude={data.claude} />}
            {data.cursor && <CursorCard cursor={data.cursor} />}
          </div>
          {data.codex && <CodexCard codex={data.codex} />}
          {data.minimax && <MiniMaxCard minimax={data.minimax} />}
        </div>
      )}
    </PageContainer>
  )
}
