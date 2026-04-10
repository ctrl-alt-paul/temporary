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
import { WorkflowAiReviewPanel } from './components/WorkflowAiReviewPanel'
import { WorkflowEvidenceTab } from './tabs/WorkflowEvidenceTab'
import { WorkflowValidationTab } from './tabs/WorkflowValidationTab'
import { WorkflowVersionsTab } from './tabs/WorkflowVersionsTab'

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
      {/* Back link */}
      <Link
        to={backHref}
        className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-text-tertiary hover:text-accent-cyan transition-colors mb-3 min-h-[32px]"
      >
        <ArrowLeft size={14} /> Back to Workflows
      </Link>

      {/* ─── Hero header ──────────────────────────────────────────────── */}
      <header
        data-testid="workflow-detail-header"
        className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-bg-secondary via-bg-secondary to-bg-tertiary/40 p-4 sm:p-6 mb-5 sm:mb-6"
      >
        {/* Decorative accent stripe */}
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent-cyan/40 to-transparent" />

        <div className="flex flex-col sm:flex-row sm:items-start gap-4">
          <div className="shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-bg-tertiary to-bg-tertiary/40 ring-1 ring-border/60 flex items-center justify-center">
            <span className="text-3xl sm:text-4xl leading-none">{workflow.emoji}</span>
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-start gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-semibold text-text-primary leading-tight" title={workflow.title}>
                {workflow.title}
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-text-secondary mt-1.5 leading-relaxed max-w-3xl">
              {workflow.description}
            </p>

            {/* Meta chips */}
            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              <Badge variant="info" className="capitalize">{workflow.category}</Badge>
              {workflow.department && <Badge variant="cyan" className="capitalize">{workflow.department}</Badge>}
              {workflow.task_type && <Badge variant="purple">{workflow.task_type}</Badge>}
              {workflow.missing_count > 0 && (
                <Badge variant="warning">
                  {workflow.missing_count} missing
                </Badge>
              )}
              <span className="text-[11px] text-text-tertiary ml-1">
                <span className="text-text-secondary font-medium tabular-nums">{workflow.member_count}</span> managed definitions
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* ─── Tabs ─────────────────────────────────────────────────────── */}
      <Tabs defaultValue="overview" className="space-y-4" keepMounted>
        <TabsList>
          <TabsTrigger value="overview">
            Overview <span className="ml-1 text-[10px] text-text-tertiary tabular-nums">{workflow.member_count}</span>
          </TabsTrigger>
          <TabsTrigger value="evidence">Evidence</TabsTrigger>
          <TabsTrigger value="validation">Validation</TabsTrigger>
          <TabsTrigger value="versions">Versions</TabsTrigger>
          <TabsTrigger value="ai-review">AI Review</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="space-y-6 sm:space-y-7">
            {grouped.map((group) => (
              <section key={group.title} data-testid={`workflow-group-${group.title}`}>
                <div className="flex items-baseline gap-2 mb-2.5">
                  <h2 className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                    {group.title}
                  </h2>
                  <span className="text-[11px] text-text-tertiary tabular-nums">· {group.members.length}</span>
                </div>
                <p className="text-[11px] text-text-tertiary -mt-1.5 mb-2.5 leading-relaxed max-w-3xl">{group.description}</p>
                <div className="space-y-2">
                  {group.members.map((m) => (
                    <WorkflowMemberRow key={`${m.role}-${m.key}`} member={m} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="evidence">
          <WorkflowEvidenceTab workflowId={workflow.id} />
        </TabsContent>

        <TabsContent value="validation">
          <WorkflowValidationTab workflowId={workflow.id} />
        </TabsContent>

        <TabsContent value="versions">
          <WorkflowVersionsTab workflowId={workflow.id} />
        </TabsContent>

        <TabsContent value="ai-review">
          <WorkflowAiReviewPanel workflow={workflow} />
        </TabsContent>
      </Tabs>
    </PageContainer>
  )
}
