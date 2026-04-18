/**
 * Projects tab — per-project Dex governance surface in Dex HQ Settings.
 * One row per project with: autonomy mode, three authority toggles
 * (per-project overrides of the global seed), scheduling knobs, and a
 * link to the project's deep-dive settings dialog. Writes via the
 * /api/dex/authority-rules and /api/projects/:id/scheduling routes.
 *
 * Deep per-stage engine/model/approval tuning stays in the Project
 * Settings dialog on the project detail page — one place to maintain
 * (CEO decision, not extracted here) to prevent divergence.
 *
 * Spec: docs/dex/phase-e/slice-02-ui-visibility.md §5–§6,
 *       docs/dex/phase-e/01-authority-model.md §2.
 * @module features/dex/settings/ProjectsTab
 */
import { useMemo, useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { ExternalLink, Check, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fetchJson } from '@/services/apiClient'
import { invokeTool } from '@/services/DexHqService'
import {
  listAuthorityRules, upsertAuthorityRule, deleteAuthorityRule,
  updateProjectScheduling,
  type AuthorityRule, type AuthorityResolution, type ProjectScheduling,
} from '@/services/DexAuthorityService'
import type { DexAutonomyMode } from '@/types/dex'

interface ProjectRow {
  id: string
  name: string
  dex_autonomy_mode?: DexAutonomyMode
  reschedule_buffer_min?: number | null
  max_reschedule_attempts?: number | null
  scheduling_slot_min?: number | null
}

/** Three actions CEO can override per project. Each maps to an authority_rules row scoped to that project. */
const GOVERN_ACTIONS: Array<{
  action: string
  label: string
  description: string
  globalDefault: AuthorityResolution  // for display when no project override is set
  defaultHint: string                 // plain-English hint about the global default
}> = [
  {
    action: 'approve_deliverable_when_stage_manual',
    label: 'Auto-approve deliverables on manual stages',
    description: 'Deliverable auto-approve precedence: if on, Dex auto-approves even on manual stages without queuing for CEO.',
    globalDefault: 'block',
    defaultHint: 'Blocked globally — deliverables always queue on manual stages.',
  },
  {
    action: 'gate_advance_if_target_stage_queued',
    label: 'Advance stage gate when next stage has queued work',
    description: 'Lets Dex advance the project to the next stage when tasks there are already queued, without waiting for CEO.',
    globalDefault: 'block',
    defaultHint: 'Blocked globally — CEO approves every gate advance.',
  },
  {
    action: 'tier_downgrade',
    label: 'Allow Dex to pick cheaper tiers',
    description: 'Dex may downgrade the tier within the same provider when it estimates cheaper is sufficient. Escalate here to force CEO sign-off on downgrades for production-sensitive projects.',
    globalDefault: 'auto',
    defaultHint: 'Allowed globally — Dex downgrades freely within budget.',
  },
]

export function ProjectsTab() {
  const queryClient = useQueryClient()

  const projectsQuery = useQuery({
    queryKey: ['dex-projects-with-scheduling'],
    queryFn: () => fetchJson<{ projects: ProjectRow[] }>('/dex/read/projects'),
    staleTime: 30_000,
  })

  // Authority rules — fetched once, filtered per-project client-side.
  const rulesQuery = useQuery({
    queryKey: ['authority-rules-all'],
    queryFn: () => listAuthorityRules(),
    staleTime: 10_000,
  })

  const projects = projectsQuery.data?.projects ?? []
  const rules = rulesQuery.data?.rules ?? []

  if (projectsQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-xl">
        <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
      </div>
    )
  }

  if (projects.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-bg-tertiary/30 p-4 text-center">
        <p className="text-sm text-text-secondary">No projects yet</p>
        <p className="text-xs text-text-tertiary mt-1">Create a project in the Ideas lab, then return here to configure autonomy.</p>
      </div>
    )
  }

  const activeProjects = projects.filter(p => p.id)

  return (
    <div className="space-y-4">
      <div className="text-xs text-text-tertiary leading-relaxed">
        Per-project Dex autonomy, authority overrides, and scheduling policy. For per-stage
        engine / model / approval tuning, open the project's own Settings dialog via the
        link on each row — that's the single source of truth for everything Dex doesn't govern.
      </div>

      {activeProjects.map(p => (
        <ProjectCard
          key={p.id}
          project={p}
          rules={rules.filter(r => r.scope === 'project' && r.project_id === p.id)}
          onRulesChanged={() => queryClient.invalidateQueries({ queryKey: ['authority-rules-all'] })}
          onSchedulingChanged={() => queryClient.invalidateQueries({ queryKey: ['dex-projects-with-scheduling'] })}
        />
      ))}
    </div>
  )
}

// ─── Project card ──────────────────────────────────────────────────────────

function ProjectCard({ project, rules, onRulesChanged, onSchedulingChanged }: {
  project: ProjectRow
  rules: AuthorityRule[]
  onRulesChanged: () => void
  onSchedulingChanged: () => void
}) {
  return (
    <div className="rounded-lg border border-border bg-bg-secondary/40 overflow-hidden">
      <div className="px-4 py-3 flex items-center gap-3 border-b border-border/60">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-text-primary truncate">{project.name}</p>
          <p className="text-[10px] text-text-tertiary">Project · {project.id}</p>
        </div>
        <AutonomySelect projectId={project.id} currentMode={project.dex_autonomy_mode ?? 'manual'} />
        <Link
          to={`/projects/${project.id}`}
          className="shrink-0 inline-flex items-center gap-1 text-[10px] text-accent-cyan hover:text-accent-cyan-light"
          title="Open the project detail page. The Settings dialog there holds per-stage engine, model and approval tuning."
        >
          <ExternalLink className="w-3 h-3" />
          Project Settings
        </Link>
      </div>

      <div className="px-4 py-3 space-y-3">
        <p className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Governance</p>
        {GOVERN_ACTIONS.map(g => (
          <AuthorityToggle
            key={g.action}
            projectId={project.id}
            action={g.action}
            label={g.label}
            description={g.description}
            defaultHint={g.defaultHint}
            rule={rules.find(r => r.role === 'dex' && r.action === g.action) ?? null}
            onChanged={onRulesChanged}
          />
        ))}
      </div>

      <div className="px-4 py-3 border-t border-border/60 space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Scheduling</p>
        <SchedulingForm
          projectId={project.id}
          initial={{
            reschedule_buffer_min: project.reschedule_buffer_min ?? 30,
            max_reschedule_attempts: project.max_reschedule_attempts ?? 2,
            scheduling_slot_min: project.scheduling_slot_min ?? null,
          }}
          onSaved={onSchedulingChanged}
        />
      </div>
    </div>
  )
}

// ─── Autonomy selector (reuses set_autonomy_mode tool) ─────────────────────

function AutonomySelect({ projectId, currentMode }: { projectId: string; currentMode: DexAutonomyMode }) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<DexAutonomyMode>(currentMode)
  const [saving, setSaving] = useState(false)

  useEffect(() => { setMode(currentMode) }, [currentMode])

  const handleChange = async (next: DexAutonomyMode) => {
    setMode(next)
    setSaving(true)
    try {
      await invokeTool('set_autonomy_mode', { project_id: projectId, mode: next }, { actor: 'ceo', projectId })
      queryClient.invalidateQueries({ queryKey: ['dex-projects-with-scheduling'] })
    } catch (err) {
      console.error('[ProjectsTab] autonomy change failed:', err)
      setMode(currentMode)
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
      title="Project autonomy mode — uses the set_autonomy_mode toolbelt action (ledgered)."
    >
      <option value="manual">Manual</option>
      <option value="supervised">Supervised</option>
      <option value="autonomous">Autonomous</option>
      <option value="continuous">Continuous</option>
    </select>
  )
}

// ─── Three-state authority toggle ──────────────────────────────────────────

type ToggleState = 'inherit' | 'auto' | 'escalate'

function AuthorityToggle({ projectId, action, label, description, defaultHint, rule, onChanged }: {
  projectId: string
  action: string
  label: string
  description: string
  defaultHint: string
  rule: AuthorityRule | null
  onChanged: () => void
}) {
  const [pending, setPending] = useState<ToggleState | null>(null)
  const current: ToggleState = rule ? (rule.resolution === 'auto' ? 'auto' : 'escalate') : 'inherit'

  const upsert = useMutation({
    mutationFn: (resolution: AuthorityResolution) => upsertAuthorityRule({
      scope: 'project', project_id: projectId, role: 'dex', action, resolution,
    }),
    onSuccess: () => { setPending(null); onChanged() },
    onError: () => setPending(null),
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteAuthorityRule(id),
    onSuccess: () => { setPending(null); onChanged() },
    onError: () => setPending(null),
  })

  const handleSelect = (next: ToggleState) => {
    if (next === current) return
    setPending(next)
    if (next === 'inherit') {
      if (rule) remove.mutate(rule.id)
      else { setPending(null); return }
    } else {
      upsert.mutate(next as AuthorityResolution)
    }
  }

  return (
    <div className="rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-text-primary">{label}</p>
          <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">{description}</p>
          <p className="text-[10px] text-text-quaternary mt-1 italic">{defaultHint}</p>
        </div>
        <div className="shrink-0 flex gap-0.5 rounded-md bg-bg-tertiary/60 p-0.5">
          {(['inherit', 'auto', 'escalate'] as const).map(state => (
            <button
              key={state}
              type="button"
              onClick={() => handleSelect(state)}
              disabled={upsert.isPending || remove.isPending}
              className={cn(
                'text-[10px] px-2 py-1 rounded transition-colors disabled:opacity-50',
                current === state
                  ? state === 'auto'
                    ? 'bg-accent-cyan/15 text-accent-cyan border border-accent-cyan/40'
                    : state === 'escalate'
                      ? 'bg-accent-amber/15 text-accent-amber border border-accent-amber/40'
                      : 'bg-bg-tertiary text-text-secondary border border-border'
                  : 'text-text-tertiary hover:text-text-primary border border-transparent',
              )}
            >
              {pending === state ? (
                <Loader2 className="w-3 h-3 animate-spin inline" />
              ) : state === 'inherit' ? 'Inherit' : state === 'auto' ? 'Auto' : 'Escalate'}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ─── Scheduling form ───────────────────────────────────────────────────────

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
        hint="When the cascade rescheduler bumps a task, wait this long before trying again. Higher = more forgiving, lower = tighter retry loop."
        value={draft.reschedule_buffer_min}
        min={1}
        max={1440}
        onChange={v => setDraft(d => ({ ...d, reschedule_buffer_min: v ?? 1 }))}
      />
      <NumberRow
        label="Max reschedule attempts"
        hint="After this many bumps in a row, the remaining sibling tasks in the plan pause for CEO review."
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
        {save.isError && (
          <span className="text-[10px] text-accent-red">{(save.error as Error).message}</span>
        )}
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
  const displayValue = useMemo(() => (value === null ? '' : String(value)), [value])

  const handleChange = (raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === '') {
      onChange(nullable ? null : min)
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed)) return
    if (parsed < min || parsed > max) return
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
        value={displayValue}
        onChange={e => handleChange(e.target.value)}
        placeholder={nullable ? 'default' : String(min)}
        className="shrink-0 w-20 min-h-[32px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
      />
    </div>
  )
}
