/**
 * Horizontal progress stepper for the AI review flow. Each step is
 * clickable once unlocked. Shows the current step's content below.
 *
 * Steps: Review → Verify → Changes → Check → Apply
 */
import { CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface StepDef {
  key: string
  label: string
  /** Whether this step can be skipped (verify steps are optional) */
  optional?: boolean
}

interface Props {
  steps: StepDef[]
  currentStep: string
  completedSteps: Set<string>
  onStepClick: (key: string) => void
}

export function ReviewStepper({ steps, currentStep, completedSteps, onStepClick }: Props) {

  return (
    <div className="flex items-center gap-1 p-1 bg-bg-tertiary rounded-xl overflow-x-auto" role="tablist">
      {steps.map((step, i) => {
        const isCompleted = completedSteps.has(step.key)
        const isCurrent = step.key === currentStep
        const prevCompleted = i === 0 || completedSteps.has(steps[i - 1].key)
        const isUnlocked = isCompleted || isCurrent || prevCompleted
        const isClickable = isUnlocked

        return (
          <button
            key={step.key}
            type="button"
            role="tab"
            aria-selected={isCurrent}
            onClick={() => isClickable && onStepClick(step.key)}
            disabled={!isClickable}
            className={cn(
              'relative flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all whitespace-nowrap',
              isCurrent && 'bg-bg-secondary text-text-primary shadow-sm',
              !isCurrent && isCompleted && 'text-accent-green hover:bg-bg-secondary/50 cursor-pointer',
              !isCurrent && !isCompleted && isClickable && 'text-text-tertiary hover:bg-bg-secondary/50 cursor-pointer',
              !isClickable && 'text-text-tertiary/40 cursor-not-allowed',
            )}
          >
            {isCompleted ? (
              <CheckCircle2 size={14} className="text-accent-green shrink-0" />
            ) : (
              <span className={cn(
                'shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold border',
                isCurrent ? 'border-accent-cyan bg-accent-cyan/15 text-accent-cyan' : 'border-border text-text-tertiary',
              )}>
                {i + 1}
              </span>
            )}
            {step.label}
            {step.optional && !isCompleted && (
              <span className="text-[9px] text-text-tertiary/60 ml-0.5">(optional)</span>
            )}
            {/* Connector line */}
            {i < steps.length - 1 && (
              <span className={cn(
                'ml-1 w-4 h-px',
                isCompleted ? 'bg-accent-green/40' : 'bg-border/40',
              )} />
            )}
          </button>
        )
      })}
    </div>
  )
}
