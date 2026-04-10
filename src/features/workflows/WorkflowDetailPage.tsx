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
import type { OsWorkflowMemberRole } from '@/services/OsWorkflowService'
import { WorkflowMemberRow } from './components/WorkflowMemberRow'
import { WorkflowAiReviewPanel } from './components/WorkflowAiReviewPanel'
import { WorkflowEvidenceTab } from './tabs/WorkflowEvidenceTab'
import { WorkflowValidationTab } from './tabs/WorkflowValidationTab'
import { WorkflowVersionsTab } from './tabs/WorkflowVersionsTab'
import { cn } from '@/lib/utils'

// Execution flow steps — ordered as the runtime processes them.
// Each step maps roles to a pipeline stage so the overview shows
// how files flow through the system rather than a flat member list.
const FLOW_STEPS: Array<{
  step: number
  title: string
  roles: OsWorkflowMemberRole[]
  phase: string
  description: string
  accent: string
}> = [
  {
    step: 1, title: 'Prompt assembly', roles: ['task_prompt', 'cli_prompt'],
    phase: 'BUILD', accent: 'text-accent-cyan',
    description: 'System + CLI prompts frame the LLM call. The prompt builder selects one based on engine type.',
  },
  {
    step: 2, title: 'Primary playbook', roles: ['primary'],
    phase: 'BUILD', accent: 'text-accent-green',
    description: 'The task-type-specific playbook injected into the prompt — this is the main instruction set.',
  },
  {
    step: 3, title: 'Shared common', roles: ['shared_common'],
    phase: 'BUILD', accent: 'text-accent-cyan',
    description: 'Department-wide playbook appended to every task in this department.',
  },
  {
    step: 4, title: 'Runtime modules', roles: ['runtime_module'],
    phase: 'BUILD', accent: 'text-accent-purple',
    description: 'Conditionally included based on the project\'s runtime type (static vs service).',
  },
  {
    step: 5, title: 'Agent execution + parser contracts', roles: ['parser_contract'],
    phase: 'EXECUTE', accent: 'text-accent-yellow',
    description: 'The agent runs. It must emit these markers so the runtime can parse its intent.',
  },
  {
    step: 6, title: 'Post-execution validation', roles: ['cross_cutting_validation'],
    phase: 'VALIDATE', accent: 'text-accent-amber',
    description: 'After completion, these validations run server-side to check the agent\'s output.',
  },
  {
    step: 7, title: 'Governance & other', roles: ['governance', 'member'],
    phase: 'META', accent: 'text-text-tertiary',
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

  const flowSteps = useMemo(() => {
    if (!workflow) return []
    return FLOW_STEPS
      .map((s) => ({
        ...s,
        members: workflow.members.filter((m) => s.roles.includes(m.role)),
      }))
      .filter((s) => s.members.length > 0)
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

            {/* Connections to other workflows */}
            {(workflow.connections?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="text-[10px] text-text-tertiary">Connected to:</span>
                {workflow.connections.map((c: string) => (
                  <Link key={c} to={`/workflows/${c}`}
                    className="text-[10px] text-accent-cyan hover:underline bg-accent-cyan/10 px-1.5 py-0.5 rounded">
                    {c}
                  </Link>
                ))}
              </div>
            )}

            {/* Execution flow */}
            {workflow.execution_flow && (
              <div className="mt-3 p-3 rounded-lg bg-bg-tertiary/50 border border-border/40">
                <p className="text-[10px] text-text-tertiary uppercase tracking-wide mb-1 font-medium">Execution flow</p>
                <p className="text-[11px] text-text-secondary leading-relaxed">{workflow.execution_flow}</p>
              </div>
            )}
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
          <div className="relative">
            {flowSteps.map((step, i) => {
              const isLast = i === flowSteps.length - 1
              return (
                <div key={step.title} className="relative flex gap-4" data-testid={`workflow-flow-${step.step}`}>
                  {/* Vertical connector line + step number */}
                  <div className="flex flex-col items-center shrink-0 w-8">
                    <div className={cn(
                      'w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold border z-10',
                      'bg-bg-secondary',
                      step.phase === 'BUILD' ? 'border-accent-cyan/40 text-accent-cyan'
                      : step.phase === 'EXECUTE' ? 'border-accent-yellow/40 text-accent-yellow'
                      : step.phase === 'VALIDATE' ? 'border-accent-amber/40 text-accent-amber'
                      : 'border-border text-text-tertiary',
                    )}>
                      {step.step}
                    </div>
                    {!isLast && (
                      <div className="w-px flex-1 bg-border/40 min-h-[16px]" />
                    )}
                  </div>

                  {/* Step content */}
                  <div className="flex-1 min-w-0 pb-6">
                    <div className="flex items-center gap-2 mb-1">
                      <h2 className={cn('text-xs font-semibold', step.accent)}>{step.title}</h2>
                      <Badge variant="default" className="text-[9px] uppercase tracking-wider">{step.phase}</Badge>
                      <span className="text-[10px] text-text-tertiary tabular-nums">· {step.members.length} file{step.members.length !== 1 ? 's' : ''}</span>
                    </div>
                    <p className="text-[11px] text-text-tertiary leading-relaxed max-w-2xl mb-2.5">{step.description}</p>
                    <MemberList members={step.members} />
                  </div>
                </div>
              )
            })}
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

// ─── Member list with alternative grouping ───────────────────────────────

import type { OsWorkflowMember } from '@/services/OsWorkflowService'
import { GitBranch } from 'lucide-react'

/** Renders members grouped by variant_group. Members without a group render normally.
 *  Members sharing a variant_group render as a branching alternative block. */
function MemberList({ members }: { members: OsWorkflowMember[] }) {
  // Separate into ungrouped and grouped
  const ungrouped: OsWorkflowMember[] = []
  const groups = new Map<string, OsWorkflowMember[]>()

  for (const m of members) {
    if (m.variant_group) {
      if (!groups.has(m.variant_group)) groups.set(m.variant_group, [])
      groups.get(m.variant_group)!.push(m)
    } else {
      ungrouped.push(m)
    }
  }

  // Build render order: ungrouped items at their original position,
  // variant groups inserted at the position of their first member
  type RenderItem = { type: 'single'; member: OsWorkflowMember } | { type: 'group'; groupId: string; members: OsWorkflowMember[] }
  const items: RenderItem[] = []
  const renderedGroups = new Set<string>()

  for (const m of members) {
    if (!m.variant_group) {
      items.push({ type: 'single', member: m })
    } else if (!renderedGroups.has(m.variant_group)) {
      renderedGroups.add(m.variant_group)
      items.push({ type: 'group', groupId: m.variant_group, members: groups.get(m.variant_group)! })
    }
  }

  return (
    <div className="space-y-2">
      {items.map((item) => {
        if (item.type === 'single') {
          return <WorkflowMemberRow key={`${item.member.role}-${item.member.key}`} member={item.member} />
        }
        // Variant group — show as alternatives with clear branching
        return (
          <div key={item.groupId} className="rounded-xl border border-dashed border-accent-purple/30 bg-accent-purple/5 overflow-hidden">
            <div className="flex items-center gap-1.5 px-3 py-2 text-[10px] text-accent-purple font-medium border-b border-accent-purple/20">
              <GitBranch size={12} />
              One of — selected at runtime
            </div>
            <div className="divide-y divide-accent-purple/10">
              {item.members.map((m) => (
                <div key={`${m.role}-${m.key}`} className="px-3 py-2">
                  <div className="text-[10px] text-accent-purple/80 font-medium mb-1.5">
                    {m.condition ?? m.runtime ?? m.role}
                  </div>
                  <WorkflowMemberRow member={m} />
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
