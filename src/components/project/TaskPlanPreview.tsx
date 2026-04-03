/**
 * TaskPlanPreview — parses embedded JSON task plan from deliverable content
 * and renders a visual task list.
 * @module components/project/TaskPlanPreview
 */
import { cn } from '@/lib/utils'

/**
 * Extracts and renders an embedded task plan from a deliverable's content.
 * Looks for a `<!--TASK_PLAN ... TASK_PLAN-->` block containing JSON.
 */
export function TaskPlanPreview({ content }: { content: string }) {
  const match = content.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
  if (!match) return null

  let plan: { runtime_type?: string; tasks?: any[]; skipped_stages?: Record<string, string | null> } | null = null
  try {
    plan = JSON.parse(match[1].trim())
  } catch { return null }

  if (!plan?.tasks?.length) return null

  const stageColours: Record<string, string> = {
    design: 'text-accent-magenta',
    build: 'text-accent-cyan',
    test: 'text-accent-green',
    launch: 'text-accent-yellow',
  }

  const typeIcons: Record<string, string> = {
    scaffolding: '🏗️',
    feature: '⚡',
    integration: '🔗',
  }

  return (
    <div className="rounded-lg border border-accent-cyan/20 bg-accent-cyan/5 p-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-xs font-bold text-accent-cyan uppercase tracking-wider">Task Plan</h4>
        <div className="flex items-center gap-3 text-[10px] text-text-tertiary">
          {plan.runtime_type && <span>Runtime: <span className="text-text-primary font-mono">{plan.runtime_type}</span></span>}
          <span>{plan.tasks.length} tasks</span>
        </div>
      </div>
      <div className="space-y-1">
        {plan.tasks.map((t: any, i: number) => (
          <div key={i} className="flex items-center gap-2 py-1.5 px-2 rounded-md bg-bg-secondary/60 border border-border/30">
            <span className="text-xs w-5 text-center text-text-tertiary font-mono">{i}</span>
            <span className="text-sm">{typeIcons[t.type] || '📋'}</span>
            <span className={cn('text-[9px] font-bold uppercase tracking-wider w-12', stageColours[t.stage] || 'text-text-tertiary')}>
              {t.stage}
            </span>
            <span className="text-xs text-text-primary flex-1">{t.title}</span>
            <span className="text-[10px] text-text-tertiary">{t.department_id}</span>
          </div>
        ))}
      </div>
      {plan.skipped_stages && Object.entries(plan.skipped_stages).some(([_, v]) => v) && (
        <div className="mt-2 pt-2 border-t border-border/30">
          <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-1">Skipped Stages</p>
          {Object.entries(plan.skipped_stages).map(([stage, reason]) =>
            reason ? (
              <div key={stage} className="text-[10px] text-text-tertiary">
                <span className="font-medium">{stage}:</span> {reason}
              </div>
            ) : null
          )}
        </div>
      )}
    </div>
  )
}
