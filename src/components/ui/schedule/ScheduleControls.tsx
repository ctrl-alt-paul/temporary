/**
 * ScheduleControls — Contextual controls based on intent + pattern.
 * Renders: date picker (once), weekday chips (weekly), day-of-month (monthly),
 * custom cron editor (custom), and time picker (all except custom).
 */
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Input } from '@/components/ui/Input'
import { cn } from '@/lib/utils'
import {
  type ScheduleIntent,
  type RepeatPattern,
  type Weekday,
  WEEKDAYS,
  CRON_PRESETS,
} from './scheduleUtils'

interface ScheduleControlsProps {
  intent: ScheduleIntent
  pattern: RepeatPattern
  date: string
  time: string
  selectedDays: Weekday[]
  monthDay: number
  cronExpr: string
  onDateChange: (date: string) => void
  onTimeChange: (time: string) => void
  onDaysChange: (days: Weekday[]) => void
  onMonthDayChange: (day: number) => void
  onCronChange: (cron: string) => void
}

export function ScheduleControls({
  intent, pattern, date, time, selectedDays, monthDay, cronExpr,
  onDateChange, onTimeChange, onDaysChange, onMonthDayChange, onCronChange,
}: ScheduleControlsProps) {
  const [showAdvancedCron, setShowAdvancedCron] = useState(false)

  if (intent === 'now') return null

  const showDatePicker = intent === 'once'
  const showWeekdayChips = intent === 'repeats' && pattern === 'weekly'
  const showMonthlyControl = intent === 'repeats' && pattern === 'monthly'
  const showCustomControl = intent === 'repeats' && pattern === 'custom'
  const showTimePicker = !showCustomControl

  const toggleDay = (day: Weekday) => {
    if (selectedDays.includes(day)) {
      if (selectedDays.length > 1) {
        onDaysChange(selectedDays.filter(d => d !== day))
      }
    } else {
      onDaysChange([...selectedDays, day])
    }
  }

  return (
    <div className="space-y-4">
      {/* Date picker (Once) */}
      {showDatePicker && (
        <div className="space-y-1.5">
          <label className="text-xs text-text-secondary font-medium">Date</label>
          <input
            type="date"
            value={date}
            onChange={e => onDateChange(e.target.value)}
            className={cn(
              'w-full h-12 min-h-[44px] px-4 rounded-lg',
              'bg-bg-secondary border border-border text-text-primary text-base',
              'focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan',
              'transition-[border-color,box-shadow]',
            )}
          />
        </div>
      )}

      {/* Weekday chips (Weekly) */}
      {showWeekdayChips && (
        <div className="space-y-1.5">
          <label className="text-xs text-text-secondary font-medium">Select days</label>
          <div className="flex gap-1.5">
            {WEEKDAYS.map(day => {
              const active = selectedDays.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleDay(day)}
                  className={cn(
                    'flex-1 py-2.5 rounded-lg border-[1.5px] text-xs font-medium text-center',
                    'transition-all min-h-[44px] select-none',
                    active
                      ? 'border-accent-cyan bg-accent-cyan/[0.12] text-accent-cyan font-semibold'
                      : 'border-border bg-bg-tertiary text-text-secondary hover:bg-bg-hover',
                  )}
                >
                  {day}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Monthly day-of-month */}
      {showMonthlyControl && (
        <div className="space-y-1.5">
          <label className="text-xs text-text-secondary font-medium">Day of month</label>
          <div className="flex items-center gap-3">
            <span className="text-sm text-text-secondary">On the</span>
            <input
              type="number"
              min={1}
              max={31}
              value={monthDay}
              onChange={e => onMonthDayChange(Math.max(1, Math.min(31, Number(e.target.value))))}
              className={cn(
                'w-20 h-12 min-h-[44px] px-4 rounded-lg text-center',
                'bg-bg-secondary border border-border text-text-primary text-base',
                'focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan',
                'transition-[border-color,box-shadow]',
              )}
            />
            <span className="text-sm text-text-secondary">of each month</span>
          </div>
        </div>
      )}

      {/* Custom cron */}
      {showCustomControl && (
        <div className="space-y-3">
          {/* Quick interval row */}
          <QuickIntervalRow cronExpr={cronExpr} onCronChange={onCronChange} />

          {/* Advanced cron toggle */}
          <button
            type="button"
            onClick={() => setShowAdvancedCron(!showAdvancedCron)}
            className={cn(
              'flex items-center gap-2 w-full px-3.5 py-2.5 rounded-lg',
              'bg-bg-tertiary border border-border',
              'hover:bg-bg-hover hover:border-accent-amber/40 transition-all',
            )}
          >
            <ChevronDown className={cn(
              'w-3.5 h-3.5 text-accent-amber transition-transform',
              showAdvancedCron && 'rotate-180',
            )} />
            <span className="text-[13px] font-medium text-accent-amber">Advanced cron editor</span>
          </button>

          {showAdvancedCron && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-r-lg border-l-[3px] border-l-accent-amber bg-accent-amber/[0.06]">
                <span className="text-accent-amber text-sm shrink-0">&#9888;</span>
                <p className="text-xs text-text-secondary leading-relaxed">
                  <strong className="text-accent-amber font-medium">Advanced mode.</strong>{' '}
                  Uses cron syntax for precise scheduling. Changes here override quick settings.
                </p>
              </div>
              <Input
                value={cronExpr}
                onChange={e => onCronChange(e.target.value)}
                placeholder="0 22 * * *"
                className="font-mono text-sm"
              />
              {/* Preset chips */}
              <div className="space-y-1.5">
                <p className="text-xs text-text-tertiary">Common patterns</p>
                <div className="flex flex-wrap gap-1.5">
                  {CRON_PRESETS.map(p => (
                    <button
                      key={p.cron}
                      type="button"
                      onClick={() => onCronChange(p.cron)}
                      className={cn(
                        'px-2.5 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap',
                        'border transition-all',
                        cronExpr === p.cron
                          ? 'border-accent-cyan bg-accent-cyan/10 text-accent-cyan shadow-[0_0_8px_rgba(0,240,255,0.1)]'
                          : 'border-border bg-bg-tertiary text-text-secondary hover:border-accent-cyan/40 hover:text-accent-cyan',
                      )}
                    >
                      {p.label}
                      <span className="ml-1.5 font-mono text-[10px] text-text-tertiary">{p.cron}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Time picker (for all except custom) */}
      {showTimePicker && (
        <div className="space-y-1.5">
          <label className="text-xs text-text-secondary font-medium">At time</label>
          <input
            type="time"
            value={time}
            onChange={e => onTimeChange(e.target.value)}
            className={cn(
              'w-full h-12 min-h-[44px] px-4 rounded-lg',
              'bg-bg-secondary border border-border text-text-primary text-base',
              'focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan',
              'transition-[border-color,box-shadow]',
            )}
          />
        </div>
      )}
    </div>
  )
}

// ─── Quick Interval Row ─────────────────────────────────────────────────────

function QuickIntervalRow({
  cronExpr,
  onCronChange,
}: {
  cronExpr: string
  onCronChange: (cron: string) => void
}) {
  // Try to parse current cron as an interval
  const parsed = parseQuickInterval(cronExpr)
  const [interval, setInterval] = useState(parsed.interval)
  const [unit, setUnit] = useState(parsed.unit)

  const updateCron = (newInterval: number, newUnit: string) => {
    setInterval(newInterval)
    setUnit(newUnit)
    const val = Math.max(1, newInterval)
    if (newUnit === 'minutes') onCronChange(`*/${val} * * * *`)
    else if (newUnit === 'hours') onCronChange(`0 */${val} * * *`)
    else if (newUnit === 'days') onCronChange(`0 0 */${val} * *`)
  }

  return (
    <div className="flex items-center gap-3">
      <span className="text-sm text-text-secondary">Every</span>
      <input
        type="number"
        min={1}
        max={999}
        value={interval}
        onChange={e => updateCron(Number(e.target.value), unit)}
        className={cn(
          'w-16 h-10 min-h-[44px] px-2 rounded-md text-center',
          'bg-bg-tertiary border border-border text-text-primary text-sm',
          'focus:outline-none focus:border-accent-cyan transition-colors',
        )}
      />
      <select
        value={unit}
        onChange={e => updateCron(interval, e.target.value)}
        className={cn(
          'h-10 min-h-[44px] px-2 pr-6 rounded-md appearance-none',
          'bg-bg-tertiary border border-border text-text-primary text-sm',
          'focus:outline-none focus:border-accent-cyan transition-colors cursor-pointer',
        )}
      >
        <option value="minutes">minutes</option>
        <option value="hours">hours</option>
        <option value="days">days</option>
      </select>
    </div>
  )
}

function parseQuickInterval(cron: string): { interval: number; unit: string } {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) return { interval: 6, unit: 'hours' }

  const [min, hour, dom] = parts
  if (min.startsWith('*/')) return { interval: parseInt(min.slice(2)) || 5, unit: 'minutes' }
  if (hour.startsWith('*/')) return { interval: parseInt(hour.slice(2)) || 6, unit: 'hours' }
  if (dom.startsWith('*/')) return { interval: parseInt(dom.slice(2)) || 1, unit: 'days' }
  return { interval: 6, unit: 'hours' }
}
