/**
 * Project Detail — stage-driven project view.
 * Breadcrumb IS the navigation. Tap a stage to see its tasks, deliverables, and gate actions.
 */
import { useState, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer } from '@/components/layout'
import { Card, CardContent, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import {
  ArrowLeft, FileText, ListTodo, Activity, DollarSign, AlertCircle, RefreshCw, Undo2, Zap,
  Play, Eye, Loader2, ThumbsUp, ThumbsDown, RotateCcw,
  CheckCircle2, AlertTriangle, Target, Users, Cpu, FolderOpen,
  ShieldAlert, Trophy, BookOpen, MessageSquare, Plus, Lock, ChevronDown, ChevronUp, Trash2, Pencil, Check, X, Settings, Square, MoreVertical, Archive, ArchiveRestore, ScrollText, Hand, CheckCircle, XCircle, GitBranch} from 'lucide-react'
import { transitionTask, deleteTask, createTask, validateGate, directAdvance, sendBackStage, resetTask } from '@/services/TaskService'
import {
  getTaskDeliverable,
  getProjectCosts, reviewDeliverable,
  approveEngineeringTask, rejectEngineeringTaskRevert, rejectEngineeringTaskNotes,
} from '@/services/OrchestratorService'
import type { Deliverable, CostSummary, ValidationCheck, FileManifestEntry } from '@/services/OrchestratorService'
import { checkBriefStaleness, getActiveAssessment, decideOnItem, updateAssessmentStatus } from '@/services/ImpactService'
import type { ImpactAssessment, BriefStaleness } from '@/services/ImpactService'

import { getProjectDetail, updatePipelineProject, returnToIdeas, archiveProject, unarchiveProject, deleteProject, updateTask, getEngineModels, claimTask, unclaimTask, completeManualTask, syncManualWork } from '@/services/ProjectService'
import type { EngineModel } from '@/services/ProjectService'
import { FileExplorerDialog } from '@/components/project/FileExplorerDialog'
import { SessionViewerDialog } from '@/components/project/SessionViewerDialog'
import { CliSessionDialog } from '@/components/project/CliSessionDialog'
import { ProjectReport } from '@/components/project/ProjectReport'
import { StageSettingsDialog } from '@/components/project/StageSettingsDialog'
import { PipelineLogDialog } from '@/components/project/PipelineLogDialog'
import { GitHubSection } from '@/components/project/GitHubSection'
import { ProjectInfoTab } from '@/components/project/ProjectInfoTab'
import type { StageDefinition } from '@/services/ProjectService'
import { cn } from '@/lib/utils'
import { renderAssistantMarkdown } from '@/ui/markdown'
import { usePipelineRunner } from '@/hooks/usePipelineRunner'



// ─── Dialog Components ──────────────────────────────────────────────

function ConfirmDialog({ open, title, message, confirmLabel, confirmVariant, onConfirm, onCancel }: {
  open: boolean; title: string; message: string; confirmLabel?: string;
  confirmVariant?: 'danger' | 'primary'; onConfirm: () => void; onCancel: () => void;
}) {
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={onCancel} />
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="w-full max-w-sm bg-bg-secondary border border-border rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-150">
          <div className="p-5">
            <h3 className="text-sm font-semibold text-text-primary mb-1.5">{title}</h3>
            <p className="text-xs text-text-secondary leading-relaxed">{message}</p>
          </div>
          <div className="flex gap-2 px-5 pb-4">
            <button onClick={onCancel}
              className="flex-1 px-3 py-2 rounded-lg text-xs font-medium text-text-secondary bg-bg-tertiary hover:bg-bg-hover transition-colors">
              Cancel
            </button>
            <button onClick={onConfirm}
              className={cn('flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors',
                confirmVariant === 'danger' ? 'bg-accent-red/20 text-accent-red hover:bg-accent-red/30' : 'bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30'
              )}>
              {confirmLabel || 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

function InputDialog({ open, title, placeholder, submitLabel, submitVariant, minLength, onSubmit, onCancel }: {
  open: boolean; title: string; placeholder?: string; submitLabel?: string;
  submitVariant?: 'danger' | 'primary'; minLength?: number;
  onSubmit: (value: string) => void; onCancel: () => void;
}) {
  const [value, setValue] = useState('')
  const valid = value.trim().length >= (minLength || 1)

  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={onCancel} />
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="w-full max-w-sm bg-bg-secondary border border-border rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-150">
          <div className="p-5">
            <h3 className="text-sm font-semibold text-text-primary mb-3">{title}</h3>
            <textarea value={value} onChange={e => setValue(e.target.value)} rows={3}
              placeholder={placeholder} autoFocus
              className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50 resize-none" />
          </div>
          <div className="flex gap-2 px-5 pb-4">
            <button onClick={() => { setValue(''); onCancel() }}
              className="flex-1 px-3 py-2 rounded-lg text-xs font-medium text-text-secondary bg-bg-tertiary hover:bg-bg-hover transition-colors">
              Cancel
            </button>
            <button onClick={() => { if (valid) { onSubmit(value.trim()); setValue('') } }} disabled={!valid}
              className={cn('flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40',
                submitVariant === 'danger' ? 'bg-accent-red/20 text-accent-red hover:bg-accent-red/30' : 'bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30'
              )}>
              {submitLabel || 'Submit'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

function NoticeDialog({ open, title, message, variant, onClose }: {
  open: boolean; title: string; message: string; variant?: 'error' | 'success'; onClose: () => void;
}) {
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={onClose} />
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="w-full max-w-sm bg-bg-secondary border border-border rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-150">
          <div className="p-5">
            <div className="flex items-center gap-2 mb-1.5">
              {variant === 'error' && <AlertTriangle className="w-4 h-4 text-accent-red" />}
              {variant === 'success' && <CheckCircle2 className="w-4 h-4 text-accent-green" />}
              <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">{message}</p>
          </div>
          <div className="px-5 pb-4">
            <button onClick={onClose}
              className="w-full px-3 py-2 rounded-lg text-xs font-medium bg-bg-tertiary text-text-secondary hover:bg-bg-hover transition-colors">
              OK
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

const PROJECT_STAGES = [
  { key: 'idea', emoji: '💡', label: 'Idea' },
  { key: 'brief', emoji: '📋', label: 'Brief' },
  { key: 'spec', emoji: '📐', label: 'Spec' },
  { key: 'design', emoji: '🎨', label: 'Design' },
  { key: 'build', emoji: '🔨', label: 'Build' },
  { key: 'test', emoji: '🧪', label: 'Test' },
  { key: 'launch', emoji: '🚀', label: 'Launch' },
  { key: 'maintain', emoji: '🔧', label: 'Maintain' },
  { key: 'grow', emoji: '📈', label: 'Grow' },
  { key: 'report', emoji: '📊', label: 'Report' },
]


/** Last activity label with relative time. Updates every second. */
function LastActivityLabel({ activity }: { activity: { message: string; time: number } }) {
  const [ago, setAgo] = useState('')
  useEffect(() => {
    const update = () => {
      const s = Math.floor((Date.now() - activity.time) / 1000)
      setAgo(s < 5 ? 'just now' : s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago`)
    }
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [activity.time])
  // Extract short label from message (e.g. "🔧 Write: js/main.js" → "Write: js/main.js")
  const label = activity.message.replace(/^[🔧📋▶✅⚠️❌🚫⏹🔍🚀]+\s*/, '').slice(0, 35)
  return (
    <span className="text-[9px] text-text-quaternary truncate max-w-[200px]" title={activity.message}>
      Last: {label} — {ago}
    </span>
  )
}

/** Elapsed timer for in_progress tasks. Updates every second. */
function ElapsedTimer({ startedAt }: { startedAt?: string }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!startedAt) return
    const start = new Date(startedAt).getTime()
    const update = () => setElapsed(Math.floor((Date.now() - start) / 1000))
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [startedAt])
  if (!startedAt) return null
  const m = Math.floor(elapsed / 60)
  const s = elapsed % 60
  return <span className="text-[10px] font-mono text-accent-cyan/80 tabular-nums">⏱ {m}m {s.toString().padStart(2, '0')}s</span>
}

const STATUS_CONFIG: Record<string, { label: string; variant: 'success' | 'error' | 'warning' | 'default' }> = {
  active: { label: 'Active', variant: 'success' },
  awaiting_approval: { label: 'Awaiting Approval', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'error' },
  paused: { label: 'Paused', variant: 'default' },
  archived: { label: 'Archived', variant: 'default' },
}

const TASK_STATUS_CONFIG: Record<string, { label: string; colour: string; dot: string }> = {
  queued:       { label: 'Queued',       colour: 'text-text-tertiary',  dot: 'bg-text-tertiary' },
  in_progress:  { label: 'In Progress', colour: 'text-accent-cyan',    dot: 'bg-accent-cyan' },
  validating:     { label: 'Validating',   colour: 'text-accent-purple',  dot: 'bg-accent-purple' },
  pending_review: { label: 'Pending Review', colour: 'text-accent-yellow',  dot: 'bg-accent-yellow' },
  review:       { label: 'In Review',   colour: 'text-accent-yellow',  dot: 'bg-accent-yellow' },
  done:         { label: 'Done',        colour: 'text-accent-green',   dot: 'bg-accent-green' },
  blocked:      { label: 'Blocked',     colour: 'text-accent-red',     dot: 'bg-accent-red' },
  manual_in_progress: { label: 'Manual',  colour: 'text-accent-purple',  dot: 'bg-accent-purple' },
}

const TASK_TRANSITIONS: Record<string, { label: string; to: string; icon: any }[]> = {
  queued:       [],
  manual_in_progress: [],  // handled by custom buttons
  in_progress:  [{ label: "Reset", to: "queued", icon: RotateCcw }],
  review:       [],
  blocked:      [{ label: 'Unblock', to: 'queued', icon: Activity }],
  done:         [],
}

// ─── Tappable Stage Breadcrumb ──────────────────────────────────────

function StageBreadcrumb({ currentStage, selectedStage, stages, onSelect, stagesWithQueuedTasks }: {
  currentStage: string; selectedStage: string; stages: StageDefinition[];
  onSelect: (key: string) => void;
  stagesWithQueuedTasks?: Set<string>;
}) {
  const currentIdx = stages.findIndex(s => s.key === currentStage)

  return (
    <div className="flex items-center gap-0 overflow-x-auto scrollbar-none py-1">
      {stages.map((stage, i) => {
        const isReport = stage.key === 'report'
        const isCurrent = i === currentIdx
        const isCompleted = i < currentIdx && !stagesWithQueuedTasks?.has(stage.key)
        const isFuture = i > currentIdx && !isReport
        const isSelected = stage.key === selectedStage

        return (
          <div key={stage.key} className="flex items-center shrink-0">
            {/* Separator before report (wider gap) */}
            {isReport && <div className="w-2 sm:w-3" />}
            <button
              onClick={() => onSelect(stage.key)}
              className={cn(
                'flex flex-col items-center gap-1 px-2 sm:px-3 py-2 rounded-xl text-center min-w-[44px] sm:min-w-[56px] transition-all',
                isSelected && isReport && 'bg-accent-purple/10 ring-1 ring-accent-purple/40 shadow-[0_0_16px_rgba(168,85,247,0.15)]',
                isSelected && !isReport && 'bg-accent-cyan/10 ring-1 ring-accent-cyan/40 shadow-[0_0_16px_rgba(0,255,255,0.15)]',
                !isSelected && isReport && 'bg-accent-purple/5 hover:bg-accent-purple/10 border border-accent-purple/20',
                !isSelected && isCompleted && 'bg-accent-green/5 hover:bg-accent-green/10',
                !isSelected && isCurrent && 'hover:bg-accent-cyan/5',
                !isSelected && isFuture && 'opacity-60 hover:opacity-80',
              )}
            >
              <span className={cn('text-lg sm:text-xl', isFuture && !isSelected && '')}>{stage.emoji}</span>
              <span className={cn(
                'text-[8px] sm:text-[9px] font-medium leading-tight',
                isSelected && isReport && 'text-accent-purple',
                isSelected && !isReport && 'text-accent-cyan',
                !isSelected && isReport && 'text-accent-purple/70',
                !isSelected && isCompleted && 'text-accent-green',
                !isSelected && isCurrent && 'text-text-secondary',
                !isSelected && isFuture && 'text-text-tertiary',
              )}>
                {stage.label}
              </span>
              {isCompleted && !isSelected && !isReport && <CheckCircle2 className="w-2.5 h-2.5 text-accent-green" />}
              {isCurrent && !isSelected && <div className="w-1.5 h-1.5 rounded-full bg-accent-cyan animate-pulse" />}
            </button>
            {i < stages.length - 1 && !isReport && (
              <div className={cn('w-2 sm:w-4 h-px mx-0', i < currentIdx ? 'bg-accent-green/40' : 'bg-border/30')} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── Brief Stage Content ────────────────────────────────────────────

/** Render a single brief version's content as readable cards */
function BriefVersionCard({ brief }: { brief: any }) {
  const c = typeof brief.content === 'string' ? JSON.parse(brief.content) : brief.content
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="purple" className="text-[10px]">v{brief.version}</Badge>
        <Badge variant={brief.status === 'approved' ? 'green' : 'warning'} className="text-[10px]">{brief.status}</Badge>
        {c.generatedAt && <span className="text-[10px] text-text-tertiary">Generated {new Date(c.generatedAt).toLocaleDateString()}</span>}
      </div>

      {/* Changes from previous version */}
      {c.changes_from_previous && (
        <div className="rounded-md bg-accent-cyan/5 border border-accent-cyan/15 px-3 py-2">
          <p className="text-[10px] text-accent-cyan uppercase tracking-wider font-semibold mb-0.5">Changes</p>
          <p className="text-xs text-text-secondary">{c.changes_from_previous}</p>
        </div>
      )}

      {c.description && <p className="text-sm text-text-primary leading-relaxed">{c.description}</p>}

      {(c.problem || c.targetUsers) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {c.problem && (
            <div className="flex gap-2">
              <Target className="w-3.5 h-3.5 text-accent-red shrink-0 mt-0.5" />
              <div>
                <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Problem</p>
                <p className="text-xs text-text-secondary">{c.problem}</p>
              </div>
            </div>
          )}
          {c.targetUsers && (
            <div className="flex gap-2">
              <Users className="w-3.5 h-3.5 text-accent-purple shrink-0 mt-0.5" />
              <div>
                <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Target Users</p>
                <p className="text-xs text-text-secondary">{c.targetUsers}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {c.features && (c.features.must?.length > 0 || c.features.should?.length > 0 || c.features.could?.length > 0) && (
        <div className="space-y-2">
          {[
            { items: c.features.must, label: 'Must Have', colour: 'text-accent-red', dot: 'bg-accent-red' },
            { items: c.features.should, label: 'Should Have', colour: 'text-accent-yellow', dot: 'bg-accent-yellow' },
            { items: c.features.could, label: 'Could Have', colour: 'text-accent-cyan', dot: 'bg-accent-cyan' },
          ].filter(g => g.items?.length > 0).map(group => (
            <div key={group.label}>
              <p className={cn('text-[10px] font-semibold uppercase tracking-wider mb-1', group.colour)}>{group.label}</p>
              {group.items.map((f: string, i: number) => (
                <div key={i} className="flex items-start gap-2 text-xs text-text-secondary mb-0.5">
                  <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0', group.dot)} />
                  <span>{f}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {c.techStack && (
          <div className="flex gap-2">
            <Cpu className="w-3.5 h-3.5 text-accent-cyan shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Tech Stack</p>
              <p className="text-xs text-text-secondary">{c.techStack}</p>
            </div>
          </div>
        )}
        {c.constraints && (
          <div className="flex gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-accent-yellow shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Constraints</p>
              <p className="text-xs text-text-secondary">{c.constraints}</p>
            </div>
          </div>
        )}
        {c.successMetrics && (
          <div className="flex gap-2">
            <Trophy className="w-3.5 h-3.5 text-accent-green shrink-0 mt-0.5" />
            <div>
              <p className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">Success Metrics</p>
              <p className="text-xs text-text-secondary">{c.successMetrics}</p>
            </div>
          </div>
        )}
      </div>

      {c.risks?.length > 0 && (
        <div>
          <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold mb-1">Risks</p>
          {c.risks.map((r: any, i: number) => (
            <div key={i} className="flex items-start gap-2 mb-1">
              <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
                r.severity === 'high' ? 'bg-accent-red' : r.severity === 'medium' ? 'bg-accent-yellow' : 'bg-text-tertiary'
              )} />
              <span className="text-xs text-text-secondary">{r.text} <span className="text-text-tertiary capitalize">({r.severity})</span></span>
            </div>
          ))}
        </div>
      )}

      {c.decisions?.length > 0 && (
        <div>
          <p className="text-[10px] text-text-tertiary uppercase tracking-wider font-semibold mb-1">Decisions</p>
          {c.decisions.map((d: any, i: number) => (
            <div key={i} className="border-l-2 border-accent-cyan/20 pl-2 mb-1.5">
              <p className="text-xs text-text-secondary">{d.text}</p>
              {d.rationale && <p className="text-[10px] text-text-tertiary italic">{d.rationale}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Tabbed brief version viewer — shows all versions with latest first */
function BriefStageViewer({ projectId, brief }: { projectId: string; brief: any }) {
  const [activeVersion, setActiveVersion] = useState<number | null>(null)

  // Fetch all brief versions for this project
  const briefsQuery = useQuery({
    queryKey: ['brief-versions', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/project-chat/${projectId}/briefs`)
      if (!res.ok) return []
      const data = await res.json()
      return (data.briefs || []).map((b: any) => ({
        ...b,
        content: typeof b.content_json === 'string' ? JSON.parse(b.content_json) : b.content_json,
      }))
    },
    enabled: !!projectId,
  })

  const versions = briefsQuery.data || []

  // Also include the Ideas Lab brief if it's not in the project versions
  const allBriefs = versions.length > 0 ? versions : (brief ? [brief] : [])

  // Default to latest version
  const selected = activeVersion !== null
    ? allBriefs.find((b: any) => b.version === activeVersion)
    : allBriefs[0]

  if (allBriefs.length === 0) {
    return (
      <div className="py-8 text-center">
        <FileText className="w-8 h-8 text-text-tertiary mx-auto mb-2" />
        <p className="text-xs text-text-tertiary">No brief attached</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Version tabs — only show if more than 1 version */}
      {allBriefs.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {allBriefs.map((b: any) => (
            <button
              key={b.id || b.version}
              onClick={() => setActiveVersion(b.version)}
              className={cn(
                'px-2.5 py-1 rounded-md text-[10px] font-medium border transition-all shrink-0',
                (selected?.version === b.version)
                  ? 'border-accent-purple/50 bg-accent-purple/15 text-accent-purple'
                  : 'border-border bg-bg-tertiary text-text-tertiary hover:text-text-secondary hover:border-border/80'
              )}
            >
              v{b.version}
              {b.version === allBriefs[0]?.version && (
                <span className="ml-1 text-[9px] opacity-60">latest</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Selected brief content */}
      {selected && <BriefVersionCard brief={selected} />}
    </div>
  )
}

// ─── Task Plan Preview ───────────────────────────────────────────────

function TaskPlanPreview({ content }: { content: string }) {
  const match = content.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
  if (!match) return null

  let plan: { runtime_type?: string; tasks?: any[]; skipped_stages?: Record<string, string | null> } | null = null
  try {
    plan = JSON.parse(match[1].trim())
  } catch { return null }

  if (!plan?.tasks?.length) return null

  const stageColours: Record<string, string> = {
    design: 'text-accent-magenta',
    build: 'text-accent-cyan',
    test: 'text-accent-green',
    launch: 'text-accent-yellow',
  }

  const typeIcons: Record<string, string> = {
    scaffolding: '🏗️',
    feature: '⚡',
    integration: '🔗',
  }

  return (
    <div className="rounded-lg border border-accent-cyan/20 bg-accent-cyan/5 p-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-xs font-bold text-accent-cyan uppercase tracking-wider">Task Plan</h4>
        <div className="flex items-center gap-3 text-[10px] text-text-tertiary">
          {plan.runtime_type && <span>Runtime: <span className="text-text-primary font-mono">{plan.runtime_type}</span></span>}
          <span>{plan.tasks.length} tasks</span>
        </div>
      </div>
      <div className="space-y-1">
        {plan.tasks.map((t: any, i: number) => (
          <div key={i} className="flex items-center gap-2 py-1.5 px-2 rounded-md bg-bg-secondary/60 border border-border/30">
            <span className="text-xs w-5 text-center text-text-tertiary font-mono">{i}</span>
            <span className="text-sm">{typeIcons[t.type] || '📋'}</span>
            <span className={cn('text-[9px] font-bold uppercase tracking-wider w-12', stageColours[t.stage] || 'text-text-tertiary')}>
              {t.stage}
            </span>
            <span className="text-xs text-text-primary flex-1">{t.title}</span>
            <span className="text-[10px] text-text-tertiary">{t.department_id}</span>
          </div>
        ))}
      </div>
      {plan.skipped_stages && Object.entries(plan.skipped_stages).some(([_, v]) => v) && (
        <div className="mt-2 pt-2 border-t border-border/30">
          <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-1">Skipped Stages</p>
          {Object.entries(plan.skipped_stages).map(([stage, reason]) =>
            reason ? (
              <div key={stage} className="text-[10px] text-text-tertiary">
                <span className="font-medium">{stage}:</span> {reason}
              </div>
            ) : null
          )}
        </div>
      )}
    </div>
  )
}

// ─── Deliverable Panel ──────────────────────────────────────────────

// ─── Validation Results Display ──────────────────────────────────────

function ValidationResults({ checks }: { checks: ValidationCheck[] }) {
  if (!checks || checks.length === 0) return null
  return (
    <div className="rounded-lg border border-border bg-bg-primary/40 p-3 space-y-1.5">
      <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-1">Validation Checks</p>
      {checks.map((check, i) => (
        <div key={i} className="flex items-start gap-2">
          <span className={`text-xs mt-0.5 ${check.passed ? 'text-accent-green' : 'text-accent-red'}`}>
            {check.passed ? '✓' : '✗'}
          </span>
          <div className="flex-1 min-w-0">
            <span className="text-xs text-text-primary">{check.name.replace(/_/g, ' ')}</span>
            <span className="text-[10px] text-text-tertiary ml-2">{check.detail}</span>
            {!check.passed && check.output && (
              <pre className="text-[10px] font-mono text-text-tertiary bg-bg-tertiary rounded p-2 mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words">
                {check.output.slice(0, 500)}
              </pre>
            )}
          </div>
          {check.required === false && (
            <span className="text-[9px] text-text-tertiary/60 shrink-0">optional</span>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── File Manifest Display ──────────────────────────────────────────

function FileManifest({ files }: { files: FileManifestEntry[] }) {
  if (!files || files.length === 0) return null
  const actionIcon = { created: '+', modified: '~', deleted: '-' }
  const actionColour = { created: 'text-accent-green', modified: 'text-accent-yellow', deleted: 'text-accent-red' }
  return (
    <div className="rounded-lg border border-border bg-bg-primary/40 p-3">
      <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-1">
        Files Changed ({files.length})
      </p>
      <div className="space-y-0.5 max-h-40 overflow-y-auto">
        {files.map((f, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className={`text-xs font-mono font-bold ${actionColour[f.action] || 'text-text-tertiary'}`}>
              {actionIcon[f.action] || '?'}
            </span>
            <span className="text-[10px] font-mono text-text-secondary truncate">{f.path}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Deliverable Panel ──────────────────────────────────────────────

function DeliverablePanel({ taskId, taskStatus, isEngineering, onReview, onReject, onEngineeringApprove, onEngineeringRejectRevert, onEngineeringRejectNotes, reviewing }: {
  taskId: string; taskStatus: string; isEngineering?: boolean;
  onReview: (delId: string, decision: string, notes?: string) => void;
  onReject?: (delId: string) => void;
  onEngineeringApprove?: (taskId: string) => void;
  onEngineeringRejectRevert?: (taskId: string) => void;
  onEngineeringRejectNotes?: (taskId: string) => void;
  reviewing: boolean;
}) {
  const [activeTab, setActiveTab] = useState<'summary' | number>('summary')

  const delQuery = useQuery({
    queryKey: ['task-deliverable', taskId],
    queryFn: () => getTaskDeliverable(taskId),
  })
  const deliverable = delQuery.data

  // Fetch attempt history for tabbed view
  const attemptsQuery = useQuery({
    queryKey: ['task-attempts', taskId],
    queryFn: async () => {
      const res = await fetch(`/api/tasks/${taskId}/attempts`)
      if (!res.ok) return { attempts: [] }
      return res.json()
    },
    enabled: !!deliverable,
  })
  const attempts: Array<{ attempt: number; status: string; cost_usd: number; tokens_output: number; result_text: string | null; session_key: string }> = attemptsQuery.data?.attempts ?? []
  const hasMultipleAttempts = attempts.length > 1

  if (delQuery.isLoading) return <div className="animate-pulse h-16 bg-bg-tertiary rounded mt-2" />
  if (!deliverable) return null

  const validationData = deliverable.validation_json ? JSON.parse(deliverable.validation_json) : null
  const filesData: FileManifestEntry[] = deliverable.files_json ? JSON.parse(deliverable.files_json) : []

  const handleReject = () => {
    onReject?.(deliverable.id)
  }

  // Determine which content to show based on active tab
  const tabContent = activeTab === 'summary'
    ? deliverable.content
    : attempts.find(a => a.attempt === activeTab)?.result_text || '(No output recorded for this attempt)'

  return (
    <div className="mt-2 rounded-lg border border-border bg-bg-tertiary/50 overflow-hidden">
      {/* Tabs — only show if multiple attempts */}
      {hasMultipleAttempts && (
        <div className="flex items-center gap-0 border-b border-border/50 bg-bg-secondary/30 px-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={cn(
              'px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors shrink-0',
              activeTab === 'summary'
                ? 'border-accent-cyan text-accent-cyan'
                : 'border-transparent text-text-tertiary hover:text-text-secondary'
            )}
          >Summary</button>
          {attempts.map(a => (
            <button
              key={a.attempt}
              type="button"
              onClick={() => setActiveTab(a.attempt)}
              className={cn(
                'px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors shrink-0 flex items-center gap-1',
                activeTab === a.attempt
                  ? 'border-accent-purple text-accent-purple'
                  : 'border-transparent text-text-tertiary hover:text-text-secondary'
              )}
            >
              Attempt {a.attempt}
              {a.status === 'completed' && <span className="text-accent-green text-[9px]">✓</span>}
              {a.status === 'failed' && <span className="text-accent-red text-[9px]">✗</span>}
              {a.cost_usd > 0 && <span className="text-text-quaternary text-[9px]">${a.cost_usd.toFixed(2)}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="px-4 py-3 max-h-[70vh] overflow-y-auto space-y-3">
        {/* Validation results — show on summary tab */}
        {activeTab === 'summary' && validationData?.checks && <ValidationResults checks={validationData.checks} />}

        {/* File manifest — show on summary tab */}
        {activeTab === 'summary' && filesData.length > 0 && <FileManifest files={filesData} />}

        {/* Content */}
        <div
          className="text-sm text-text-secondary leading-relaxed whitespace-normal break-words
            [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-text-primary [&_h1]:mt-4 [&_h1]:mb-2
            [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-text-primary [&_h2]:mt-3 [&_h2]:mb-1.5
            [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-text-primary [&_h3]:mt-2 [&_h3]:mb-1
            [&_strong]:font-semibold [&_strong]:text-text-primary
            [&_p+p]:mt-2 [&_p+ul]:mt-2 [&_p+ol]:mt-2 [&_ul+p]:mt-2 [&_ol+p]:mt-2
            [&_ul]:list-disc [&_ul]:ml-5 [&_ul]:space-y-0.5
            [&_ol]:list-decimal [&_ol]:ml-5 [&_ol]:space-y-0.5
            [&_li]:text-text-secondary
            [&_code]:font-mono [&_code]:text-xs [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-bg-primary/60 [&_code]:text-text-primary [&_code]:border [&_code]:border-border/50
            [&_pre]:bg-bg-primary/60 [&_pre]:rounded-lg [&_pre]:p-3 [&_pre]:mt-2 [&_pre]:overflow-x-auto
            [&_pre_code]:text-xs [&_pre_code]:border-0 [&_pre_code]:p-0 [&_pre_code]:bg-transparent
            [&_table]:border-collapse [&_table]:mt-2 [&_table]:w-full
            [&_th]:border [&_td]:border [&_th]:border-border/50 [&_td]:border-border/50
            [&_th]:px-3 [&_td]:px-3 [&_th]:py-1.5 [&_td]:py-1.5 [&_th]:text-left [&_th]:text-text-primary [&_th]:font-medium [&_th]:text-xs
            [&_a]:text-accent-cyan [&_a]:underline [&_a]:underline-offset-2 [&_a]:decoration-accent-cyan/40 hover:[&_a]:decoration-accent-cyan/80 [&_a]:transition-colors
            [&_blockquote]:border-l-2 [&_blockquote]:border-accent-cyan/30 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-text-tertiary
            [&_hr]:border-border/50 [&_hr]:my-3"
          dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(tabContent) }}
        />

        {/* Task plan preview (for spec deliverables — summary tab only) */}
        {activeTab === 'summary' && <TaskPlanPreview content={deliverable.content} />}
      </div>
      <div className="px-3 py-1.5 border-t border-border/50 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 text-[10px] text-text-tertiary">
          {deliverable.model_used && <span className="font-mono">{deliverable.model_used}</span>}
          {deliverable.tokens_input > 0 && <span>{(deliverable.tokens_input + deliverable.tokens_output).toLocaleString()} tok</span>}
          {deliverable.cost_usd > 0 && <span>${deliverable.cost_usd.toFixed(4)}</span>}
          <Badge variant={deliverable.status === 'approved' ? 'green' : deliverable.status === 'pending_review' ? 'warning' : 'default'} className="text-[9px]">
            {deliverable.status.replace(/_/g, ' ')}
          </Badge>
          {validationData && (
            <Badge variant={validationData.passed ? 'green' : 'error'} className="text-[9px]">
              {validationData.passed ? 'Validation passed' : 'Validation failed'}
            </Badge>
          )}
        </div>

        {/* Engineering-specific approve/reject (pending_review with validation) */}
        {isEngineering && deliverable.status === 'pending_review' && (
          <div className="flex gap-1">
            <button onClick={() => onEngineeringRejectRevert?.(taskId)} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-accent-red hover:bg-accent-red/10 transition-colors disabled:opacity-50">
              <RotateCcw className="w-3 h-3" /> Revert
            </button>
            <button onClick={() => onEngineeringRejectNotes?.(taskId)} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-accent-yellow hover:bg-accent-yellow/10 transition-colors disabled:opacity-50">
              <ThumbsDown className="w-3 h-3" /> Notes
            </button>
            <button onClick={() => onEngineeringApprove?.(taskId)} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20 transition-colors disabled:opacity-50">
              <ThumbsUp className="w-3 h-3" /> Approve
            </button>
          </div>
        )}

        {/* Standard approve/reject (non-engineering) */}
        {!isEngineering && deliverable.status === 'pending_review' && (
          <div className="flex gap-1">
            <button onClick={handleReject} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-accent-red hover:bg-accent-red/10 transition-colors disabled:opacity-50">
              <ThumbsDown className="w-3 h-3" /> Reject
            </button>
            <button onClick={() => onReview(deliverable.id, 'approved')} disabled={reviewing}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20 transition-colors disabled:opacity-50">
              <ThumbsUp className="w-3 h-3" /> Approve
            </button>
          </div>
        )}
      </div>
      {deliverable.ceo_notes && (
        <div className="px-3 py-1.5 border-t border-border/50">
          <span className="text-[10px] text-text-tertiary italic">{deliverable.ceo_notes}</span>
        </div>
      )}
    </div>
  )
}


// ─── Stage Content (tasks + deliverables + gate) ────────────────────


// ── Task Expanded Details ─────────────────────────────────────────────────────
function TaskExpandedDetails({ task, projectId, isCurrent }: {
  task: { id: string; title: string; description?: string; department_id?: string; department_name?: string; priority: string; task_type?: string; status: string; stage: string; created_at: string; validation_attempts?: number; model_used?: string; token_actual?: number };
  projectId: string; isCurrent: boolean;
}) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({ title: task.title, description: task.description || '', priority: task.priority })
  const canEdit = task.status === 'queued'

  const editMut = useMutation({
    mutationFn: (updates: Record<string, unknown>) => updateTask(task.id, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      setEditing(false)
    },
  })

  if (editing && canEdit) {
    return (
      <div className="border-t border-border/50 pt-3 space-y-2">
        <input
          type="text"
          value={editForm.title}
          onChange={e => setEditForm(prev => ({ ...prev, title: e.target.value }))}
          className="w-full bg-bg-tertiary border border-border rounded px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50"
          autoFocus
        />
        <textarea
          value={editForm.description}
          onChange={e => setEditForm(prev => ({ ...prev, description: e.target.value }))}
          placeholder="Description"
          rows={3}
          className="w-full bg-bg-tertiary border border-border rounded px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50 resize-none"
        />
        <div className="flex items-center gap-2">
          <select value={editForm.priority} onChange={e => setEditForm(prev => ({ ...prev, priority: e.target.value }))}
            className="bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:outline-none">
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <div className="flex-1" />
          <button onClick={() => setEditing(false)} className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-text-tertiary hover:text-text-primary transition-colors">
            <X className="w-3 h-3" /> Cancel
          </button>
          <button
            onClick={() => editMut.mutate(editForm)}
            disabled={editMut.isPending || !editForm.title.trim()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30 ring-1 ring-accent-cyan/30 transition-all disabled:opacity-50"
          >
            <Check className="w-3 h-3" /> {editMut.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
        {editMut.isError && <p className="text-[10px] text-accent-red">{(editMut.error as Error).message}</p>}
      </div>
    )
  }

  return (
    <div className="border-t border-border/50 pt-3">
      <div className="space-y-2">
        {/* Description */}
        {task.description ? (
          <p className="text-xs text-text-secondary leading-relaxed">{task.description}</p>
        ) : (
          <p className="text-xs text-text-tertiary/50 italic">No description</p>
        )}
        {/* Metadata row */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-text-tertiary">
          {task.task_type && task.task_type !== 'feature' && <span>Type: <span className="text-text-secondary">{task.task_type}</span></span>}
          {task.model_used && <span>Model: <span className="text-text-secondary">{task.model_used}</span></span>}
          {task.token_actual ? <span>Tokens: <span className="text-text-secondary">{task.token_actual.toLocaleString()}</span></span> : null}
          {task.validation_attempts ? <span>Attempts: <span className="text-text-secondary">{task.validation_attempts}</span></span> : null}
          <span>Created: <span className="text-text-secondary">{new Date(task.created_at).toLocaleDateString()}</span></span>
        </div>
        {/* Status reason banner (blocked/failed tasks) */}
        {(task as any).status_reason && (task.status === 'blocked' || task.status === 'failed') && (
          <div className="mt-1 px-2.5 py-1.5 rounded-md bg-accent-red/10 border border-accent-red/20 text-[11px] text-accent-red leading-relaxed">
            <span className="font-medium">Reason:</span> {(task as any).status_reason}
          </div>
        )}
        {/* Engine/Model override (queued engineering build tasks only) */}
        {canEdit && isCurrent && task.department_id === 'engineering' && task.stage === 'build' && (
          <EngineOverrideChips taskId={task.id} projectId={projectId} currentEngine={(task as any).engine_override} currentModel={(task as any).model_override} />
        )}
        {/* Edit button (queued tasks only) */}
        {canEdit && isCurrent && (
          <button
            onClick={() => { setEditForm({ title: task.title, description: task.description || '', priority: task.priority }); setEditing(true) }}
            className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-text-tertiary hover:text-accent-cyan hover:bg-accent-cyan/10 transition-colors"
          >
            <Pencil className="w-3 h-3" /> Edit
          </button>
        )}
      </div>
    </div>
  )
}

/** Render engine model options, grouping by `group` when present. */
function renderEngineModelOptions(models: EngineModel[]) {
  const hasGroups = models.some((m: any) => m.group)
  if (!hasGroups) {
    return models.map((m: any) => <option key={m.id} value={m.id}>{m.label}</option>)
  }
  const groups: { name: string; items: EngineModel[] }[] = []
  const seen = new Map<string, number>()
  for (const m of models) {
    const g = (m as any).group || 'Other'
    if (seen.has(g)) { groups[seen.get(g)!].items.push(m) }
    else { seen.set(g, groups.length); groups.push({ name: g, items: [m] }) }
  }
  return groups.map(g => (
    <optgroup key={g.name} label={g.name}>
      {g.items.map((m: any) => <option key={m.id} value={m.id}>{m.label}</option>)}
    </optgroup>
  ))
}

/**
 * Engine/Model override chips for queued engineering build tasks.
 * Allows per-task engine and model selection.
 * Model dropdown is engine-aware: shows correct models for the selected engine.
 */
function EngineOverrideChips({ taskId, projectId, currentEngine, currentModel }: {
  taskId: string; projectId: string; currentEngine: string | null; currentModel: string | null;
}) {
  const queryClient = useQueryClient()

  const engineModelsQuery = useQuery({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })

  const updateMut = useMutation({
    mutationFn: (updates: Record<string, unknown>) => updateTask(taskId, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    },
  })

  const engines = engineModelsQuery.data || {}
  const selectedEngine = currentEngine || ''

  // Show model picker for any CLI engine that has models
  const engineModels = selectedEngine ? (engines[selectedEngine] || []) : []
  const showModelPicker = selectedEngine && selectedEngine !== 'openclaw' && engineModels.length > 0

  const modelDefaultLabel = selectedEngine === 'claude-code'
    ? '(subscription default)'
    : selectedEngine === 'cursor'
    ? '(engine default)'
    : '(project default)'

  return (
    <div className="flex flex-wrap items-center gap-2 py-1">
      <span className="text-[10px] text-text-tertiary font-medium">Engine:</span>
      <select
        value={selectedEngine}
        onChange={(e) => {
          const val = e.target.value || null
          updateMut.mutate({ engine_override: val, model_override: null })
        }}
        className={cn(
          'text-[10px] rounded-md px-1.5 py-0.5 border transition-all cursor-pointer',
          'focus:outline-none focus:ring-1 focus:ring-accent-yellow/30',
          selectedEngine
            ? 'bg-accent-yellow/10 border-accent-yellow/30 text-accent-yellow font-medium'
            : 'bg-bg-tertiary border-border text-text-tertiary'
        )}
      >
        <option value="">(project default)</option>
        <option value="openclaw">🤖 OpenClaw</option>
        <option value="claude-code">⚡ Claude Code</option>
        <option value="cursor">⚡ Cursor</option>
      </select>

      {showModelPicker && (
        <>
          <span className="text-[10px] text-text-tertiary font-medium">Model:</span>
          <select
            value={currentModel || ''}
            onChange={(e) => updateMut.mutate({ model_override: e.target.value || null })}
            className={cn(
              'text-[10px] rounded-md px-1.5 py-0.5 border transition-all cursor-pointer',
              'focus:outline-none focus:ring-1 focus:ring-accent-purple/30',
              currentModel
                ? 'bg-accent-purple/10 border-accent-purple/30 text-accent-purple font-medium'
                : 'bg-bg-tertiary border-border text-text-tertiary'
            )}
          >
            <option value="">{modelDefaultLabel}</option>
            {renderEngineModelOptions(engineModels)}
          </select>
        </>
      )}

      {updateMut.isPending && <Loader2 className="w-3 h-3 text-text-tertiary animate-spin" />}
    </div>
  )
}

function StageContent({ projectId, stageKey, stageLabel, stageEmoji, currentStage, stages, tasks, briefExists, brief, pipelineRunning, taskSessionKeys, pipelineCurrentTaskId, resetTaskConfirm, setResetTaskConfirm, resetTaskMut, onManualRunStart, lastActivity, onClearResumeStage }: {
  projectId: string; stageKey: string; stageLabel: string; stageEmoji: string; pipelineRunning?: boolean; taskSessionKeys?: Record<string, string>; pipelineCurrentTaskId?: string | null; lastActivity?: Record<string, { message: string; time: number }>;
  currentStage: string; stages: StageDefinition[]; tasks: any[]; briefExists: boolean; brief?: any;
  onManualRunStart?: () => void; onClearResumeStage?: () => void;
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const currentIdx = stages.findIndex(s => s.key === currentStage)
  const stageIdx = stages.findIndex(s => s.key === stageKey)
  const isCurrent = stageKey === currentStage
  const isPast = stageIdx < currentIdx
  const isFuture = stageIdx > currentIdx
  const prevStage = stageIdx > 0 ? stages[stageIdx - 1] : null

  // Tasks for this stage
  const stageTasks = tasks.filter(t => t.stage === stageKey)
  const doneTasks = stageTasks.filter(t => t.status === 'done')

  // State
  const [running, setRunning] = useState<string | null>(null)
  const [expandedTask, setExpandedTask] = useState<string | null>(null)
  const [addingTask, setAddingTask] = useState(false)
  const [newTask, setNewTask] = useState({ title: '', description: '', priority: 'medium', department_id: '' })
  const [deleteConfirm, setDeleteConfirm] = useState<{ id: string; title: string } | null>(null)
  const [rejectDialog, setRejectDialog] = useState<string | null>(null)  // deliverable id
  const [sendBackDialog, setSendBackDialog] = useState(false)
  const [sendBackReason, setSendBackReason] = useState('')
  const [returnToIdeasConfirm, setReturnToIdeasConfirm] = useState(false)
  const [errorNotice, setErrorNotice] = useState<string | null>(null)
  const [sessionViewer, setSessionViewer] = useState<{ sessionKey: string; taskTitle: string; taskId?: string; isCliTask?: boolean; isRunning?: boolean; attempt?: number } | null>(null)

  // Gate query (only for current stage)
  const gateQuery = useQuery({
    queryKey: ['gate-validation', projectId],
    queryFn: () => validateGate(projectId),
    enabled: isCurrent,
    refetchInterval: 30000,
  })

  const advanceMut = useMutation({
    mutationFn: () => directAdvance(projectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-gates'] })
    },
  })

  const sendBackMut = useMutation({
    mutationFn: (reason: string) => sendBackStage(projectId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      // Clear stale resumeFromStage so next pipeline starts from the correct stage
      onClearResumeStage?.()
    },
  })

  const returnToIdeasMut = useMutation({
    mutationFn: () => returnToIdeas(projectId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      queryClient.invalidateQueries({ queryKey: ['ideas'] })
      if (data.ideaId) {
        navigate(`/ideas?idea=${data.ideaId}`)
      } else {
        navigate('/') 
      }
    },
  })

  const transitionMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => transitionTask(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
    },
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteTask(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
    },
  })

  const handleDeleteTask = (taskId: string, title: string) => {
    setDeleteConfirm({ id: taskId, title })
  }

  const createMut = useMutation({
    mutationFn: (task: { title: string; description: string; priority: string; department_id?: string }) =>
      createTask({ ...task, project_id: projectId, stage: stageKey, status: 'queued', department_id: task.department_id || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      setAddingTask(false)
      setNewTask({ title: '', description: '', priority: 'medium', department_id: '' })
    },
  })

  const reviewMut = useMutation({
    mutationFn: ({ id, decision, notes }: { id: string; decision: string; notes?: string }) =>
      reviewDeliverable(id, decision, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      queryClient.invalidateQueries({ queryKey: ['project-costs', projectId] })
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      setExpandedTask(null)
    },
  })

  // Engineering-specific mutations
  const [engRejectRevertDialog, setEngRejectRevertDialog] = useState<string | null>(null)
  const [engRejectNotesDialog, setEngRejectNotesDialog] = useState<string | null>(null)

  const engApproveMut = useMutation({
    mutationFn: (taskId: string) => approveEngineeringTask(taskId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      queryClient.invalidateQueries({ queryKey: ['gate-validation', projectId] })
      setExpandedTask(null)
    },
  })

  const engRejectRevertMut = useMutation({
    mutationFn: ({ taskId, notes }: { taskId: string; notes?: string }) => rejectEngineeringTaskRevert(taskId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      setExpandedTask(null)
    },
  })

  const engRejectNotesMut = useMutation({
    mutationFn: ({ taskId, notes }: { taskId: string; notes?: string }) => rejectEngineeringTaskNotes(taskId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      setExpandedTask(null)
    },
  })

  const handleSendBack = () => {
    setSendBackDialog(true)
  }

  const handleRunTask = async (taskId: string) => {
    setRunning(taskId)
    onManualRunStart?.()
    try {
      const res = await fetch(`/api/tasks/${taskId}/run`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to start task')
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    } catch (err) {
      setErrorNotice((err as Error).message)
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    } finally {
      setRunning(null)
    }
  }

  const [stopping, setStopping] = useState<string | null>(null)
  const handleStopTask = async (taskId: string) => {
    setStopping(taskId)
    try {
      await fetch(`/api/tasks/${taskId}/abort`, { method: 'POST' })
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    } catch (err) {
      setErrorNotice((err as Error).message)
    } finally {
      setStopping(null)
    }
  }

  const gate = gateQuery.data

  // ── Idea stage ──
  if (stageKey === 'idea') {
    return (
      <div className="py-8 text-center">
        <span className="text-3xl mb-2 block">💡</span>
        <p className="text-xs text-text-tertiary">The original idea. View it in Ideas Lab.</p>
      </div>
    )
  }

  // ── Brief stage — tabbed version viewer ──
  if (stageKey === 'brief') {
    return <BriefStageViewer projectId={projectId} brief={brief} />
  }

  // ── Task stages (spec, design, build, test, launch, etc.) ──

  // Future stage — locked
  if (isFuture) {
    return (
      <div className="space-y-2">
        {stageTasks.length === 0 ? (
          <div className="py-6 text-center">
            <Lock className="w-6 h-6 text-text-tertiary/30 mx-auto mb-2" />
            <p className="text-xs text-text-tertiary">Tasks will appear when this stage is reached</p>
            {prevStage && <p className="text-[10px] text-text-tertiary/60 mt-1">Unlocks after {prevStage.emoji} {prevStage.label} approval</p>}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-2">
              <Lock className="w-3 h-3 text-text-tertiary/50" />
              <p className="text-[10px] text-text-tertiary">
                {stageTasks.length} task{stageTasks.length !== 1 ? 's' : ''} planned · Unlocks after {prevStage?.emoji} {prevStage?.label} approval
              </p>
            </div>
            {stageTasks.map(task => (
              <div key={task.id} className="rounded-lg border border-border/30 bg-bg-secondary/60 p-2.5">
                <p className="text-xs text-text-secondary">{task.title}</p>
                <div className="flex items-center gap-2 mt-0.5">
                  {task.department_name && <span className="text-[10px] text-text-tertiary">{task.department_name}</span>}
                  <span className={cn('text-[9px] font-medium px-1.5 py-0.5 rounded',
                    task.priority === 'critical' ? 'text-accent-red bg-accent-red/10' :
                    task.priority === 'high' ? 'text-accent-yellow bg-accent-yellow/10' :
                    task.priority === 'medium' ? 'text-accent-cyan bg-accent-cyan/10' :
                    'text-text-tertiary bg-bg-tertiary'
                  )}>{task.priority}</span>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    )
  }

  // ── Current or past stage — show tasks with actions ──
  return (
    <div className="space-y-3">
      {/* No tasks message */}
      {isCurrent && stageTasks.length === 0 && (
        <div className="py-6 text-center">
          <ListTodo className="w-8 h-8 text-text-tertiary mx-auto mb-2" />
          <p className="text-xs text-text-tertiary">No tasks yet for this stage</p>
          <p className="text-[10px] text-text-tertiary/60 mt-1">Tasks are created from the Spec deliverable when approved</p>
        </div>
      )}

      {/* Stage summary */}
      {stageTasks.length > 0 && (
        <div className="flex items-center justify-between">
          <div className="flex flex-wrap gap-2">
            {['in_progress', 'validating', 'pending_review', 'review', 'queued', 'done', 'blocked'].map(status => {
              const count = stageTasks.filter(t => t.status === status).length
              if (count === 0) return null
              const cfg = TASK_STATUS_CONFIG[status]
              return (
                <div key={status} className="flex items-center gap-1">
                  <div className={cn('w-1.5 h-1.5 rounded-full', cfg.dot)} />
                  <span className={cn('text-[10px] font-medium', cfg.colour)}>{count} {cfg.label}</span>
                </div>
              )
            })}
          </div>
          <button onClick={() => setAddingTask(!addingTask)}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-text-tertiary hover:text-accent-cyan hover:bg-accent-cyan/10 transition-colors shrink-0">
            <Plus className="w-3 h-3" /> Add
          </button>
        </div>
      )}


      {addingTask && (
        <div className="rounded-lg border border-accent-cyan/30 bg-bg-secondary p-3 space-y-2">
          <input type="text" placeholder="Task title" value={newTask.title}
            onChange={e => setNewTask({ ...newTask, title: e.target.value })}
            className="w-full bg-bg-tertiary border border-border rounded px-3 py-1.5 text-sm text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50" autoFocus />
          <textarea placeholder="Description (optional)" value={newTask.description}
            onChange={e => setNewTask({ ...newTask, description: e.target.value })} rows={2}
            className="w-full bg-bg-tertiary border border-border rounded px-3 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary/50 focus:outline-none focus:border-accent-cyan/50 resize-none" />
          <div className="flex items-center gap-2">
            <select value={newTask.priority} onChange={e => setNewTask({ ...newTask, priority: e.target.value })}
              className="bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:outline-none">
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select value={newTask.department_id} onChange={e => setNewTask({ ...newTask, department_id: e.target.value })}
              className="bg-bg-tertiary border border-border rounded px-2 py-1 text-xs text-text-primary focus:outline-none">
              <option value="">No department</option>
              <option value="product">Product</option>
              <option value="design">Design</option>
              <option value="engineering">Engineering</option>
              <option value="qa">QA</option>
              <option value="ops">Ops</option>
              <option value="marketing">Marketing</option>
            </select>
            <div className="flex-1" />
            <button onClick={() => { setAddingTask(false); setNewTask({ title: '', description: '', priority: 'medium', department_id: '' }) }}
              className="px-2 py-1 rounded text-xs text-text-tertiary hover:text-text-primary transition-colors">Cancel</button>
            <button onClick={() => newTask.title.trim() && createMut.mutate(newTask)}
              disabled={!newTask.title.trim() || createMut.isPending}
              className="px-3 py-1 rounded-md text-xs font-medium bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30 ring-1 ring-accent-cyan/30 disabled:opacity-50 transition-all">
              {createMut.isPending ? 'Adding…' : 'Add'}
            </button>
          </div>
        </div>
      )}

      {/* Task list */}
      {stageTasks.map(task => {
        const cfg = TASK_STATUS_CONFIG[task.status] ?? TASK_STATUS_CONFIG.queued
        const transitions = (isCurrent || isPast) ? (TASK_TRANSITIONS[task.status] ?? []) : []
        const isExpanded = expandedTask === task.id
        const hasDeliverable = task.status === 'review' || task.status === 'done' || task.status === 'pending_review'
        const isNextInSequence = stageKey === 'build' ? task.sort_order === Math.min(...stageTasks.filter(t => t.status === 'queued').map(t => t.sort_order ?? 999)) : true
        const hasActiveTask = stageTasks.some(t => t.status === 'in_progress' || t.status === 'validating' || t.status === 'manual_in_progress')
        const canRun = isCurrent && task.status === 'queued' && task.department_id && isNextInSequence && !hasActiveTask
        // Check if preceding tasks in same stage are approved (done/skipped)
        const sortedStageTasks = [...stageTasks].sort((a: any, b: any) => (a.sort_order ?? 999) - (b.sort_order ?? 999))
        const taskSortIdx = sortedStageTasks.findIndex((t: any) => t.id === task.id)
        const precedingIncomplete = taskSortIdx > 0 && sortedStageTasks.slice(0, taskSortIdx).some((t: any) => t.status !== 'done' && t.status !== 'skipped')

        return (
          <div key={task.id} className={cn(
              'rounded-lg border-2 bg-bg-secondary overflow-hidden transition-all duration-300',
              (running === task.id || task.status === 'in_progress' || task.status === 'validating' || pipelineCurrentTaskId === task.id)
                ? 'border-accent-cyan shadow-[0_0_20px_rgba(34,211,238,0.25),0_0_40px_rgba(34,211,238,0.1)] bg-accent-cyan/[0.03]'
                : (task.status === 'review' || task.status === 'pending_review')
                ? 'border-accent-yellow shadow-[0_0_16px_rgba(234,179,8,0.2),0_0_32px_rgba(234,179,8,0.08)] bg-accent-yellow/[0.03]'
                : task.status === 'done'
                ? 'border-accent-green/50'
                : task.status === 'manual_in_progress'
                ? 'border-accent-purple/60 shadow-[0_0_16px_rgba(168,85,247,0.2),0_0_32px_rgba(168,85,247,0.08)] bg-accent-purple/[0.03]'
                : task.status === 'blocked'
                ? 'border-accent-red/60 shadow-[0_0_12px_rgba(239,68,68,0.15)]'
                : 'border-border'
            )}>
            <div
              className="p-3 flex items-center gap-3 cursor-pointer hover:bg-bg-tertiary/30 transition-colors"
              onClick={() => setExpandedTask(isExpanded ? null : task.id)}
            >
              <div className={cn('w-2 h-2 rounded-full shrink-0', cfg.dot)} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-medium text-text-primary truncate">{task.title}</p>
                  {task.status === 'review' && <span className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-accent-yellow/10 text-accent-yellow shrink-0">Review</span>}
                  {task.status === 'manual_in_progress' && <span className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-accent-purple/10 text-accent-purple shrink-0">👤 Manual</span>}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  {task.department_name && <span className="text-[10px] text-text-tertiary">{task.department_name}</span>}
                  <span className={cn('text-[9px] font-medium px-1.5 py-0.5 rounded',
                    task.priority === 'critical' ? 'text-accent-red bg-accent-red/10' :
                    task.priority === 'high' ? 'text-accent-yellow bg-accent-yellow/10' :
                    task.priority === 'medium' ? 'text-accent-cyan bg-accent-cyan/10' :
                    'text-text-tertiary bg-bg-tertiary'
                  )}>{task.priority}</span>
                  {task.description && <span className="text-[10px] text-text-tertiary/60 truncate max-w-[180px]">{task.description}</span>}
                  {task.engine_override && (
                    <span className="text-[9px] font-medium px-1 py-0.5 rounded bg-accent-yellow/10 text-accent-yellow">
                      ⚡ {task.engine_override === 'claude-code' ? 'CC' : task.engine_override === 'cursor' ? 'Cur' : task.engine_override}
                    </span>
                  )}
                  {(task.status === 'in_progress' || task.status === 'validating') && (
                    <ElapsedTimer startedAt={(task as any).started_at} />
                  )}
                  {(task.status === 'in_progress') && lastActivity?.[task.id] && (
                    <LastActivityLabel activity={lastActivity[task.id]} />
                  )}
                </div>
              </div>
              <div className="flex gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                {canRun && task.status !== 'in_progress' && !precedingIncomplete && (
                  <button type="button" onClick={() => handleRunTask(task.id)} disabled={running === task.id || !!pipelineRunning}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30 ring-1 ring-accent-cyan/30 transition-all disabled:opacity-50">
                    {running === task.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                    {running === task.id ? 'Running…' : 'Run'}
                  </button>
                )}
                {canRun && task.status !== 'in_progress' && precedingIncomplete && (
                  <span className="text-[10px] text-text-quaternary italic px-2" title="Previous task must be approved first">
                    ⏳ Waiting for previous task
                  </span>
                )}
                {canRun && task.status !== 'in_progress' && !precedingIncomplete && (
                  <button type="button" onClick={async () => {
                    try { await claimTask(task.id); queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] }) }
                    catch (e: any) { alert('Cannot claim task: ' + e.message) }
                  }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-purple/20 text-accent-purple hover:bg-accent-purple/30 ring-1 ring-accent-purple/20 transition-all">
                    <Hand className="w-3 h-3" /> I'll Do This
                  </button>
                )}
                {task.status === 'manual_in_progress' && (
                  <>
                    <button type="button" onClick={async () => {
                      try {
                        const result = await completeManualTask(task.id)
                        if (!result.ok) { alert('Completion failed: ' + (result.error || 'Validation failed')) }
                        queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
                      } catch (e: any) { alert(e.message) }
                    }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-green/20 text-accent-green hover:bg-accent-green/30 ring-1 ring-accent-green/20 transition-all">
                      <CheckCircle className="w-3 h-3" /> Mark Complete
                    </button>
                    <button type="button" onClick={async () => {
                      try { await unclaimTask(task.id); queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] }) }
                      catch (e: any) { alert(e.message) }
                    }}
                      className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-text-tertiary hover:text-accent-red hover:bg-accent-red/10 transition-all">
                      <XCircle className="w-3 h-3" /> Cancel
                    </button>
                  </>
                )}
                {(task.status === 'in_progress' || running === task.id) && (
                  <button type="button" onClick={() => handleStopTask(task.id)} disabled={stopping === task.id}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-accent-red/20 text-accent-red hover:bg-accent-red/30 ring-1 ring-accent-red/30 transition-all disabled:opacity-50">
                    {stopping === task.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Square className="w-3 h-3" />}
                    {stopping === task.id ? 'Stopping…' : 'Stop'}
                  </button>
                )}
                {(running === task.id || task.status !== 'queued' || pipelineCurrentTaskId === task.id || task.status === 'blocked') && (
                  <button
                    type="button"
                    onClick={() => {
                      const liveKey = taskSessionKeys?.[task.id]
                      const dbKey = (task as any).last_session_key
                      const sessionKey = liveKey || dbKey
                      if (!sessionKey) return
                      const isCliTask = sessionKey.startsWith('cli:')
                      const taskRunning = task.status === 'in_progress' || running === task.id || pipelineCurrentTaskId === task.id
                      setSessionViewer({
                        sessionKey,
                        taskTitle: task.title,
                        taskId: task.id,
                        isCliTask,
                        isRunning: taskRunning,
                        attempt: (task as any).last_attempt || 1,
                      })
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-accent-magenta/10 text-accent-magenta hover:bg-accent-magenta/20 ring-1 ring-accent-magenta/20 transition-all"
                  >
                    <MessageSquare className="w-3 h-3" />
                    Session
                  </button>
                )}
                {transitions.length > 0 && transitions.map(t => (
                  <button key={t.to} type="button" onClick={() => transitionMut.mutate({ id: task.id, status: t.to })}
                    disabled={transitionMut.isPending}
                    className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors disabled:opacity-50">
                    <t.icon className="w-3 h-3" />{t.label}
                  </button>
                ))}
                
                {task.status !== 'in_progress' && (
                  <button type="button" onClick={() => handleDeleteTask(task.id, task.title)}
                    disabled={deleteMut.isPending}
                    className="p-1 rounded text-text-tertiary/40 hover:text-accent-red hover:bg-accent-red/10 transition-colors disabled:opacity-50">
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
                {task.status !== 'queued' && task.status !== 'in_progress' && task.status !== 'validating' && setResetTaskConfirm && (
                  <button type="button" onClick={() => setResetTaskConfirm({ id: task.id, title: task.title, department_id: task.department_id })}
                    disabled={resetTaskMut?.isPending}
                    className="p-1 rounded text-text-tertiary/40 hover:text-accent-magenta hover:bg-accent-magenta/10 transition-colors disabled:opacity-50"
                    title="Reset task to queued">
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
              <ChevronDown className={cn('w-3 h-3 text-text-tertiary transition-transform shrink-0', isExpanded && 'rotate-180')} />
            </div>
            {isExpanded && (
              <div className="px-3 pb-3 space-y-3">
                <TaskExpandedDetails task={task} projectId={projectId} isCurrent={isCurrent} />
                {hasDeliverable && (
                  <DeliverablePanel taskId={task.id} taskStatus={task.status}
                    isEngineering={task.department_id === 'engineering' && task.stage === 'build'}
                    onReview={(delId, decision, notes) => reviewMut.mutate({ id: delId, decision, notes })}
                    onReject={(delId) => setRejectDialog(delId)}
                    onEngineeringApprove={(tid) => engApproveMut.mutate(tid)}
                    onEngineeringRejectRevert={(tid) => setEngRejectRevertDialog(tid)}
                    onEngineeringRejectNotes={(tid) => setEngRejectNotesDialog(tid)}
                    reviewing={reviewMut.isPending || engApproveMut.isPending || engRejectRevertMut.isPending || engRejectNotesMut.isPending} />
                )}
              </div>
            )}
          </div>
        )
      })}

      {/* Gate actions (current stage only) */}
      {isCurrent && gate && (
        <div className="mt-4 pt-3 border-t border-border/50 space-y-2">
          {gate.requirementText && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-text-tertiary">Gate:</span>
              <span className={gate.ok ? 'text-accent-green' : 'text-accent-yellow'}>{gate.requirementText}</span>
              {gate.ok && <CheckCircle2 className="w-3 h-3 text-accent-green" />}
            </div>
          )}
          {(gate.taskCount ?? 0) > 0 && (
            <div className="text-xs text-text-tertiary">
              {gate.doneCount} / {gate.taskCount} tasks completed
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="primary" size="sm"
              onClick={() => advanceMut.mutate()}
              disabled={advanceMut.isPending || !gate.ok}>
              {advanceMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />}
              {gate.ok ? 'Approve & Advance' : 'Complete tasks to advance'}
            </Button>
            {stageKey === 'spec' ? (
              <Button variant="danger" size="sm" onClick={() => setReturnToIdeasConfirm(true)} disabled={returnToIdeasMut.isPending || !!pipelineRunning}>
                <Undo2 className="w-3.5 h-3.5 mr-1.5" /> Return to Ideas
              </Button>
            ) : currentIdx > 0 ? (
              <Button variant="secondary" size="sm" onClick={handleSendBack} disabled={sendBackMut.isPending}>
                <Undo2 className="w-3.5 h-3.5 mr-1.5" /> Send Back
              </Button>
            ) : null}
          </div>
          {advanceMut.isSuccess && <p className="text-xs text-accent-green">✓ Stage advanced!</p>}
          {advanceMut.error && <p className="text-xs text-accent-red">{(advanceMut.error as Error).message}</p>}
          {sendBackMut.error && <p className="text-xs text-accent-red">{(sendBackMut.error as Error).message}</p>}
        </div>
      )}

      {/* Past stage summary */}
      {isPast && stageTasks.length > 0 && (
        <div className="text-xs text-accent-green flex items-center gap-1.5 mt-2">
          <CheckCircle2 className="w-3 h-3" />
          {doneTasks.length}/{stageTasks.length} tasks completed
        </div>
      )}

      {/* Dialogs */}
      <ConfirmDialog
        open={!!deleteConfirm}
        title="Delete Task"
        message={`Are you sure you want to delete "${deleteConfirm?.title}"? This cannot be undone.`}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={() => { if (deleteConfirm) { deleteMut.mutate(deleteConfirm.id); setDeleteConfirm(null) } }}
        onCancel={() => setDeleteConfirm(null)}
      />
      <InputDialog
        open={!!rejectDialog}
        title="Reject Deliverable"
        placeholder="What needs to change?"
        submitLabel="Reject"
        submitVariant="danger"
        minLength={3}
        onSubmit={(notes) => { if (rejectDialog) { reviewMut.mutate({ id: rejectDialog, decision: 'rejected', notes }); setRejectDialog(null) } }}
        onCancel={() => setRejectDialog(null)}
      />
      {/* Send Back confirmation */}
      {sendBackDialog && (
        <Modal open={true} onClose={() => { setSendBackDialog(false); setSendBackReason('') }} title="Send Back to Previous Stage">
          <div className="space-y-4">
            <div className="rounded-lg bg-accent-red/5 border border-accent-red/20 p-3">
              <p className="text-sm text-text-primary font-medium">Send back from <strong>{stages.find(s => s.key === currentStage)?.label ?? currentStage}</strong> to <strong>{prevStage?.label ?? 'previous stage'}</strong>?</p>
              <ul className="mt-3 text-xs text-text-secondary space-y-1.5 list-disc list-inside">
                <li>All tasks in <strong>{currentStage}</strong> will be reset to "queued"</li>
                <li>Files from this stage will be reverted to end-of-previous-stage state</li>
                <li className="text-accent-yellow">⚠️ This cannot be undone</li>
              </ul>
            </div>
            <div>
              <label className="text-xs text-text-secondary block mb-1.5">Reason (required)</label>
              <textarea
                value={sendBackReason}
                onChange={(e) => setSendBackReason(e.target.value)}
                placeholder="Why is this being sent back?"
                rows={3}
                className="w-full rounded-md bg-bg-tertiary border border-border text-xs text-text-primary px-3 py-2 focus:outline-none focus:ring-1 focus:ring-accent-cyan/50 resize-none"
              />
            </div>
            {sendBackMut.error && <p className="text-xs text-accent-red">{(sendBackMut.error as Error).message}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => { setSendBackDialog(false); setSendBackReason('') }}>Cancel</Button>
              <Button variant="danger" size="sm"
                onClick={() => { if (sendBackReason.trim().length >= 5) { sendBackMut.mutate(sendBackReason); setSendBackDialog(false); setSendBackReason('') } }}
                disabled={sendBackMut.isPending || sendBackReason.trim().length < 5}>
                {sendBackMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                Send Back
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {/* Return to Ideas confirmation */}
      <Modal open={returnToIdeasConfirm} onClose={() => setReturnToIdeasConfirm(false)} title="Return to Ideas Lab">
        <div className="space-y-4">
          <div className="rounded-lg bg-accent-red/5 border border-accent-red/20 p-3">
            <p className="text-sm text-text-primary font-medium">⚠️ This will dissolve the project</p>
            <ul className="mt-2 text-xs text-text-secondary space-y-1 list-disc list-inside">
              <li>All tasks and deliverables will be deleted</li>
              <li>The approved brief will be removed</li>
              <li>The project will be deleted from the pipeline</li>
              <li>The idea will return to <strong className="text-accent-cyan">Exploring</strong> status</li>
              <li className="text-accent-green font-medium">Canvas items will be preserved ✓</li>
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setReturnToIdeasConfirm(false)}>Cancel</Button>
            <Button variant="danger" size="sm" onClick={() => { returnToIdeasMut.mutate(); setReturnToIdeasConfirm(false) }}
              disabled={returnToIdeasMut.isPending}>
              {returnToIdeasMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
              Yes, Return to Ideas
            </Button>
          </div>
        </div>
      </Modal>

      <InputDialog
        open={!!engRejectRevertDialog}
        title="Reject & Revert"
        placeholder="Why is this being reverted? The code will be rolled back."
        submitLabel="Revert"
        submitVariant="danger"
        minLength={3}
        onSubmit={(notes) => { if (engRejectRevertDialog) { engRejectRevertMut.mutate({ taskId: engRejectRevertDialog, notes }); setEngRejectRevertDialog(null) } }}
        onCancel={() => setEngRejectRevertDialog(null)}
      />
      <InputDialog
        open={!!engRejectNotesDialog}
        title="Reject with Notes"
        placeholder="What needs to change? The code stays on disk for the agent to fix."
        submitLabel="Send Back"
        submitVariant="danger"
        minLength={3}
        onSubmit={(notes) => { if (engRejectNotesDialog) { engRejectNotesMut.mutate({ taskId: engRejectNotesDialog, notes }); setEngRejectNotesDialog(null) } }}
        onCancel={() => setEngRejectNotesDialog(null)}
      />
      <NoticeDialog
        open={!!errorNotice}
        title="Task Failed"
        message={errorNotice || ''}
        variant="error"
        onClose={() => setErrorNotice(null)}
      />
      {sessionViewer && (sessionViewer.isCliTask ? (
        <CliSessionDialog
          taskId={sessionViewer.taskId!}
          taskTitle={sessionViewer.taskTitle}
          attempt={sessionViewer.attempt}
          isRunning={sessionViewer.isRunning}
          onClose={() => setSessionViewer(null)}
        />
      ) : (
        <SessionViewerDialog
          sessionKey={sessionViewer.sessionKey}
          taskTitle={sessionViewer.taskTitle}
          onClose={() => setSessionViewer(null)}
        />
      ))}
    </div>
  )
}

// ─── Impact Assessment Banner ─────────────────────────────────────────

function ImpactBanner({ assessment, projectId, ideaId }: { assessment: ImpactAssessment; projectId: string; ideaId?: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const decideMut = useMutation({
    mutationFn: ({ itemId, decision, notes }: { itemId: string; decision: string; notes?: string }) =>
      decideOnItem(itemId, decision, notes),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['active-assessment', projectId] }) },
  })

  const dismissMut = useMutation({
    mutationFn: () => updateAssessmentStatus(assessment.id, 'dismissed'),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['active-assessment', projectId] }) },
  })

  const affectedItems = assessment.items.filter(i => i.impact_level !== 'none')
  const undecidedItems = affectedItems.filter(i => !i.ceo_decision)
  const isActionable = assessment.status === 'ready' && undecidedItems.length > 0

  return (
    <Card className="mb-4 border-accent-yellow/30">
      <CardContent className="py-3">
        <div className="flex items-start justify-between gap-3 mb-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-accent-yellow" />
            <p className="text-xs font-semibold text-text-primary">Impact Assessment</p>
          </div>
          {(assessment.status === 'pending' || assessment.status === 'ready') && (
            <Button variant="secondary" size="sm" onClick={() => dismissMut.mutate()} disabled={dismissMut.isPending}>Dismiss</Button>
          )}
        </div>
        {assessment.summary && <p className="text-xs text-text-secondary mb-2">{assessment.summary}</p>}
        {assessment.pendingQuestions > 0 && (
          <Button variant="primary" size="sm" onClick={() => navigate(`/ideas?open=${ideaId || assessment.project_id}`)} className="mb-2">
            <MessageSquare className="w-3.5 h-3.5 mr-1.5" /> Answer {assessment.pendingQuestions} Question{assessment.pendingQuestions !== 1 ? 's' : ''}
          </Button>
        )}
        {affectedItems.map(item => (
          <div key={item.id} className="rounded-lg border border-border bg-bg-secondary p-2 mb-1 flex items-start gap-2">
            <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
              item.impact_level === 'major' || item.impact_level === 'invalidated' ? 'bg-accent-red' : 'bg-accent-yellow'
            )} />
            <div className="flex-1 min-w-0">
              <span className="text-xs text-text-primary">{item.task_title}</span>
              <span className="text-[10px] text-text-tertiary ml-2">{item.impact_level} → {item.recommendation}</span>
              {isActionable && !item.ceo_decision && (
                <div className="flex gap-1 mt-1">
                  <button onClick={() => decideMut.mutate({ itemId: item.id, decision: 'approved' })}
                    className="px-2 py-0.5 rounded text-[10px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20">Accept</button>
                  <button onClick={() => decideMut.mutate({ itemId: item.id, decision: 'dismissed' })}
                    className="px-2 py-0.5 rounded text-[10px] font-medium bg-bg-tertiary text-text-tertiary hover:text-text-secondary">Dismiss</button>
                </div>
              )}
              {item.ceo_decision && <span className="text-[10px] text-accent-green ml-2">✓ {item.ceo_decision}</span>}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

// ─── Costs Footer ──────────────────────────────────────────────────

function CostsFooter({ projectId, stages }: { projectId: string; stages: StageDefinition[] }) {
  const [expanded, setExpanded] = useState(false)
  const costsQuery = useQuery({
    queryKey: ['project-costs', projectId],
    queryFn: () => getProjectCosts(projectId),
    refetchInterval: 30000,
  })
  const costs = costsQuery.data
  if (!costs || costs.deliverable_count === 0) return null

  return (
    <div className="mt-6">
      <button onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between px-4 py-2.5 rounded-lg bg-bg-tertiary/60 border border-border hover:bg-bg-tertiary transition-colors">
        <div className="flex items-center gap-2">
          <DollarSign className="w-3.5 h-3.5 text-accent-cyan" />
          <span className="text-xs font-medium text-text-primary">${costs.total_cost.toFixed(4)} total</span>
          <span className="text-[10px] text-text-tertiary">· {costs.deliverable_count} deliverable{costs.deliverable_count !== 1 ? 's' : ''}</span>
          <span className="text-[10px] text-text-tertiary">· {costs.totalTokens.toLocaleString()} tokens</span>
        </div>
        <ChevronDown className={cn('w-3 h-3 text-text-tertiary transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <div className="mt-2 rounded-lg border border-border bg-bg-secondary divide-y divide-border/50">
          {costs.byDepartment.map((dept: any, i: number) => (
            <div key={i} className="px-4 py-2 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-primary">{dept.department || 'Unassigned'}</p>
                <p className="text-[10px] text-text-tertiary">{dept.deliverable_count} deliverable{dept.deliverable_count !== 1 ? 's' : ''}</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-mono text-text-primary">${dept.cost_usd.toFixed(4)}</p>
                <p className="text-[10px] text-text-tertiary">{(dept.tokens_input + dept.tokens_output).toLocaleString()} tok</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Main Component ──────────────────────────────────────────────────

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const initialStage = searchParams.get('stage')
  const navigate = useNavigate()
  const [selectedStage, setSelectedStage] = useState<string | null>(initialStage)
  const [showFileExplorer, setShowFileExplorer] = useState(false)
  const [showStageSettings, setShowStageSettings] = useState(false)
  const [isRenaming, setIsRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const queryClient = useQueryClient()
  const [resetTaskConfirm, setResetTaskConfirm] = useState<{ id: string; title: string; department_id: string | null } | null>(null)
  const pipeline = usePipelineRunner(id || '')

  // Poll every 5s when pipeline/task is active; SSE is primary but polling is a safety net
  const pipelineActive = pipeline.isRunning || pipeline.currentTaskId !== null
  const { data, isLoading, error } = useQuery({
    queryKey: ['project-detail', id],
    queryFn: () => getProjectDetail(id!),
    enabled: !!id,
    refetchInterval: pipelineActive ? 5000 : false,
  })

  const stalenessQuery = useQuery({
    queryKey: ['brief-staleness', id],
    queryFn: () => checkBriefStaleness(id!),
    enabled: !!id,
    refetchInterval: 30000,
  })

  const assessmentQuery = useQuery({
    queryKey: ['active-assessment', id],
    queryFn: () => getActiveAssessment(id!),
    enabled: !!id,
    refetchInterval: 15000,
  })

  const project = data?.project
  const stages = [...(data?.stages ?? []), { key: 'info', emoji: '📖', label: 'Info' }, { key: 'report', emoji: '📊', label: 'Report' }]
  const staleness = stalenessQuery.data
  const activeAssessment = assessmentQuery.data

  const renameMutation = useMutation({
    mutationFn: (name: string) => updatePipelineProject(id!, { name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', id] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      setIsRenaming(false)
    },
  })

  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const [archiveConfirm, setArchiveConfirm] = useState(false)
  const [deleteConfirmProject, setDeleteConfirmProject] = useState(false)

  const resetTaskMut = useMutation({
    mutationFn: (taskId: string) => resetTask(taskId),
    onSuccess: (result) => {
      setResetTaskConfirm(null)
      if (result.ok) {
        queryClient.invalidateQueries({ queryKey: ['project-detail', id] })
        if (result.gitSkipReason) {
          setErrorNotice(result.gitSkipReason)
        }
      }
    },
    onError: () => setResetTaskConfirm(null),
  })

  const archiveMut = useMutation({
    mutationFn: () => archiveProject(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', id] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      setArchiveConfirm(false)
    },
  })

  const unarchiveMut = useMutation({
    mutationFn: () => unarchiveProject(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', id] })
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
  })

  const deleteProjectMut = useMutation({
    mutationFn: () => deleteProject(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pipeline-projects'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      navigate('/')
    },
  })

  const handleStartRename = () => {
    setRenameValue(project?.name ?? '')
    setIsRenaming(true)
  }

  const handleSaveRename = () => {
    const trimmed = renameValue.trim()
    if (!trimmed || trimmed === project?.name) { setIsRenaming(false); return }
    renameMutation.mutate(trimmed)
  }

  // Default to current stage
  const effectiveStage = selectedStage || project?.stage || 'spec'
  const [showPipelineLog, setShowPipelineLog] = useState(false)
  const [showPipelineLogDialog, setShowPipelineLogDialog] = useState(false)

  // Update selected stage when project loads or stage changes
  // Auto-follow when pipeline is running (so UI shows the active stage)
  useEffect(() => {
    if (!project?.stage) return
    if (!selectedStage) {
      setSelectedStage(project.stage)
    } else if (pipeline.isRunning && pipeline.currentStage) {
      setSelectedStage(pipeline.currentStage)
    }
  }, [project?.stage, pipeline.isRunning, pipeline.currentStage])

  const statusConfig = STATUS_CONFIG[project?.status ?? 'active'] ?? STATUS_CONFIG.active

  if (isLoading) {
    return (
      <PageContainer>
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-bg-tertiary rounded-lg w-1/3" />
          <div className="h-16 bg-bg-tertiary rounded-xl" />
          <div className="h-64 bg-bg-tertiary rounded-xl" />
        </div>
      </PageContainer>
    )
  }

  if (error || !project) {
    return (
      <PageContainer>
        <div className="flex flex-col items-center justify-center py-20">
          <p className="text-sm text-accent-red mb-4">{error ? (error as Error).message : 'Project not found'}</p>
          <Button variant="secondary" size="sm" onClick={() => navigate('/projects')}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Projects
          </Button>
        </div>
      </PageContainer>
    )
  }

  const currentStageInfo = stages.find(s => s.key === project.stage)
  const selectedStageInfo = stages.find(s => s.key === effectiveStage)
  const currentIdx = stages.findIndex(s => s.key === project.stage)
  const selectedIdx = stages.findIndex(s => s.key === effectiveStage)

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate('/projects')}
          className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {isRenaming ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleSaveRename(); if (e.key === "Escape") setIsRenaming(false) }}
                  className="text-lg font-semibold text-text-primary bg-bg-tertiary border border-accent-cyan/50 rounded-md px-2 py-0.5 focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 min-w-[200px]"
                  autoFocus
                  disabled={renameMutation.isPending}
                />
                <button type="button" onClick={handleSaveRename} disabled={renameMutation.isPending}
                  className="p-1 rounded text-accent-green hover:bg-bg-tertiary transition-colors" title="Save">
                  <Check className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => setIsRenaming(false)}
                  className="p-1 rounded text-text-tertiary hover:bg-bg-tertiary transition-colors" title="Cancel">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 group">
                <h1 className="text-lg font-semibold text-text-primary truncate">{project.name}</h1>
                <button type="button" onClick={handleStartRename}
                  className="p-1 rounded text-text-tertiary opacity-0 group-hover:opacity-100 hover:bg-bg-tertiary transition-all" title="Rename project">
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <Badge variant={statusConfig.variant} className="text-[10px]">{statusConfig.label}</Badge>
            {project.build_engine && project.build_engine !== 'openclaw' && (
              <span className={cn(
                'text-[9px] font-medium px-1.5 py-0.5 rounded flex items-center gap-1',
                project.build_engine === 'claude-code' ? 'bg-accent-yellow/10 text-accent-yellow' :
                project.build_engine === 'cursor' ? 'bg-accent-purple/10 text-accent-purple' :
                'bg-bg-tertiary text-text-tertiary'
              )}>
                ⚡ {project.build_engine === 'claude-code' ? 'Claude Code' : project.build_engine === 'cursor' ? 'Cursor' : 'Auto'}
              </span>
            )}
            {/* Project actions menu */}
            <div className="relative">
              <button type="button" onClick={() => setProjectMenuOpen(!projectMenuOpen)}
                className="p-1 rounded text-text-tertiary hover:bg-bg-tertiary transition-colors" title="Project actions">
                <MoreVertical className="w-4 h-4" />
              </button>
              {projectMenuOpen && (
                <div className="absolute right-0 top-full mt-1 z-50 min-w-[160px] bg-bg-secondary border border-border rounded-lg shadow-xl py-1"
                  onMouseLeave={() => setProjectMenuOpen(false)}>
                  {project.status === 'archived' ? (
                    <button type="button" onClick={() => { unarchiveMut.mutate(); setProjectMenuOpen(false) }}
                      className="w-full px-3 py-2 text-left text-xs text-text-secondary hover:bg-bg-tertiary flex items-center gap-2">
                      <ArchiveRestore className="w-3.5 h-3.5" /> Unarchive
                    </button>
                  ) : (
                    <button type="button" onClick={() => { setArchiveConfirm(true); setProjectMenuOpen(false) }}
                      className="w-full px-3 py-2 text-left text-xs text-text-secondary hover:bg-bg-tertiary flex items-center gap-2">
                      <Archive className="w-3.5 h-3.5" /> Archive Project
                    </button>
                  )}
                  <button type="button" onClick={() => { setDeleteConfirmProject(true); setProjectMenuOpen(false) }}
                    className="w-full px-3 py-2 text-left text-xs text-accent-red hover:bg-bg-tertiary flex items-center gap-2">
                    <Trash2 className="w-3.5 h-3.5" /> Delete Project
                  </button>
                </div>
              )}
            </div>
          </div>
          <p className="text-xs text-text-tertiary mt-1">
            {currentStageInfo?.emoji} {currentStageInfo?.label ?? project.stage} · Created {new Date(project.created_at).toLocaleDateString()}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate(`/projects/${project.id}/chat`)}
          className="shrink-0">
          <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
          Project Chat
        </Button>
        {pipeline.isRunning ? (
          <Button variant="danger" size="sm" onClick={pipeline.cancel} className="shrink-0">
            <Square className="w-3.5 h-3.5 mr-1.5 fill-current" />
            Stop Pipeline
          </Button>
        ) : (
          <Button variant="primary" size="sm"
            onClick={() => {
              setShowPipelineLog(true)
              // Validate resumeFromStage: only use it if it's at or after the current project stage
              const stageKeys = PROJECT_STAGES.map(s => s.key)
              const projectIdx = stageKeys.indexOf(project.stage)
              const resumeIdx = pipeline.resumeFromStage ? stageKeys.indexOf(pipeline.resumeFromStage) : -1
              const fromStage = (resumeIdx >= projectIdx && resumeIdx >= 0) ? pipeline.resumeFromStage! : project.stage
              pipeline.start(project.tasks || [], fromStage)
            }}
            disabled={!project.tasks?.some((t: any) => t.status === 'queued') && !pipeline.resumeFromStage} className="shrink-0">
            <Play className="w-3.5 h-3.5 mr-1.5 fill-current" />
            Run Pipeline
          </Button>
        )}
      </div>

      {/* Stage breadcrumb — tappable navigation */}
      <div className="mb-4 bg-bg-tertiary/80 rounded-xl p-2 border border-border">
        <div className="flex items-center gap-2">
          <div className="flex-1 overflow-x-auto">
            <StageBreadcrumb
              currentStage={project.stage}
              selectedStage={effectiveStage}
              stages={stages}
              onSelect={setSelectedStage}
              stagesWithQueuedTasks={new Set((project.tasks ?? []).filter((t: any) => t.status === 'queued').map((t: any) => t.stage))}
            />
          </div>
          <button
            onClick={() => setShowFileExplorer(true)}
            className={cn(
              'flex flex-col items-center gap-1 px-2 sm:px-3 py-2 rounded-xl text-center min-w-[44px] sm:min-w-[56px] transition-all shrink-0',
              'hover:bg-accent-cyan/5 opacity-80 hover:opacity-100',
            )}
          >
            <FolderOpen className="w-5 h-5 text-accent-cyan/70" />
            <span className="text-[8px] sm:text-[9px] font-medium leading-tight text-text-secondary">Files</span>
          </button>
          <button
            onClick={() => setShowStageSettings(true)}
            className={cn(
              'flex flex-col items-center gap-1 px-2 sm:px-3 py-2 rounded-xl text-center min-w-[44px] sm:min-w-[56px] transition-all shrink-0',
              'hover:bg-accent-cyan/5 opacity-80 hover:opacity-100',
            )}
          >
            <Settings className="w-5 h-5 text-accent-cyan/70" />
            <span className="text-[8px] sm:text-[9px] font-medium leading-tight text-text-secondary">Settings</span>
          </button>
          <button
            onClick={() => setShowPipelineLogDialog(true)}
            className={cn(
              'flex flex-col items-center gap-1 px-2 sm:px-3 py-2 rounded-xl text-center min-w-[44px] sm:min-w-[56px] transition-all shrink-0',
              'hover:bg-accent-purple/5 opacity-80 hover:opacity-100',
            )}
          >
            <ScrollText className="w-5 h-5 text-accent-purple/70" />
            <span className="text-[8px] sm:text-[9px] font-medium leading-tight text-text-secondary">Log</span>
          </button>
        </div>
      </div>


      {/* Pipeline runner log */}
      {(showPipelineLog || pipeline.isRunning || pipeline.log.length > 0) && pipeline.log.length > 0 && (
        <div className="mb-4 rounded-xl border border-border bg-bg-tertiary/50 overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setShowPipelineLog(prev => !prev)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setShowPipelineLog(prev => !prev) }}
            className="w-full flex items-center justify-between px-4 py-2 hover:bg-bg-hover/50 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              {pipeline.isRunning ? (
                <Loader2 className="w-3.5 h-3.5 text-accent-cyan animate-spin" />
              ) : pipeline.error ? (
                <AlertCircle className="w-3.5 h-3.5 text-accent-red" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-accent-green" />
              )}
              <span className="text-xs font-medium text-text-primary">
                {pipeline.isRunning ? `Pipeline running — ${pipeline.currentTaskTitle || 'starting...'}`
                  : pipeline.error ? `Pipeline stopped — ${pipeline.error}`
                  : `Pipeline complete — ${pipeline.tasksCompleted} task${pipeline.tasksCompleted !== 1 ? 's' : ''}` }
              </span>
            </div>
            <div className="flex items-center gap-1">
              {!pipeline.isRunning && (
                <button
                  onClick={(e) => { e.stopPropagation(); pipeline.clearLog(); setShowPipelineLog(false) }}
                  className="p-0.5 text-text-tertiary hover:text-text-primary rounded hover:bg-bg-active transition-colors"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <ChevronDown className={cn("w-3.5 h-3.5 text-text-tertiary transition-transform", showPipelineLog && "rotate-180")} />
            </div>
          </div>
          {showPipelineLog && (
            <div className="px-4 pb-3 max-h-48 overflow-y-auto border-t border-border">
              {pipeline.log.map((entry, i) => (
                <div key={i} className="flex gap-2 py-0.5">
                  <span className="text-[10px] text-text-tertiary font-mono shrink-0">{entry.time}</span>
                  <span className="text-xs text-text-secondary">{entry.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Brief staleness banner */}
      {staleness?.stale && !activeAssessment && (
        <div className="mb-4 rounded-lg border border-accent-yellow/30 bg-accent-yellow/5 p-3 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-accent-yellow shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-accent-yellow">Canvas updated since brief was generated</p>
            <p className="text-[10px] text-text-tertiary mt-0.5">{staleness.newerItemsCount} item{staleness.newerItemsCount !== 1 ? 's' : ''} changed</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate(`/ideas?open=${project.ideaId}`)}>
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> Review
          </Button>
        </div>
      )}

      {/* Impact assessment */}
      {activeAssessment && <ImpactBanner assessment={activeAssessment} projectId={project.id} ideaId={project.ideaId} />}

      {/* Stage content card */}
      <Card className={cn(
        'p-5 bg-bg-tertiary/60 backdrop-blur-sm',
        (effectiveStage === 'report' || effectiveStage === 'info') && 'border-accent-purple/40 shadow-[0_0_20px_rgba(168,85,247,0.08)]',
        effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx === currentIdx && 'border-accent-cyan/50 shadow-[0_0_24px_rgba(0,255,255,0.08)]',
        effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx < currentIdx && 'border-accent-green/30',
        effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx > currentIdx && 'border-border/40',
      )}>
        <div className="flex items-center gap-2 mb-3">
          <span className="text-xl">{selectedStageInfo?.emoji}</span>
          <h2 className="text-base font-semibold text-text-primary">{selectedStageInfo?.label}</h2>
          {effectiveStage === 'report' && <Badge variant="default" className="text-[9px] border-accent-purple/30 text-accent-purple">Analytics</Badge>}
          {effectiveStage === 'info' && <Badge variant="default" className="text-[9px] border-accent-purple/30 text-accent-purple">Project Info</Badge>}
          {effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx < currentIdx && !(project.tasks ?? []).some((t: any) => t.stage === effectiveStage && t.status === 'queued') && <Badge variant="green" className="text-[9px]">Completed</Badge>}
          {effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx === currentIdx && <Badge variant="default" className="text-[9px] border-accent-cyan/30 text-accent-cyan">Current</Badge>}
          {effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx > currentIdx && <Badge variant="default" className="text-[9px]">Upcoming</Badge>}
        </div>
        {effectiveStage === 'info' ? (
          <ProjectInfoTab
            projectId={project.id}
            project={project as any}
            onCreateReadmeTask={async () => {
              try {
                const { createTask } = await import('@/services/TaskService')
                await createTask({
                  project_id: project.id,
                  department_id: 'engineering',
                  title: 'Update README',
                  description: 'Regenerate README.md based on current project state, architecture docs, and brief.',
                  stage: project.stage,
                  priority: 'medium',
                  task_type: 'readme',
                })
                queryClient.invalidateQueries({ queryKey: ['project-detail', project.id] })
              } catch (e: any) { alert(e.message) }
            }}
          />
        ) : effectiveStage === 'report' ? (
          <ProjectReport projectId={project.id} />
        ) : (
          <StageContent
            projectId={project.id}
            stageKey={effectiveStage}
            stageLabel={selectedStageInfo?.label ?? effectiveStage}
            stageEmoji={selectedStageInfo?.emoji ?? ''}
            currentStage={project.stage}
            stages={stages}
            tasks={project.tasks ?? []}
            briefExists={!!project.brief}
            brief={project.brief}
            pipelineRunning={pipeline.isRunning}
            taskSessionKeys={pipeline.taskSessionKeys}
            pipelineCurrentTaskId={pipeline.currentTaskId}
            resetTaskConfirm={resetTaskConfirm}
            setResetTaskConfirm={setResetTaskConfirm}
            resetTaskMut={resetTaskMut}
            onManualRunStart={pipeline.connectForManualRun}
            lastActivity={pipeline.lastActivity}
            onClearResumeStage={pipeline.clearResumeStage}
          />
        )}
      </Card>

      {/* GitHub section */}
      <GitHubSection
        projectId={project.id}
        githubRepo={(project as any).github_repo}
        githubPushEnabled={!!(project as any).github_push_enabled}
        githubPushPending={!!(project as any).github_push_pending}
        slug={(project as any).slug || ''}
      />

      {/* Costs footer */}
      <CostsFooter projectId={project.id} stages={stages} />

      {/* File Explorer Dialog */}
      {showFileExplorer && (
        <FileExplorerDialog projectId={project.id} onClose={() => setShowFileExplorer(false)} />
      )}

      {showStageSettings && (
        <StageSettingsDialog projectId={project.id} open={showStageSettings} onClose={() => setShowStageSettings(false)} />
      )}
      {showPipelineLogDialog && (
        <PipelineLogDialog
          open={showPipelineLogDialog}
          onClose={() => setShowPipelineLogDialog(false)}
          projectId={project.id}
          projectName={project.name}
        />
      )}

      {/* Archive confirmation */}
      <Modal open={archiveConfirm} onClose={() => setArchiveConfirm(false)} title="Archive Project">
        <div className="space-y-4">
          <div className="rounded-lg bg-accent-yellow/5 border border-accent-yellow/20 p-3">
            <p className="text-sm text-text-primary font-medium">Archive this project?</p>
            <ul className="mt-2 text-xs text-text-secondary space-y-1 list-disc list-inside">
              <li>Project will be hidden from the active list</li>
              <li>All data, files, and history are preserved</li>
              <li>Running services will be stopped</li>
              <li className="text-accent-green font-medium">You can unarchive at any time ✓</li>
            </ul>
          </div>
          {archiveMut.error && <p className="text-xs text-accent-red">{(archiveMut.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setArchiveConfirm(false)}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={() => archiveMut.mutate()} disabled={archiveMut.isPending}>
              {archiveMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Archive className="w-3.5 h-3.5 mr-1.5" />}
              Archive
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete project confirmation */}
      <Modal open={deleteConfirmProject} onClose={() => setDeleteConfirmProject(false)} title="Delete Project Permanently">
        <div className="space-y-4">
          <div className="rounded-lg bg-accent-red/5 border border-accent-red/20 p-3">
            <p className="text-sm text-text-primary font-medium">⚠️ This cannot be undone</p>
            <ul className="mt-2 text-xs text-text-secondary space-y-1 list-disc list-inside">
              <li>All tasks, deliverables, and history will be deleted</li>
              <li>The project folder will be removed from disk</li>
              <li>Any systemd services will be removed</li>
              <li>The linked idea will return to Exploring status</li>
            </ul>
          </div>
          {deleteProjectMut.error && <p className="text-xs text-accent-red">{(deleteProjectMut.error as Error).message}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeleteConfirmProject(false)}>Cancel</Button>
            <Button variant="danger" size="sm" onClick={() => deleteProjectMut.mutate()} disabled={deleteProjectMut.isPending}>
              {deleteProjectMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Trash2 className="w-3.5 h-3.5 mr-1.5" />}
              Delete Forever
            </Button>
          </div>
        </div>
      </Modal>



      {/* Reset task confirmation */}
      {resetTaskConfirm && (
        <Modal open={true} onClose={() => setResetTaskConfirm(null)} title="Reset Task">
          <div className="space-y-4">
            <div className="rounded-lg bg-accent-magenta/5 border border-accent-magenta/20 p-3">
              <p className="text-sm text-text-primary font-medium">Reset "{resetTaskConfirm.title}" to queued?</p>
              <ul className="mt-3 text-xs text-text-secondary space-y-1.5 list-disc list-inside">
                <li><strong>Deliverable:</strong> Archived — history preserved in database</li>
                <li><strong>Status:</strong> Reset to "queued", can be re-run</li>
                <li><strong>Session:</strong> Cleared, next run starts fresh</li>
                {resetTaskConfirm.department_id === 'engineering'
                  ? <li className="text-accent-magenta font-medium"><strong>Files:</strong> Git changes will be reverted</li>
                  : <li className="text-accent-magenta font-medium"><strong>Files:</strong> Output files will be renamed with timestamp</li>
                }
                <li className="pt-1 text-accent-yellow">⚠️ This cannot be undone</li>
              </ul>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setResetTaskConfirm(null)}>Cancel</Button>
              <Button variant="primary" size="sm" onClick={() => resetTaskMut.mutate(resetTaskConfirm.id)} disabled={resetTaskMut.isPending}>
                {resetTaskMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <RotateCcw className="w-3.5 h-3.5 mr-1.5" />}
                Reset Task
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </PageContainer>
  )
}
