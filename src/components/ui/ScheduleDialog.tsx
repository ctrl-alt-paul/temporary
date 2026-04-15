/**
 * ScheduleDialog — Intent-first scheduling dialog for creating/editing work-queue jobs.
 * Supports single + bulk mode, conflict detection, and responsive layout.
 *
 * Desktop (>768px): two-column layout — builder left, preview/summary right.
 * Mobile (<500px): bottom-sheet with stacked layout and sticky action bar.
 * Tablet (500–768px): centered modal, stacked layout.
 */
import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { Zap, X, Briefcase, Clock, Sliders, Eye } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
import { Select, type SelectOption } from '@/components/ui/Select'
import { useIsDesktop, useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import {
  createJob, bulkCreateJobs, getConflicts,
  type CreateJobInput, type JobType, type JobPriority,
} from '@/services/WorkQueueService'
import { listPipelineProjects } from '@/services/ProjectService'
import { ScheduleWhenPicker } from './schedule/ScheduleWhenPicker'
import { ScheduleControls } from './schedule/ScheduleControls'
import { ScheduleSummary } from './schedule/ScheduleSummary'
import {
  type ScheduleIntent,
  type RepeatPattern,
  type Weekday,
  type ScheduleConfig,
  configToPayload,
  payloadToConfig,
} from './schedule/scheduleUtils'
import { SystemStepsEditor, DEFAULT_SYSTEM_STEP, type SystemStep } from './schedule/SystemStepsEditor'
import { ConflictWarning } from './schedule/ConflictWarning'
import { ScheduleSettingsSection } from './schedule/ScheduleSettingsSection'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ScheduleDialogProps {
  open: boolean
  onClose: () => void
  onScheduled?: () => void
  defaultType?: 'task' | 'pipeline' | 'scan' | 'general' | 'system'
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
  defaultConfigJson?: string | null
  editJobId?: string
  bulkMode?: boolean
  bulkItems?: Array<{ type: string; projectId: string; taskId?: string; title: string }>
}

type NotifyOption = 'none' | 'dashboard' | 'telegram' | 'both'

const TYPE_OPTIONS: SelectOption[] = [
  { value: 'task', label: 'Project Task' },
  { value: 'pipeline', label: 'Full Pipeline' },
  { value: 'scan', label: 'D&V Scan' },
  { value: 'general', label: 'General Task' },
  { value: 'system', label: 'System Job' },
]


const DURATION_DEFAULTS: Record<string, number> = { task: 30, pipeline: 60, scan: 15, general: 15, system: 30 }

/** Parse system steps from a job's config_json string, falling back to a single default step. */
function parseSystemSteps(configJson: string | null | undefined): SystemStep[] {
  if (!configJson) return [{ ...DEFAULT_SYSTEM_STEP }]
  try {
    const parsed = typeof configJson === 'string' ? JSON.parse(configJson) : configJson
    if (!Array.isArray(parsed?.steps) || parsed.steps.length === 0) return [{ ...DEFAULT_SYSTEM_STEP }]
    return parsed.steps.map((s: { argv?: string[]; timeoutMs?: number }) => ({
      command: s.argv?.[0] ?? 'echo',
      args: (s.argv?.slice(1) ?? []).join(' '),
      timeoutMs: s.timeoutMs ?? 120000,
    }))
  } catch {
    return [{ ...DEFAULT_SYSTEM_STEP }]
  }
}

function toLocalDatetime(d: Date): { date: string; time: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  }
}

// ─── Component ──────────────────────────────────────────────────────────────

export function ScheduleDialog({
  open, onClose, onScheduled,
  defaultType, defaultProjectId, defaultTaskId, defaultTime,
  defaultTitle, defaultDescription, defaultModel, defaultPriority,
  defaultNotify, defaultBudgetCap, defaultDuration, defaultCron,
  defaultConfigJson, editJobId, bulkMode, bulkItems,
}: ScheduleDialogProps) {
  const qc = useQueryClient()
  const isDesktop = useIsDesktop()
  const isMobile = !useMediaQuery('(min-width: 500px)')

  // ── Job fields ──
  const [jobType, setJobType] = useState<JobType>(defaultType ?? 'task')
  const [projectId, setProjectId] = useState(defaultProjectId ?? '')
  const [taskId, setTaskId] = useState(defaultTaskId ?? '')
  const [title, setTitle] = useState(defaultTitle ?? '')
  const [description, setDescription] = useState(defaultDescription ?? '')
  const [duration, setDuration] = useState(defaultDuration ?? DURATION_DEFAULTS[defaultType ?? 'task'])
  const [model, setModel] = useState<string | null>(defaultModel ?? null)
  const [priority, setPriority] = useState<JobPriority>((defaultPriority as JobPriority) ?? 'medium')
  const [budgetCap, setBudgetCap] = useState(defaultBudgetCap ? String(defaultBudgetCap) : '')
  const [notify, setNotify] = useState<NotifyOption>((defaultNotify as NotifyOption) ?? 'none')
  const [autoStagger, setAutoStagger] = useState(true)
  const [bulkModels, setBulkModels] = useState<Record<number, string | null>>({})
  const [systemSteps, setSystemSteps] = useState<SystemStep[]>([{ ...DEFAULT_SYSTEM_STEP }])

  // ── Schedule config (intent-first) ──
  const [schedIntent, setSchedIntent] = useState<ScheduleIntent>(() => {
    if (defaultCron) return 'repeats'
    if (defaultTime) return 'once'
    return 'now'
  })
  const [schedPattern, setSchedPattern] = useState<RepeatPattern>('weekly')
  const [schedDate, setSchedDate] = useState(() => defaultTime ? toLocalDatetime(defaultTime).date : '')
  const [schedTime, setSchedTime] = useState(() => defaultTime ? toLocalDatetime(defaultTime).time : '22:00')
  const [selectedDays, setSelectedDays] = useState<Weekday[]>(['Mon', 'Wed', 'Fri'])
  const [monthDay, setMonthDay] = useState(1)
  const [cronExpr, setCronExpr] = useState(defaultCron ?? '0 */6 * * *')

  // ── Derived schedule config ──
  const schedConfig: ScheduleConfig = useMemo(() => ({
    intent: schedIntent,
    pattern: schedPattern,
    time: schedTime,
    date: schedDate,
    selectedDays,
    monthDay,
    cronExpr,
  }), [schedIntent, schedPattern, schedTime, schedDate, selectedDays, monthDay, cronExpr])

  // ── Reset on open / defaults change ──
  useEffect(() => {
    if (!open) return
    setJobType(defaultType ?? 'task')
    setProjectId(defaultProjectId ?? '')
    setTaskId(defaultTaskId ?? '')
    setTitle(defaultTitle ?? '')
    setDescription(defaultDescription ?? '')
    setDuration(defaultDuration ?? DURATION_DEFAULTS[defaultType ?? 'task'])
    setModel(defaultModel ?? null)
    setPriority((defaultPriority as JobPriority) ?? 'medium')
    setBudgetCap(defaultBudgetCap ? String(defaultBudgetCap) : '')
    setNotify((defaultNotify as NotifyOption) ?? 'none')
    setBulkModels({})
    setSystemSteps(parseSystemSteps(defaultConfigJson))

    if (defaultCron) {
      setSchedIntent('repeats')
      const config = payloadToConfig('recurring', null, defaultCron)
      setSchedPattern(config.pattern)
      setSchedTime(config.time)
      setSelectedDays(config.selectedDays)
      setMonthDay(config.monthDay)
      setCronExpr(defaultCron)
    } else if (defaultTime) {
      setSchedIntent('once')
      const dt = toLocalDatetime(defaultTime)
      setSchedDate(dt.date)
      setSchedTime(dt.time)
    } else {
      setSchedIntent('now')
      setSchedDate('')
      setSchedTime('22:00')
      setSelectedDays(['Mon', 'Wed', 'Fri'])
      setMonthDay(1)
      setCronExpr('0 */6 * * *')
      setSchedPattern('weekly')
    }
  }, [open, defaultType, defaultProjectId, defaultTaskId, defaultTime, defaultTitle, defaultDescription, defaultModel, defaultPriority, defaultNotify, defaultBudgetCap, defaultDuration, defaultCron, defaultConfigJson])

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
  const scheduledAtISO = useMemo(() => {
    if (schedIntent !== 'once' || !schedDate || !schedTime) return null
    return new Date(`${schedDate}T${schedTime}:00`).toISOString()
  }, [schedIntent, schedDate, schedTime])

  const conflictsQ = useQuery({
    queryKey: ['schedule-conflicts', scheduledAtISO, duration],
    queryFn: () => getConflicts(scheduledAtISO!, duration),
    enabled: !!scheduledAtISO && duration > 0,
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

  // ── Submit ──
  const submitMut = useMutation({
    mutationFn: async () => {
      const schedPayload = configToPayload(schedConfig)

      if (bulkMode && bulkItems) {
        const baseTime = scheduledAtISO ? new Date(scheduledAtISO) : new Date()
        let offset = 0
        const jobs: CreateJobInput[] = bulkItems.map((item, i) => {
          const at = autoStagger
            ? new Date(baseTime.getTime() + offset * 60_000)
            : baseTime
          if (autoStagger) offset += duration + 5
          return {
            type: item.type as JobType,
            title: item.title,
            project_id: item.projectId || undefined,
            task_id: item.taskId || undefined,
            priority,
            schedule_type: schedIntent === 'now' ? 'immediate' as const : 'once' as const,
            scheduled_at: schedIntent !== 'now' ? at.toISOString() : undefined,
            estimated_duration_min: duration,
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
        schedule_type: schedPayload.schedule_type,
        cron_expression: schedPayload.cron_expression,
        scheduled_at: schedPayload.scheduled_at,
        estimated_duration_min: duration,
        budget_cap_usd: budgetCap ? Number(budgetCap) : undefined,
        model_override: model ?? undefined,
        notify_on_complete: notify === 'none' ? undefined : notify,
        ...(jobType === 'system' ? {
          config_json: {
            steps: systemSteps
              .filter(s => s.command)
              .map(s => ({
                argv: [s.command, ...s.args.split(/\s+/).filter(Boolean)],
                timeoutMs: s.timeoutMs,
              })),
          },
        } : {}),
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

  // ── Escape to close ──
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  const dialogTitle = editJobId
    ? 'Edit Schedule'
    : bulkMode
      ? `Schedule ${bulkItems?.length ?? 0} Tasks`
      : 'Schedule Job'

  const dialogSubtitle = editJobId
    ? 'Update the details, timing, or settings for this job.'
    : bulkMode
      ? 'Configure shared timing and settings for the selected tasks.'
      : 'Pick what to run, when to run it, and how it should behave.'

  // ─── Render ───────────────────────────────────────────────────────────────

  const jobFields = (
    <JobFieldsSection
      bulkMode={!!bulkMode}
      bulkItems={bulkItems}
      bulkModels={bulkModels}
      setBulkModels={setBulkModels}
      jobType={jobType}
      setJobType={setJobType}
      projectId={projectId}
      setProjectId={setProjectId}
      projectOptions={projectOptions}
      title={title}
      setTitle={setTitle}
      description={description}
      setDescription={setDescription}
      duration={duration}
      setDuration={setDuration}
      systemSteps={systemSteps}
      setSystemSteps={setSystemSteps}
    />
  )

  const scheduleSection = (
    <div className="space-y-4">
      <ScheduleWhenPicker
        intent={schedIntent}
        pattern={schedPattern}
        onIntentChange={setSchedIntent}
        onPatternChange={setSchedPattern}
      />
      <ScheduleControls
        intent={schedIntent}
        pattern={schedPattern}
        date={schedDate}
        time={schedTime}
        selectedDays={selectedDays}
        monthDay={monthDay}
        cronExpr={cronExpr}
        onDateChange={setSchedDate}
        onTimeChange={setSchedTime}
        onDaysChange={setSelectedDays}
        onMonthDayChange={setMonthDay}
        onCronChange={setCronExpr}
      />
      {/* Conflict warning */}
      {schedIntent === 'once' && conflicts.length > 0 && (
        <ConflictWarning conflicts={conflicts} onAutoStagger={handleAutoStagger} />
      )}
      {/* Bulk auto-stagger */}
      {bulkMode && schedIntent !== 'now' && (
        <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
          <input type="checkbox" checked={autoStagger} onChange={e => setAutoStagger(e.target.checked)}
            className="rounded border-border bg-bg-tertiary text-accent-cyan focus:ring-accent-cyan/50" />
          Auto-stagger (5 min gap between jobs)
        </label>
      )}
    </div>
  )

  const summarySection = (
    <ScheduleSummary config={schedConfig} />
  )

  const settingsSection = (
    <ScheduleSettingsSection
      model={model}
      setModel={setModel}
      priority={priority}
      setPriority={setPriority}
      budgetCap={budgetCap}
      setBudgetCap={setBudgetCap}
      notify={notify}
      setNotify={setNotify}
      duration={duration}
      setDuration={setDuration}
      isDesktop={isDesktop}
    />
  )

  const actionButtons = (
    <div className={cn(
      'flex gap-2 pt-2',
      isMobile ? 'flex-col' : 'justify-end',
    )}>
      {isMobile ? (
        <>
          <Button
            variant="primary"
            size="md"
            className="min-h-[52px] w-full"
            onClick={() => submitMut.mutate()}
            disabled={!canSubmit || submitMut.isPending}
            isLoading={submitMut.isPending}
          >
            <Zap className="w-4 h-4 mr-1.5" />
            {schedIntent === 'now' ? 'Run Now' : 'Save Schedule'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose} className="min-h-[44px] w-full">
            Cancel
          </Button>
        </>
      ) : (
        <>
          <Button variant="secondary" size="sm" onClick={onClose} className="min-h-[44px]">
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="min-h-[44px]"
            onClick={() => submitMut.mutate()}
            disabled={!canSubmit || submitMut.isPending}
            isLoading={submitMut.isPending}
          >
            <Zap className="w-3.5 h-3.5 mr-1.5" />
            {schedIntent === 'now' ? 'Run Now' : 'Save Schedule'}
          </Button>
        </>
      )}
    </div>
  )

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            className="fixed inset-0 bg-black/65 backdrop-blur-sm z-50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          {/* Shell */}
          <div className={cn(
            'fixed z-50 pointer-events-none',
            isMobile
              ? 'inset-x-0 bottom-0 top-0 flex items-end'
              : 'inset-0 flex items-center justify-center p-4',
          )}>
            <motion.div
              className={cn(
                'w-full bg-bg-secondary border border-border shadow-2xl pointer-events-auto flex flex-col',
                isMobile
                  ? 'rounded-t-2xl max-h-[90vh]'
                  : cn('rounded-lg max-h-[92vh]', isDesktop && !bulkMode ? 'max-w-[820px]' : 'max-w-lg'),
              )}
              initial={isMobile ? { opacity: 0, y: '100%' } : { opacity: 0, y: 20 }}
              animate={isMobile ? { opacity: 1, y: 0 } : { opacity: 1, y: 0 }}
              exit={isMobile ? { opacity: 0, y: '100%' } : { opacity: 0, y: 20 }}
              transition={{ duration: 0.2 }}
            >
              {/* Cyan accent stripe — matches the calendar block styling */}
              <div className="h-1 bg-accent-cyan/60 shrink-0" />

              {/* Header — title + subtitle, close button on right */}
              <div className={cn(
                'flex items-start justify-between gap-3 px-6 py-5 border-b border-border-subtle shrink-0',
                isMobile && 'flex-col items-stretch gap-2',
              )}>
                {isMobile && (
                  <div className="w-9 h-1 rounded-full bg-text-tertiary mx-auto mb-1" />
                )}
                <div className="flex items-start justify-between w-full gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className={cn(
                      'font-semibold text-text-primary leading-tight',
                      isMobile ? 'text-2xl' : 'text-xl',
                    )}>
                      {dialogTitle}
                    </h2>
                    <p className="mt-1 text-xs text-text-tertiary">{dialogSubtitle}</p>
                  </div>
                  <button
                    onClick={onClose}
                    aria-label="Close"
                    className="shrink-0 -mr-2 -mt-1 p-1 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Body */}
              {isDesktop && !bulkMode ? (
                /* Desktop: two-column layout — builder left, live preview right */
                <div className="flex flex-1 min-h-0 overflow-hidden">
                  {/* Left: builder, sectioned with icon headers */}
                  <div className="flex-[3] p-6 overflow-y-auto border-r border-border-subtle space-y-6">
                    <SectionHeader icon={Briefcase} title="What" hint="Job type, title, and the work to do" />
                    {jobFields}
                    <SectionHeader icon={Clock} title="When" hint="Run immediately, schedule once, or repeat" />
                    {scheduleSection}
                    <SectionHeader icon={Sliders} title="Settings" hint="Model, priority, budget, notifications" />
                    {settingsSection}
                  </div>
                  {/* Right: live preview + action footer (sticky) */}
                  <div className="flex-[2] flex flex-col bg-bg-tertiary/40 min-h-0">
                    <div className="flex-1 overflow-y-auto p-6 space-y-5">
                      <SectionHeader icon={Eye} title="Preview" hint="What will happen" />
                      {summarySection}
                      {submitMut.error && (
                        <p className="text-xs text-accent-red">{(submitMut.error as Error).message}</p>
                      )}
                    </div>
                    <div className="shrink-0 border-t border-border-subtle px-6 py-4 bg-bg-secondary">
                      {actionButtons}
                    </div>
                  </div>
                </div>
              ) : (
                /* Mobile / tablet: single column with sticky footer */
                <div className="flex flex-1 min-h-0 flex-col">
                  <div className="flex-1 min-h-0 overflow-y-auto p-5">
                    <div className="space-y-6">
                      <SectionHeader icon={Briefcase} title="What" />
                      {jobFields}
                      <SectionHeader icon={Clock} title="When" />
                      {scheduleSection}
                      <SectionHeader icon={Eye} title="Preview" />
                      {summarySection}
                      <SectionHeader icon={Sliders} title="Settings" />
                      {settingsSection}
                      {submitMut.error && (
                        <p className="text-xs text-accent-red">{(submitMut.error as Error).message}</p>
                      )}
                    </div>
                  </div>
                  <div className={cn(
                    'shrink-0 border-t border-border',
                    isMobile
                      ? 'sticky bottom-0 px-5 py-4 bg-bg-secondary'
                      : 'px-5 py-3 bg-bg-secondary',
                  )}>
                    {actionButtons}
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}

// ─── Sub-components ─────────────────────────────────────────────────────────

/**
 * Section heading for the dialog body. Uppercase title with an icon glyph
 * and an optional hint subtitle. Used to break the form into clear "What /
 * When / Settings / Preview" zones.
 */
function SectionHeader({ icon: Icon, title, hint }: { icon: typeof Zap; title: string; hint?: string }) {
  return (
    <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
      <Icon size={14} className="text-accent-cyan shrink-0" />
      <div className="flex-1 min-w-0">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-text-primary leading-none">{title}</h3>
        {hint && <p className="text-[10px] text-text-tertiary mt-1 leading-tight">{hint}</p>}
      </div>
    </div>
  )
}

function FormField({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-[11px] text-text-secondary uppercase tracking-wide font-semibold">
        {label}
        {hint && <span className="ml-1.5 text-text-tertiary normal-case font-normal tracking-normal">{hint}</span>}
      </label>
      {children}
    </div>
  )
}

/** Job identity fields: type, project, title, description, system steps, bulk table */
function JobFieldsSection({
  bulkMode, bulkItems, bulkModels, setBulkModels,
  jobType, setJobType, projectId, setProjectId, projectOptions,
  title, setTitle, description, setDescription,
  duration, setDuration, systemSteps, setSystemSteps,
}: {
  bulkMode: boolean
  bulkItems?: Array<{ type: string; projectId: string; taskId?: string; title: string }>
  bulkModels: Record<number, string | null>
  setBulkModels: React.Dispatch<React.SetStateAction<Record<number, string | null>>>
  jobType: JobType
  setJobType: (t: JobType) => void
  projectId: string
  setProjectId: (id: string) => void
  projectOptions: SelectOption[]
  title: string
  setTitle: (t: string) => void
  description: string
  setDescription: (d: string) => void
  duration: number
  setDuration: (d: number) => void
  systemSteps: SystemStep[]
  setSystemSteps: React.Dispatch<React.SetStateAction<SystemStep[]>>
}) {
  if (bulkMode && bulkItems) {
    return (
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
    )
  }

  return (
    <div className="space-y-3">
      <FormField label="Type">
        <Select
          value={jobType}
          onChange={v => { setJobType(v as JobType); setDuration(DURATION_DEFAULTS[v] ?? 15) }}
          options={TYPE_OPTIONS}
          size="sm"
        />
      </FormField>

      {(jobType === 'task' || jobType === 'pipeline') && (
        <FormField label="Project">
          <Select
            value={projectId}
            onChange={setProjectId}
            options={projectOptions}
            placeholder="Select project..."
            size="sm"
          />
        </FormField>
      )}

      <FormField label="Title">
        <Input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Job title"
          className="h-9 text-sm"
        />
      </FormField>

      {jobType === 'general' && (
        <FormField label="Description">
          <Textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="What should this job do?"
            rows={2}
            className="min-h-[60px]"
          />
        </FormField>
      )}

      {jobType === 'system' && (
        <SystemStepsEditor steps={systemSteps} onChange={setSystemSteps} />
      )}
    </div>
  )
}


