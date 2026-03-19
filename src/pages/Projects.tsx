import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge, Button } from '@/components/ui'
import {
  FolderKanban, Play, Square, RefreshCw, ChevronDown, ChevronRight,
  GitBranch, ExternalLink, Terminal, Loader2, AlertCircle, WifiOff,
  GitPullRequest, Clock, FileWarning, ArrowDownToLine,
} from 'lucide-react'

// ---- Types ----

interface Port {
  label: string
  port: number
}

interface PR {
  number: number
  title: string
  url: string
}

interface GitStatus {
  branch: string | null
  lastCommitHash: string | null
  lastCommitMessage: string | null
  lastCommitAge: string | null
  uncommitted: number
  behindBy: number
  aheadBy: number
  openPRs: PR[]
  error: string | null
}

interface Project {
  id: string
  name: string
  description: string
  tech: string[]
  service: string
  ports: Port[]
  location: string
  repo: string | null
  state: 'running' | 'stopped' | 'failed' | 'not-installed' | 'unknown'
  git?: GitStatus
}

// ---- API ----

async function fetchProjects(): Promise<{ projects: Project[] }> {
  const res = await fetch('/api/projects')
  if (!res.ok) throw new Error('Failed to load projects')
  return res.json()
}

async function fetchProjectLogs(id: string): Promise<{ logs: string }> {
  const res = await fetch(`/api/projects/${id}/logs`)
  if (!res.ok) throw new Error('Failed to load logs')
  return res.json()
}

async function serviceAction(id: string, action: 'start' | 'stop' | 'restart'): Promise<{ ok: boolean; state: string }> {
  const res = await fetch(`/api/projects/${id}/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || 'Action failed')
  }
  return res.json()
}

// ---- Helpers ----

function StateIndicator({ state }: { state: Project['state'] }) {
  const map: Record<Project['state'], { colour: string; label: string; pulse: boolean }> = {
    running:         { colour: 'bg-accent-green',  label: 'Running',       pulse: true },
    stopped:         { colour: 'bg-text-tertiary',  label: 'Stopped',       pulse: false },
    failed:          { colour: 'bg-accent-red',     label: 'Failed',        pulse: false },
    'not-installed': { colour: 'bg-accent-yellow',  label: 'Not installed', pulse: false },
    unknown:         { colour: 'bg-accent-yellow',  label: 'Unknown',       pulse: false },
  }
  const { colour, label, pulse } = map[state] ?? map.unknown
  return (
    <span className="flex items-center gap-2">
      <span className={`inline-block w-2.5 h-2.5 rounded-full ${colour} ${pulse ? 'animate-pulse' : ''}`} />
      <span className="text-sm font-medium text-text-primary">{label}</span>
    </span>
  )
}

function StateBadge({ state }: { state: Project['state'] }) {
  const map: Record<Project['state'], 'success' | 'error' | 'warning' | 'default'> = {
    running: 'success', stopped: 'default', failed: 'error',
    'not-installed': 'warning', unknown: 'warning',
  }
  return <Badge variant={map[state] ?? 'default'}>{state === 'not-installed' ? 'Not installed' : state.charAt(0).toUpperCase() + state.slice(1)}</Badge>
}

// ---- Logs panel ----

function LogsPanel({ projectId }: { projectId: string }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['project-logs', projectId],
    queryFn: () => fetchProjectLogs(projectId),
    staleTime: 10000,
  })

  return (
    <div className="border-t border-border pt-4">
      <div className="flex items-center justify-between mb-2">
        <span className="flex items-center gap-2 text-xs font-medium text-text-secondary uppercase tracking-wide">
          <Terminal className="w-3.5 h-3.5" />
          Service logs
        </span>
        <Button variant="ghost" size="sm" onClick={() => refetch()}>
          <RefreshCw className="w-3 h-3" />
        </Button>
      </div>
      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-text-tertiary py-2">
          <Loader2 className="w-3 h-3 animate-spin" /> Loading...
        </div>
      ) : error ? (
        <div className="flex items-center gap-2 text-xs text-accent-red">
          <AlertCircle className="w-3 h-3" /> Failed to load logs
        </div>
      ) : (
        <pre className="text-xs font-mono text-text-secondary bg-bg-tertiary rounded-lg p-3 max-h-52 overflow-auto whitespace-pre-wrap break-words leading-relaxed">
          {data?.logs || 'No logs available'}
        </pre>
      )}
    </div>
  )
}

// ---- Project card ----

function ProjectCard({ project }: { project: Project }) {
  const [logsOpen, setLogsOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: ({ action }: { action: 'start' | 'stop' | 'restart' }) =>
      serviceAction(project.id, action),
    onSuccess: () => {
      setActionError(null)
      queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
    onError: (err: Error) => setActionError(err.message),
  })

  const isRunning = project.state === 'running'
  const isNotInstalled = project.state === 'not-installed'
  const isPending = mutation.isPending
  const git = project.git

  return (
    <Card className="flex flex-col">
      <CardContent className="pt-5 pb-4 flex flex-col gap-5">

        {/* Header row */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-bg-tertiary rounded-xl shrink-0">
              <FolderKanban className="w-5 h-5 text-text-secondary" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-text-primary truncate">{project.name}</h3>
              <p className="text-xs text-text-tertiary mt-0.5">{project.description}</p>
            </div>
          </div>
          <StateBadge state={project.state} />
        </div>

        {/* Two-column info grid */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm border border-border rounded-lg p-4 bg-bg-tertiary/40">

          {/* Service status */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Service</p>
            <StateIndicator state={project.state} />
            <p className="text-xs text-text-tertiary mt-1 font-mono">{project.service}</p>
          </div>

          {/* Ports */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Ports</p>
            {project.ports.length > 0 ? (
              <div className="flex flex-col gap-1">
                {project.ports.map(p => (
                  <a
                    key={p.port}
                    href={`http://localhost:${p.port}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 text-xs text-accent-cyan hover:underline"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    {p.label} — port {p.port}
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-xs text-text-tertiary">—</p>
            )}
          </div>

          {/* Branch */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Branch</p>
            {git?.branch ? (
              <div className="flex flex-col gap-1">
                <span className="inline-flex items-center gap-1.5 text-xs text-text-primary">
                  <GitBranch className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                  <span className="font-mono">{git.branch}</span>
                </span>
                {(git.behindBy ?? 0) > 0 && (
                  <span className="flex items-center gap-1 text-xs text-accent-yellow">
                    <ArrowDownToLine className="w-3 h-3 shrink-0" />
                    {git.behindBy} commit{git.behindBy !== 1 ? 's' : ''} behind main
                  </span>
                )}
                {(git.aheadBy ?? 0) > 0 && (
                  <span className="flex items-center gap-1 text-xs text-accent-cyan">
                    <ArrowDownToLine className="w-3 h-3 shrink-0 rotate-180" />
                    {git.aheadBy} commit{git.aheadBy !== 1 ? 's' : ''} ahead of main
                  </span>
                )}
                {(git.behindBy ?? 0) === 0 && (git.aheadBy ?? 0) === 0 && (
                  <span className="text-xs text-accent-green">Up to date with main</span>
                )}
              </div>
            ) : (
              <p className="text-xs text-text-tertiary">—</p>
            )}
          </div>

          {/* Last commit */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Last commit</p>
            {git?.lastCommitHash ? (
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-mono text-accent-cyan">{git.lastCommitHash}</span>
                {git.lastCommitMessage && (
                  <span className="text-xs text-text-secondary truncate" title={git.lastCommitMessage}>
                    {git.lastCommitMessage}
                  </span>
                )}
                {git.lastCommitAge && (
                  <span className="flex items-center gap-1 text-xs text-text-tertiary">
                    <Clock className="w-3 h-3" />{git.lastCommitAge}
                  </span>
                )}
              </div>
            ) : (
              <p className="text-xs text-text-tertiary">—</p>
            )}
          </div>

          {/* Uncommitted changes */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Uncommitted</p>
            {(git?.uncommitted ?? 0) > 0 ? (
              <span className="flex items-center gap-1.5 text-xs text-accent-yellow">
                <FileWarning className="w-3.5 h-3.5 shrink-0" />
                {git!.uncommitted} file{git!.uncommitted !== 1 ? 's' : ''} changed
              </span>
            ) : (
              <span className="text-xs text-accent-green">Clean</span>
            )}
          </div>

          {/* Open PRs */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Open PRs</p>
            {git?.openPRs && git.openPRs.length > 0 ? (
              <div className="flex flex-col gap-1">
                {git.openPRs.map(pr => (
                  <a
                    key={pr.number}
                    href={pr.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 text-xs text-accent-cyan hover:underline truncate"
                    title={pr.title}
                  >
                    <GitPullRequest className="w-3 h-3 shrink-0" />
                    #{pr.number} {pr.title}
                  </a>
                ))}
              </div>
            ) : (
              <span className="text-xs text-text-tertiary">None</span>
            )}
          </div>

        </div>

        {/* Tech stack */}
        <div className="flex flex-wrap gap-1.5">
          {project.tech.map(t => (
            <span key={t} className="px-2 py-0.5 rounded text-xs bg-bg-tertiary text-text-secondary border border-border">
              {t}
            </span>
          ))}
          {project.repo && (
            <a
              href={`https://github.com/${project.repo}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-bg-tertiary text-accent-cyan border border-border hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              GitHub
            </a>
          )}
        </div>

        {/* Service controls */}
        <div className="flex items-center gap-2 pt-1 border-t border-border">
          {isNotInstalled ? (
            <span className="text-xs text-text-tertiary">Service not installed — run setup first</span>
          ) : (
            <>
              {!isRunning ? (
                <Button variant="secondary" size="sm" onClick={() => mutation.mutate({ action: 'start' })} disabled={isPending}>
                  {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  Start
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => mutation.mutate({ action: 'stop' })} disabled={isPending}>
                  {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3.5 h-3.5" />}
                  Stop
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => mutation.mutate({ action: 'restart' })} disabled={isPending}>
                {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Restart
              </Button>
            </>
          )}

          <button
            type="button"
            onClick={() => setLogsOpen(v => !v)}
            className="ml-auto flex items-center gap-1.5 text-xs text-text-tertiary hover:text-text-primary transition-colors"
          >
            {logsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            {logsOpen ? 'Hide logs' : 'Show logs'}
          </button>
        </div>

        {/* Action error */}
        {actionError && (
          <div className="flex items-center gap-2 text-xs text-accent-red">
            <AlertCircle className="w-3.5 h-3.5" /> {actionError}
          </div>
        )}

        {/* Logs panel */}
        {logsOpen && <LogsPanel projectId={project.id} />}

      </CardContent>
    </Card>
  )
}

// ---- Page ----

export default function Projects() {
  const queryClient = useQueryClient()

  const { data, isLoading, error } = useQuery({
    queryKey: ['projects'],
    queryFn: fetchProjects,
    refetchInterval: 30000,
  })

  const projects = data?.projects ?? []
  const running = projects.filter(p => p.state === 'running').length

  return (
    <PageContainer>
      <PageHeader
        title="Projects"
        description={
          isLoading
            ? 'Loading projects...'
            : `${projects.length} project${projects.length !== 1 ? 's' : ''} · ${running} running`
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => queryClient.invalidateQueries({ queryKey: ['projects'] })}
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </Button>
        }
      />

      {error ? (
        <Card>
          <CardContent className="py-10 text-center">
            <div className="flex justify-center mb-3">
              <WifiOff className="w-8 h-8 text-accent-red" />
            </div>
            <p className="text-sm text-accent-red">Failed to load projects</p>
            <p className="text-xs text-text-tertiary mt-1">{(error as Error).message}</p>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <div className="flex flex-col gap-4">
          {[0, 1].map(i => (
            <Card key={i} className="animate-pulse">
              <CardContent className="py-20" />
            </Card>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {projects.map(project => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </PageContainer>
  )
}
