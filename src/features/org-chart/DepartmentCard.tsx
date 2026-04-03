/**
 * @module components/org/DepartmentCard
 * Department card with agent info, capabilities, stats, and configure button.
 */
import { useQuery } from '@tanstack/react-query'
import { Settings2, FolderKanban, CheckSquare } from 'lucide-react'
import { Badge } from '@/components/ui'
import { cn } from '@/lib/utils'
import { getDepartment } from '@/services/DepartmentService'
import type { Department } from '@/services/DepartmentService'
import { DEPT_CONFIG } from '@/config/departmentConfig'

/** Department card showing agent info, capabilities, and a configure button. */
export function DepartmentCard({ dept, onConfigOpen }: {
  dept: Department; onConfigOpen: () => void
}) {
  const config = DEPT_CONFIG[dept.id] ?? DEPT_CONFIG.product
  const Icon = config.icon

  const detailQuery = useQuery({
    queryKey: ['department', dept.id],
    queryFn: () => getDepartment(dept.id),
    staleTime: 30000,
  })
  const stats = detailQuery.data?.stats
  const taskCount = stats?.tasks.total ?? 0
  const activeCount = (stats?.tasks.in_progress ?? 0) + (stats?.tasks.queued ?? 0)

  const modelShort = dept.model_primary ? dept.model_primary.split('/').pop() : 'Default'

  return (
    <div className="flex flex-col items-center">
      <div className="w-px h-8" style={{ borderLeft: '2px dashed rgba(0, 229, 255, 0.2)' }} />
      <div className="w-3 h-3 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15 -mt-px" />

      <div className={cn(
        'w-full rounded-xl border border-border/60 bg-bg-secondary overflow-hidden mt-2',
        dept.is_active && config.glow,
        !dept.is_active && 'opacity-40',
      )} style={{ boxShadow: dept.is_active ? undefined : 'none' }}>

        <div className="px-5 pt-5 pb-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center shrink-0', config.iconBg)}>
                <Icon className="w-5 h-5 text-bg-primary" />
              </div>
              <div>
                <h3 className={cn('text-base font-bold', config.colour)}>{dept.name}</h3>
                <p className="text-[10px] text-text-tertiary uppercase tracking-[0.12em] font-medium">Department</p>
              </div>
            </div>
            {taskCount > 0 && (
              <Badge variant="cyan" className="text-[10px] shrink-0">{activeCount} active</Badge>
            )}
          </div>
        </div>

        <div className="mx-4 mb-4 rounded-lg bg-bg-tertiary/60 border border-border/40 px-4 py-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded bg-bg-primary border border-border flex items-center justify-center">
                <Icon className={cn('w-3 h-3', config.colour)} />
              </div>
              <div>
                <p className="text-sm font-semibold text-text-primary">{config.agentName}</p>
                <p className="text-[10px] text-text-tertiary">{config.agentRole}</p>
              </div>
            </div>
            <Badge variant={dept.is_active ? 'green' : 'default'} dot className="text-[10px]">
              {dept.is_active ? 'Active' : 'Idle'}
            </Badge>
          </div>

          <div className="flex items-center gap-1.5 mt-2">
            <span className="text-[10px] text-text-tertiary">Model:</span>
            <span className={cn('text-xs font-mono font-semibold', config.colour)}>{modelShort}</span>
          </div>

          <div className="flex items-center gap-3 mt-2 text-[10px] text-text-tertiary">
            {stats && stats.tasks.completed > 0 && (
              <span>✓ {stats.tasks.completed} done</span>
            )}
            {stats && stats.tasks.in_progress > 0 && (
              <span className="text-accent-cyan">● {stats.tasks.in_progress} running</span>
            )}
            {stats && taskCount > 0 && (
              <span>#{dept.id}</span>
            )}
          </div>
        </div>

        <div className="px-5 pb-4">
          <p className="text-[9px] font-bold text-text-tertiary uppercase tracking-[0.15em] mb-2">Capabilities</p>
          <div className="space-y-1.5">
            {config.capabilities.map((cap, i) => (
              <div key={i} className="flex items-center gap-2">
                <CheckSquare className="w-3.5 h-3.5 text-accent-green shrink-0" />
                <span className="text-xs text-text-secondary">{cap}</span>
              </div>
            ))}
          </div>
        </div>

        {stats && stats.activeProjects.length > 0 && (
          <div className="px-5 pb-4 border-t border-border/30 pt-3">
            <p className="text-[9px] font-bold text-text-tertiary uppercase tracking-[0.15em] mb-2">Projects</p>
            {stats.activeProjects.map(p => (
              <div key={p.id} className="flex items-center gap-2 mb-1">
                <FolderKanban className="w-3 h-3 text-text-tertiary" />
                <span className="text-xs text-text-secondary">{p.name}</span>
                <Badge variant="cyan" className="text-[8px]">{p.stage}</Badge>
              </div>
            ))}
          </div>
        )}

        <div className="px-4 pb-4">
          <button onClick={onConfigOpen}
            className={cn(
              'flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-medium w-full justify-center',
              'border border-border/60 text-text-tertiary',
              'hover:text-text-primary hover:border-border hover:bg-bg-tertiary/50 transition-all',
            )}>
            <Settings2 className="w-3.5 h-3.5" /> Configure
          </button>
        </div>
      </div>
    </div>
  )
}
