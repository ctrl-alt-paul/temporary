/**
 * General pill — identity + autonomy + execution + scheduling + authority.
 * Each sub-block lives in its own file under sections/general/ so no single
 * file exceeds the workspace's 400-line target.
 *
 * Writes land on `projects` (via PATCH or dedicated endpoints) or
 * `authority_rules` (via ledgered upsert). No column lives only here —
 * every field has a backing resolver or live read-path.
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §1.
 * @module features/project/settings/sections/GeneralSection
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Shield } from 'lucide-react'
import { getProjectDetail, getExecutionSettings, getStageSettings } from '@/services/ProjectService'
import { listAuthorityRules } from '@/services/DexAuthorityService'
import type { DexAutonomyMode } from '@/types/dex'
import { fetchJson } from '@/services/apiClient'
import { SettingSection } from '@/features/dex/settings/SettingRow'
import { AUTHORITY_ACTIONS, AUTHORITY_GROUPS } from '@/features/dex/settings/authorityActions'
import { AuthorityRow } from '@/features/dex/settings/AuthorityRow'
import { autoRunQaFixesLockedByForceManual } from '../authorityConstraints'
import { IdentityBlock } from './general/IdentityBlock'
import { AutonomyExecutionBlock } from './general/AutonomyExecutionBlock'
import { SchedulingBlock } from './general/SchedulingBlock'

interface Props {
  projectId: string
}

interface DexReadProject {
  id: string
  name: string
  dex_autonomy_mode: DexAutonomyMode
  reschedule_buffer_min: number | null
  max_reschedule_attempts: number | null
  scheduling_slot_min: number | null
  archived_at: string | null
}

export function GeneralSection({ projectId }: Props) {
  const queryClient = useQueryClient()

  const detailQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId),
    staleTime: 10_000,
  })
  const project = detailQuery.data?.project ?? null

  const dexProjectQuery = useQuery({
    queryKey: ['dex-read-project', projectId],
    queryFn: () => fetchJson<{ project: DexReadProject }>(`/dex/read/projects/${projectId}`),
    staleTime: 10_000,
  })
  const dexProject = dexProjectQuery.data?.project ?? null

  const execQuery = useQuery({
    queryKey: ['execution-settings', projectId],
    queryFn: () => getExecutionSettings(projectId),
    staleTime: 10_000,
  })

  const rulesQuery = useQuery({
    queryKey: ['authority-rules-all'],
    queryFn: () => listAuthorityRules(),
    staleTime: 10_000,
  })

  // Stage settings feed the `auto_run_qa_fixes` lock constraint — read
  // here once so the General pill can compute the constraint without
  // coupling its logic to the Engine pins pill's query.
  const stageSettingsQuery = useQuery({
    queryKey: ['stage-settings', projectId],
    queryFn: () => getStageSettings(projectId),
    staleTime: 5_000,
  })

  const isLoading = detailQuery.isLoading || dexProjectQuery.isLoading || execQuery.isLoading
  if (isLoading || !project) {
    return (
      <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading…</span>
      </div>
    )
  }

  const projectRules = (rulesQuery.data?.rules ?? []).filter(
    r => r.scope === 'project' && r.project_id === projectId && r.role === 'dex',
  )
  const globalDexRules = (rulesQuery.data?.rules ?? []).filter(
    r => r.scope === 'global' && r.role === 'dex',
  )

  // Lock constraint for auto_run_qa_fixes — fires when any stage is force_manual.
  const autoRunQaFixesConstraint = autoRunQaFixesLockedByForceManual(stageSettingsQuery.data ?? {})

  return (
    <div className="space-y-6">
      <IdentityBlock
        projectId={projectId}
        name={project.name}
        stage={project.stage}
        status={project.status}
        archivedAt={dexProject?.archived_at ?? null}
        onChanged={() => {
          queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
          queryClient.invalidateQueries({ queryKey: ['dex-read-project', projectId] })
        }}
      />

      <AutonomyExecutionBlock
        projectId={projectId}
        autonomyMode={dexProject?.dex_autonomy_mode ?? 'manual'}
        execution={execQuery.data ?? null}
        onAutonomyChange={() => queryClient.invalidateQueries({ queryKey: ['dex-read-project', projectId] })}
        onExecChange={() => queryClient.invalidateQueries({ queryKey: ['execution-settings', projectId] })}
      />

      <SchedulingBlock
        projectId={projectId}
        initial={{
          reschedule_buffer_min: dexProject?.reschedule_buffer_min ?? 30,
          max_reschedule_attempts: dexProject?.max_reschedule_attempts ?? 2,
          scheduling_slot_min: dexProject?.scheduling_slot_min ?? null,
        }}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ['dex-read-project', projectId] })
          queryClient.invalidateQueries({ queryKey: ['dex-projects-with-scheduling'] })
        }}
      />

      <div>
        <SettingSection title="Authority overrides — the seven CEO-governable Dex actions">
          {AUTHORITY_GROUPS.map(group => {
            const actionsInGroup = AUTHORITY_ACTIONS.filter(a => a.group === group.id)
            return (
              <div key={group.id} className="space-y-1.5 py-3 first:pt-0">
                <p className="text-[10px] font-medium text-text-secondary">
                  {group.label}
                  <span className="text-text-quaternary font-normal"> · {group.description}</span>
                </p>
                {actionsInGroup.map(meta => (
                  <AuthorityRow
                    key={meta.action}
                    projectId={projectId}
                    meta={meta}
                    projectRule={projectRules.find(r => r.action === meta.action) ?? null}
                    globalRule={globalDexRules.find(r => r.action === meta.action) ?? null}
                    onChanged={() => queryClient.invalidateQueries({ queryKey: ['authority-rules-all'] })}
                    constraint={meta.action === 'auto_run_qa_fixes' ? autoRunQaFixesConstraint : null}
                  />
                ))}
              </div>
            )
          })}
        </SettingSection>
        <p className="text-[10px] text-text-quaternary mt-2 leading-relaxed flex items-start gap-1.5">
          <Shield className="w-3 h-3 mt-0.5 shrink-0" />
          <span>
            Not surfaced here: <code>retry_task_*</code>, <code>tier_upgrade</code>, <code>switch_provider</code>,{' '}
            <code>pause_task</code>, <code>budget_*</code>, <code>file_proposal</code>,{' '}
            <code>veto_quality_floor</code> — per <code>authorityActions.ts:21-26</code> these are
            operational, not governance, and stay on their global seed.
          </span>
        </p>
      </div>
    </div>
  )
}
