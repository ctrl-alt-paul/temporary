/**
 * ScheduleDialog — reusable modal for creating scheduled work-queue jobs.
 * Supports single + bulk mode, quick presets, conflict detection, cron builder.
 */
import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { Clock, AlertTriangle, Calendar, Zap, ChevronDown, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
import { Select, type SelectOption } from '@/components/ui/Select'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { useIsDesktop, useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import {
  createJob, bulkCreateJobs, getConflicts,
  type CreateJobInput, type JobType, type JobPriority,
} from '@/services/WorkQueueService'
import { listPipelineProjects } from '@/services/ProjectService'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ScheduleDialogProps {
  open: boolean
  onClose: () => void
  onScheduled?: () => void
  defaultType?: 'task' | 'pipeline' | 'scan' | 'general'
  defaultProjectId?: string
  defaultTaskId?: string
  defaultTime?: Date
  defaultTitle?: string
  defaultDescription?: string
  defaultModel?: string | null
  defaultPriority?: string
  defaultNotify?: string
  defaultBudgetCap?: number
  defaultDuration?: number
  defaultCron?: string
  editJobId?: string  // if editing, we update instead of create
  bulkMode?: boolean
  bulkItems?: Array<{ type: string; projectId: string; taskId?: string; title: string }>
}

type WhenMode = 'now' | 'specific' | 'recurring'
type NotifyOption = 'none' | 'dashboard' | 'telegram' | 'both'

const TYPE_OPTIONS: SelectOption[] = [
  { value: 'task', label: 'Project Task' },
  { value: 'pipeline', label: 'Full Pipeline' },
  { value: 'scan', label: 'D&V Scan' },
  { value: 'general', label: 'General Task' },
]

const PRIORITY_OPTIONS: SelectOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
]

const NOTIFY_OPTIONS: SelectOption[] = [
  { value: 'none', label: 'None' },
  { value: 'dashboard', label: 'Dashboard' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'both', label: 'Both' },
]

const DURATION_DEFAULTS: Record<string, number> = { task: 30, pipeline: 60, scan: 15, general: 15 }

const CRON_PRESETS = [
  { label: 'Every day', cron: '0 22 * * *', desc: 'Every day at 10pm' },
  { label: 'Weekdays', cron: '0 9 * * 1-5', desc: 'Every weekday at 9am' },
  { label: 'Every 6h', cron: '0 */6 * * *', desc: 'Every 6 hours' },
  { label: 'Weekly', cron: '0 9 * * 1', desc: 'Every Monday at 9am' },
]

function toLocalDatetime(d: Date): { date: string; time: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  }
}

function parseDatetime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00`)
}

function getPresetTime(preset: 'tonight' | 'tomorrow' | 'weekend'): Date {
  const now = new Date()
  if (preset === 'tonight') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 22, 0, 0)
  }
  if (preset === 'tomorrow') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0)
  }
  // weekend — next Saturday
  const daysUntilSat = (6 - now.getDay() + 7) % 7 || 7
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntilSat, 10, 0, 0)
}

// ─── Component ──────────────────────────────────────────────────────────────

export function ScheduleDialog({
  open, onClose, onScheduled,
  defaultType, defaultProjectId, defaultTaskId, defaultTime,
  defaultTitle, defaultDescription, defaultModel, defaultPriority, defaultNotify, defaultBudgetCap, defaultDuration, defaultCron, editJobId, bulkMode, bulkItems,
}: ScheduleDialogProps) {
  const qc = useQueryClient()
  const isDesktop = useIsDesktop()
  const isMobile = !useMediaQuery('(min-width: 500px)')

  // ── Form state ──
  const [jobType, setJobType] = useState<JobType>(defaultType ?? 'task')
  const [projectId, setProjectId] = useState(defaultProjectId ?? '')
  const [taskId, setTaskId] = useState(defaultTaskId ?? '')
  const [title, setTitle] = useState(defaultTitle ?? '')
  const [description, setDescription] = useState(defaultDescription ?? '')
  const [whenMode, setWhenMode] = useState<WhenMode>(defaultTime ? 'specific' : 'now')
  const [schedDate, setSchedDate] = useState(() => defaultTime ? toLocalDatetime(defaultTime).date : '')
  const [schedTime, setSchedTime] = useState(() => defaultTime ? toLocalDatetime(defaultTime).time : '')
  const [cronExpr, setCronExpr] = useState(defaultCron ?? '0 22 * * *')
  const [showAdvancedCron, setShowAdvancedCron] = useState(false)
  const [duration, setDuration] = useState(defaultDuration ?? DURATION_DEFAULTS[defaultType ?? 'task'])
  const [model, setModel] = useState<string | null>(defaultModel ?? null)
  const [priority, setPriority] = useState<JobPriority>((defaultPriority as JobPriority) ?? 'medium')
  const [budgetCap, setBudgetCap] = useState(defaultBudgetCap ? String(defaultBudgetCap) : '')
  const [notify, setNotify] = useState<NotifyOption>((defaultNotify as NotifyOption) ?? 'none')
  const [showFullForm, setShowFullForm] = useState(!!(defaultTitle || defaultType || defaultProjectId))
  const [autoStagger, setAutoStagger] = useState(true)

  // Reset form when defaults change (e.g. editing different jobs)
  useEffect(() => {
    setJobType(defaultType ?? 'task')
    setProjectId(defaultProjectId ?? '')
    setTaskId(defaultTaskId ?? '')
    setTitle(defaultTitle ?? '')
    setDescription(defaultDescription ?? '')
    setModel(defaultModel ?? null)
    setPriority((defaultPriority as JobPriority) ?? 'medium')
    setBudgetCap(defaultBudgetCap ? String(defaultBudgetCap) : '')
    setNotify((defaultNotify as NotifyOption) ?? 'none')
    setDuration(defaultDuration ?? DURATION_DEFAULTS[defaultType ?? 'task'])
    setCronExpr(defaultCron ?? '0 22 * * *')
    if (defaultTime) {
      setWhenMode('specific')
      const { date, time } = toLocalDatetime(defaultTime)
      setSchedDate(date)
      setSchedTime(time)
    } else if (defaultCron) {
      setWhenMode('recurring')
    } else {
      setWhenMode('now')
    }
    setShowFullForm(!!(defaultTitle || defaultType || defaultProjectId || editJobId))
  }, [open, defaultType, defaultTitle, defaultTime, editJobId])

  // Bulk per-row model overrides
  const [bulkModels, setBulkModels] = useState<Record<number, string | null>>({})

  // Reset when dialog opens with new defaults
  useEffect(() => {
    if (!open) return
    setJobType(defaultType ?? 'task')
    setProjectId(defaultProjectId ?? '')
    setTaskId(defaultTaskId ?? '')
    setTitle(defaultTitle ?? '')
    setDescription(defaultDescription ?? '')
    setDuration(DURATION_DEFAULTS[defaultType ?? 'task'])
    setModel(null)
    setPriority('medium')
    setBudgetCap('')
    setNotify('none')
    setBulkModels({})
    setShowFullForm(!!(defaultTitle || defaultType || defaultProjectId))
    if (defaultTime) {
      setWhenMode('specific')
      const dt = toLocalDatetime(defaultTime)
      setSchedDate(dt.date)
      setSchedTime(dt.time)
    } else {
      setWhenMode('now')
      setSchedDate('')
      setSchedTime('')
    }
  }, [open, defaultType, defaultProjectId, defaultTaskId, defaultTime, defaultTitle, defaultDescription])

  // ── Projects list ──
  const projectsQ = useQuery({
    queryKey: ['pipeline-projects'],
    queryFn: listPipelineProjects,
    enabled: open && (jobType === 'task' || jobType === 'pipeline'),
  })
  const projectOptions: SelectOption[] = useMemo(() => {
    const projects = projectsQ.data?.projects ?? []
    return projects.map(p => ({ value: p.id, label: p.name }))
  }, [projectsQ.data])

  // ── Conflict detection ──
  const scheduledAt = useMemo(() => {
    if (whenMode !== 'specific' || !schedDate || !schedTime) return null
    return parseDatetime(schedDate, schedTime).toISOString()
  }, [whenMode, schedDate, schedTime])

  const conflictsQ = useQuery({
    queryKey: ['schedule-conflicts', scheduledAt, duration],
    queryFn: () => getConflicts(scheduledAt!, duration),
    enabled: !!scheduledAt && duration > 0,
  })
  const conflicts = conflictsQ.data?.conflicts ?? []

  const handleAutoStagger = () => {
    if (conflicts.length === 0) return
    let latestEnd = new Date()
    for (const c of conflicts) {
      const start = new Date(c.scheduled_at ?? c.created_at)
      const end = new Date(start.getTime() + c.estimated_duration_min * 60_000)
      if (end > latestEnd) latestEnd = end
    }
    latestEnd.setMinutes(latestEnd.getMinutes() + 5)
    const dt = toLocalDatetime(latestEnd)
    setSchedDate(dt.date)
    setSchedTime(dt.time)
  }

  // ── Quick preset handler ──
  const applyPreset = (preset: 'tonight' | 'tomorrow' | 'weekend') => {
    const t = getPresetTime(preset)
    const dt = toLocalDatetime(t)
    setWhenMode('specific')
    setSchedDate(dt.date)
    setSchedTime(dt.time)
    setShowFullForm(true)
  }

  // ── Submit ──
  const submitMut = useMutation({
    mutationFn: async () => {
      if (bulkMode && bulkItems) {
        const baseTime = scheduledAt ? new Date(scheduledAt) : new Date()
        let offset = 0
        const jobs: CreateJobInput[] = bulkItems.map((item, i) => {
          const itemDuration = duration
          const at = autoStagger
            ? new Date(baseTime.getTime() + offset * 60_000)
            : baseTime
          if (autoStagger) offset += itemDuration + 5
          return {
            type: item.type as JobType,
            title: item.title,
            project_id: item.projectId || undefined,
            task_id: item.taskId || undefined,
            priority,
            schedule_type: whenMode === 'now' ? 'immediate' as const : 'once' as const,
            scheduled_at: whenMode !== 'now' ? at.toISOString() : undefined,
            estimated_duration_min: itemDuration,
            budget_cap_usd: budgetCap ? Number(budgetCap) : undefined,
            model_override: bulkModels[i] ?? model ?? undefined,
            notify_on_complete: notify === 'none' ? undefined : notify,
          }
        })
        return bulkCreateJobs(jobs)
      }

      const input: CreateJobInput = {
        type: jobType,
        title: title.trim(),
        description: description.trim() || undefined,
        project_id: projectId || undefined,
        task_id: taskId || undefined,
        priority,
        schedule_type: whenMode === 'now' ? 'immediate' : whenMode === 'recurring' ? 'recurring' : 'once',
        cron_expression: whenMode === 'recurring' ? cronExpr : undefined,
        scheduled_at: scheduledAt ?? undefined,
        estimated_duration_min: duration,
        budget_cap_usd: budgetCap ? Number(budgetCap) : undefined,
        model_override: model ?? undefined,
        notify_on_complete: notify === 'none' ? undefined : notify,
      }
      if (editJobId) {
        const { updateJob } = await import('@/services/WorkQueueService')
        return updateJob(editJobId, input)
      }
      return createJob(input)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['work-queue-upcoming'] })
      qc.invalidateQueries({ queryKey: ['work-queue-running'] })
      qc.invalidateQueries({ queryKey: ['work-queue-jobs'] })
      onScheduled?.()
      onClose()
    },
  })

  const canSubmit = bulkMode
    ? (bulkItems?.length ?? 0) > 0
    : title.trim().length > 0

  // ── Cron next-run preview ──
  const cronPreview = useMemo(() => {
    if (whenMode !== 'recurring' || !cronExpr) return null
    try {
      const parts = cronExpr.trim().split(/\s+/)
      if (parts.length !== 5) return 'Invalid cron expression'
      const preset = CRON_PRESETS.find(p => p.cron === cronExpr)
      return preset ? preset.desc : `Custom: ${cronExpr}`
    } catch {
      return 'Invalid cron expression'
    }
  }, [whenMode, cronExpr])

  // Close on Escape
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  const dialogTitle = bulkMode ? `Schedule ${bulkItems?.length ?? 0} Tasks` : 'Schedule Job'

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          {/* Shell */}
          <div className={cn(
            'fixed z-50 pointer-events-none',
            isMobile ? 'inset-x-0 bottom-0 top-0 flex items-end' : 'inset-0 flex items-center justify-center p-4',
          )}>
            <motion.div
              className={cn(
                'w-full bg-bg-secondary border border-border shadow-2xl pointer-events-auto flex flex-col',
                isMobile
                  ? 'rounded-t-2xl max-h-[90vh]'
                  : cn('rounded-lg max-h-[90dvh]', bulkMode ? 'max-w-2xl' : 'max-w-lg'),
              )}
              initial={isMobile ? { opacity: 0, y: '100%' } : { opacity: 0, y: 20 }}
              animate={isMobile ? { opacity: 1, y: 0 } : { opacity: 1, y: 0 }}
              exit={isMobile ? { opacity: 0, y: '100%' } : { opacity: 0, y: 20 }}
              transition={{ duration: 0.2 }}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
                <h2 className="text-lg font-medium text-text-primary">{dialogTitle}</h2>
                <button onClick={onClose}
                  className="p-1 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center">
                  <X size={20} />
                </button>
              </div>
              {/* Body */}
              <div className="p-4 flex-1 min-h-0 overflow-y-auto">
      <div className="space-y-4">
        {/* Quick presets */}
        {!bulkMode && !showFullForm && (
          <div className="space-y-3">
            <p className="text-xs text-text-tertiary">Quick schedule</p>
            <div className="flex flex-wrap gap-2">
              {(['tonight', 'tomorrow', 'weekend'] as const).map(p => (
                <button key={p} type="button" onClick={() => applyPreset(p)}
                  className="px-3 py-2 rounded-lg bg-bg-tertiary border border-border text-xs font-medium text-text-primary hover:border-accent-cyan/40 hover:bg-accent-cyan/5 transition-all min-h-[44px]">
                  <Clock className="w-3 h-3 inline mr-1.5 text-accent-cyan" />
                  {p === 'tonight' ? 'Tonight 10pm' : p === 'tomorrow' ? 'Tomorrow 9am' : 'This weekend'}
                </button>
              ))}
              <button type="button" onClick={() => setShowFullForm(true)}
                className="px-3 py-2 rounded-lg bg-bg-tertiary border border-border text-xs font-medium text-text-secondary hover:border-accent-purple/40 hover:text-text-primary transition-all min-h-[44px]">
                Custom...
              </button>
            </div>
          </div>
        )}

        {/* Full form */}
        {(showFullForm || bulkMode) && (
          <div className="space-y-4">
            {/* ── Type ── */}
            {!bulkMode && (
              <FormField label="Type">
                <Select value={jobType} onChange={v => { setJobType(v as JobType); setDuration(DURATION_DEFAULTS[v] ?? 15) }}
                  options={TYPE_OPTIONS} size="sm" />
              </FormField>
            )}

            {/* ── Project ── */}
            {!bulkMode && (jobType === 'task' || jobType === 'pipeline') && (
              <FormField label="Project">
                <Select value={projectId} onChange={setProjectId}
                  options={projectOptions} placeholder="Select project..." size="sm" />
              </FormField>
            )}

            {/* ── Title ── */}
            {!bulkMode && (
              <FormField label="Title">
                <Input value={title} onChange={e => setTitle(e.target.value)}
                  placeholder="Job title" className="h-9 text-sm" />
              </FormField>
            )}

            {/* ── Description ── */}
            {!bulkMode && jobType === 'general' && (
              <FormField label="Description">
                <Textarea value={description} onChange={e => setDescription(e.target.value)}
                  placeholder="What should this job do?" rows={2} className="min-h-[60px]" />
              </FormField>
            )}

            {/* ── Bulk table ── */}
            {bulkMode && bulkItems && (
              <div className="rounded-lg border border-border overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-bg-tertiary">
                    <tr>
                      <th className="text-left px-3 py-2 text-text-tertiary font-medium">Title</th>
                      <th className="text-left px-3 py-2 text-text-tertiary font-medium w-20">Duration</th>
                      <th className="text-left px-3 py-2 text-text-tertiary font-medium w-28">Model</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {bulkItems.map((item, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 text-text-primary">{item.title}</td>
                        <td className="px-3 py-2 text-text-secondary">{duration}m</td>
                        <td className="px-3 py-2">
                          <button type="button"
                            onClick={() => setBulkModels(m => ({ ...m, [i]: m[i] === undefined ? '' : null }))}
                            className="text-[10px] text-accent-cyan hover:underline">
                            {bulkModels[i] != null ? bulkModels[i] || 'default' : 'shared'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── When ── */}
            <FormField label="When">
              <div className="flex gap-2">
                {(['now', 'specific', 'recurring'] as const).map(w => (
                  <button key={w} type="button" onClick={() => setWhenMode(w)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all min-h-[36px] ${
                      whenMode === w
                        ? 'bg-accent-cyan/20 text-accent-cyan ring-1 ring-accent-cyan/30'
                        : 'bg-bg-tertiary text-text-secondary hover:text-text-primary'
                    }`}>
                    {w === 'now' ? 'Now' : w === 'specific' ? 'Specific Time' : 'Recurring'}
                  </button>
                ))}
              </div>
            </FormField>

            {whenMode === 'specific' && (
              <div className="flex gap-2">
                <div className="flex-1">
                  <input type="date" value={schedDate} onChange={e => setSchedDate(e.target.value)}
                    className="w-full h-9 min-h-[44px] px-3 rounded-lg bg-bg-tertiary border border-border text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-accent-cyan/50" />
                </div>
                <div className="flex-1">
                  <input type="time" value={schedTime} onChange={e => setSchedTime(e.target.value)}
                    className="w-full h-9 min-h-[44px] px-3 rounded-lg bg-bg-tertiary border border-border text-text-primary text-sm focus:outline-none focus:ring-2 focus:ring-accent-cyan/50" />
                </div>
              </div>
            )}

            {/* Conflict warning */}
            {whenMode === 'specific' && conflicts.length > 0 && (
              <div className="rounded-lg border border-accent-yellow/30 bg-accent-yellow/5 p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs text-accent-yellow font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {conflicts.length} job{conflicts.length !== 1 ? 's' : ''} already scheduled
                </div>
                <div className="space-y-1">
                  {conflicts.slice(0, 3).map(c => (
                    <p key={c.id} className="text-[10px] text-text-secondary pl-5">
                      {c.title} ({new Date(c.scheduled_at ?? c.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, ~{c.estimated_duration_min}m)
                    </p>
                  ))}
                </div>
                <div className="flex gap-2 pl-5">
                  <button type="button" onClick={handleAutoStagger}
                    className="text-[10px] font-medium text-accent-cyan hover:underline">
                    Auto-stagger →
                  </button>
                </div>
              </div>
            )}

            {/* Cron builder */}
            {whenMode === 'recurring' && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {CRON_PRESETS.map(p => (
                    <button key={p.cron} type="button" onClick={() => setCronExpr(p.cron)}
                      className={`px-2.5 py-1.5 rounded-md text-[10px] font-medium transition-all ${
                        cronExpr === p.cron
                          ? 'bg-accent-cyan/20 text-accent-cyan ring-1 ring-accent-cyan/30'
                          : 'bg-bg-tertiary text-text-secondary hover:text-text-primary'
                      }`}>
                      {p.label}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setShowAdvancedCron(!showAdvancedCron)}
                  className="text-[10px] text-text-tertiary hover:text-text-secondary flex items-center gap-1">
                  <ChevronDown className={`w-3 h-3 transition-transform ${showAdvancedCron ? 'rotate-180' : ''}`} />
                  Advanced
                </button>
                {showAdvancedCron && (
                  <Input value={cronExpr} onChange={e => setCronExpr(e.target.value)}
                    placeholder="0 22 * * *" className="h-8 text-xs font-mono" />
                )}
                {cronPreview && (
                  <p className="text-[10px] text-text-tertiary">
                    <Calendar className="w-3 h-3 inline mr-1" />
                    {cronPreview}
                  </p>
                )}
              </div>
            )}

            {/* Bulk auto-stagger */}
            {bulkMode && whenMode !== 'now' && (
              <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                <input type="checkbox" checked={autoStagger} onChange={e => setAutoStagger(e.target.checked)}
                  className="rounded border-border bg-bg-tertiary text-accent-cyan focus:ring-accent-cyan/50" />
                Auto-stagger (5 min gap between jobs)
              </label>
            )}

            {/* ── Duration ── */}
            <FormField label="Duration (minutes)">
              <Input type="number" min={1} max={480} value={duration} onChange={e => setDuration(Number(e.target.value))}
                className="h-9 text-sm w-24" />
            </FormField>

            {/* ── Model ── */}
            <FormField label="Model">
              <ModelSelector value={model} onChange={setModel} className="text-sm" />
            </FormField>

            {/* ── Priority + Budget + Notify row ── */}
            <div className={`grid gap-3 ${isDesktop ? 'grid-cols-3' : 'grid-cols-1'}`}>
              <FormField label="Priority">
                <Select value={priority} onChange={v => setPriority(v as JobPriority)}
                  options={PRIORITY_OPTIONS} size="sm" />
              </FormField>
              <FormField label="Budget Cap (USD)">
                <Input type="number" min={0} step={0.01} value={budgetCap}
                  onChange={e => setBudgetCap(e.target.value)}
                  placeholder="No limit" className="h-9 text-sm" />
              </FormField>
              <FormField label="Notify">
                <Select value={notify} onChange={v => setNotify(v as NotifyOption)}
                  options={NOTIFY_OPTIONS} size="sm" />
              </FormField>
            </div>
          </div>
        )}

        {/* Error */}
        {submitMut.error && (
          <p className="text-xs text-accent-red">{(submitMut.error as Error).message}</p>
        )}

        {/* Submit */}
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button variant="secondary" size="sm" onClick={onClose} className="min-h-[44px]">Cancel</Button>
          <Button variant="primary" size="sm" className="min-h-[44px]"
            onClick={() => submitMut.mutate()}
            disabled={!canSubmit || submitMut.isPending}
            isLoading={submitMut.isPending}>
            <Zap className="w-3.5 h-3.5 mr-1.5" />
            {whenMode === 'now' ? 'Run Now' : 'Schedule'}
          </Button>
        </div>
      </div>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] text-text-secondary uppercase tracking-wide font-medium">{label}</label>
      {children}
    </div>
  )
}
