/**
 * Validation summary chart — pure CSS stacked-bar visualisation of the
 * status breakdown (passed / failed / partial / not_evaluable). Avoids a
 * chart library; the values are small enough that horizontal proportional
 * bars communicate the breakdown clearly.
 */
import type { OsValidationSummary } from '@/services/OsDefinitionService'

interface ValidationSummaryChartProps {
  summary: OsValidationSummary['status']
}

const SEGMENTS: Array<{
  key: 'passed' | 'failed' | 'partial' | 'not_evaluable'
  label: string
  className: string
}> = [
  { key: 'passed',        label: 'Passed',         className: 'bg-accent-green' },
  { key: 'partial',       label: 'Partial',        className: 'bg-accent-amber' },
  { key: 'failed',        label: 'Failed',         className: 'bg-accent-red' },
  { key: 'not_evaluable', label: 'Not evaluable',  className: 'bg-bg-tertiary' },
]

export function ValidationSummaryChart({ summary }: ValidationSummaryChartProps) {
  const total = summary.total

  if (total === 0) {
    return (
      <div className="text-xs text-text-tertiary italic" data-testid="validation-summary-empty">
        No validation results recorded yet for this definition.
      </div>
    )
  }

  return (
    <div className="space-y-3" data-testid="validation-summary-chart">
      {/* Stacked proportional bar */}
      <div className="flex h-3 rounded-full overflow-hidden border border-border">
        {SEGMENTS.map((seg) => {
          const value = summary.counts[seg.key] ?? 0
          if (value === 0) return null
          const pct = (value / total) * 100
          return (
            <div
              key={seg.key}
              className={seg.className}
              style={{ width: `${pct}%` }}
              title={`${seg.label}: ${value}`}
              data-testid={`segment-${seg.key}`}
            />
          )
        })}
      </div>

      {/* Legend with counts and pass-rate summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        {SEGMENTS.map((seg) => (
          <LegendItem
            key={seg.key}
            label={seg.label}
            count={summary.counts[seg.key] ?? 0}
            swatchClass={seg.className}
          />
        ))}
      </div>

      <div className="text-xs text-text-tertiary">
        Pass rate:{' '}
        <span className="text-text-primary font-medium">
          {summary.pass_rate != null ? `${(summary.pass_rate * 100).toFixed(1)}%` : '—'}
        </span>
        {' · '}
        Failure rate:{' '}
        <span className="text-text-primary font-medium">
          {summary.failure_rate != null ? `${(summary.failure_rate * 100).toFixed(1)}%` : '—'}
        </span>
        {' · '}
        Total: <span className="text-text-primary font-medium">{total}</span>
      </div>
    </div>
  )
}

interface LegendItemProps {
  label: string
  count: number
  swatchClass: string
}

function LegendItem({ label, count, swatchClass }: LegendItemProps) {
  return (
    <div className="flex items-center gap-2">
      <span className={`inline-block w-2.5 h-2.5 rounded-sm ${swatchClass}`} />
      <span className="text-text-tertiary">{label}</span>
      <span className="text-text-primary font-medium ml-auto">{count}</span>
    </div>
  )
}
