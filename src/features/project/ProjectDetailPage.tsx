/**
 * Project Detail — stage-driven project view.
 * Breadcrumb IS the navigation. Tap a stage to see its tasks, deliverables, and gate actions.
 * @module pages/ProjectDetail
 */
import { useState, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { DexModeBadge, DexMiniActivity } from '@/features/dex/components/DexMiniActivity'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer } from '@/components/layout'
import { Card, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import {
  ArrowLeft, AlertCircle, RefreshCw,
  Play, Loader2, CheckCircle2,
  FolderOpen, ChevronDown, Pencil, Check, X, Settings, Square, MoreVertical, Archive, ArchiveRestore, ScrollText, Trash2, RotateCcw,
  MessageSquare, BarChart3, Calendar, ClipboardCheck,
} from 'lucide-react'
import { formatDate } from '@/services/dateTimeFormat'
import { getProjectDetail, updatePipelineProject, archiveProject, unarchiveProject, deleteProject } from '@/services/ProjectService'
import { createTask, resetTask } from '@/services/TaskService'
import { checkBriefStaleness, getActiveAssessment } from '@/services/ImpactService'
import { cn } from '@/lib/utils'
import { useViewportClass } from '@/hooks/useMediaQuery'
import { usePipelineRunner } from '@/hooks/usePipelineRunner'
import { useElapsedTime } from '@/hooks/useElapsedTime'
import { PROJECT_STAGES, STATUS_CONFIG } from '@/constants/projectStages'
import { StageBreadcrumb } from '@/features/project/StageBreadcrumb'
import { StageContent } from '@/features/project/StageContent'
import { ImpactBanner } from '@/features/project/ImpactBanner'
import { CostsFooter } from '@/features/project/CostsFooter'
import { FileExplorerDialog } from '@/features/project/FileExplorerDialog'
import { ProjectReport } from '@/features/project/ProjectReport'
import { StageSettingsDialog } from '@/features/project/StageSettingsDialog'
import { PipelineLogDialog } from '@/features/project/PipelineLogDialog'
import { GitHubSection } from '@/features/project/GitHubSection'
import { ProjectInfoTab } from '@/features/project/ProjectInfoTab'
import { MarketAnalysisPanel } from '@/features/project/MarketAnalysisPanel'
import { ScheduleDialog } from '@/components/ui/ScheduleDialog'

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const viewportClass = useViewportClass()
  const isNarrowMobile = viewportClass === 'narrow-mobile'
  const initialStage = searchParams.get('stage')
  const navigate = useNavigate()
  const [selectedStage, setSelectedStage] = useState<string | null>(initialStage)
  const [showFileExplorer, setShowFileExplorer] = useState(false)
  // Auto-open the Stage Settings dialog when arrived here with ?settings=stage
  // (used by the Dex HQ Projects tab so CEO has a direct jump-in from there).
  const [showStageSettings, setShowStageSettings] = useState(searchParams.get('settings') === 'stage')
  const [isRenaming, setIsRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const queryClient = useQueryClient()
  const [resetTaskConfirm, setResetTaskConfirm] = useState<{ id: string; title: string; department_id: string | null } | null>(null)
  const [, setErrorNotice] = useState<string | null>(null)
  const pipeline = usePipelineRunner(id || '')
  const [pipelineStartedAt, setPipelineStartedAt] = useState<string | null>(null)

  // Track when the pipeline first reports running so we can show elapsed time.
  // Cleared on transition back to idle so a fresh start begins a fresh counter.
  useEffect(() => {
    if (pipeline.isRunning && !pipelineStartedAt) setPipelineStartedAt(new Date().toISOString())
    if (!pipeline.isRunning && pipelineStartedAt) setPipelineStartedAt(null)
  }, [pipeline.isRunning, pipelineStartedAt])

  const pipelineElapsed = useElapsedTime(pipelineStartedAt, pipeline.isRunning)

  // Poll every 5s when pipeline/task is active; SSE is primary but polling is a safety net
  const { data, isLoading, error } = useQuery({
    queryKey: ['project-detail', id],
    queryFn: () => getProjectDetail(id!),
    enabled: !!id,
    refetchInterval: (query) => {
      const hasActiveTask = query.state.data?.project?.tasks?.some(
        (t: { status: string }) => t.status === 'in_progress' || t.status === 'validating'
      )
      return (pipeline.isRunning || pipeline.currentTaskId !== null || hasActiveTask) ? 5000 : false
    },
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
  const [showMarketAnalysis, setShowMarketAnalysis] = useState(false)
  const [pipelineScheduleMenu, setPipelineScheduleMenu] = useState(false)
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false)
  const [scheduleDialogTime, setScheduleDialogTime] = useState<Date | undefined>(undefined)

  // Update selected stage when project loads or stage changes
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
      <div className="flex flex-col gap-3 mb-5 lg:flex-row lg:items-start">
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
            {currentStageInfo?.emoji} {currentStageInfo?.label ?? project.stage} · Created {formatDate(project.created_at)}
            {project.dex_autonomy_mode && project.dex_autonomy_mode !== 'manual' && (
              <> · <DexModeBadge mode={project.dex_autonomy_mode} /></>
            )}
          </p>
        </div>
        <div className={cn('flex flex-wrap w-full lg:w-auto lg:items-center lg:justify-end', isNarrowMobile ? 'gap-1.5' : 'gap-2')}>
        <Button variant="secondary" size="sm" onClick={() => navigate(`/projects/${project.id}/chat`)}
          className={cn('shrink-0', isNarrowMobile ? 'px-3 text-xs' : 'px-4')}>
          <MessageSquare className={cn('w-3.5 h-3.5', !isNarrowMobile && 'mr-1.5')} />
          {isNarrowMobile ? 'Chat' : 'Project Chat'}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setShowMarketAnalysis(prev => !prev)}
          className={cn('shrink-0', isNarrowMobile ? 'px-3 text-xs' : 'px-4', showMarketAnalysis && 'border-accent-cyan/50 bg-accent-cyan/5')}>
          <BarChart3 className={cn('w-3.5 h-3.5', !isNarrowMobile && 'mr-1.5')} />
          {isNarrowMobile ? 'Market' : 'Market Analysis'}
        </Button>
        <Button variant="secondary" size="sm"
          onClick={() => navigate(`/projects/${project.id}/chat?mode=review_project`)}
          className={cn('shrink-0', isNarrowMobile ? 'px-3 text-xs' : 'px-4')}>
          <ClipboardCheck className={cn('w-3.5 h-3.5', !isNarrowMobile && 'mr-1.5')} />
          {isNarrowMobile ? 'Review' : 'Review Project'}
        </Button>
        {pipeline.isRunning ? (
          <div className="flex items-center gap-2 shrink-0">
            {pipelineElapsed && (
              <span className="text-[11px] font-mono tabular-nums text-accent-cyan/80" title="Pipeline elapsed">
                running {pipelineElapsed}
              </span>
            )}
            <Button variant="danger" size="sm" onClick={pipeline.cancel}>
              <Square className="w-3.5 h-3.5 mr-1.5 fill-current" />
              Stop Pipeline
            </Button>
          </div>
        ) : pipeline.resumeFromStage ? (
          <div className="flex flex-wrap gap-1.5 shrink-0">
            <Button variant="primary" size="sm"
              onClick={() => {
                setShowPipelineLog(true)
                const stageKeys = PROJECT_STAGES.map(s => s.key)
                const projectIdx = stageKeys.indexOf(project.stage)
                const resumeIdx = pipeline.resumeFromStage ? stageKeys.indexOf(pipeline.resumeFromStage) : -1
                const fromStage = (resumeIdx >= projectIdx && resumeIdx >= 0) ? pipeline.resumeFromStage! : project.stage
                pipeline.start(project.tasks || [], fromStage)
              }}>
              <Play className="w-3.5 h-3.5 mr-1.5 fill-current" />
              Resume Pipeline
            </Button>
            <Button variant="danger" size="sm" onClick={pipeline.cancel}>
              <Square className="w-3.5 h-3.5 mr-1.5 fill-current" />
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex shrink-0 relative w-fit max-w-full">
            <Button variant="primary" size="sm"
              onClick={() => {
                setShowPipelineLog(true)
                const stageKeys = PROJECT_STAGES.map(s => s.key)
                const projectIdx = stageKeys.indexOf(project.stage)
                const resumeIdx = pipeline.resumeFromStage ? stageKeys.indexOf(pipeline.resumeFromStage) : -1
                const fromStage = (resumeIdx >= projectIdx && resumeIdx >= 0) ? pipeline.resumeFromStage! : project.stage
                pipeline.start(project.tasks || [], fromStage)
              }}
              disabled={!project.tasks?.some((t: any) => {
                if (t.status !== 'queued') return false
                const stageKeys = PROJECT_STAGES.map(s => s.key)
                const taskStageIdx = stageKeys.indexOf(t.stage)
                const projectStageIdx = stageKeys.indexOf(project.stage)
                return taskStageIdx >= projectStageIdx
              }) && !pipeline.resumeFromStage}
              className={cn('rounded-r-none', isNarrowMobile ? 'px-3 text-xs' : 'px-4')}>
              <Play className={cn('w-3.5 h-3.5 fill-current', !isNarrowMobile && 'mr-1.5')} />
              {isNarrowMobile ? 'Run' : 'Run Pipeline'}
            </Button>
            <button type="button"
              onClick={() => setPipelineScheduleMenu(!pipelineScheduleMenu)}
              className={cn('rounded-r-lg bg-accent-cyan hover:bg-accent-cyan/80 text-bg-primary border-l border-accent-cyan/50 transition-colors min-h-[44px]', isNarrowMobile ? 'px-2' : 'px-2.5')}>
              <ChevronDown className="w-3 h-3" />
            </button>
            {pipelineScheduleMenu && (
              <div className="absolute right-0 top-full mt-1 z-50 min-w-[180px] bg-bg-secondary border border-border rounded-lg shadow-xl py-1"
                onMouseLeave={() => setPipelineScheduleMenu(false)}>
                <button type="button" onClick={() => {
                  const t = new Date(); t.setHours(22, 0, 0, 0)
                  setScheduleDialogTime(t); setScheduleDialogOpen(true); setPipelineScheduleMenu(false)
                }} className="w-full px-3 py-2 text-left text-xs text-text-secondary hover:bg-bg-tertiary flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5" /> Schedule Tonight (10pm)
                </button>
                <button type="button" onClick={() => {
                  const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(9, 0, 0, 0)
                  setScheduleDialogTime(t); setScheduleDialogOpen(true); setPipelineScheduleMenu(false)
                }} className="w-full px-3 py-2 text-left text-xs text-text-secondary hover:bg-bg-tertiary flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5" /> Schedule Tomorrow (9am)
                </button>
                <button type="button" onClick={() => {
                  setScheduleDialogTime(undefined); setScheduleDialogOpen(true); setPipelineScheduleMenu(false)
                }} className="w-full px-3 py-2 text-left text-xs text-text-secondary hover:bg-bg-tertiary flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5" /> Schedule Custom...
                </button>
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Stage breadcrumb — tappable navigation */}
      <div className={cn('mb-4 bg-bg-tertiary/80 border border-border', isNarrowMobile ? 'rounded-lg p-1.5' : 'rounded-xl p-2')}>
        <div className={cn(viewportClass === 'desktop' ? 'flex items-center gap-2' : 'flex flex-col gap-2')}>
          <div className="flex-1 overflow-x-auto">
            <StageBreadcrumb
              currentStage={project.stage}
              selectedStage={effectiveStage}
              stages={stages}
              onSelect={setSelectedStage}
              stagesWithQueuedTasks={new Set((project.tasks ?? []).filter((t: any) => t.status !== 'done' && t.status !== 'skipped').map((t: any) => t.stage))}
            />
          </div>
          <div className={cn(
            'flex items-center overflow-x-auto shrink-0',
            viewportClass === 'desktop' ? 'gap-1' : 'justify-center pb-1',
            isNarrowMobile ? 'gap-1.5' : 'gap-2 sm:gap-3',
          )}>
          <button
            onClick={() => setShowFileExplorer(true)}
            className={cn(
              viewportClass === 'desktop'
                ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all shrink-0'
                : isNarrowMobile ? 'flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg text-center min-w-[64px] min-h-[58px] transition-all shrink-0' : 'flex flex-col items-center justify-center gap-1 px-3 py-2 rounded-xl text-center min-w-[84px] min-h-[76px] transition-all shrink-0',
              'hover:bg-accent-cyan/5 opacity-80 hover:opacity-100',
            )}
          >
            <FolderOpen className={cn(isNarrowMobile ? 'w-4 h-4' : viewportClass === 'desktop' ? 'w-4 h-4' : 'w-5 h-5', 'text-accent-cyan/70')} />
            <span className={cn(viewportClass === 'desktop' ? 'text-xs' : isNarrowMobile ? 'text-[7px]' : 'text-[8px] sm:text-[9px]', 'font-medium leading-tight text-text-secondary')}>Files</span>
          </button>
          <button
            onClick={() => setShowStageSettings(true)}
            className={cn(
              viewportClass === 'desktop'
                ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all shrink-0'
                : isNarrowMobile ? 'flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg text-center min-w-[64px] min-h-[58px] transition-all shrink-0' : 'flex flex-col items-center justify-center gap-1 px-3 py-2 rounded-xl text-center min-w-[84px] min-h-[76px] transition-all shrink-0',
              'hover:bg-accent-cyan/5 opacity-80 hover:opacity-100',
            )}
          >
            <Settings className={cn(isNarrowMobile ? 'w-4 h-4' : viewportClass === 'desktop' ? 'w-4 h-4' : 'w-5 h-5', 'text-accent-cyan/70')} />
            <span className={cn(viewportClass === 'desktop' ? 'text-xs' : isNarrowMobile ? 'text-[7px]' : 'text-[8px] sm:text-[9px]', 'font-medium leading-tight text-text-secondary')}>Settings</span>
          </button>
          <button
            onClick={() => setShowPipelineLogDialog(true)}
            className={cn(
              viewportClass === 'desktop'
                ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all shrink-0'
                : isNarrowMobile ? 'flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg text-center min-w-[64px] min-h-[58px] transition-all shrink-0' : 'flex flex-col items-center justify-center gap-1 px-3 py-2 rounded-xl text-center min-w-[84px] min-h-[76px] transition-all shrink-0',
              'hover:bg-accent-purple/5 opacity-80 hover:opacity-100',
            )}
          >
            <ScrollText className={cn(isNarrowMobile ? 'w-4 h-4' : viewportClass === 'desktop' ? 'w-4 h-4' : 'w-5 h-5', 'text-accent-purple/70')} />
            <span className={cn(viewportClass === 'desktop' ? 'text-xs' : isNarrowMobile ? 'text-[7px]' : 'text-[8px] sm:text-[9px]', 'font-medium leading-tight text-text-secondary')}>Log</span>
          </button>
          </div>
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

      {/* Market Analysis Panel */}
      {showMarketAnalysis && (
        <Card className={cn('mb-4 bg-bg-tertiary/60 backdrop-blur-sm border-accent-cyan/30', isNarrowMobile ? 'p-2.5 rounded-lg' : 'p-3 sm:p-5')}>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <BarChart3 className="w-4 h-4 text-accent-cyan" />
            <h2 className="text-sm font-semibold text-text-primary">Market Analysis</h2>
          </div>
          <MarketAnalysisPanel projectId={project.id} />
        </Card>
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
        isNarrowMobile ? 'p-2.5 rounded-lg bg-bg-tertiary/60 backdrop-blur-sm' : 'p-3 sm:p-5 bg-bg-tertiary/60 backdrop-blur-sm',
        (effectiveStage === 'report' || effectiveStage === 'info') && 'border-accent-purple/40 shadow-[0_0_20px_rgba(168,85,247,0.08)]',
        effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx === currentIdx && 'border-accent-cyan/50 shadow-[0_0_24px_rgba(0,255,255,0.08)]',
        effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx < currentIdx && 'border-accent-green/30',
        effectiveStage !== 'report' && effectiveStage !== 'info' && selectedIdx > currentIdx && 'border-border/40',
      )}>
        <div className="flex flex-wrap items-center gap-2 mb-3">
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
              } catch (e: unknown) { alert(e instanceof Error ? e.message : String(e)) }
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
        githubRepo={project.github_repo ?? null}
        githubPushEnabled={!!project.github_push_enabled}
        githubPushPending={!!project.github_push_pending}
        slug={project.slug || ''}
      />

      {/* Costs footer */}
      <CostsFooter projectId={project.id} />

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

      {/* Pipeline schedule dialog */}
      <ScheduleDialog
        open={scheduleDialogOpen}
        onClose={() => setScheduleDialogOpen(false)}
        defaultType="pipeline"
        defaultProjectId={project.id}
        defaultTitle={`Pipeline: ${project.name}`}
        defaultTime={scheduleDialogTime}
      />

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
      {/* Dex activity mini-feed */}
      {id && <DexMiniActivity projectId={id} />}
    </PageContainer>
  )
}
