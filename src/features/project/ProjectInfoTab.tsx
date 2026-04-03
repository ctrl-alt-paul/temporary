/**
 * Project Info Tab — shows project metadata, rendered README, and assessment summary.
 * Appears as 📖 Info in the stage breadcrumb (like 📊 Report).
 */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import {
  FileText, RefreshCw, Loader2, ExternalLink, Code2,
  AlertTriangle, CheckCircle2, Github, Pencil, ChevronDown
} from 'lucide-react'
import { getProjectFileContent, updatePipelineProject, createGithubRepo } from '@/services/ProjectService'
import { renderAssistantMarkdown } from '@/lib/markdown'
import { cn } from '@/lib/utils'
import { formatDate } from '@/services/dateTimeFormat'

interface Props {
  projectId: string
  project: {
    name: string
    description: string | null
    tech_stack: string | string[] | null
    runtime_type: string | null
    github_repo: string | null
    github_push_enabled: boolean
    path: string | null
    stage: string
    created_at: string
    updated_at: string
  }
  onCreateReadmeTask: () => void
}

/** Expandable document section with markdown rendering */
function ExpandableDoc({ icon, title, badge, content, defaultExpanded = false }: {
  icon: React.ReactNode; title: string; badge?: string; content: string; defaultExpanded?: boolean
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)

  return (
    <div className="rounded-xl border border-border bg-bg-secondary/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between px-4 py-3 border-b border-border/50 bg-bg-tertiary/30 hover:bg-bg-tertiary/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-xs font-semibold text-text-primary">{title}</span>
          {badge && <Badge variant="default" className="text-[8px]">{badge}</Badge>}
        </div>
        <ChevronDown className={cn('w-4 h-4 text-text-tertiary transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <div className="p-5 max-h-[600px] overflow-y-auto scrollbar-thin">
          <div className="markdown-body"
            dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(content) }}
          />
        </div>
      )}
    </div>
  )
}

export function ProjectInfoTab({ projectId, project, onCreateReadmeTask }: Props) {
  const queryClient = useQueryClient()
  const [editingDesc, setEditingDesc] = useState(false)
  const [descDraft, setDescDraft] = useState(project.description || '')

  // Fetch README content
  const readmeQuery = useQuery({
    queryKey: ['project-readme', projectId],
    queryFn: () => getProjectFileContent(projectId, 'README.md'),
    refetchInterval: 30000,
  })

  // Fetch assessment doc
  const archQuery = useQuery({
    queryKey: ['project-arch', projectId],
    queryFn: () => getProjectFileContent(projectId, 'docs/architecture/CURRENT.md'),
    refetchInterval: 30000,
  })

  const updateMut = useMutation({
    mutationFn: (updates: Record<string, unknown>) => updatePipelineProject(projectId, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      setEditingDesc(false)
    },
  })

  // Parse tech stack from JSON string or array
  const techStack: string[] = (() => {
    if (!project.tech_stack) return []
    if (Array.isArray(project.tech_stack)) return project.tech_stack
    if (typeof project.tech_stack === 'string') {
      try {
        const parsed = JSON.parse(project.tech_stack)
        return Array.isArray(parsed) ? parsed : [String(parsed)]
      } catch {
        return [project.tech_stack]
      }
    }
    return []
  })()

  const readmeContent = readmeQuery.data?.content
  const archContent = archQuery.data?.content
  const hasReadme = !!readmeContent && readmeContent.length > 10

  return (
    <div className="space-y-5">
      {/* Project Overview */}
      <div className="space-y-3">
        {/* Description */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] text-text-tertiary font-medium uppercase tracking-wider">Description</label>
            {!editingDesc && (
              <button
                onClick={() => { setDescDraft(project.description || ''); setEditingDesc(true) }}
                className="text-text-tertiary hover:text-text-secondary transition-colors"
              >
                <Pencil className="w-3 h-3" />
              </button>
            )}
          </div>
          {editingDesc ? (
            <div className="space-y-2">
              <textarea
                value={descDraft}
                onChange={e => setDescDraft(e.target.value)}
                rows={3}
                className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-accent-cyan/50 resize-none"
                autoFocus
              />
              <div className="flex gap-2">
                <Button variant="primary" size="sm" onClick={() => updateMut.mutate({ description: descDraft })} disabled={updateMut.isPending}>
                  Save
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setEditingDesc(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-text-secondary leading-relaxed">
              {project.description || <span className="text-text-tertiary italic">No description yet</span>}
            </p>
          )}
        </div>

        {/* Metadata grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="p-2.5 rounded-lg bg-bg-tertiary/50 border border-border/30">
            <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-0.5">Stage</p>
            <p className="text-xs font-medium text-text-primary capitalize">{project.stage}</p>
          </div>
          <div className="p-2.5 rounded-lg bg-bg-tertiary/50 border border-border/30">
            <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-0.5">Runtime</p>
            <p className="text-xs font-medium text-text-primary capitalize">{project.runtime_type || 'Unknown'}</p>
          </div>
          <div className="p-2.5 rounded-lg bg-bg-tertiary/50 border border-border/30">
            <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-0.5">Created</p>
            <p className="text-xs font-medium text-text-primary">{formatDate(project.created_at)}</p>
          </div>
          <div className="p-2.5 rounded-lg bg-bg-tertiary/50 border border-border/30">
            <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-0.5">GitHub</p>
            {project.github_repo ? (
              <a href={`https://github.com/${project.github_repo}`} target="_blank" rel="noopener noreferrer"
                className="text-xs font-medium text-accent-cyan hover:underline flex items-center gap-1">
                <Github className="w-3 h-3" /> {project.github_repo.split('/').pop()}
              </a>
            ) : (
              <p className="text-xs text-text-tertiary">Not connected</p>
            )}
          </div>
        </div>

        {/* Tech stack */}
        {techStack.length > 0 && (
          <div>
            <label className="text-[9px] text-text-tertiary font-medium uppercase tracking-wider mb-1.5 block">Tech Stack</label>
            <div className="flex flex-wrap gap-1.5">
              {techStack.map((tech, i) => (
                <span key={i} className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/20">
                  {tech}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* README */}
      <div className="rounded-xl border border-border bg-bg-secondary/50 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-border/50 bg-bg-tertiary/30">
          <div className="flex items-center gap-2">
            <FileText className="w-3.5 h-3.5 text-text-tertiary" />
            <span className="text-xs font-medium text-text-primary">README.md</span>
            {hasReadme && <Badge variant="success" className="text-[8px]">Found</Badge>}
          </div>
          <Button variant="ghost" size="sm" onClick={onCreateReadmeTask} className="text-[10px]">
            <RefreshCw className="w-3 h-3 mr-1" /> Update README
          </Button>
        </div>
        <div className="p-4 max-h-[500px] overflow-y-auto scrollbar-thin">
          {readmeQuery.isLoading ? (
            <div className="flex items-center gap-2 text-text-tertiary">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span className="text-xs">Loading…</span>
            </div>
          ) : hasReadme ? (
            <div className="markdown-body"
              dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(readmeContent!) }}
            />
          ) : (
            <div className="text-center py-6">
              <FileText className="w-8 h-8 text-text-tertiary/30 mx-auto mb-2" />
              <p className="text-xs text-text-tertiary">No README.md found</p>
              <Button variant="primary" size="sm" onClick={onCreateReadmeTask} className="mt-3">
                Generate README
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Architecture Assessment */}
      {archContent && (
        <ExpandableDoc
          icon={<Code2 className="w-3.5 h-3.5 text-accent-cyan" />}
          title="Architecture Assessment"
          badge="docs/architecture/CURRENT.md"
          content={archContent}
          defaultExpanded={false}
        />
      )}
    </div>
  )
}
