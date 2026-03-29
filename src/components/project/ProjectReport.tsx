/**
 * ProjectReport — Analytics / Report for a single project.
 * DB-driven metrics (free) + optional Dex review (costs tokens).
 */
import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  getProjectAnalytics, getProjectReview, triggerDexReview,
} from '@/services/ProjectService'
import { Loader2, BarChart3, DollarSign, Zap, Clock, Target, Trophy, Bot, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { renderAssistantMarkdown } from '@/ui/markdown'

const STAGE_EMOJIS: Record<string, string> = {
  spec: '📐', design: '🎨', build: '🔨', test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈',
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  const h = Math.floor(seconds / 3600); const m = Math.round((seconds % 3600) / 60)
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

function formatCost(cost: number): string {
  return cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`
}

function ScoreBar({ score, max = 5 }: { score: number; max?: number }) {
  const pct = Math.min(100, (score / max) * 100)
  const color = score >= 4 ? 'bg-accent-green' : score >= 3 ? 'bg-accent-yellow' : 'bg-accent-red'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
        <div className={cn('h-full rounded-full transition-all', color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-mono text-text-secondary w-8 text-right">{score.toFixed(1)}</span>
    </div>
  )
}

export function ProjectReport({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient()
  const [showAssessment, setShowAssessment] = useState(false)
  const [expandedTask, setExpandedTask] = useState<string | null>(null)

  const analyticsQuery = useQuery({
    queryKey: ['project-analytics', projectId],
    queryFn: () => getProjectAnalytics(projectId),
    staleTime: 10_000,
  })
  const reviewQuery = useQuery({
    queryKey: ['project-review', projectId],
    queryFn: () => getProjectReview(projectId),
    staleTime: 30_000,
  })
  const reviewMutation = useMutation({
    mutationFn: () => triggerDexReview(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-review', projectId] })
      queryClient.invalidateQueries({ queryKey: ['project-analytics', projectId] })
    },
  })

  const analytics = analyticsQuery.data
  const review = reviewQuery.data

  if (analyticsQuery.isLoading) {
    return <div className="flex items-center justify-center py-12"><Loader2 className="w-5 h-5 text-accent-cyan animate-spin" /></div>
  }
  if (!analytics) {
    return <div className="text-center text-text-tertiary text-sm py-8">No analytics data available.</div>
  }

  const s = analytics.summary

  return (
    <div className="space-y-4">
      {/* ── Summary Cards ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <MetricCard icon={DollarSign} label="Cost" value={formatCost(s.total_cost)} accent="amber" />
        <MetricCard icon={Zap} label="Tokens" value={`${((s.total_tokens_input + s.total_tokens_output) / 1000).toFixed(0)}K`} accent="cyan" />
        <MetricCard icon={Clock} label="Duration" value={formatDuration(s.total_duration_s)} accent="purple" />
        <MetricCard icon={Target} label="Completion" value={`${(s.completion_rate * 100).toFixed(0)}%`} accent="green" />
        <MetricCard icon={Trophy} label="1st Pass" value={`${(s.first_pass_rate * 100).toFixed(0)}%`} accent="yellow" />
        <MetricCard icon={BarChart3} label="Quality" value={s.quality_score.toFixed(1)} accent="cyan" />
      </div>

      {/* ── Quality Score Bar ── */}
      <div className="rounded-lg border border-border p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-text-secondary">Quality Score</span>
          <span className={cn('text-sm font-bold font-mono',
            s.quality_score >= 4 ? 'text-accent-green' : s.quality_score >= 3 ? 'text-accent-yellow' : 'text-accent-red'
          )}>{s.quality_score.toFixed(1)} / 5.0</span>
        </div>
        <ScoreBar score={s.quality_score} />
      </div>

      {/* ── Task Timeline ── */}
      {analytics.tasks.length > 0 && <TaskTimeline tasks={analytics.tasks} />}

      {/* ── Stage Breakdown ── */}
      {analytics.stages.length > 0 && (
        <div className="rounded-lg border border-border overflow-hidden">
          <div className="px-3 py-2 bg-bg-tertiary/50 border-b border-border">
            <span className="text-xs font-semibold text-text-primary">Stage Breakdown</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-text-tertiary text-[10px] uppercase tracking-wider">
                  <th className="text-left px-3 py-1.5">Stage</th>
                  <th className="text-center px-2 py-1.5">Tasks</th>
                  <th className="text-center px-2 py-1.5">Done</th>
                  <th className="text-right px-2 py-1.5">Cost</th>
                  <th className="text-right px-2 py-1.5">Tokens</th>
                  <th className="text-right px-2 py-1.5">Avg Time</th>
                  <th className="text-right px-3 py-1.5">1st Pass</th>
                </tr>
              </thead>
              <tbody>
                {analytics.stages.map((st: any) => (
                  <tr key={st.stage} className="border-t border-border/50 hover:bg-bg-hover/30">
                    <td className="px-3 py-1.5 font-medium text-text-primary">{STAGE_EMOJIS[st.stage] || '📋'} {st.stage}</td>
                    <td className="text-center px-2 py-1.5 text-text-secondary">{st.task_count}</td>
                    <td className="text-center px-2 py-1.5">
                      <span className={st.done_count === st.task_count ? 'text-accent-green' : 'text-text-secondary'}>{st.done_count}</span>
                    </td>
                    <td className="text-right px-2 py-1.5 text-text-secondary font-mono">{formatCost(st.stage_cost)}</td>
                    <td className="text-right px-2 py-1.5 text-text-secondary font-mono">{(st.stage_tokens / 1000).toFixed(0)}K</td>
                    <td className="text-right px-2 py-1.5 text-text-secondary">{formatDuration(st.avg_duration_s)}</td>
                    <td className="text-right px-3 py-1.5 text-text-secondary">
                      {st.done_count > 0 ? `${Math.round((st.first_pass_count || 0) / st.done_count * 100)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Engine Comparison ── */}
      {analytics.engines.length > 1 && (
        <div className="rounded-lg border border-border overflow-hidden">
          <div className="px-3 py-2 bg-bg-tertiary/50 border-b border-border">
            <span className="text-xs font-semibold text-text-primary">Engine Comparison</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-text-tertiary text-[10px] uppercase tracking-wider">
                  <th className="text-left px-3 py-1.5">Engine</th>
                  <th className="text-center px-2 py-1.5">Tasks</th>
                  <th className="text-right px-2 py-1.5">Total Cost</th>
                  <th className="text-right px-2 py-1.5">Avg Cost</th>
                  <th className="text-right px-2 py-1.5">Avg Time</th>
                  <th className="text-right px-3 py-1.5">1st Pass</th>
                </tr>
              </thead>
              <tbody>
                {analytics.engines.map((eng: any) => (
                  <tr key={eng.engine} className="border-t border-border/50 hover:bg-bg-hover/30">
                    <td className="px-3 py-1.5 font-medium text-text-primary">{eng.engine}</td>
                    <td className="text-center px-2 py-1.5 text-text-secondary">{eng.task_count}</td>
                    <td className="text-right px-2 py-1.5 text-text-secondary font-mono">{formatCost(eng.total_cost)}</td>
                    <td className="text-right px-2 py-1.5 text-text-secondary font-mono">{formatCost(eng.avg_cost)}</td>
                    <td className="text-right px-2 py-1.5 text-text-secondary">{formatDuration(eng.avg_duration_s)}</td>
                    <td className="text-right px-3 py-1.5 text-text-secondary">
                      {eng.task_count > 0 && eng.first_pass_count !== undefined
                        ? `${Math.round((eng.first_pass_count / eng.task_count) * 100)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Task Details (expandable) ── */}
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="px-3 py-2 bg-bg-tertiary/50 border-b border-border">
          <span className="text-xs font-semibold text-text-primary">Task Details</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-text-tertiary text-[10px] uppercase tracking-wider">
                <th className="text-left px-3 py-1.5">Task</th>
                <th className="text-center px-2 py-1.5">Status</th>
                <th className="text-center px-2 py-1.5">Attempts</th>
                <th className="text-right px-2 py-1.5">Cost</th>
                <th className="text-right px-2 py-1.5">Tokens</th>
                <th className="text-right px-3 py-1.5">Engine</th>
              </tr>
            </thead>
            <tbody>
              {analytics.tasks.map(t => {
                const engine = t.last_session_key?.startsWith('cli:')
                  ? (t.last_session_key.includes('claude-code') ? 'CC' : 'Cursor') : 'OC'
                const isExpanded = expandedTask === t.id
                return (
                  <React.Fragment key={t.id}>
                    <tr className="border-t border-border/50 hover:bg-bg-hover/30 cursor-pointer" onClick={() => setExpandedTask(isExpanded ? null : t.id)}>
                      <td className="px-3 py-1.5">
                        <span className="text-text-primary font-medium">{t.title}</span>
                        <span className="text-text-quaternary ml-1.5">{STAGE_EMOJIS[t.stage]}</span>
                        {t.attempt_count > 1 && <span className="text-[9px] text-text-quaternary ml-1">▾</span>}
                      </td>
                      <td className="text-center px-2 py-1.5">
                        <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium',
                          t.status === 'done' ? 'bg-accent-green/10 text-accent-green' :
                          t.status === 'blocked' ? 'bg-accent-red/10 text-accent-red' :
                          'bg-accent-amber/10 text-accent-amber'
                        )}>{t.status}</span>
                      </td>
                      <td className="text-center px-2 py-1.5 text-text-secondary">{t.attempt_count}</td>
                      <td className="text-right px-2 py-1.5 text-text-secondary font-mono">{t.task_cost ? formatCost(t.task_cost) : '—'}</td>
                      <td className="text-right px-2 py-1.5 text-text-secondary font-mono">{t.task_tokens ? `${(t.task_tokens / 1000).toFixed(0)}K` : '—'}</td>
                      <td className="text-right px-3 py-1.5 text-text-tertiary">{engine}</td>
                    </tr>
                    {isExpanded && <AttemptRows taskId={t.id} />}
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Dex Review ── */}
      <div className="rounded-lg border border-accent-cyan/20 bg-accent-cyan/5 p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-accent-cyan" />
            <span className="text-sm font-semibold text-text-primary">Dex Review</span>
          </div>
          <button onClick={() => reviewMutation.mutate()} disabled={reviewMutation.isPending}
            className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-all',
              reviewMutation.isPending ? 'border-border bg-bg-tertiary text-text-tertiary cursor-wait'
                : 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20'
            )}>
            {reviewMutation.isPending ? <><Loader2 className="w-3 h-3 animate-spin" /> Reviewing...</>
              : review ? <><RefreshCw className="w-3 h-3" /> Re-run Review</>
              : <><Bot className="w-3 h-3" /> Ask Dex to Review</>}
          </button>
        </div>
        {reviewMutation.isError && <p className="text-xs text-accent-red">Review failed: {(reviewMutation.error as Error).message}</p>}
        {review && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            {review.scorecard.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-text-tertiary text-[10px] uppercase tracking-wider">
                    <th className="text-left px-2 py-1">Task</th><th className="text-center px-2 py-1">Engine</th>
                    <th className="text-center px-2 py-1">Score</th><th className="text-left px-2 py-1">Notes</th>
                  </tr></thead>
                  <tbody>
                    {review.scorecard.map((sc, i) => (
                      <tr key={i} className="border-t border-border/30">
                        <td className="px-2 py-1 text-text-primary font-medium">{sc.task}</td>
                        <td className="text-center px-2 py-1 text-text-secondary">{sc.engine}</td>
                        <td className="text-center px-2 py-1">
                          <span className={cn('font-mono font-bold',
                            sc.score >= 4 ? 'text-accent-green' : sc.score >= 3 ? 'text-accent-yellow' : 'text-accent-red'
                          )}>{sc.score}</span>
                        </td>
                        <td className="px-2 py-1 text-text-tertiary">{sc.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {review.summary?.overall_score && (
              <div className="flex items-center gap-3">
                <span className="text-xs text-text-secondary">Overall:</span>
                <ScoreBar score={review.summary.overall_score} />
              </div>
            )}
            {review.summary?.top_issues?.length > 0 && (
              <div>
                <span className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Issues</span>
                <ul className="mt-1 space-y-0.5">
                  {review.summary.top_issues.map((issue, i) => (
                    <li key={i} className="text-xs text-accent-red/80 pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-accent-red">{issue}</li>
                  ))}
                </ul>
              </div>
            )}
            {review.summary?.recommendations?.length > 0 && (
              <div>
                <span className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Recommendations</span>
                <ul className="mt-1 space-y-0.5">
                  {review.summary.recommendations.map((rec, i) => (
                    <li key={i} className="text-xs text-accent-cyan/80 pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-accent-cyan">{rec}</li>
                  ))}
                </ul>
              </div>
            )}
            {review.assessment && (
              <div>
                <button onClick={() => setShowAssessment(!showAssessment)} className="text-[11px] text-accent-cyan hover:underline">
                  {showAssessment ? 'Hide' : 'Show'} full assessment
                </button>
                {showAssessment && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
                    className="mt-2 prose prose-invert prose-sm max-w-none text-xs text-text-secondary leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(review.assessment) }}
                  />
                )}
              </div>
            )}
            <p className="text-[10px] text-text-quaternary">Reviewed by Dex on {new Date(review.created_at).toLocaleString()}</p>
          </motion.div>
        )}
      </div>
    </div>
  )
}

// ── Task Timeline ───────────────────────────────────────────────────────

function TaskTimeline({ tasks }: { tasks: Array<{ id: string; title: string; stage: string; status: string; started_at: string | null; completed_at: string | null; attempt_count: number }> }) {
  const withTimes = tasks.filter(t => t.started_at)
  if (withTimes.length === 0) return null

  const allStarts = withTimes.map(t => new Date(t.started_at!).getTime())
  const allEnds = withTimes.map(t => t.completed_at ? new Date(t.completed_at).getTime() : Date.now())
  const minTime = Math.min(...allStarts)
  const maxTime = Math.max(...allEnds)
  const range = maxTime - minTime || 1

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <div className="px-3 py-2 bg-bg-tertiary/50 border-b border-border">
        <span className="text-xs font-semibold text-text-primary">Task Timeline</span>
      </div>
      <div className="px-3 py-2 space-y-1">
        {withTimes.map(t => {
          const start = new Date(t.started_at!).getTime()
          const end = t.completed_at ? new Date(t.completed_at).getTime() : Date.now()
          const left = ((start - minTime) / range) * 100
          const width = Math.max(2, ((end - start) / range) * 100)
          const color = t.status === 'done' ? 'bg-accent-green' : t.status === 'blocked' ? 'bg-accent-red' : 'bg-accent-amber'

          return (
            <div key={t.id} className="flex items-center gap-2">
              <span className="text-[10px] text-text-tertiary w-32 truncate shrink-0" title={t.title}>
                {STAGE_EMOJIS[t.stage]} {t.title}
              </span>
              <div className="flex-1 h-4 bg-bg-tertiary rounded-sm relative overflow-hidden">
                <div
                  className={cn('absolute h-full rounded-sm transition-all', color)}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  title={`${formatDuration(Math.round((end - start) / 1000))}`}
                />
                {/* Attempt dots */}
                {t.attempt_count > 1 && Array.from({ length: t.attempt_count - 1 }).map((_, i) => (
                  <div key={i} className="absolute w-1 h-1 rounded-full bg-accent-yellow top-1.5"
                    style={{ left: `${left + (width / t.attempt_count) * (i + 1)}%` }} />
                ))}
              </div>
            </div>
          )
        })}
        {/* Time axis labels */}
        <div className="flex items-center gap-2 mt-1">
          <div className="w-32 shrink-0" />
          <div className="flex-1 flex justify-between text-[9px] text-text-quaternary font-mono">
            <span>{new Date(minTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            <span>{formatDuration(Math.round(range / 1000))}</span>
            <span>{new Date(maxTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Attempt Rows ────────────────────────────────────────────────────────

function AttemptRows({ taskId }: { taskId: string }) {
  const attemptsQuery = useQuery({
    queryKey: ['task-attempts-report', taskId],
    queryFn: async () => { const r = await fetch(`/api/tasks/${taskId}/attempts`); return r.ok ? r.json() : { attempts: [] } },
    staleTime: 30_000,
  })
  const attempts = attemptsQuery.data?.attempts ?? []
  if (attemptsQuery.isLoading) return <tr><td colSpan={6} className="px-6 py-1 text-[10px] text-text-quaternary">Loading...</td></tr>
  if (attempts.length === 0) return null
  return (
    <>
      {attempts.map((a: any) => {
        const dur = a.started_at && a.completed_at ? Math.round((new Date(a.completed_at).getTime() - new Date(a.started_at).getTime()) / 1000) : 0
        const eng = a.session_key?.startsWith('cli:') ? (a.session_key.includes('claude-code') ? 'CC' : 'Cursor') : 'OC'
        return (
          <tr key={a.id} className="bg-bg-primary/30">
            <td className="px-6 py-1 text-[10px] text-text-tertiary">
              Attempt {a.attempt}
              {a.status === 'completed' && <span className="text-accent-green ml-1">✓</span>}
              {a.status === 'failed' && <span className="text-accent-red ml-1">✗</span>}
            </td>
            <td className="text-center px-2 py-1 text-[10px] text-text-quaternary">{a.status}</td>
            <td className="text-center px-2 py-1 text-[10px] text-text-quaternary">{a.model_used || '—'}</td>
            <td className="text-right px-2 py-1 text-[10px] text-text-quaternary font-mono">{a.cost_usd ? formatCost(a.cost_usd) : '—'}</td>
            <td className="text-right px-2 py-1 text-[10px] text-text-quaternary font-mono">{a.tokens_output ? `${(a.tokens_output / 1000).toFixed(0)}K` : '—'}</td>
            <td className="text-right px-3 py-1 text-[10px] text-text-quaternary">{eng} {dur > 0 ? formatDuration(dur) : ''}</td>
          </tr>
        )
      })}
    </>
  )
}

// ── Metric Card ─────────────────────────────────────────────────────────

function MetricCard({ icon: Icon, label, value, accent }: {
  icon: typeof DollarSign; label: string; value: string; accent: string
}) {
  const colorMap: Record<string, string> = {
    amber: 'text-accent-amber border-accent-amber/20 bg-accent-amber/5',
    cyan: 'text-accent-cyan border-accent-cyan/20 bg-accent-cyan/5',
    purple: 'text-accent-purple border-accent-purple/20 bg-accent-purple/5',
    green: 'text-accent-green border-accent-green/20 bg-accent-green/5',
    yellow: 'text-accent-yellow border-accent-yellow/20 bg-accent-yellow/5',
  }
  return (
    <div className={cn('rounded-lg border p-2.5 space-y-1', colorMap[accent] || colorMap.cyan)}>
      <div className="flex items-center gap-1">
        <Icon className="w-3 h-3 opacity-60" /><span className="text-[10px] uppercase tracking-wider opacity-60">{label}</span>
      </div>
      <div className="text-lg font-bold font-mono">{value}</div>
    </div>
  )
}
