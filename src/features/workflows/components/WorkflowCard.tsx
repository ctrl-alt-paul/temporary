/**
 * Polished workflow library card. Pass 1.2 of the visual sweep —
 * hero treatment matching the ProjectsPage / ProposalsPage standard.
 *
 * Layout:
 *   ┌──────────────────────────────────────────────────┐
 *   │  ┌──┐  Title                          [missing] │
 *   │  │📦│  dept · task_type                          │
 *   │  └──┘  one-line description                      │
 *   │                                                  │
 *   │  ▢ 4 playbooks  ▢ 2 prompts  ▢ 2 validations …   │
 *   │  ─────────────────────────────────────────────── │
 *   │  11 members                              Open →  │
 *   └──────────────────────────────────────────────────┘
 */
import { useNavigate, useLocation } from 'react-router-dom'
import {
  BookOpen, MessageSquare, ShieldCheck, FileCode, Gavel, ArrowRight, AlertTriangle,
  Activity, XCircle, CheckCircle2,
} from 'lucide-react'
import type { OsWorkflowSummary } from '@/services/OsWorkflowService'
import type { OsDefinitionType } from '@/services/OsDefinitionService'
import { cn } from '@/lib/utils'

interface Props {
  workflow: OsWorkflowSummary
}

interface MemberTypeStyle {
  label: string
  icon: typeof BookOpen
  text: string
  bg: string
}

const TYPE_STYLES: Record<OsDefinitionType, MemberTypeStyle> = {
  playbook:        { label: 'playbooks',   icon: BookOpen,      text: 'text-accent-cyan',    bg: 'bg-accent-cyan/10' },
  prompt:          { label: 'prompts',     icon: MessageSquare, text: 'text-accent-magenta', bg: 'bg-accent-magenta/10' },
  validation:      { label: 'validations', icon: ShieldCheck,   text: 'text-accent-amber',   bg: 'bg-accent-amber/10' },
  parser_contract: { label: 'contracts',   icon: FileCode,      text: 'text-accent-purple',  bg: 'bg-accent-purple/10' },
  governance:      { label: 'governance',  icon: Gavel,         text: 'text-accent-blue',    bg: 'bg-accent-blue/10' },
}

function singularize(label: string, count: number) {
  if (count !== 1) return label
  // crude singular: drop trailing 's' for the common cases
  if (label === 'playbooks') return 'playbook'
  if (label === 'prompts') return 'prompt'
  if (label === 'validations') return 'validation'
  if (label === 'contracts') return 'contract'
  return label
}

export function WorkflowCard({ workflow }: Props) {
  const navigate = useNavigate()
  const location = useLocation()
  const evidence = workflow.evidence ?? {
    attempts: 0, failed: 0, blocked: 0, last_attempt_at: null,
    validation_pass: 0, validation_fail: 0, validation_not_evaluable: 0,
  }

  // Preserve the library's filter state on back-nav from the detail page.
  const goDetail = () => {
    navigate(`/workflows/${workflow.id}`, { state: { from: location.search || '' } })
  }

  const typeChips: Array<{ type: OsDefinitionType; count: number }> = []
  for (const t of ['playbook', 'prompt', 'validation', 'parser_contract', 'governance'] as const) {
    const count = workflow.member_types[t]
    if (count) typeChips.push({ type: t, count })
  }

  return (
    <button
      type="button"
      onClick={goDetail}
      data-testid={`workflow-card-${workflow.id}`}
      className={cn(
        'group relative w-full text-left rounded-2xl border border-border bg-bg-secondary p-4 sm:p-5',
        'transition-all duration-150',
        'hover:border-accent-cyan/40 hover:shadow-xl hover:shadow-black/20 hover:-translate-y-0.5',
        'active:translate-y-0 active:shadow-lg',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
      )}
    >
      {/* Top row: emoji tile + title block + missing badge */}
      <div className="flex items-start gap-3 sm:gap-4">
        <div
          className={cn(
            'shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center',
            'bg-gradient-to-br from-bg-tertiary to-bg-tertiary/40',
            'ring-1 ring-border/60 group-hover:ring-accent-cyan/30 transition-colors',
          )}
        >
          <span className="text-2xl sm:text-3xl leading-none">{workflow.emoji}</span>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2">
            <h3 className="text-sm sm:text-base font-semibold text-text-primary leading-snug truncate">
              {workflow.title}
            </h3>
            {evidence.attempts > 0 && (
              <span
                className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-cyan/15 text-accent-cyan text-[10px] font-medium tabular-nums"
                title={`${evidence.attempts} attempts captured`}
              >
                <Activity size={10} /> {evidence.attempts}
              </span>
            )}
            {evidence.validation_pass > 0 && (
              <span
                className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-green/15 text-accent-green text-[10px] font-medium tabular-nums"
                title={`${evidence.validation_pass} validation passes`}
              >
                <CheckCircle2 size={10} /> {evidence.validation_pass}
              </span>
            )}
            {evidence.validation_fail > 0 && (
              <span
                className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-red/15 text-accent-red text-[10px] font-medium tabular-nums"
                title={`${evidence.validation_fail} validation failures`}
              >
                <XCircle size={10} /> {evidence.validation_fail}
              </span>
            )}
            {workflow.missing_count > 0 && (
              <span
                className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-accent-amber/15 text-accent-amber text-[10px] font-medium"
                title={`${workflow.missing_count} unseeded definitions`}
              >
                <AlertTriangle size={10} /> {workflow.missing_count}
              </span>
            )}
          </div>

          {/* Dept · task type · category fallback */}
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            {workflow.department && (
              <span className="text-[11px] text-accent-cyan font-medium capitalize">{workflow.department}</span>
            )}
            {workflow.department && workflow.task_type && (
              <span className="text-[11px] text-text-tertiary">·</span>
            )}
            {workflow.task_type && (
              <span className="text-[11px] text-text-secondary">{workflow.task_type}</span>
            )}
            {!workflow.department && !workflow.task_type && (
              <span className="text-[11px] text-text-tertiary uppercase tracking-wide">{workflow.category}</span>
            )}
          </div>

          <p className="text-xs text-text-tertiary mt-1.5 line-clamp-2 leading-relaxed">
            {workflow.description}
          </p>
        </div>
      </div>

      {/* Type composition strip */}
      {typeChips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-4">
          {typeChips.map(({ type, count }) => {
            const style = TYPE_STYLES[type]
            const Icon = style.icon
            return (
              <span
                key={type}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium',
                  style.bg,
                  style.text,
                )}
              >
                <Icon size={11} />
                <span className="tabular-nums">{count}</span>
                <span className="opacity-80">{singularize(style.label, count)}</span>
              </span>
            )
          })}
        </div>
      )}

      {/* Connections */}
      {(workflow.connections?.length ?? 0) > 0 && (
        <div className="flex flex-wrap gap-1 mt-3">
          {workflow.connections.map((c) => (
            <span key={c} className="text-[9px] text-text-tertiary bg-bg-tertiary px-1.5 py-0.5 rounded">
              → {c}
            </span>
          ))}
        </div>
      )}

      {/* Footer: total count + open arrow */}
      <div className="mt-4 pt-3 border-t border-border/50 flex items-center justify-between">
        <span className="text-[11px] text-text-tertiary">
          <span className="text-text-secondary font-medium tabular-nums">{workflow.member_count}</span> member{workflow.member_count !== 1 ? 's' : ''}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-text-tertiary group-hover:text-accent-cyan transition-colors">
          Open <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
        </span>
      </div>
    </button>
  )
}

