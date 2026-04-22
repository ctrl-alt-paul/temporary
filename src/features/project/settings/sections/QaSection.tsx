/**
 * QA pill — per-stage bug routing, per-project qa_block_mode (new column),
 * and auto_run_qa_fixes authority grant (new CEO surface).
 *
 * Per-stage routing writes to project_stage_settings.qa_bug_routing via
 * stage-settings PUT. qa_block_mode writes to projects.qa_block_mode via
 * PATCH (Phase-3-pending — column stored, resolver wires in #001b residual).
 * auto_run_qa_fixes writes an authority_rules row (ledgered upsert).
 *
 * force_manual lock-out (L5a #015): if ANY stage is approval_mode=force_manual,
 * render the auto_run_qa_fixes pill with a lock icon + tooltip explaining the
 * hard-lock. Backend already short-circuits to `manual` in this case
 * (stageSettings/qaRouting.js:35-42); the lock here is purely visual.
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §3.
 * @module features/project/settings/sections/QaSection
 */
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, Bug, Loader2, ShieldAlert, FileWarning } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  getStageSettings, updateStageSettings, getProjectDetail, updatePipelineProject,
} from '@/services/ProjectService'
import {
  listAuthorityRules, upsertAuthorityRule, deleteAuthorityRule,
  type AuthorityRule,
} from '@/services/DexAuthorityService'
import type { StageSettingsMap } from '@/types/project'
import { SettingRow, SettingSection } from '@/features/dex/settings/SettingRow'
import { AuthorityPill, type PillState } from '@/features/dex/settings/AuthorityPill'
import {
  autoRunQaFixesLockedByForceManual,
  qaBugRoutingOverriddenByAuthority,
  type Constraint,
} from '../authorityConstraints'

interface Props {
  projectId: string
}

const STAGES_WITH_QA = [
  { key: 'test', label: 'Test', emoji: '🧪', enabled: true },
  { key: 'build', label: 'Build', emoji: '🔨', enabled: false },
  { key: 'design', label: 'Design', emoji: '🎨', enabled: false },
  { key: 'spec', label: 'Spec', emoji: '📐', enabled: false },
  { key: 'launch', label: 'Launch', emoji: '🚀', enabled: false },
  { key: 'maintain', label: 'Maintain', emoji: '🔧', enabled: false },
  { key: 'grow', label: 'Grow', emoji: '📈', enabled: false },
] as const

type QaBlockMode = 'pause_until_authority' | 'auto_fix'
type QaRouting = 'pause' | 'auto'

export function QaSection({ projectId }: Props) {
  const queryClient = useQueryClient()

  const stageSettingsQuery = useQuery({
    queryKey: ['stage-settings', projectId],
    queryFn: () => getStageSettings(projectId),
    staleTime: 5_000,
  })
  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId),
    staleTime: 10_000,
  })
  const rulesQuery = useQuery({
    queryKey: ['authority-rules-all'],
    queryFn: () => listAuthorityRules(),
    staleTime: 10_000,
  })

  // All hooks must run on every render — keep useMemo ABOVE the loading
  // early return to satisfy the Rules of Hooks.
  const settings = (stageSettingsQuery.data ?? {}) as StageSettingsMap
  const rulesList = rulesQuery.data?.rules ?? []

  // Lock: force_manual stage disables the auto_run_qa_fixes grant.
  const authorityLock = useMemo(
    () => autoRunQaFixesLockedByForceManual(settings),
    [settings],
  )
  // Override: auto_run_qa_fixes=auto disables per-stage qa_bug_routing.
  const routingOverride = useMemo(
    () => qaBugRoutingOverriddenByAuthority(rulesList, projectId),
    [rulesList, projectId],
  )
  const hasForceManualStage = authorityLock !== null

  if (stageSettingsQuery.isLoading || projectQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading…</span>
      </div>
    )
  }

  const project = projectQuery.data?.project ?? null
  const qaBlockMode = ((project as { qa_block_mode?: QaBlockMode } | null)?.qa_block_mode ?? null) as QaBlockMode | null

  const autoRunRule = (rulesQuery.data?.rules ?? []).find(
    (r: AuthorityRule) =>
      r.scope === 'project' &&
      r.project_id === projectId &&
      r.role === 'dex' &&
      r.action === 'auto_run_qa_fixes',
  ) ?? null

  return (
    <div className="space-y-6">
      <PerStageRoutingBlock
        projectId={projectId}
        settings={settings}
        override={routingOverride}
        onChanged={() => queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })}
      />
      <QaBlockModeBlock
        projectId={projectId}
        mode={qaBlockMode}
        onChanged={() => queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })}
      />
      <AuthorityGrantBlock
        projectId={projectId}
        rule={autoRunRule}
        locked={hasForceManualStage}
        onChanged={() => queryClient.invalidateQueries({ queryKey: ['authority-rules-all'] })}
      />
    </div>
  )
}

// ─── Per-stage routing table ──────────────────────────────────────────────

function PerStageRoutingBlock({ projectId, settings, override, onChanged }: {
  projectId: string
  settings: StageSettingsMap
  override: Constraint | null
  onChanged: () => void
}) {
  const mutation = useMutation({
    mutationFn: (patch: StageSettingsMap) => updateStageSettings(projectId, patch),
    onSuccess: onChanged,
  })

  return (
    <SettingSection title="Per-stage QA routing">
      <p className="text-[11px] text-text-tertiary leading-relaxed pb-2">
        When a QA task at this stage recommends <strong className="text-text-secondary">Fix Required</strong>,
        should the pipeline pause for CEO review or auto-materialise fix + re-test tasks?
        Today QA only runs at the <code>test</code> stage in practice — other stages are stored but inert.
      </p>
      {override && (
        <div
          className="rounded-md border border-accent-purple/30 bg-accent-purple/5 px-3 py-2 mb-2 flex items-start gap-2 text-[10px] text-accent-purple leading-relaxed"
          title={override.reason}
        >
          <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5" />
          <span><strong>Authority override in effect.</strong> {override.reason}</span>
        </div>
      )}
      <div className="space-y-1">
        {STAGES_WITH_QA.map(stage => {
          const routing = (settings[stage.key]?.qa_bug_routing ?? 'pause') as QaRouting
          const disabled = !stage.enabled || !!override || mutation.isPending
          return (
            <div
              key={stage.key}
              className={cn(
                'rounded-md border px-3 py-2 flex items-center gap-3',
                !stage.enabled ? 'border-border/50 opacity-50' : 'border-border/60 bg-bg-primary/30',
                override && stage.enabled && 'opacity-60',
              )}
            >
              <span className="text-base leading-none">{stage.emoji}</span>
              <span className="text-xs font-medium text-text-primary flex-1">{stage.label}</span>
              <select
                value={routing}
                disabled={disabled}
                title={override ? override.reason : undefined}
                onChange={e => mutation.mutate({
                  [stage.key]: { ...settings[stage.key], qa_bug_routing: e.target.value as QaRouting },
                } as StageSettingsMap)}
                className="min-h-[32px] text-[11px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-tertiary focus:outline-none focus:ring-1 focus:ring-accent-cyan/30 w-28 disabled:cursor-not-allowed"
              >
                <option value="pause">Pause</option>
                <option value="auto">Auto-fix</option>
              </select>
            </div>
          )
        })}
      </div>
    </SettingSection>
  )
}

// ─── qa_block_mode per-project policy ─────────────────────────────────────

function QaBlockModeBlock({ projectId, mode, onChanged }: {
  projectId: string
  mode: QaBlockMode | null
  onChanged: () => void
}) {
  const [draft, setDraft] = useState<QaBlockMode | ''>(mode ?? '')
  useEffect(() => { setDraft(mode ?? '') }, [mode])

  const mutation = useMutation({
    mutationFn: (next: QaBlockMode | null) => updatePipelineProject(projectId, { qa_block_mode: next } as Record<string, unknown>),
    onSuccess: onChanged,
  })

  return (
    <div>
      <SettingSection title="QA block mode (per-project)">
        <SettingRow
          label="When a QA task recommends Fix Required"
          description="Project-wide default. Pause waits for CEO authority; auto_fix materialises fix + re-test tasks immediately."
          controlClassName="w-80"
        >
          <select
            value={draft}
            onChange={e => {
              const next = (e.target.value || null) as QaBlockMode | null
              setDraft(next ?? '')
              mutation.mutate(next)
            }}
            className="w-full min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary focus:outline-none focus:border-accent-cyan/50"
          >
            <option value="">Inherit (pause_until_authority)</option>
            <option value="pause_until_authority">pause_until_authority</option>
            <option value="auto_fix">auto_fix</option>
          </select>
        </SettingRow>
      </SettingSection>
      <div className="mt-2 rounded-md border border-accent-amber/30 bg-accent-amber/5 px-3 py-2 flex items-start gap-2 text-[10px] text-accent-amber leading-relaxed">
        <FileWarning className="w-3 h-3 shrink-0 mt-0.5" />
        <span>
          <strong>Phase 3 pending.</strong> qa_block_mode is stored today but not yet consulted by{' '}
          <code>routeQaRecommendation</code>. Sub-slice #001b residual wires the resolver. Until then,
          current L5 behaviour (pause-until-authority) is preserved regardless of value.
        </span>
      </div>
    </div>
  )
}

// ─── auto_run_qa_fixes authority grant ────────────────────────────────────

function AuthorityGrantBlock({ projectId, rule, locked, onChanged }: {
  projectId: string
  rule: AuthorityRule | null
  locked: boolean
  onChanged: () => void
}) {
  const [optimistic, setOptimistic] = useState<PillState | null>(null)
  const current: PillState = optimistic ?? (rule ? (rule.resolution === 'auto' ? 'auto' : 'escalate') : 'inherit')

  useEffect(() => {
    const fresh: PillState = rule ? (rule.resolution === 'auto' ? 'auto' : 'escalate') : 'inherit'
    if (optimistic && optimistic === fresh) setOptimistic(null)
  }, [rule, optimistic])

  const upsert = useMutation({
    mutationFn: (resolution: 'auto' | 'escalate') => upsertAuthorityRule({
      scope: 'project', project_id: projectId, role: 'dex', action: 'auto_run_qa_fixes', resolution,
    }),
    onSuccess: () => onChanged(),
    onError: () => setOptimistic(null),
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteAuthorityRule(id),
    onSuccess: () => onChanged(),
    onError: () => setOptimistic(null),
  })

  const handleSelect = (next: PillState) => {
    if (locked || next === current) return
    setOptimistic(next)
    if (next === 'inherit') {
      if (rule) remove.mutate(rule.id); else setOptimistic(null)
    } else {
      upsert.mutate(next as 'auto' | 'escalate')
    }
  }

  return (
    <div>
      <SettingSection title="Authority grant — new CEO surface">
        <SettingRow
          label={
            <span className="inline-flex items-center gap-1.5">
              Auto-run QA fixes
              {locked && <Lock className="w-3 h-3 text-accent-amber" aria-label="force_manual lock" />}
            </span>
          }
          description="When granted, Dex materialises fix + re-test tasks on QA Fix Required without pausing for CEO approval. Inherit falls back to the global authority_rules default (escalate)."
        >
          <AuthorityPill
            current={current}
            pending={null}
            options={['inherit', 'auto', 'escalate']}
            disabled={locked || upsert.isPending || remove.isPending}
            onSelect={handleSelect}
          />
        </SettingRow>
      </SettingSection>
      {locked ? (
        <div className="mt-2 rounded-md border border-accent-amber/30 bg-accent-amber/5 px-3 py-2 flex items-start gap-2 text-[10px] text-accent-amber leading-relaxed">
          <Lock className="w-3 h-3 shrink-0 mt-0.5" />
          <span>
            <strong>force_manual stage detected.</strong> Authority grants cannot override a force_manual stage
            (L5a #015 — hard lock). Lift the stage's approval mode on the Engine pins pill to activate this grant.
          </span>
        </div>
      ) : (
        <div className="mt-2 rounded-md border border-accent-cyan/20 bg-accent-cyan/5 px-3 py-2 flex items-start gap-2 text-[10px] text-accent-cyan/90 leading-relaxed">
          <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5" />
          <span>
            <code>auto_run_qa_fixes</code> is an existing backend action (consulted by{' '}
            <code>qaRouting.js</code>) that wasn't previously editable from the UI. Phase 2 promotes it.
          </span>
        </div>
      )}
      <p className="text-[10px] text-text-quaternary mt-1 leading-relaxed flex items-start gap-1.5 px-1">
        <Bug className="w-3 h-3 mt-0.5 shrink-0" />
        <span>
          Scoped to this project only — global defaults stay on their seed.
        </span>
      </p>
    </div>
  )
}
