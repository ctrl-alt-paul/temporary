/**
 * CEODashboard — CEO command centre with stats, approvals, gates, and activity feed.
 * @module components/dashboard/CEODashboard
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle, CheckCircle2, Inbox, Lightbulb, FolderKanban, TrendingUp,
  Activity, MessageSquare, FileText, ArrowRight,
} from 'lucide-react'
import { Card, CardHeader, CardContent, CardTitle, Badge, CardSkeleton } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import { formatDate, formatTimeShort } from '@/services/dateTimeFormat'
import { formatTokens } from '@/lib/format'
import { getDashboardStats, getPendingApprovals, getPendingProposals, getRecentActivity } from '@/services/ProjectService'
import { getPendingGates, approveGate, rejectGate } from '@/services/TaskService'
import { approveBrief } from '@/services/IdeasService'
import { CalendarWidget } from './CalendarWidget'

/**
 * Self-contained CEO dashboard with stats cards, pending approvals,
 * pending gate advances, and recent activity feed.
 */
export function CEODashboard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const statsQuery = useQuery({ queryKey: ['dashboard-stats'], queryFn: getDashboardStats, refetchInterval: 30000 })
  const approvalsQuery = useQuery({ queryKey: ['dashboard-approvals'], queryFn: getPendingApprovals, refetchInterval: 15000 })
  const activityQuery = useQuery({ queryKey: ['dashboard-activity'], queryFn: getRecentActivity, refetchInterval: 30000 })
  const gatesQuery = useQuery({ queryKey: ['dashboard-gates'], queryFn: getPendingGates, refetchInterval: 15000 })
  const proposalsQuery = useQuery({ queryKey: ['dashboard-proposals'], queryFn: getPendingProposals, refetchInterval: 15000 })

  const stats = statsQuery.data
  const approvals = approvalsQuery.data ?? []
  const activity = activityQuery.data ?? []
  const pendingGates = gatesQuery.data ?? []
  const pendingProposals = proposalsQuery.data ?? []

  const handleApproveBrief = async (briefId: string) => {
    try {
      const { projectId } = await approveBrief(briefId)
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-approvals'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-activity'] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      if (projectId) navigate(`/projects/${projectId}`)
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const handleApproveGate = async (projectId: string) => {
    try {
      await approveGate(projectId, '')
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-gates'] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      navigate(`/projects/${projectId}`)
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const handleRejectGate = async (projectId: string) => {
    const reason = prompt('Rejection reason (required):')
    if (!reason || reason.trim().length < 5) {
      alert('Rejection requires feedback (min 5 characters)')
      return
    }
    try {
      await rejectGate(projectId, reason)
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-gates'] })
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const isLoading = statsQuery.isLoading

  return (
    <div className="space-y-6">
      {/* Stat cards */}
      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
        </div>
      ) : stats ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-4 cursor-pointer hover:border-accent-cyan/40 transition-colors" onClick={() => navigate('/projects')}>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-accent-cyan/20 rounded-lg"><FolderKanban className="w-5 h-5 text-accent-cyan" /></div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{stats.activeProjects}</p>
                <p className="text-xs text-text-tertiary">Active Projects</p>
              </div>
            </div>
            {stats.totalProjects > stats.activeProjects && (
              <p className="text-xs text-text-tertiary">{stats.totalProjects} total</p>
            )}
          </Card>

          <Card className="p-4 cursor-pointer hover:border-accent-red/40 transition-colors" onClick={() => document.getElementById('approvals-section')?.scrollIntoView({ behavior: 'smooth' })}>
            <div className="flex items-center gap-3 mb-2">
              <div className={`p-2 rounded-lg ${stats.pendingApprovals > 0 ? 'bg-accent-red/20' : 'bg-accent-green/20'}`}>
                <CheckCircle2 className={`w-5 h-5 ${stats.pendingApprovals > 0 ? 'text-accent-red' : 'text-accent-green'}`} />
              </div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{stats.pendingApprovals}</p>
                <p className="text-xs text-text-tertiary">Pending Approvals</p>
              </div>
            </div>
            {stats.pendingApprovals > 0 && (
              <p className="text-xs text-accent-red font-medium">Needs your attention</p>
            )}
          </Card>

          <Card className="p-4 cursor-pointer hover:border-accent-yellow/40 transition-colors" onClick={() => navigate('/ideas')}>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-accent-yellow/20 rounded-lg"><Lightbulb className="w-5 h-5 text-accent-yellow" /></div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{stats.exploringIdeas}</p>
                <p className="text-xs text-text-tertiary">Ideas Exploring</p>
              </div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-accent-purple/20 rounded-lg"><TrendingUp className="w-5 h-5 text-accent-purple" /></div>
              <div>
                <p className="text-2xl font-semibold text-text-primary">{formatTokens(stats.tokenSpent)}</p>
                <p className="text-xs text-text-tertiary">Tokens Spent</p>
              </div>
            </div>
            {stats.tokenBudget > 0 && (
              <div className="mt-2">
                <div className="flex justify-between text-xs text-text-tertiary mb-1">
                  <span>Budget</span>
                  <span>{formatTokens(stats.tokenBudget)}</span>
                </div>
                <div className="h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
                  <div
                    className="h-full bg-accent-purple rounded-full transition-all"
                    style={{ width: `${Math.min(100, (stats.tokenSpent / stats.tokenBudget) * 100)}%` }}
                  />
                </div>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Calendar widget */}
      <CalendarWidget />

      {/* Pending approvals */}
      <div id="approvals-section">
        {approvals.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-accent-red">
                <AlertCircle className="w-4 h-4" />
                Pending Approvals ({approvals.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border">
              {approvals.map(approval => (
                <div key={approval.id} className="px-4 py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <FileText className="w-4 h-4 text-accent-cyan shrink-0" />
                        <span className="font-medium text-text-primary text-sm">{approval.ideaName}</span>
                        <Badge variant="purple" className="text-[10px]">Brief v{approval.version}</Badge>
                      </div>
                      {approval.content.description && (
                        <p className="text-xs text-text-secondary mt-1 line-clamp-2">{approval.content.description}</p>
                      )}
                      <div className="flex flex-wrap gap-3 mt-2 text-[10px] text-text-tertiary">
                        <span>{approval.content.features?.must?.length ?? 0} must-have features</span>
                        <span>{approval.content.completionPct}% canvas complete</span>
                        <span>Generated {formatDate(approval.createdAt)}</span>
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => navigate(`/ideas`)}>
                        Review
                      </Button>
                      <Button variant="primary" size="sm" onClick={() => handleApproveBrief(approval.id)}>
                        Approve
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : pendingGates.length === 0 ? (
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-accent-green/20 rounded-lg">
                <CheckCircle2 className="w-5 h-5 text-accent-green" />
              </div>
              <div>
                <p className="text-sm font-medium text-text-primary">No Pending Approvals</p>
                <p className="text-xs text-text-tertiary">All clear — nothing waiting on you</p>
              </div>
            </div>
          </Card>
        ) : null}

        {/* Pending gate advances */}
        {pendingGates.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-accent-yellow">
                <Activity className="w-4 h-4" />
                Stage Advance Requests ({pendingGates.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border">
              {pendingGates.map((gate: any) => (
                <div key={gate.id} className="px-4 py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-text-primary text-sm">{gate.projectName}</p>
                      <p className="text-xs text-text-secondary mt-1">{gate.message}</p>
                      <div className="flex flex-wrap gap-3 mt-2 text-[10px] text-text-tertiary">
                        {gate.gateName && <span>Gate: {gate.gateName}</span>}
                        <span>Requested {formatDate(gate.createdAt)}</span>
                        {gate.override && <span className="text-accent-yellow">⚠ Override requested</span>}
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => handleRejectGate(gate.projectId)}>
                        Reject
                      </Button>
                      <Button variant="primary" size="sm" onClick={() => handleApproveGate(gate.projectId)}>
                        Approve
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>


      {/* Pending proposals */}
      {pendingProposals.length > 0 && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-accent-cyan">
              <Inbox className="w-4 h-4" />
              Pending Proposals ({pendingProposals.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 divide-y divide-border">
            {pendingProposals.map((proposal: any) => (
              <div key={proposal.id} className="px-4 py-4 cursor-pointer hover:bg-bg-tertiary/30 transition-colors" onClick={() => navigate('/proposals')}>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`w-2 h-2 rounded-full ${proposal.signalStrength === 'strong' ? 'bg-accent-green' : proposal.signalStrength === 'moderate' ? 'bg-accent-amber' : 'bg-text-tertiary'}`} />
                      <span className="font-medium text-text-primary text-sm">{proposal.title}</span>
                      <Badge variant={proposal.proposalType === 'new_product' ? 'cyan' : proposal.proposalType === 'feature' ? 'purple' : 'info'} className="text-[10px]">{proposal.proposalType.replace('_', ' ')}</Badge>
                    </div>
                    <p className="text-xs text-text-secondary mt-1 line-clamp-2">{proposal.summary}</p>
                    <div className="flex flex-wrap gap-3 mt-2 text-[10px] text-text-tertiary">
                      <span>{proposal.source}</span>
                      <span>{formatDate(proposal.createdAt)}</span>
                    </div>
                  </div>
                  <Button variant="primary" size="sm" onClick={(e: React.MouseEvent) => { e.stopPropagation(); navigate('/proposals') }}>
                    Review
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

            {/* Activity feed */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="w-4 h-4" />
            Recent Activity
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {activityQuery.isLoading ? (
            <div className="p-4 text-sm text-text-tertiary">Loading…</div>
          ) : activity.length === 0 ? (
            <div className="p-4 text-sm text-text-tertiary">No activity yet. Start an idea in the Ideas Lab!</div>
          ) : (
            <div className="divide-y divide-border max-h-[28rem] overflow-auto">
              {activity.map(item => (
                <div key={item.id} className="px-4 py-3 flex items-start gap-3 hover:bg-bg-tertiary/30 transition-colors">
                  <div className="mt-0.5 shrink-0">
                    {item.type === 'idea_message' ? (
                      <MessageSquare className={`w-4 h-4 ${item.role === 'assistant' ? 'text-accent-cyan' : 'text-text-tertiary'}`} />
                    ) : item.type === 'brief' ? (
                      <FileText className="w-4 h-4 text-accent-purple" />
                    ) : (
                      <FolderKanban className="w-4 h-4 text-accent-green" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-text-primary">
                        {item.type === 'idea_message' ? (item.role === 'user' ? 'CEO' : 'Dex') : 'System'}
                      </span>
                      {item.ideaName && (
                        <>
                          <ArrowRight className="w-3 h-3 text-text-tertiary" />
                          <span className="text-accent-cyan">{item.ideaName}</span>
                        </>
                      )}
                      <span className="text-text-tertiary ml-auto shrink-0">
                        {formatTimeShort(item.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">{item.content}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
