/**
 * Validation chip — renders the proposal's validation state as a small pill.
 * MVP is a 2-state chip (no validation → Validate / has validation →
 * Validated). Clicking routes to the detail panel where the full
 * multi-state flow (running / completed / flagged) already exists.
 *
 * Extending to 4 states per §10 §6.2 (Validating…, Validated · High, Flagged)
 * needs the proposal list endpoint to include the latest report's status +
 * recommendation + confidence (avoids N+1 per-card fetches). Tracked as a
 * backend follow-up; chip here is structured so that extension is a
 * drop-in.
 *
 * Slice 05.6 §5c (§10 §6.2).
 */
import { CheckCircle2, Search } from 'lucide-react'
import { cn } from '@/lib/utils'

interface Props {
  validationId: string | null
  onValidate: () => void
  className?: string
}

export function ValidationChip({ validationId, onValidate, className }: Props) {
  const validated = !!validationId

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onValidate()
      }}
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border transition-colors',
        validated
          ? 'border-accent-green/30 text-accent-green bg-accent-green/[0.08] hover:bg-accent-green/[0.15]'
          : 'border-border text-text-secondary bg-bg-tertiary hover:text-text-primary hover:border-border-hover',
        className,
      )}
      title={validated ? 'Validation report available — click to view' : 'Run market validation'}
    >
      {validated
        ? <><CheckCircle2 size={11} /> Validated</>
        : <><Search size={11} /> Validate</>}
    </button>
  )
}
