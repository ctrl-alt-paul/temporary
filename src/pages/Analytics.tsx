/**
 * Analytics — CEO-level global analytics dashboard.
 * Shows aggregate metrics + expandable per-project reports inline.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { PageContainer } from '@/components/layout'
import { Card } from '@/components/ui'
import { ProjectReport } from '@/components/project/ProjectReport'
import {
  Loader2, BarChart3, DollarSign, Zap, Clock, Target, FolderKanban,
  ChevronDown, ExternalLink, Trophy, TrendingUp,
} from 'lucide-react'
import { cn } from '@/lib/utils'

interface ProjectSummary {
  id: string
  name: string
  stage: string
  status: string
  build_engine: string
  total_cost: number
  total_tokens: number
  total_tasks: number
  done_tasks: number
  quality_score: number
  duration_s: number
}

function formatCost(c: number): string { return c < 0.01 ? `$${c.toFixed(4)}` : `$${c.toFixed(2)}` }
function formatTokens(t: number): string { return t > 1e6 ? `${(t / 1e6).toFixed(1)}M` : t > 1e3 ? `${(t / 1e3).toFixed(0)}K` : `${t}` }
function formatDuration(s: number): string {
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.round(s / 60)}m`
  const h = Math.floor(s / 3600); const m = Math.round((s % 3600) / 60)
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

const STAGE_EMOJIS: Record<string, string> = {
  idea: '💡', brief: '📋', spec: '📐', design: '🎨', build: '🔨',
  test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈',
}

const ENGINE_ICONS: Record<string, string> = {
  openclaw: '🤖', 'claude-code': '⚡', cursor: '⚡', auto: '🔄',
}

export default function Analytics() {
  const navigate = useNavigate()
  const [expandedProject, setExpandedProject] = useState<string | null>(null)

  const analyticsQuery = useQuery({
    queryKey: ['analytics-all'],
    queryFn: async () => {
      const res = await fetch('/api/pipeline/projects')
      if (!res.ok) return []
      const data = await res.json()
      const projects = data.projects as Array<{ id: string; name: string; stage: string; status: string; build_engine: string }>

      const results: ProjectSummary[] = []
      for (const p of projects.filter(x => x.status !== 'archived')) {
        try {
          const aRes = await fetch(`/api/pipeline/projects/${p.id}/analytics`)
          if (!aRes.ok) continue
          const a = await aRes.json()
          results.push({
            id: p.id, name: p.name, stage: p.stage, status: p.status,
            build_engine: p.build_engine || 'openclaw',
            total_cost: a.summary?.total_cost || 0,
            total_tokens: (a.summary?.total_tokens_input || 0) + (a.summary?.total_tokens_output || 0),
            total_tasks: a.summary?.total_tasks || 0,
            done_tasks: a.summary?.done_tasks || 0,
            quality_score: a.summary?.quality_score || 0,
            duration_s: a.summary?.total_duration_s || 0,
          })
        } catch { /* skip */ }
      }
      return results
    },
    staleTime: 30_000,
  })

  const projects = analyticsQuery.data ?? []
  const totalCost = projects.reduce((s, p) => s + p.total_cost, 0)
  const totalTokens = projects.reduce((s, p) => s + p.total_tokens, 0)
  const totalTasks = projects.reduce((s, p) => s + p.total_tasks, 0)
  const doneTasks = projects.reduce((s, p) => s + p.done_tasks, 0)
  const totalDuration = projects.reduce((s, p) => s + p.duration_s, 0)
  const scoredProjects = projects.filter(p => p.quality_score > 0)
  const avgQuality = scoredProjects.length > 0 ? scoredProjects.reduce((s, p) => s + p.quality_score, 0) / scoredProjects.length : 0
  const completionRate = totalTasks > 0 ? doneTasks / totalTasks : 0

  return (
    <PageContainer>
      {/* Hero header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent-purple/10 border border-accent-purple/20 flex items-center justify-center">
            <BarChart3 className="w-5 h-5 text-accent-purple" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-text-primary">Analytics</h1>
            <p className="text-xs text-text-tertiary">{projects.length} active project{projects.length !== 1 ? 's' : ''} · {doneTasks} tasks completed</p>
          </div>
        </div>
      </div>

      {analyticsQuery.isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 text-accent-cyan animate-spin" />
        </div>
      ) : (
        <>
          {/* ── Global Metrics Row ── */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
            <GlowCard icon={DollarSign} label="Total Spend" value={formatCost(totalCost)} accent="amber" />
            <GlowCard icon={Zap} label="Tokens Used" value={formatTokens(totalTokens)} accent="cyan" />
            <GlowCard icon={Clock} label="Total Time" value={formatDuration(totalDuration)} accent="purple" />
            <GlowCard icon={Target} label="Completion" value={`${Math.round(completionRate * 100)}%`} accent="green" sub={`${doneTasks}/${totalTasks}`} />
            <GlowCard icon={Trophy} label="Avg Quality" value={avgQuality > 0 ? avgQuality.toFixed(1) : '—'} accent="yellow" sub={avgQuality >= 4 ? 'Excellent' : avgQuality >= 3 ? 'Good' : avgQuality > 0 ? 'Needs work' : ''} />
            <GlowCard icon={TrendingUp} label="Avg Cost/Task" value={doneTasks > 0 ? formatCost(totalCost / doneTasks) : '—'} accent="magenta" />
          </div>

          {/* ── Completion Ring + Quality Bar ── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
            <Card className="p-4 bg-bg-tertiary/60">
              <div className="flex items-center gap-4">
                <CompletionRing pct={completionRate * 100} />
                <div>
                  <p className="text-sm font-semibold text-text-primary">Task Completion</p>
                  <p className="text-xs text-text-tertiary">{doneTasks} done · {totalTasks - doneTasks} remaining</p>
                </div>
              </div>
            </Card>
            <Card className="p-4 bg-bg-tertiary/60">
              <p className="text-sm font-semibold text-text-primary mb-2">Quality Distribution</p>
              <div className="flex items-end gap-1.5" style={{ height: 48 }}>
                {[5, 4, 3, 2, 1].map(score => {
                  const count = scoredProjects.filter(p => Math.round(p.quality_score) === score).length
                  const maxCount = Math.max(1, ...([5,4,3,2,1].map(s => scoredProjects.filter(p => Math.round(p.quality_score) === s).length)))
                  const barH = count > 0 ? Math.max(6, Math.round((count / maxCount) * 40)) : 3
                  const color = score >= 4 ? 'bg-accent-green' : score >= 3 ? 'bg-accent-yellow' : 'bg-accent-red'
                  return (
                    <div key={score} className="flex-1 flex flex-col items-center justify-end gap-0.5 h-full">
                      {count > 0 && <span className="text-[9px] font-mono text-text-tertiary">{count}</span>}
                      <div className={cn('w-full rounded-t-sm', color)} style={{ height: barH, opacity: count > 0 ? 1 : 0.15 }} />
                      <span className="text-[9px] text-text-quaternary font-medium">{score}</span>
                    </div>
                  )
                })}
              </div>
            </Card>
          </div>

          {/* ── Project Cards ── */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Projects</h2>
            {projects.length === 0 && (
              <p className="text-sm text-text-tertiary text-center py-8">No projects with data yet.</p>
            )}
            {projects.map(p => {
              const isExpanded = expandedProject === p.id
              const pct = p.total_tasks > 0 ? (p.done_tasks / p.total_tasks) * 100 : 0
              return (
                <div key={p.id} className="space-y-0">
                  <Card className={cn(
                    'transition-all',
                    isExpanded && 'border-accent-purple/40 shadow-[0_0_20px_rgba(168,85,247,0.08)]',
                  )}>
                    {/* Project summary row */}
                    <div
                      className="p-4 flex items-center gap-4 cursor-pointer hover:bg-bg-hover/30 transition-colors"
                      role="button" tabIndex={0}
                      onClick={() => setExpandedProject(isExpanded ? null : p.id)}
                      onKeyDown={e => { if (e.key === 'Enter') setExpandedProject(isExpanded ? null : p.id) }}
                    >
                      {/* Stage emoji + progress ring */}
                      <div className="relative">
                        <svg className="w-12 h-12 -rotate-90" viewBox="0 0 36 36">
                          <circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="2" className="text-bg-tertiary" />
                          <circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="2"
                            strokeDasharray={`${pct} ${100 - pct}`}
                            className={pct === 100 ? 'text-accent-green' : 'text-accent-cyan'} strokeLinecap="round" />
                        </svg>
                        <span className="absolute inset-0 flex items-center justify-center text-lg">
                          {STAGE_EMOJIS[p.stage] || '📋'}
                        </span>
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-text-primary truncate">{p.name}</p>
                          <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium',
                            p.status === 'active' ? 'bg-accent-green/10 text-accent-green' :
                            p.status === 'paused' ? 'bg-accent-amber/10 text-accent-amber' :
                            'bg-bg-tertiary text-text-tertiary'
                          )}>{p.status}</span>
                          <span className="text-[9px] text-text-quaternary">{ENGINE_ICONS[p.build_engine]} {p.build_engine}</span>
                        </div>
                        <div className="flex items-center gap-4 mt-1 text-[11px] text-text-tertiary">
                          <span className="font-mono">{formatCost(p.total_cost)}</span>
                          <span className="font-mono">{formatTokens(p.total_tokens)}</span>
                          <span>{p.done_tasks}/{p.total_tasks} tasks</span>
                          {p.duration_s > 0 && <span>{formatDuration(p.duration_s)}</span>}
                          {p.quality_score > 0 && (
                            <span className={cn('font-bold',
                              p.quality_score >= 4 ? 'text-accent-green' : p.quality_score >= 3 ? 'text-accent-yellow' : 'text-accent-red'
                            )}>Q {p.quality_score.toFixed(1)}</span>
                          )}
                        </div>
                      </div>

                      {/* Expand + open */}
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={(e) => { e.stopPropagation(); navigate(`/projects/${p.id}`) }}
                          className="p-1.5 rounded-md text-text-tertiary hover:text-accent-cyan hover:bg-accent-cyan/10 transition-colors"
                          title="Open project"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <ChevronDown className={cn('w-4 h-4 text-text-tertiary transition-transform', isExpanded && 'rotate-180')} />
                      </div>
                    </div>

                    {/* Inline mini progress bar */}
                    <div className="px-4 pb-0.5">
                      <div className="h-1 bg-bg-tertiary rounded-full overflow-hidden">
                        <div className={cn('h-full rounded-full transition-all',
                          pct === 100 ? 'bg-accent-green' : 'bg-accent-cyan'
                        )} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </Card>

                  {/* Expanded inline report */}
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="border border-t-0 border-accent-purple/20 rounded-b-xl bg-bg-secondary/50 p-4">
                          <ProjectReport projectId={p.id} />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>
        </>
      )}
    </PageContainer>
  )
}

// ── Glow Card ───────────────────────────────────────────────────────────

function GlowCard({ icon: Icon, label, value, accent, sub }: {
  icon: typeof DollarSign; label: string; value: string; accent: string; sub?: string
}) {
  const colors: Record<string, { border: string; bg: string; text: string; glow: string }> = {
    amber:   { border: 'border-accent-amber/20', bg: 'bg-accent-amber/5', text: 'text-accent-amber', glow: 'shadow-[0_0_20px_rgba(245,158,11,0.08)]' },
    cyan:    { border: 'border-accent-cyan/20', bg: 'bg-accent-cyan/5', text: 'text-accent-cyan', glow: 'shadow-[0_0_20px_rgba(34,211,238,0.08)]' },
    purple:  { border: 'border-accent-purple/20', bg: 'bg-accent-purple/5', text: 'text-accent-purple', glow: 'shadow-[0_0_20px_rgba(168,85,247,0.08)]' },
    green:   { border: 'border-accent-green/20', bg: 'bg-accent-green/5', text: 'text-accent-green', glow: 'shadow-[0_0_20px_rgba(34,197,94,0.08)]' },
    yellow:  { border: 'border-accent-yellow/20', bg: 'bg-accent-yellow/5', text: 'text-accent-yellow', glow: 'shadow-[0_0_20px_rgba(234,179,8,0.08)]' },
    magenta: { border: 'border-accent-magenta/20', bg: 'bg-accent-magenta/5', text: 'text-accent-magenta', glow: 'shadow-[0_0_20px_rgba(236,72,153,0.08)]' },
  }
  const c = colors[accent] || colors.cyan
  return (
    <div className={cn('rounded-xl border p-3 space-y-1', c.border, c.bg, c.glow)}>
      <div className="flex items-center gap-1.5">
        <Icon className={cn('w-3.5 h-3.5 opacity-60', c.text)} />
        <span className={cn('text-[10px] uppercase tracking-wider opacity-60 font-medium', c.text)}>{label}</span>
      </div>
      <div className={cn('text-xl font-bold font-mono', c.text)}>{value}</div>
      {sub && <p className="text-[10px] text-text-quaternary">{sub}</p>}
    </div>
  )
}

// ── Completion Ring ─────────────────────────────────────────────────────

function CompletionRing({ pct }: { pct: number }) {
  const r = 20; const c = 2 * Math.PI * r; const offset = c - (pct / 100) * c
  const color = pct === 100 ? 'stroke-accent-green' : 'stroke-accent-cyan'
  return (
    <div className="relative w-16 h-16">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 48 48">
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="3" className="stroke-bg-tertiary" />
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="3" strokeLinecap="round"
          className={cn(color, 'transition-all duration-500')}
          strokeDasharray={c} strokeDashoffset={offset} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-sm font-bold text-text-primary font-mono">{Math.round(pct)}%</span>
      </div>
    </div>
  )
}
