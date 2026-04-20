/**
 * ProjectCard — one row in the Dex HQ Projects tab. Surfaces everything
 * CEO-governs per project in one place: autonomy mode, authority
 * overrides (6 three-state toggles), per-project tool permission
 * overrides, scheduling policy, and two links into the project's
 * deep-dive settings (project detail + stage-settings dialog).
 *
 * Per-stage engine/model/approval tuning is NOT replicated here — the
 * Stage Settings link opens the existing dialog so there's one place to
 * maintain that form. CEO decision, slice-02 retrospective.
 *
 * Spec: docs/dex/phase-e/slice-02-ui-visibility.md §5–§6,
 *       docs/dex/phase-e/01-authority-model.md §2.
 * @module features/dex/settings/ProjectCard
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Check, Sliders } from 'lucide-react'
import { cn } from '@/lib/utils'
import { invokeTool } from '@/services/DexHqService'
import {
  upsertAuthorityRule, deleteAuthorityRule, updateProjectScheduling,
  type AuthorityRule, type AuthorityResolution, type ProjectScheduling,
} from '@/services/DexAuthorityService'
import type { DexAutonomyMode } from '@/types/dex'
import { StageSettingsDialog } from '@/features/project/StageSettingsDialog'
import { AUTHORITY_ACTIONS, AUTHORITY_GROUPS, resolutionLabel, type AuthorityActionMeta } from './authorityActions'
import { AuthorityPill, type PillState } from './AuthorityPill'

export interface ProjectRow {
  id: string
  name: string
  dex_autonomy_mode?: DexAutonomyMode
  reschedule_buffer_min?: number | null
  max_reschedule_attempts?: number | null
  scheduling_slot_min?: number | null
}

interface DangerZoneAllowlist {
  global: Record<string, boolean>
  projects: Record<string, Record<string, boolean>>
  never_allowlistable: string[]
}

interface Props {
  project: ProjectRow
  allRules: AuthorityRule[]
  allowlist: DangerZoneAllowlist
  onRulesChanged: () => void
  onAllowlistChange: (next: DangerZoneAllowlist) => Promise<void>
  onSchedulingChanged: () => void
}

export function ProjectCard({
  project, allRules, allowlist, onRulesChanged, onAllowlistChange, onSchedulingChanged,
}: Props) {
  const projectRules = useMemo(
    () => allRules.filter(r => r.scope === 'project' && r.project_id === project.id && r.role === 'dex'),
    [allRules, project.id],
  )
  const globalDexRules = useMemo(
    () => allRules.filter(r => r.scope === 'global' && r.role === 'dex'),
    [allRules],
  )

  return (
    <div className="rounded-lg border border-border bg-bg-secondary/40 overflow-hidden">
      <CardHeader project={project} />
      <AuthoritySection
        projectId={project.id}
        projectRules={projectRules}
        globalDexRules={globalDexRules}
        onChanged={onRulesChanged}
      />
      <ToolPermissionsSection
        projectId={project.id}
        allowlist={allowlist}
        onChange={onAllowlistChange}
      />
      <SchedulingSectionWrapper project={project} onSaved={onSchedulingChanged} />
    </div>
  )
}

// ─── Header ────────────────────────────────────────────────────────────────

function CardHeader({ project }: { project: ProjectRow }) {
  const [showStageDialog, setShowStageDialog] = useState(false)
  return (
    <div className="px-4 py-3 flex flex-wrap items-center gap-3 border-b border-border/60">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-text-primary truncate">{project.name}</p>
        <p className="text-[10px] text-text-tertiary">Project · {project.id}</p>
      </div>
      <AutonomySelect projectId={project.id} currentMode={project.dex_autonomy_mode ?? 'manual'} />
      <div className="shrink-0 flex items-center gap-2 text-[10px]">
        <Link
          to={`/projects/${project.id}`}
          className="inline-flex items-center gap-1 text-text-tertiary hover:text-accent-cyan"
          title="Open the project detail page."
        >
          <ExternalLink className="w-3 h-3" />
          Project
        </Link>
        <button
          type="button"
          onClick={() => setShowStageDialog(true)}
          className="inline-flex items-center gap-1 text-text-tertiary hover:text-accent-cyan"
          title="Open the Stage Settings dialog here on Dex HQ — no page navigation. Engine, model, and approval mode per stage."
        >
          <Sliders className="w-3 h-3" />
          Stage Settings
        </button>
      </div>
      {showStageDialog && (
        <StageSettingsDialog
          open={showStageDialog}
          projectId={project.id}
          onClose={() => setShowStageDialog(false)}
        />
      )}
    </div>
  )
}

// ─── Autonomy selector ────────────────────────────────────────────────────

function AutonomySelect({ projectId, currentMode }: { projectId: string; currentMode: DexAutonomyMode }) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<DexAutonomyMode>(currentMode)
  const [saving, setSaving] = useState(false)

  useEffect(() => { setMode(currentMode) }, [currentMode])

  const handleChange = async (next: DexAutonomyMode) => {
    const previous = mode
    setMode(next)
    setSaving(true)
    try {
      await invokeTool('set_autonomy_mode', { project_id: projectId, mode: next }, { actor: 'ceo', projectId })
      queryClient.invalidateQueries({ queryKey: ['dex-projects-with-scheduling'] })
    } catch (err) {
      console.error('[ProjectCard] autonomy change failed:', err)
      setMode(previous)
    } finally {
      setSaving(false)
    }
  }

  return (
    <select
      value={mode}
      onChange={e => handleChange(e.target.value as DexAutonomyMode)}
      disabled={saving}
      className="shrink-0 min-h-[32px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary disabled:opacity-50"
      title="Autonomy mode — a permission ceiling. In manual mode Dex only recommends; in supervised/autonomous/continuous, the authority rules below decide what Dex can do without asking."
    >
      <option value="manual">Manual — recommend only</option>
      <option value="supervised">Supervised — act within allowlist</option>
      <option value="autonomous">Autonomous — free within budget</option>
      <option value="continuous">Continuous — self-initiates next cycle</option>
    </select>
  )
}

// ─── Authority section ────────────────────────────────────────────────────

function AuthoritySection({ projectId, projectRules, globalDexRules, onChanged }: {
  projectId: string
  projectRules: AuthorityRule[]
  globalDexRules: AuthorityRule[]
  onChanged: () => void
}) {
  return (
    <div className="px-4 py-3 border-b border-border/60 space-y-3">
      <div>
        <p className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Authority</p>
        <p className="text-[10px] text-text-quaternary mt-0.5 leading-relaxed">
          Inherit = use the global default shown next to each row. Auto = let Dex act on this project without asking. Escalate = force Dex to queue for CEO on this project.
        </p>
      </div>
      {AUTHORITY_GROUPS.map(group => {
        const actionsInGroup = AUTHORITY_ACTIONS.filter(a => a.group === group.id)
        return (
          <div key={group.id} className="space-y-1.5">
            <p className="text-[10px] font-medium text-text-secondary">{group.label} <span className="text-text-quaternary font-normal">· {group.description}</span></p>
            {actionsInGroup.map(meta => (
              <AuthorityRow
                key={meta.action}
                projectId={projectId}
                meta={meta}
                projectRule={projectRules.find(r => r.action === meta.action) ?? null}
                globalRule={globalDexRules.find(r => r.action === meta.action) ?? null}
                onChanged={onChanged}
              />
            ))}
          </div>
        )
      })}
    </div>
  )
}

function AuthorityRow({ projectId, meta, projectRule, globalRule, onChanged }: {
  projectId: string
  meta: AuthorityActionMeta
  projectRule: AuthorityRule | null
  globalRule: AuthorityRule | null
  onChanged: () => void
}) {
  const [pending, setPending] = useState<PillState | null>(null)
  const [optimistic, setOptimistic] = useState<PillState | null>(null)

  const propState: PillState = projectRule
    ? (projectRule.resolution === 'auto' ? 'auto' : 'escalate')
    : 'inherit'
  const current: PillState = optimistic ?? propState

  useEffect(() => {
    if (optimistic && optimistic === propState) setOptimistic(null)
  }, [propState, optimistic])

  const effectiveGlobal: AuthorityResolution = globalRule?.resolution ?? meta.seedDefault
  const inheritHint = `Global default: ${effectiveGlobal} — ${resolutionLabel(effectiveGlobal)}.`

  const upsert = useMutation({
    mutationFn: (resolution: AuthorityResolution) => upsertAuthorityRule({
      scope: 'project', project_id: projectId, role: 'dex', action: meta.action, resolution,
    }),
    onSuccess: () => { setPending(null); onChanged() },
    onError: () => { setPending(null); setOptimistic(null) },
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteAuthorityRule(id),
    onSuccess: () => { setPending(null); onChanged() },
    onError: () => { setPending(null); setOptimistic(null) },
  })

  const handleSelect = (next: PillState) => {
    if (next === current) return
    setOptimistic(next)
    setPending(next)
    if (next === 'inherit') {
      if (projectRule) remove.mutate(projectRule.id)
      else { setOptimistic(null); setPending(null) }
    } else {
      upsert.mutate(next as AuthorityResolution)
    }
  }

  return (
    <div className="rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-text-primary">{meta.label}</p>
          <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">{meta.description}</p>
          <p className="text-[10px] text-text-quaternary mt-1 italic">{inheritHint}</p>
        </div>
        <AuthorityPill
          current={current}
          pending={pending}
          options={['inherit', 'auto', 'escalate']}
          disabled={upsert.isPending || remove.isPending}
          onSelect={handleSelect}
        />
      </div>
    </div>
  )
}

// ─── Tool permissions section ─────────────────────────────────────────────

function ToolPermissionsSection({ projectId, allowlist, onChange }: {
  projectId: string
  allowlist: DangerZoneAllowlist
  onChange: (next: DangerZoneAllowlist) => Promise<void>
}) {
  const neverAllowed = new Set(allowlist.never_allowlistable ?? [])
  const globalFlags = allowlist.global ?? {}
  const projectFlags = allowlist.projects?.[projectId] ?? {}

  // Only tools that have a global entry are eligible for per-project overrides —
  // no point offering an override on a tool we don't govern globally.
  const toolList = useMemo(
    () => Object.keys(globalFlags).filter(t => !neverAllowed.has(t)).sort(),
    [globalFlags, neverAllowed],
  )

  if (toolList.length === 0) return null

  const handleSelect = async (tool: string, state: PillState) => {
    const nextProjectOverrides: Record<string, boolean> = { ...projectFlags }
    if (state === 'inherit') {
      delete nextProjectOverrides[tool]
    } else if (state === 'allow') {
      nextProjectOverrides[tool] = true
    } else if (state === 'block') {
      nextProjectOverrides[tool] = false
    } else {
      return
    }
    const nextProjects = { ...allowlist.projects, [projectId]: nextProjectOverrides }
    // Tidy empty override blocks so the JSON doesn't grow forever.
    if (Object.keys(nextProjectOverrides).length === 0) delete nextProjects[projectId]
    try {
      await onChange({ ...allowlist, projects: nextProjects })
    } catch (err) {
      console.error('[ProjectCard] tool permission change failed:', err)
    }
  }

  return (
    <div className="px-4 py-3 border-b border-border/60 space-y-2">
      <div>
        <p className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Tool permissions</p>
        <p className="text-[10px] text-text-quaternary mt-0.5 leading-relaxed">
          Per-project overrides for dangerous tools. Inherit uses the global default set on the Danger Zone tab.
        </p>
      </div>
      <div className="space-y-1">
        {toolList.map(tool => {
          const projectValue = projectFlags[tool]
          const current: PillState = projectValue === undefined ? 'inherit' : projectValue ? 'allow' : 'block'
          const globalAllowed = !!globalFlags[tool]
          const globalHint = `Global default: ${globalAllowed ? 'Allow' : 'Block'}`
          return (
            <div key={tool} className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-text-primary font-mono">{tool}</p>
                <p className="text-[10px] text-text-quaternary mt-0.5">{globalHint}</p>
              </div>
              <AuthorityPill
                current={current}
                pending={null}
                options={['inherit', 'allow', 'block']}
                onSelect={state => handleSelect(tool, state)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Scheduling section ───────────────────────────────────────────────────

function SchedulingSectionWrapper({ project, onSaved }: {
  project: ProjectRow
  onSaved: () => void
}) {
  const initial: ProjectScheduling = {
    reschedule_buffer_min: project.reschedule_buffer_min ?? 30,
    max_reschedule_attempts: project.max_reschedule_attempts ?? 2,
    scheduling_slot_min: project.scheduling_slot_min ?? null,
  }

  return (
    <div className="px-4 py-3 space-y-2">
      <p className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Scheduling</p>
      <SchedulingForm projectId={project.id} initial={initial} onSaved={onSaved} />
    </div>
  )
}

function SchedulingForm({ projectId, initial, onSaved }: {
  projectId: string
  initial: ProjectScheduling
  onSaved: () => void
}) {
  const [draft, setDraft] = useState<ProjectScheduling>(initial)
  const [saved, setSaved] = useState(false)

  useEffect(() => { setDraft(initial) }, [initial.reschedule_buffer_min, initial.max_reschedule_attempts, initial.scheduling_slot_min])

  const save = useMutation({
    mutationFn: (patch: Partial<ProjectScheduling>) => updateProjectScheduling(projectId, patch),
    onSuccess: (res) => {
      setDraft(res.scheduling)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      onSaved()
    },
  })

  const dirty =
    draft.reschedule_buffer_min !== initial.reschedule_buffer_min ||
    draft.max_reschedule_attempts !== initial.max_reschedule_attempts ||
    draft.scheduling_slot_min !== initial.scheduling_slot_min

  const handleSave = () => {
    const patch: Partial<ProjectScheduling> = {}
    if (draft.reschedule_buffer_min !== initial.reschedule_buffer_min) patch.reschedule_buffer_min = draft.reschedule_buffer_min
    if (draft.max_reschedule_attempts !== initial.max_reschedule_attempts) patch.max_reschedule_attempts = draft.max_reschedule_attempts
    if (draft.scheduling_slot_min !== initial.scheduling_slot_min) patch.scheduling_slot_min = draft.scheduling_slot_min
    if (Object.keys(patch).length === 0) return
    save.mutate(patch)
  }

  return (
    <div className="space-y-2">
      <NumberRow
        label="Reschedule buffer (min)"
        hint="When the cascade rescheduler bumps a task, wait this long before retrying. Higher = more forgiving."
        value={draft.reschedule_buffer_min}
        min={1}
        max={1440}
        onChange={v => setDraft(d => ({ ...d, reschedule_buffer_min: v ?? 1 }))}
      />
      <NumberRow
        label="Max reschedule attempts"
        hint="After this many bumps in a row, remaining siblings in the plan pause for CEO review."
        value={draft.max_reschedule_attempts}
        min={0}
        max={10}
        onChange={v => setDraft(d => ({ ...d, max_reschedule_attempts: v ?? 0 }))}
      />
      <NumberRow
        label="Slot granularity (min)"
        hint="Calendar slot size for planning this project. Leave blank to use the global default."
        value={draft.scheduling_slot_min}
        min={5}
        max={1440}
        nullable
        onChange={v => setDraft(d => ({ ...d, scheduling_slot_min: v }))}
      />
      <div className="flex items-center justify-end gap-3 pt-1">
        {saved && (
          <span className="text-[10px] text-accent-green inline-flex items-center gap-1">
            <Check className="w-3 h-3" />
            Saved
          </span>
        )}
        {save.isError && <span className="text-[10px] text-accent-red">{(save.error as Error).message}</span>}
        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || save.isPending}
          className={cn(
            'text-[11px] px-3 py-1 rounded-md font-medium transition-colors border',
            dirty && !save.isPending
              ? 'bg-accent-cyan/10 border-accent-cyan/40 text-accent-cyan hover:bg-accent-cyan/20'
              : 'border-border bg-bg-tertiary text-text-tertiary cursor-not-allowed',
          )}
        >
          {save.isPending ? 'Saving…' : 'Save scheduling'}
        </button>
      </div>
    </div>
  )
}

function NumberRow({ label, hint, value, min, max, nullable = false, onChange }: {
  label: string
  hint: string
  value: number | null
  min: number
  max: number
  nullable?: boolean
  onChange: (v: number | null) => void
}) {
  const display = value === null ? '' : String(value)

  const handleChange = (raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === '') {
      onChange(nullable ? null : min)
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) return
    onChange(parsed)
  }

  return (
    <div className="flex items-start gap-3">
      <div className="flex-1 min-w-0">
        <label className="text-xs font-medium text-text-primary">{label}</label>
        <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">{hint}</p>
      </div>
      <input
        type="number"
        min={min}
        max={max}
        value={display}
        onChange={e => handleChange(e.target.value)}
        placeholder={nullable ? 'default' : String(min)}
        className="shrink-0 w-20 min-h-[32px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
      />
    </div>
  )
}
