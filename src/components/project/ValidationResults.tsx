/**
 * ValidationResults — renders a pass/fail list of validation checks.
 * @module components/project/ValidationResults
 */
import type { ValidationCheck } from '@/services/OrchestratorService'

/** Displays a list of validation checks with pass/fail indicators and optional output. */
export function ValidationResults({ checks }: { checks: ValidationCheck[] }) {
  if (!checks || checks.length === 0) return null
  return (
    <div className="rounded-lg border border-border bg-bg-primary/40 p-3 space-y-1.5">
      <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-1">Validation Checks</p>
      {checks.map((check, i) => (
        <div key={i} className="flex items-start gap-2">
          <span className={`text-xs mt-0.5 ${check.passed ? 'text-accent-green' : 'text-accent-red'}`}>
            {check.passed ? '✓' : '✗'}
          </span>
          <div className="flex-1 min-w-0">
            <span className="text-xs text-text-primary">{check.name.replace(/_/g, ' ')}</span>
            <span className="text-[10px] text-text-tertiary ml-2">{check.detail}</span>
            {!check.passed && check.output && (
              <pre className="text-[10px] font-mono text-text-tertiary bg-bg-tertiary rounded p-2 mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words">
                {check.output.slice(0, 500)}
              </pre>
            )}
          </div>
          {check.required === false && (
            <span className="text-[9px] text-text-tertiary/60 shrink-0">optional</span>
          )}
        </div>
      ))}
    </div>
  )
}
