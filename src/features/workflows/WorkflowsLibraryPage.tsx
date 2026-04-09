/**
 * Workflows library — primary OS surface (Phase 4 hardening Piece B3).
 * Replaces the flat 58-card playbooks library with ~27 workflow clusters
 * grouped by category (task / operational / meta). Visual standard
 * matches ProjectsPage: rounded cards, filter pills, hover elevation.
 *
 * Filters persist in the URL via useSearchParams so back-navigation
 * from /workflows/:id keeps the user's view intact.
 */
import { useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Workflow as WorkflowIcon } from 'lucide-react'
import { PageContainer, PageHeader } from '@/components/layout'
import { ErrorCard, EmptyState } from '@/components/ui'
import { Badge } from '@/components/ui/Badge'
import { listWorkflows } from '@/services/OsWorkflowService'
import type { OsWorkflowSummary, OsWorkflowCategory } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

const CATEGORY_LABELS: Record<OsWorkflowCategory, string> = {
  task: 'Task workflows',
  operational: 'Operational workflows',
  meta: 'Meta workflows',
}

const CATEGORY_DESCRIPTIONS: Record<OsWorkflowCategory, string> = {
  task: 'Run when a task of a given department + type executes. Each clusters the primary playbook, shared common modules, prompts, runtime modules, cross-cutting validations, and parser contracts that apply.',
  operational: 'Background processes — scheduler, work queue, AI review, project chat, validation runner, evidence importers, and similar surfaces.',
  meta: 'Self-referential workflows — for example, the AI review system itself.',
}

// ─── Filter pill (matches ProjectsPage) ──────────────────────────────────

function FilterPill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'px-3 py-1 rounded-full text-xs font-medium transition-all whitespace-nowrap',
        active
          ? 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30'
          : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary hover:bg-bg-tertiary/80',
      )}
    >
      {label}
    </button>
  )
}

// ─── Workflow card ───────────────────────────────────────────────────────

function WorkflowCard({ workflow }: { workflow: OsWorkflowSummary }) {
  const navigate = useNavigate()
  const memberPills: Array<[string, number]> = []
  if (workflow.member_types.playbook)        memberPills.push(['Playbook',   workflow.member_types.playbook])
  if (workflow.member_types.prompt)          memberPills.push(['Prompts',    workflow.member_types.prompt])
  if (workflow.member_types.validation)      memberPills.push(['Validation', workflow.member_types.validation])
  if (workflow.member_types.parser_contract) memberPills.push(['Contracts',  workflow.member_types.parser_contract])
  if (workflow.member_types.governance)      memberPills.push(['Governance', workflow.member_types.governance])

  return (
    <button
      type="button"
      onClick={() => navigate(`/workflows/${workflow.id}`)}
      data-testid={`workflow-card-${workflow.id}`}
      className="w-full text-left rounded-xl border border-border bg-bg-secondary p-4 transition-all hover:border-accent-cyan/30 hover:shadow-lg hover:scale-[1.01] active:scale-[0.99]"
    >
      <div className="flex items-start gap-3">
        <div className="p-2 bg-bg-tertiary rounded-lg shrink-0">
          <span className="text-lg leading-none">{workflow.emoji}</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2">
            <h3 className="text-sm font-semibold text-text-primary truncate flex-1">{workflow.title}</h3>
            {workflow.missing_count > 0 && (
              <Badge variant="warning" className="shrink-0 text-[10px]">
                {workflow.missing_count} missing
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-text-tertiary mt-0.5 line-clamp-2">{workflow.description}</p>

          {memberPills.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-3">
              {memberPills.map(([label, count]) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-bg-tertiary text-[10px] text-text-tertiary"
                >
                  <span className="font-medium text-text-secondary">{count}</span>
                  {label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </button>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────

export default function WorkflowsLibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const category = (searchParams.get('category') ?? 'all') as OsWorkflowCategory | 'all'
  const department = searchParams.get('department') ?? 'all'

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value === 'all') next.delete(key)
    else next.set(key, value)
    setSearchParams(next, { replace: true })
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['os-workflows'],
    queryFn: listWorkflows,
  })

  const workflows = data?.workflows ?? []

  // Department filter only applies to task workflows; useful set is the
  // distinct department list across loaded workflows.
  const usedDepartments = useMemo(() => {
    const set = new Set<string>()
    for (const w of workflows) if (w.department) set.add(w.department)
    return [...set].sort()
  }, [workflows])

  const filtered = useMemo(() => {
    return workflows.filter((w) => {
      if (category !== 'all' && w.category !== category) return false
      if (department !== 'all' && w.department !== department) return false
      return true
    })
  }, [workflows, category, department])

  // Group filtered workflows by category for the section headers.
  const grouped = useMemo(() => {
    const out: Record<OsWorkflowCategory, OsWorkflowSummary[]> = {
      task: [],
      operational: [],
      meta: [],
    }
    for (const w of filtered) out[w.category].push(w)
    return out
  }, [filtered])

  return (
    <PageContainer>
      <PageHeader
        title="Workflows"
        description={
          isLoading
            ? 'Loading…'
            : `${workflows.length} workflow${workflows.length !== 1 ? 's' : ''} across task, operational, and meta surfaces`
        }
      />

      {/* Filter pills */}
      {workflows.length > 0 && (
        <div className="space-y-2 mb-5">
          <div className="flex flex-wrap gap-1.5" data-testid="workflow-category-filters">
            <FilterPill label="All" active={category === 'all'} onClick={() => setParam('category', 'all')} />
            {(Object.keys(CATEGORY_LABELS) as OsWorkflowCategory[]).map((c) => {
              const count = workflows.filter((w) => w.category === c).length
              return (
                <FilterPill
                  key={c}
                  label={`${CATEGORY_LABELS[c]} (${count})`}
                  active={category === c}
                  onClick={() => setParam('category', category === c ? 'all' : c)}
                />
              )
            })}
          </div>
          {usedDepartments.length > 0 && (
            <div className="flex flex-wrap gap-1.5" data-testid="workflow-department-filters">
              <FilterPill label="All depts" active={department === 'all'} onClick={() => setParam('department', 'all')} />
              {usedDepartments.map((d) => (
                <FilterPill
                  key={d}
                  label={d}
                  active={department === d}
                  onClick={() => setParam('department', department === d ? 'all' : d)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Content */}
      {error ? (
        <ErrorCard error={error as Error} />
      ) : isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="animate-pulse rounded-xl bg-bg-tertiary h-28" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={WorkflowIcon}
          message="No workflows match your filters"
          description="Try clearing the category or department filters."
        />
      ) : (
        <div className="space-y-6">
          {(Object.keys(CATEGORY_LABELS) as OsWorkflowCategory[]).map((c) => {
            const items = grouped[c]
            if (items.length === 0) return null
            return (
              <section key={c} data-testid={`workflow-section-${c}`}>
                <div className="mb-2">
                  <h2 className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                    {CATEGORY_LABELS[c]} · {items.length}
                  </h2>
                  <p className="text-[11px] text-text-tertiary mt-0.5">{CATEGORY_DESCRIPTIONS[c]}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {items.map((w) => (
                    <WorkflowCard key={w.id} workflow={w} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </PageContainer>
  )
}
