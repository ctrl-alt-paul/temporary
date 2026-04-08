import { useMemo } from 'react'
import { useCreditsStatus } from '@/hooks/useCreditsStatus'
import type { CreditsData, UsageWindow } from '@/types/credits'
import { fmtReset, thresholdTone } from './utils'

export interface ChipData {
  id: string
  label: string
  pct?: number
  value?: string
  resetsAt: string | null
  resetLabel: string
  toneClass: string
}

export interface StatusData {
  chips: ChipData[]
  todayUsd: number | null
  sessionCount: number | null
  credits: CreditsData | null
}

function findWindow(windows: UsageWindow[] | undefined, label: string) {
  return windows?.find((w) => w.label === label)
}

function chipFromWindow(id: string, label: string, w: UsageWindow): ChipData {
  const pct = Math.round(w.utilization)
  return {
    id,
    label,
    pct,
    resetsAt: w.resetsAt,
    resetLabel: fmtReset(w.resetsAt),
    toneClass: thresholdTone(pct),
  }
}

function moneyTone(remaining: number, limit: number | null): string {
  if (limit == null || limit <= 0) return 'text-accent-green'
  const pctRemaining = (remaining / limit) * 100
  if (pctRemaining <= 10) return 'text-accent-red'
  if (pctRemaining <= 30) return 'text-accent-yellow'
  return 'text-accent-green'
}

function buildChips(data: CreditsData | null): ChipData[] {
  if (!data) return []
  const chips: ChipData[] = []

  const cs = findWindow(data.claude?.windows, 'Session')
  const cw = findWindow(data.claude?.windows, 'Week')
  const xs = findWindow(data.codex?.windows, 'Session')
  const xw = findWindow(data.codex?.windows, 'Week')

  if (cs) chips.push(chipFromWindow('cl-s', 'CL Session', cs))
  if (cw) chips.push(chipFromWindow('cl-w', 'CL Week', cw))

  const extra = data.claude?.extraUsage
  if (extra?.isEnabled) {
    const used = Number(extra.usedCredits ?? 0)
    const limit = extra.monthlyLimit != null ? Number(extra.monthlyLimit) : null
    const remaining = Math.max(0, (limit ?? 0) - used)
    const symbol = extra.currency === 'USD' ? '$' : 'A$'
    chips.push({
      id: 'cl-extra',
      label: 'CL Extra',
      value: `${symbol}${remaining.toFixed(2)}`,
      resetsAt: null,
      resetLabel: '',
      toneClass: moneyTone(remaining, limit),
    })
  }

  if (xs) chips.push(chipFromWindow('cdx-s', 'CDX Session', xs))
  if (xw) chips.push(chipFromWindow('cdx-w', 'CDX Week', xw))

  return chips
}

export function useStatusData(): StatusData {
  const data = useCreditsStatus()

  return useMemo(() => ({
    chips: buildChips(data),
    todayUsd: data?.gateway?.todayUsd ?? null,
    sessionCount: data?.gateway?.sessionCount ?? null,
    credits: data,
  }), [data])
}
