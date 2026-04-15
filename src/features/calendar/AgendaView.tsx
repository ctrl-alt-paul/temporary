import { useState, useMemo } from 'react'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { WorkQueueJob } from '@/services/WorkQueueService'
import { getAgendaGroups, getJobColour, getModelShort, getJobKey, type AgendaGroup } from './calendarUtils'
import { JobDetailPanel } from './JobDetailPanel'

interface AgendaViewProps {
  jobs: WorkQueueJob[]
}

const groupOrder: AgendaGroup[] = ['Today', 'Tomorrow', 'This Week', 'Next Week', 'Later']

/** Display order for type sub-sections within each date group. */
const TYPE_ORDER: Array<{ key: string; label: string }> = [
  { key: 'task', label: 'Tasks' },
  { key: 'pipeline', label: 'Pipelines' },
  { key: 'scan', label: 'Scans' },
  { key: 'general', label: 'General' },
  { key: 'system', label: 'System' },
  { key: 'generate_tasks', label: 'Generate Tasks' },
]

/** Group a flat job list by type, preserving input order within each bucket. */
function groupByType(jobs: WorkQueueJob[]): Map<string, WorkQueueJob[]> {
  const map = new Map<string, WorkQueueJob[]>()
  for (const job of jobs) {
    const key = job.type ?? 'general'
    const bucket = map.get(key)
    if (bucket) bucket.push(job)
    else map.set(key, [job])
  }
  return map
}

export function AgendaView({ jobs }: AgendaViewProps) {
  const [expandedJob, setExpandedJob] = useState<string | null>(null)
  const [showCompleted, setShowCompleted] = useState(false)

  const activeJobs = jobs.filter((j) => j.status !== 'completed')
  const completedJobs = jobs.filter((j) => j.status === 'completed')
  const activeGroups = useMemo(() => getAgendaGroups(activeJobs), [activeJobs])

  return (
    <div className="space-y-4">
      {groupOrder.map((groupName) => {
        const groupJobs = activeGroups[groupName]
        if (!groupJobs || groupJobs.length === 0) return null
        return (
          <AgendaSection key={groupName} title={groupName} jobs={groupJobs} expandedJob={expandedJob} onToggleExpand={setExpandedJob}  />
        )
      })}

      {/* Completed section */}
      {completedJobs.length > 0 && (
        <div>
          <button
            onClick={() => setShowCompleted(!showCompleted)}
            className="flex items-center gap-2 min-h-[44px] text-xs font-medium text-text-tertiary hover:text-text-secondary mb-2"
          >
            {showCompleted ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            {completedJobs.length} completed
          </button>
          {showCompleted && (
            <AgendaSection title="" jobs={completedJobs} expandedJob={expandedJob} onToggleExpand={setExpandedJob}  />
          )}
        </div>
      )}

      {activeJobs.length === 0 && completedJobs.length === 0 && (
        <div className="text-center py-12 text-text-tertiary text-sm">No scheduled jobs</div>
      )}
    </div>
  )
}

function AgendaSection({ title, jobs, expandedJob, onToggleExpand }: {
  title: string
  jobs: WorkQueueJob[]
  expandedJob: string | null
  onToggleExpand: (id: string | null) => void
}) {
  // Sub-group by type so system jobs visually separate from tasks/scans/etc.
  // Skip sub-headings entirely when the section has only one type (avoids visual noise).
  const byType = groupByType(jobs)
  const showTypeHeadings = byType.size > 1
  const orderedTypes = TYPE_ORDER.filter((t) => byType.has(t.key))
  // Append any unknown types we haven't pre-listed, alphabetised
  const extraKeys = Array.from(byType.keys()).filter((k) => !TYPE_ORDER.some((t) => t.key === k)).sort()
  const renderOrder = [...orderedTypes, ...extraKeys.map((k) => ({ key: k, label: k.charAt(0).toUpperCase() + k.slice(1) }))]

  return (
    <div>
      {title && <h3 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">{title}</h3>}
      <div className="space-y-2">
        {renderOrder.map((typeInfo) => {
          const typeJobs = byType.get(typeInfo.key) ?? []
          if (typeJobs.length === 0) return null
          return (
            <div key={typeInfo.key}>
              {showTypeHeadings && (
                <div className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary px-1 mb-1">
                  {typeInfo.label} <span className="text-text-quaternary">({typeJobs.length})</span>
                </div>
              )}
              <AgendaTypeBlock jobs={typeJobs} expandedJob={expandedJob} onToggleExpand={onToggleExpand} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Inner block that renders a flat list of rows for jobs already filtered to a single type. */
function AgendaTypeBlock({ jobs, expandedJob, onToggleExpand }: {
  jobs: WorkQueueJob[]
  expandedJob: string | null
  onToggleExpand: (id: string | null) => void
}) {
  return (
    <div>
      <div className="bg-bg-secondary border border-border-subtle rounded-xl overflow-hidden divide-y divide-border-subtle">
        {jobs.map((job) => {
          const colour = getJobColour(job)
          const modelShort = getModelShort(job.model_override)
          const time = job.scheduled_at ?? job.next_run_at ?? job.created_at
          const isExpanded = expandedJob === getJobKey(job)

          return (
            <div key={getJobKey(job)}>
              <div
                onClick={() => onToggleExpand(isExpanded ? null : getJobKey(job))}
                className={cn(
                  'flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-bg-hover transition-colors',
                  job.status === 'completed' && 'opacity-50'
                )}
              >
                {/* Time */}
                <span className="text-xs text-text-tertiary w-auto sm:w-16 flex-shrink-0">
                  {new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </span>

                {/* Type indicator + recurring icon */}
                <span className={cn('w-1 h-6 rounded-full flex-shrink-0', colour.border.replace('border-l-', 'bg-'))} />
                {job.schedule_type === 'recurring' && <RefreshCw size={11} className="text-text-tertiary flex-shrink-0 -ml-1.5" />}

                {/* Title */}
                <span className={cn('text-sm font-medium truncate flex-1', colour.text)}>{job.title}</span>

                {/* Project */}
                {job.project_id && (
                  <span className="text-[10px] text-text-tertiary truncate max-w-[140px] hidden md:block">{job.project_id}</span>
                )}

                {/* Badges */}
                <Badge variant={colour.badge as 'cyan'} dot className="text-[10px] flex-shrink-0">{job.status}</Badge>
                {modelShort && <Badge className="text-[9px] flex-shrink-0">{modelShort}</Badge>}

                {/* Duration */}
                <span className="text-[10px] text-text-tertiary flex-shrink-0 w-auto sm:w-12 sm:text-right">~{job.estimated_duration_min}m</span>
              </div>

              {/* Inline expand */}
              {isExpanded && (
                <JobDetailPanel job={job} onClose={() => onToggleExpand(null)} inline />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
