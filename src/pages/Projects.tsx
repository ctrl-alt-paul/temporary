import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardHeader, CardContent, CardTitle, Badge, Button } from '@/components/ui'
import {
  FolderKanban, Play, Square, RefreshCw, ChevronDown, ChevronRight,
  GitBranch, ExternalLink, Terminal, Loader2, AlertCircle, WifiOff
} from 'lucide-react'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'

// ---- Types ----

interface Port {
  label: string
  port: number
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

// ---- State badge ----

function StateBadge({ state }: { state: Project['state'] }) {
  const map: Record<Project['state'], { variant: 'success' | 'error' | 'warning' | 'default'; label: string }> = {
    running:       { variant: 'success', label: 'Running' },
    stopped:       { variant: 'default', label: 'Stopped' },
    failed:        { variant: 'error',   label: 'Failed' },
    'not-installed': { variant: 'warning', label: 'Not installed' },
    unknown:       { variant: 'warning', label: 'Unknown' },
  }
  const { variant, label } = map[state] ?? map.unknown
  return <Badge variant={variant}>{label}</Badge>
}

function StateIndicator({ state }: { state: Project['state'] }) {
  const colours: Record<Project['state'], string> = {
    running:         'bg-accent-green animate-pulse',
    stopped:         'bg-text-tertiary',
    failed:          'bg-accent-red',
    'not-installed': 'bg-accent-yellow',
    unknown:         'bg-accent-yellow',
  }
  return <span className={`inline-block w-2 h-2 rounded-full ${colours[state] ?? colours.unknown}`} />
}

// ---- Logs panel ----

function LogsPanel({ projectId }: { projectId: string }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['project-logs', projectId],
    queryFn: () => fetchProjectLogs(projectId),
    staleTime: 10000,
  })

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="flex items-center justify-between mb-2">
        <span className="flex items-center gap-2 text-xs font-medium text-text-secondary">
          <Terminal className="w-3.5 h-3.5" />
          Recent logs
        </span>
        <Button variant="ghost" size="sm" onClick={() => refetch()}>
          <RefreshCw className="w-3 h-3" />
        </Button>
      </div>
      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-text-tertiary py-2">
          <Loader2 className="w-3 h-3 animate-spin" /> Loading logs...
        </div>
      ) : error ? (
        <div className="flex items-center gap-2 text-xs text-accent-red">
          <AlertCircle className="w-3 h-3" /> Failed to load logs
        </div>
      ) : (
        <pre className="text-xs font-mono text-text-secondary bg-bg-tertiary rounded-lg p-3 max-h-48 overflow-auto whitespace-pre-wrap break-words">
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

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-bg-tertiary rounded-lg shrink-0">
              <FolderKanban className="w-5 h-5 text-text-secondary" />
            </div>
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                <StateIndicator state={project.state} />
                <span className="truncate">{project.name}</span>
              </CardTitle>
              <p className="text-xs text-text-tertiary mt-0.5 truncate">{project.description}</p>
            </div>
          </div>
          <StateBadge state={project.state} />
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 flex-1">
        {/* Tech stack */}
        <div className="flex flex-wrap gap-1.5">
          {project.tech.map(t => (
            <span key={t} className="px-2 py-0.5 rounded text-xs bg-bg-tertiary text-text-secondary border border-border">
              {t}
            </span>
          ))}
        </div>

        {/* Ports */}
        {project.ports.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {project.ports.map(p => (
              <a
                key={p.port}
                href={`http://localhost:${p.port}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-xs text-accent-cyan hover:underline"
              >
                <ExternalLink className="w-3 h-3" />
                {p.label} :{p.port}
              </a>
            ))}
          </div>
        )}

        {/* Repo */}
        {project.repo && (
          <div className="flex items-center gap-1.5 text-xs text-text-tertiary">
            <GitBranch className="w-3.5 h-3.5 shrink-0" />
            <a
              href={`https://github.com/${project.repo}`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-text-primary hover:underline truncate"
            >
              {project.repo}
            </a>
          </div>
        )}

        {/* Service controls */}
        <div className="flex items-center gap-2 mt-auto pt-2 border-t border-border">
          {isNotInstalled ? (
            <span className="text-xs text-text-tertiary">Service not installed</span>
          ) : (
            <>
              {!isRunning && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => mutation.mutate({ action: 'start' })}
                  disabled={isPending}
                >
                  {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  Start
                </Button>
              )}
              {isRunning && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => mutation.mutate({ action: 'stop' })}
                  disabled={isPending}
                >
                  {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3.5 h-3.5" />}
                  Stop
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => mutation.mutate({ action: 'restart' })}
                disabled={isPending}
              >
                {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Restart
              </Button>
            </>
          )}

          <button
            type="button"
            onClick={() => setLogsOpen(v => !v)}
            className="ml-auto flex items-center gap-1 text-xs text-text-tertiary hover:text-text-primary"
          >
            {logsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            Logs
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
  const { isConnected } = useGatewayStatus()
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1].map(i => (
            <Card key={i} className="animate-pulse">
              <CardContent className="py-10" />
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map(project => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </PageContainer>
  )
}
