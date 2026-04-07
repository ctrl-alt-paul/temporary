/**
 * GitHub Section — project settings panel for GitHub repo management.
 * Connect, disconnect, push, auto-push toggle, branch info, push pending warning.
 */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import {
  Github, Link2, Unlink, Upload, ToggleLeft, ToggleRight, AlertTriangle,
  ExternalLink, Loader2, GitBranch, CheckCircle2
} from 'lucide-react'
import {
  createGithubRepo, linkGithubRepo, disconnectGithub, pushToGithub,
  setGithubAutoPush, getGithubBranchInfo,
} from '@/services/ProjectService'

interface Props {
  projectId: string
  githubRepo: string | null
  githubPushEnabled: boolean
  githubPushPending: boolean
  slug: string
}

export function GitHubSection({ projectId, githubRepo, githubPushEnabled, githubPushPending, slug: _slug }: Props) {
  const qc = useQueryClient()
  const [linkUrl, setLinkUrl] = useState('')
  const [showLink, setShowLink] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const branchInfo = useQuery({
    queryKey: ['github-branch', projectId],
    queryFn: () => getGithubBranchInfo(projectId),
    enabled: !!githubRepo,
    refetchInterval: 30000,
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['project-detail', projectId] })
    qc.invalidateQueries({ queryKey: ['github-branch', projectId] })
  }

  const createMut = useMutation({
    mutationFn: () => createGithubRepo(projectId),
    onSuccess: (data) => { setSuccess(`Created repo: ${data.repo}`); setError(null); invalidate() },
    onError: (err: Error) => { setError(err.message); setSuccess(null) },
  })

  const linkMut = useMutation({
    mutationFn: (url: string) => linkGithubRepo(projectId, url),
    onSuccess: (data) => { setSuccess(`Linked: ${data.repo}`); setError(null); setShowLink(false); setLinkUrl(''); invalidate() },
    onError: (err: Error) => { setError(err.message); setSuccess(null) },
  })

  const disconnectMut = useMutation({
    mutationFn: () => disconnectGithub(projectId),
    onSuccess: () => { setSuccess('Disconnected'); setError(null); invalidate() },
    onError: (err: Error) => setError(err.message),
  })

  const pushMut = useMutation({
    mutationFn: () => pushToGithub(projectId),
    onSuccess: (data) => { if (data.ok) { setSuccess('Pushed to GitHub'); setError(null) } else { setError(data.error || 'Push failed') }; invalidate() },
    onError: (err: Error) => setError(err.message),
  })

  const toggleMut = useMutation({
    mutationFn: (enabled: boolean) => setGithubAutoPush(projectId, enabled),
    onSuccess: () => invalidate(),
  })

  if (!githubRepo) {
    // Not connected — show connect options
    return (
      <div className="p-4 rounded-xl border border-border bg-bg-secondary/50 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Github className="w-4 h-4 text-text-tertiary" />
          <h4 className="text-xs font-semibold text-text-primary">GitHub</h4>
          <Badge variant="default" className="text-[9px]">Not connected</Badge>
        </div>

        {error && (
          <div className="p-2 rounded-lg bg-accent-red/10 border border-accent-red/20 text-xs text-accent-red">{error}</div>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <Button variant="primary" size="sm" onClick={() => createMut.mutate()} disabled={createMut.isPending} className="flex-1">
            {createMut.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Github className="w-3 h-3 mr-1" />}
            Create Repo
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setShowLink(!showLink)} className="flex-1">
            <Link2 className="w-3 h-3 mr-1" /> Link Existing
          </Button>
        </div>

        {showLink && (
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={linkUrl}
              onChange={e => setLinkUrl(e.target.value)}
              placeholder="owner/repo or GitHub URL"
              className="flex-1 min-h-[44px] bg-bg-tertiary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary/40 focus:outline-none focus:border-accent-cyan/50"
            />
            <Button variant="primary" size="sm" onClick={() => linkMut.mutate(linkUrl)} disabled={!linkUrl.trim() || linkMut.isPending}>
              {linkMut.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Link'}
            </Button>
          </div>
        )}
      </div>
    )
  }

  // Connected — show repo info + controls
  return (
    <div className="p-4 rounded-xl border border-border bg-bg-secondary/50 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Github className="w-4 h-4 text-text-secondary" />
        <h4 className="text-xs font-semibold text-text-primary">GitHub</h4>
        <Badge variant="success" className="text-[9px]">Connected</Badge>
      </div>

      {/* Repo link */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-text-secondary font-mono">{githubRepo}</span>
        <a
          href={`https://github.com/${githubRepo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent-cyan hover:text-accent-cyan/80 transition-colors"
        >
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>

      {/* Push pending warning */}
      {githubPushPending ? (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-accent-yellow/10 border border-accent-yellow/20">
          <AlertTriangle className="w-3.5 h-3.5 text-accent-yellow shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-[11px] text-accent-yellow font-medium">Push pending — last push failed</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => pushMut.mutate()} disabled={pushMut.isPending} className="shrink-0 text-[10px]">
            {pushMut.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Retry Now'}
          </Button>
        </div>
      ) : null}

      {/* Branch info */}
      {branchInfo.data && (
        <div className="flex items-center gap-3 text-[11px] text-text-tertiary">
          <GitBranch className="w-3 h-3" />
          <span>Branch: <span className="text-text-secondary font-mono">{branchInfo.data.currentBranch || 'unknown'}</span></span>
          {branchInfo.data.activeStageBranch && (
            <span className="text-accent-cyan">
              🌿 Active: <span className="font-mono">{branchInfo.data.activeStageBranch}</span>
            </span>
          )}
        </div>
      )}

      {/* Auto-push toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <span className="text-[11px] text-text-secondary">Auto-push on gate approval</span>
        <button
          onClick={() => toggleMut.mutate(!githubPushEnabled)}
          disabled={toggleMut.isPending}
          className="transition-colors"
        >
          {githubPushEnabled ? (
            <ToggleRight className="w-6 h-6 text-accent-green" />
          ) : (
            <ToggleLeft className="w-6 h-6 text-text-tertiary" />
          )}
        </button>
      </div>

      {/* Success / Error */}
      {success && (
        <div className="flex items-center gap-1.5 text-[11px] text-accent-green">
          <CheckCircle2 className="w-3 h-3" /> {success}
        </div>
      )}
      {error && (
        <div className="p-2 rounded-lg bg-accent-red/10 border border-accent-red/20 text-[11px] text-accent-red">{error}</div>
      )}

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-2">
        <Button variant="ghost" size="sm" onClick={() => pushMut.mutate()} disabled={pushMut.isPending} className="flex-1">
          {pushMut.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Upload className="w-3 h-3 mr-1" />}
          Push Now
        </Button>
        <Button variant="ghost" size="sm" onClick={() => disconnectMut.mutate()} disabled={disconnectMut.isPending} className="text-accent-red/70 hover:text-accent-red">
          <Unlink className="w-3 h-3 mr-1" /> Disconnect
        </Button>
      </div>
    </div>
  )
}
