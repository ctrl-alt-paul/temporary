/**
 * ProjectCard — individual DevOps project card with service controls,
 * git status, logs, and static preview.
 * @module components/devops/ProjectCard
 */
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  FolderKanban, Play, Square, RefreshCw, ChevronDown, ChevronRight,
  GitBranch, ExternalLink, Loader2, AlertCircle,
  GitPullRequest, Clock, FileWarning, ArrowDownToLine, MonitorOff,
  Power,
} from 'lucide-react'
import { Card, CardContent, Button } from '@/components/ui'
import { serviceAction, toggleAutoStart } from '@/features/devops/DevOpsService'
import { StageBadge, StateIndicator, StateBadge } from './StatusIndicators'
import { ToggleSwitch } from '@/components/ui/ToggleSwitch'
import { LogsPanel } from './LogsPanel'
import { StaticPreviewSection } from './StaticPreviewSection'
import type { DevOpsProject } from '@/types/devops'

/** Renders a full project card with service state, git info, controls, and logs. */
export function ProjectCard({ project }: { project: DevOpsProject }) {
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

        {/* Expand row: logs toggle */}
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
