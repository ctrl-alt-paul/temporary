/**
 * Workflow detail page — practical tabs over a workflow cluster.
 * Phase 4 hardening Piece B4. Piece B5 wires the AI Review tab.
 *
 * Tabs:
 *   - Overview: workflow description + members grouped by role with
 *               expandable rows showing the underlying definition's
 *               markdown content.
 *   - AI Review: workflow-scoped review panel (added in Piece B5).
 *
 * Members are clustered into role groups so the user sees the same
 * structure the runtime sees (primary playbook + shared common +
 * prompts + runtime modules + cross-cutting validations + parser
 * contracts), instead of a flat 11-row dump.
 */
import { useMemo } from 'react'
import { useParams, Link, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { PageContainer } from '@/components/layout'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs'
import { Badge, ErrorCard, ListSkeleton } from '@/components/ui'
import { getWorkflowDetail } from '@/services/OsWorkflowService'
import type { OsWorkflowMember, OsWorkflowMemberRole } from '@/services/OsWorkflowService'
import { WorkflowMemberRow } from './components/WorkflowMemberRow'

const ROLE_GROUPS: Array<{ title: string; roles: OsWorkflowMemberRole[]; description: string }> = [
  {
    title: 'Primary',
    roles: ['primary'],
    description: 'The task-type-specific playbook the runtime hands to the agent first.',
  },
  {
    title: 'Shared common',
    roles: ['shared_common'],
    description: 'Department-wide playbook applied to every task in this department.',
  },
  {
    title: 'Prompts',
    roles: ['task_prompt', 'cli_prompt'],
    description: 'System + CLI prompts that frame the LLM call.',
  },
  {
    title: 'Runtime modules',
    roles: ['runtime_module'],
    description: 'Conditionally applied based on the project\'s runtime type.',
  },
  {
    title: 'Cross-cutting validations',
    roles: ['cross_cutting_validation'],
    description: 'Validations that apply to every task across departments.',
  },
  {
    title: 'Parser contracts',
    roles: ['parser_contract'],
    description: 'Markers the agent must emit so the runtime can parse intent.',
  },
  {
    title: 'Members',
    roles: ['governance', 'member'],
    description: 'Other definitions clustered into this workflow.',
  },
]

export default function WorkflowDetailPage() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()

  // Preserve the workflows-library query string so back-nav restores filters.
  const backHref = `/workflows${location.state?.from ?? ''}`

  const { data, isLoading, error } = useQuery({
    queryKey: ['os-workflow-detail', id],
    queryFn: () => getWorkflowDetail(id!),
    enabled: !!id,
  })

  const workflow = data?.workflow

  const grouped = useMemo(() => {
    if (!workflow) return [] as Array<{ title: string; description: string; members: OsWorkflowMember[] }>
    return ROLE_GROUPS
      .map((g) => ({
        title: g.title,
        description: g.description,
        members: workflow.members.filter((m) => g.roles.includes(m.role)),
      }))
      .filter((g) => g.members.length > 0)
  }, [workflow])

  if (isLoading) {
    return <PageContainer><ListSkeleton rows={5} /></PageContainer>
  }
  if (error) {
    return <PageContainer><ErrorCard error={error as Error} /></PageContainer>
  }
  if (!workflow) return null

  return (
    <PageContainer>
      <Link
        to={backHref}
        className="inline-flex items-center gap-1 text-sm text-text-tertiary hover:text-text-primary mb-3"
      >
        <ArrowLeft size={14} /> Back to Workflows
      </Link>

      <header className="flex items-start justify-between gap-4 mb-6">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-12 h-12 rounded-lg bg-bg-tertiary flex items-center justify-center shrink-0">
            <span className="text-2xl leading-none">{workflow.emoji}</span>
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-text-primary truncate" title={workflow.title}>
              {workflow.title}
            </h1>
            <p className="text-sm text-text-tertiary mt-1">{workflow.description}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge variant="info" className="capitalize">{workflow.category}</Badge>
          {workflow.department && <Badge variant="cyan">{workflow.department}</Badge>}
          {workflow.task_type && <Badge variant="purple">{workflow.task_type}</Badge>}
          {workflow.missing_count > 0 && (
            <Badge variant="warning">{workflow.missing_count} missing</Badge>
          )}
        </div>
      </header>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview ({workflow.member_count})</TabsTrigger>
          <TabsTrigger value="ai-review">AI Review</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="space-y-6">
            {grouped.map((group) => (
              <section key={group.title} data-testid={`workflow-group-${group.title}`}>
                <div className="mb-2">
                  <h2 className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                    {group.title} · {group.members.length}
                  </h2>
                  <p className="text-[11px] text-text-tertiary mt-0.5">{group.description}</p>
                </div>
                <div className="space-y-2">
                  {group.members.map((m) => (
                    <WorkflowMemberRow key={`${m.role}-${m.key}`} member={m} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="ai-review">
          <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-text-tertiary">
            Workflow-scoped AI review lands in Piece B5.
          </div>
        </TabsContent>
      </Tabs>
    </PageContainer>
  )
}
