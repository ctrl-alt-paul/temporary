import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge, Button } from '@/components/ui'
import {
  FolderKanban, Play, Square, RefreshCw, ChevronDown, ChevronRight,
  GitBranch, ExternalLink, Terminal, Loader2, AlertCircle, WifiOff,
  GitPullRequest, Clock, FileWarning, ArrowDownToLine, MonitorOff,
  Power,
} from 'lucide-react'

// ---- Types ----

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
  slug: string | null
  description: string | null
  path: string | null
  runtime_type: string | null
  service_name: string | null
  port: number | null
  ports: { label: string; port: number }[]
  github_repo: string | null
  published_url: string | null
  tech_stack: string[]
  stage: string
  status: string
  state: 'running' | 'stopped' | 'failed' | 'not-installed' | 'none' | 'unknown'
  autoStart: boolean
  git?: GitStatus
}

// ---- API ----

async function fetchProjects(): Promise<{ projects: Project[] }> {
  const res = await fetch('/api/devops/projects')
  if (!res.ok) throw new Error('Failed to load projects')
  return res.json()
}

async function fetchProjectLogs(id: string): Promise<{ logs: string }> {
  const res = await fetch(`/api/devops/projects/${id}/logs`)
  if (!res.ok) throw new Error('Failed to load logs')
  return res.json()
}

async function serviceAction(id: string, action: 'start' | 'stop' | 'restart'): Promise<{ ok: boolean; state: string }> {
  const res = await fetch(`/api/devops/projects/${id}/action`, {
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

async function toggleAutoStart(id: string, enabled: boolean): Promise<{ ok: boolean; autoStart: boolean }> {
  const res = await fetch(`/api/devops/projects/${id}/auto-start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || 'Failed to toggle auto-start')
  }
  return res.json()
}

// ---- Helpers ----

const STAGE_MAP: Record<string, { emoji: string; label: string }> = {
  idea:     { emoji: '💡', label: 'Idea' },
  brief:    { emoji: '📋', label: 'Brief' },
  spec:     { emoji: '📐', label: 'Spec' },
  design:   { emoji: '🎨', label: 'Design' },
  build:    { emoji: '🔨', label: 'Build' },
  test:     { emoji: '🧪', label: 'Test' },
  launch:   { emoji: '🚀', label: 'Launch' },
  maintain: { emoji: '🔧', label: 'Maintain' },
  grow:     { emoji: '📈', label: 'Grow' },
}

function StageBadge({ stage }: { stage: string }) {
  const info = STAGE_MAP[stage]
  if (!info) return <Badge variant="default">{stage}</Badge>
  return (
    <Badge variant="default">
      <span className="mr-1">{info.emoji}</span>
      {info.label}
    </Badge>
  )
}

function StateIndicator({ state }: { state: Project['state'] }) {
  const map: Record<Project['state'], { colour: string; label: string; pulse: boolean }> = {
    running:         { colour: 'bg-accent-green',  label: 'Running',       pulse: true },
    stopped:         { colour: 'bg-text-tertiary',  label: 'Stopped',       pulse: false },
    failed:          { colour: 'bg-accent-red',     label: 'Failed',        pulse: false },
    'not-installed': { colour: 'bg-accent-yellow',  label: 'Not installed', pulse: false },
    none:            { colour: 'bg-text-tertiary',  label: 'No service',    pulse: false },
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
    'not-installed': 'warning', none: 'default', unknown: 'warning',
  }
  return <Badge variant={map[state] ?? 'default'}>{state === 'not-installed' ? 'Not installed' : state === 'none' ? 'No service' : state.charAt(0).toUpperCase() + state.slice(1)}</Badge>
}

// ---- Toggle switch ----

function ToggleSwitch({ enabled, onToggle, disabled, label }: {
  enabled: boolean
  onToggle: () => void
  disabled?: boolean
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`
        relative inline-flex h-5 w-9 items-center rounded-full transition-colors
        ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
        ${enabled ? 'bg-accent-cyan' : 'bg-bg-tertiary border border-border'}
      `}
    >
      <span
        className={`
          inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform
          ${enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'}
        `}
      />
    </button>
  )
}

// ---- Logs panel ----

function LogsPanel({ projectId }: { projectId: string }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['devops-logs', projectId],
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


function StaticPreviewSection({ projectId }: { projectId: string }) {
  const { data: tree } = useQuery({
    queryKey: ['file-tree-preview', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/pipeline/projects/${projectId}/files`)
      if (!res.ok) return null
      const data = await res.json()
      return data.tree
    },
    staleTime: 30_000,
  })

  // Find HTML files in the project root
  const htmlFiles: { name: string; path: string }[] = []
  if (tree?.children) {
    for (const child of tree.children) {
      if (child.type === 'file' && (child.name.endsWith('.html') || child.name.endsWith('.htm'))) {
        htmlFiles.push({ name: child.name, path: child.path })
      }
    }
  }

  if (htmlFiles.length === 0) return null

  return (
    <div className="flex items-center gap-2 pt-1 border-t border-border">
      <span className="text-xs text-text-tertiary">Preview:</span>
      {htmlFiles.map(f => (
        <a
          key={f.path}
          href={`/preview/${projectId}/${f.path}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 ring-1 ring-accent-cyan/20 transition-all"
        >
          <ExternalLink className="w-3 h-3" />
          {f.name}
        </a>
      ))}
    </div>
  )
}

function ProjectCard({ project }: { project: Project }) {
  const [logsOpen, setLogsOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  const hasService = !!project.service_name && project.state !== 'none'

  const mutation = useMutation({
    mutationFn: ({ action }: { action: 'start' | 'stop' | 'restart' }) =>
      serviceAction(project.id, action),
    onSuccess: () => {
      setActionError(null)
      queryClient.invalidateQueries({ queryKey: ['devops-projects'] })
    },
    onError: (err: Error) => setActionError(err.message),
  })

  const autoStartMutation = useMutation({
    mutationFn: ({ enabled }: { enabled: boolean }) =>
      toggleAutoStart(project.id, enabled),
    onSuccess: () => {
      setActionError(null)
      queryClient.invalidateQueries({ queryKey: ['devops-projects'] })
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
              {project.description && (
                <p className="text-xs text-text-tertiary mt-0.5">{project.description}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StageBadge stage={project.stage} />
            <StateBadge state={project.state} />
          </div>
        </div>

        {/* Two-column info grid */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm border border-border rounded-lg p-4 bg-bg-tertiary/40">

          {/* Service status */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Service</p>
            {hasService ? (
              <>
                <StateIndicator state={project.state} />
                <p className="text-xs text-text-tertiary mt-1 font-mono">{project.service_name}</p>
              </>
            ) : (
              <span className="flex items-center gap-1.5 text-xs text-text-tertiary">
                <MonitorOff className="w-3.5 h-3.5" />
                No service
              </span>
            )}
          </div>

          {/* Ports / Launch */}
          <div>
            <p className="text-xs text-text-tertiary uppercase tracking-wide mb-1">Access</p>
            {project.ports && project.ports.length > 0 ? (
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
            ) : project.port ? (
              <a
                href={`http://localhost:${project.port}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 text-xs text-accent-cyan hover:underline"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                localhost:{project.port}
              </a>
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
            {git?.branch ? (
              (git.uncommitted ?? 0) > 0 ? (
                <span className="flex items-center gap-1.5 text-xs text-accent-yellow">
                  <FileWarning className="w-3.5 h-3.5 shrink-0" />
                  {git.uncommitted} file{git.uncommitted !== 1 ? 's' : ''} changed
                </span>
              ) : (
                <span className="text-xs text-accent-green">Clean</span>
              )
            ) : (
              <p className="text-xs text-text-tertiary">—</p>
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
          {project.tech_stack.map(t => (
            <span key={t} className="px-2 py-0.5 rounded text-xs bg-bg-tertiary text-text-secondary border border-border">
              {t}
            </span>
          ))}
          {project.github_repo && (
            <a
              href={`https://github.com/${project.github_repo}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-bg-tertiary text-accent-cyan border border-border hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              GitHub
            </a>
          )}
        </div>
          {project.published_url && (
            <a
              href={project.published_url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-accent-green/10 text-accent-green border border-accent-green/30 hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              Live Site
            </a>
          )}

        {/* Service controls */}
        {hasService && (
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

                {/* Auto-start toggle */}
                <div className="ml-auto flex items-center gap-2">
                  <span className="flex items-center gap-1 text-xs text-text-tertiary">
                    <Power className="w-3 h-3" />
                    Auto-start
                  </span>
                  <ToggleSwitch
                    enabled={project.autoStart}
                    onToggle={() => autoStartMutation.mutate({ enabled: !project.autoStart })}
                    disabled={autoStartMutation.isPending}
                    label={`Auto-start ${project.name}`}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {/* Static project preview */}
        {!hasService && project.runtime_type === 'static' && project.path && (
          <StaticPreviewSection projectId={project.id} />
        )}

        {/* Expand row: logs toggle (only if has service and not "not-installed") */}
        {hasService && !isNotInstalled && (
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => setLogsOpen(v => !v)}
              className="flex items-center gap-1.5 text-xs text-text-tertiary hover:text-text-primary transition-colors"
            >
              {logsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              {logsOpen ? 'Hide logs' : 'Show logs'}
            </button>
          </div>
        )}

        {/* Action error */}
        {actionError && (
          <div className="flex items-center gap-2 text-xs text-accent-red">
            <AlertCircle className="w-3.5 h-3.5" /> {actionError}
          </div>
        )}

        {/* Logs panel */}
        {logsOpen && hasService && <LogsPanel projectId={project.id} />}

      </CardContent>
    </Card>
  )
}

// ---- Page ----

export default function DevOps() {
  const queryClient = useQueryClient()

  const { data, isLoading, error } = useQuery({
    queryKey: ['devops-projects'],
    queryFn: fetchProjects,
    refetchInterval: 30000,
  })

  const allProjects = data?.projects ?? []
  const running = allProjects.filter(p => p.state === 'running').length
  const totalWithService = allProjects.filter(p => !!p.service_name).length

  return (
    <PageContainer>
      <PageHeader
        title="DevOps"
        description={
          isLoading
            ? 'Loading projects...'
            : `${allProjects.length} project${allProjects.length !== 1 ? 's' : ''} · ${running}/${totalWithService} services running`
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => queryClient.invalidateQueries({ queryKey: ['devops-projects'] })}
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
          {allProjects.map(project => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </PageContainer>
  )
}
