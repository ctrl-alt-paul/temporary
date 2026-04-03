/**
 * BriefVersionCard — renders a single brief version's content as readable cards.
 * @module components/project/BriefVersionCard
 */
import { Target, Users, Cpu, ShieldAlert, Trophy } from 'lucide-react'
import { Badge, StatusBadge } from '@/components/ui'
import { formatDate } from '@/services/dateTimeFormat'
import { cn } from '@/lib/utils'

/**
 * Displays a brief version with sections: description, problem, target users,
 * features (must/should/could), tech stack, constraints, success metrics,
 * risks, and decisions.
 */
export function BriefVersionCard({ brief }: { brief: any }) {
  const c = typeof brief.content === 'string' ? JSON.parse(brief.content) : brief.content
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="purple" className="text-[10px]">v{brief.version}</Badge>
        <StatusBadge status={brief.status} type="brief" className="text-[10px]" />
        {c.generatedAt && <span className="text-[10px] text-text-tertiary">Generated {formatDate(c.generatedAt)}</span>}
      </div>

      {c.changes_from_previous && (
        <div className="rounded-md bg-accent-cyan/5 border border-accent-cyan/15 px-3 py-2">
          <p className="text-[10px] text-accent-cyan uppercase tracking-wider font-semibold mb-0.5">Changes</p>
          <p className="text-xs text-text-secondary">{c.changes_from_previous}</p>
        </div>
      )}

      {c.description && <p className="text-sm text-text-primary leading-relaxed">{c.description}</p>}

      {(c.problem || c.targetUsers) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {c.problem && (
            <div className="flex gap-2">
              <Target className="w-3.5 h-3.5 text-accent-red shrink-0 mt-0.5" />
              <div>
                <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Problem</p>
                <p className="text-xs text-text-secondary">{c.problem}</p>
              </div>
            </div>
          )}
          {c.targetUsers && (
            <div className="flex gap-2">
              <Users className="w-3.5 h-3.5 text-accent-purple shrink-0 mt-0.5" />
              <div>
                <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Target Users</p>
                <p className="text-xs text-text-secondary">{c.targetUsers}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {c.features && (c.features.must?.length > 0 || c.features.should?.length > 0 || c.features.could?.length > 0) && (
        <div className="space-y-2">
          {[
            { items: c.features.must, label: 'Must Have', colour: 'text-accent-red', dot: 'bg-accent-red' },
            { items: c.features.should, label: 'Should Have', colour: 'text-accent-yellow', dot: 'bg-accent-yellow' },
            { items: c.features.could, label: 'Could Have', colour: 'text-accent-cyan', dot: 'bg-accent-cyan' },
          ].filter(g => g.items?.length > 0).map(group => (
            <div key={group.label}>
              <p className={cn('text-[10px] font-semibold uppercase tracking-wider mb-1', group.colour)}>{group.label}</p>
              {group.items.map((f: string, i: number) => (
                <div key={i} className="flex items-start gap-2 text-xs text-text-secondary mb-0.5">
                  <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0', group.dot)} />
                  <span>{f}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {c.techStack && (
          <div className="flex gap-2">
            <Cpu className="w-3.5 h-3.5 text-accent-cyan shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Tech Stack</p>
              <p className="text-xs text-text-secondary">{c.techStack}</p>
            </div>
          </div>
        )}
        {c.constraints && (
          <div className="flex gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-accent-yellow shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Constraints</p>
              <p className="text-xs text-text-secondary">{c.constraints}</p>
            </div>
          </div>
        )}
        {c.successMetrics && (
          <div className="flex gap-2">
            <Trophy className="w-3.5 h-3.5 text-accent-green shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Success Metrics</p>
              <p className="text-xs text-text-secondary">{c.successMetrics}</p>
            </div>
          </div>
        )}
      </div>

      {c.risks?.length > 0 && (
        <div>
          <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold mb-1">Risks</p>
          {c.risks.map((r: any, i: number) => (
            <div key={i} className="flex items-start gap-2 mb-1">
              <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
                r.severity === 'high' ? 'bg-accent-red' : r.severity === 'medium' ? 'bg-accent-yellow' : 'bg-text-tertiary'
              )} />
              <span className="text-xs text-text-secondary">{r.text} <span className="text-text-tertiary capitalize">({r.severity})</span></span>
            </div>
          ))}
        </div>
      )}

      {c.decisions?.length > 0 && (
        <div>
          <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold mb-1">Decisions</p>
          {c.decisions.map((d: any, i: number) => (
            <div key={i} className="border-l-2 border-accent-cyan/20 pl-2 mb-1.5">
              <p className="text-xs text-text-secondary">{d.text}</p>
              {d.rationale && <p className="text-[10px] text-text-tertiary italic">{d.rationale}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
