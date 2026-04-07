/**
 * ScheduleWhenPicker — Intent-first when selector (Now / Once / Repeats)
 * plus secondary repeat-pattern pills (Daily / Weekly / Monthly / Custom).
 */
import { Zap, Calendar, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ScheduleIntent, RepeatPattern } from './scheduleUtils'

interface ScheduleWhenPickerProps {
  intent: ScheduleIntent
  pattern: RepeatPattern
  onIntentChange: (intent: ScheduleIntent) => void
  onPatternChange: (pattern: RepeatPattern) => void
}

const INTENT_OPTIONS: { value: ScheduleIntent; label: string; icon: typeof Zap }[] = [
  { value: 'now', label: 'Now', icon: Zap },
  { value: 'once', label: 'Once', icon: Calendar },
  { value: 'repeats', label: 'Repeats', icon: RefreshCw },
]

const PATTERN_OPTIONS: { value: RepeatPattern; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'custom', label: 'Custom' },
]

export function ScheduleWhenPicker({
  intent, pattern, onIntentChange, onPatternChange,
}: ScheduleWhenPickerProps) {
  return (
    <div className="space-y-3">
      {/* When cards */}
      <div className="grid grid-cols-3 gap-2">
        {INTENT_OPTIONS.map(opt => {
          const Icon = opt.icon
          const active = intent === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onIntentChange(opt.value)}
              className={cn(
                'flex flex-col items-center gap-1.5 py-3 px-2 rounded-lg border-[1.5px] text-sm font-medium',
                'transition-all min-h-[44px] select-none',
                active
                  ? 'border-accent-cyan bg-accent-cyan/[0.06] text-accent-cyan shadow-[0_0_16px_rgba(0,240,255,0.12),inset_0_0_12px_rgba(0,240,255,0.04)]'
                  : 'border-border bg-bg-secondary text-text-secondary hover:bg-bg-hover',
              )}
            >
              <Icon className="w-5 h-5" />
              <span>{opt.label}</span>
            </button>
          )
        })}
      </div>

      {/* Repeat pattern pills */}
      {intent === 'repeats' && (
        <div className="flex gap-2">
          {PATTERN_OPTIONS.map(opt => {
            const active = pattern === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onPatternChange(opt.value)}
                className={cn(
                  'flex-1 py-2.5 rounded-full text-[13px] font-medium text-center',
                  'transition-all min-h-[44px] select-none',
                  active
                    ? 'bg-accent-cyan text-bg-primary font-semibold shadow-[0_0_14px_rgba(0,240,255,0.25)]'
                    : 'bg-bg-tertiary text-text-secondary hover:bg-bg-hover',
                )}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
