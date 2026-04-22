/**
 * PresetDiffModal — preview-diff + confirm modal for applying a workflow
 * preset. Fetches the bundle from the server, reads the project's current
 * values from cached queries, and renders a row-by-row "current → new"
 * diff before CEO commits. On confirm, calls applyPreset and invalidates
 * every cache key the 5 P2a pills rely on.
 *
 * Success → green banner for 2s → closes modal.
 * Partial failure → amber banner listing which steps failed → modal stays
 * open so CEO can re-apply.
 *
 * Spec: docs/dex/phase-2-projects-settings/04-presets.md §UI flow.
 * @module features/project/settings/presets/PresetDiffModal
 */
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { Loader2, Check, AlertTriangle, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/Modal'
import {
  applyPreset, getWorkflowPresets, PRESET_LABELS,
  type PresetName, type PresetApplyResult, type PresetBundle,
} from '@/services/PresetService'
import {
  getProjectNotificationPreference, channelsToMode,
} from '@/services/NotificationPreferencesService'
import {
  getProjectDetail, getStageSettings, getExecutionSettings,
} from '@/services/ProjectService'
import { listAuthorityRules } from '@/services/DexAuthorityService'

interface Props {
  projectId: string
  preset: PresetName
  onClose: () => void
}

interface DiffRow {
  field: string
  current: string
  next: string
  changed: boolean
}

const SETTABLE_STAGES = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow'] as const

export function PresetDiffModal({ projectId, preset, onClose }: Props) {
  const queryClient = useQueryClient()
  const [banner, setBanner] = useState<PresetApplyResult | null>(null)

  const presetsQuery = useQuery({
    queryKey: ['workflow-presets'],
    queryFn: getWorkflowPresets,
    staleTime: 30_000,
  })
  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId),
    staleTime: 10_000,
  })
  const stageQuery = useQuery({
    queryKey: ['stage-settings', projectId],
    queryFn: () => getStageSettings(projectId),
    staleTime: 5_000,
  })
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
  const prefQuery = useQuery({
    queryKey: ['project-notif-pref', projectId],
    queryFn: () => getProjectNotificationPreference(projectId),
    staleTime: 10_000,
  })

  const isLoading =
    presetsQuery.isLoading || projectQuery.isLoading || stageQuery.isLoading ||
    execQuery.isLoading || rulesQuery.isLoading || prefQuery.isLoading

  const diffRows = useMemo<DiffRow[]>(() => {
    if (isLoading || !presetsQuery.data || !projectQuery.data?.project) return []
    return buildDiff({
      bundle: presetsQuery.data[preset],
      project: projectQuery.data.project as unknown as Record<string, unknown>,
      stageSettings: stageQuery.data ?? {},
      exec: execQuery.data ?? null,
      authorityRules: rulesQuery.data?.rules ?? [],
      notifChannels: prefQuery.data?.channels_json ?? null,
    })
  }, [
    isLoading, preset, presetsQuery.data, projectQuery.data, stageQuery.data,
    execQuery.data, rulesQuery.data, prefQuery.data,
  ])

  const apply = useMutation({
    mutationFn: () => applyPreset(projectId, preset),
    onSuccess: (res) => {
      setBanner(res)
      // Invalidate every pill's cache key — panel re-renders with new values.
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
      queryClient.invalidateQueries({ queryKey: ['dex-read-project', projectId] })
      queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })
      queryClient.invalidateQueries({ queryKey: ['execution-settings', projectId] })
      queryClient.invalidateQueries({ queryKey: ['authority-rules-all'] })
      queryClient.invalidateQueries({ queryKey: ['project-notif-pref', projectId] })
      queryClient.invalidateQueries({ queryKey: ['dex-projects-with-scheduling'] })
      if (res.ok) setTimeout(() => { onClose() }, 1500)
    },
    onError: (err: Error) => {
      setBanner({ ok: false, partial: false, audit_id: null, applied: [], failed: [{ step: 'network', error: err.message }] })
    },
  })

  const changedRows = diffRows.filter(r => r.changed)
  const { title, subtitle } = PRESET_LABELS[preset]

  return (
    <Modal open onClose={onClose} className="max-w-2xl max-h-[85dvh] flex flex-col">
      <div className="flex items-start justify-between px-1 pb-3 border-b border-border shrink-0">
        <div>
          <h2 className="text-base font-semibold text-text-primary">Apply preset — {title}</h2>
          <p className="text-[10px] text-text-tertiary mt-0.5">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="min-h-[36px] min-w-[36px] rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors flex items-center justify-center"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto pt-3 min-h-0 space-y-3">
        {isLoading ? (
          <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading current values…</span>
          </div>
        ) : (
          <>
            <p className="text-xs text-text-secondary">
              Applying <strong className="text-text-primary">{title}</strong> will change{' '}
              <strong className="text-accent-cyan">{changedRows.length}</strong> field{changedRows.length === 1 ? '' : 's'}.
              {changedRows.length === 0 && ' The project already matches this preset.'}
            </p>
            <div className="rounded-md border border-border/60 overflow-hidden">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="bg-bg-tertiary/50 text-text-tertiary uppercase tracking-wider text-[9px]">
                    <th className="text-left px-3 py-2 font-medium">Field</th>
                    <th className="text-left px-3 py-2 font-medium">Current</th>
                    <th className="text-left px-3 py-2 font-medium">After preset</th>
                  </tr>
                </thead>
                <tbody>
                  {diffRows.map(row => (
                    <tr key={row.field} className={cn('border-t border-border/30', !row.changed && 'opacity-40')}>
                      <td className="px-3 py-2 text-text-primary">{row.field}</td>
                      <td className="px-3 py-2 font-mono text-text-tertiary">{row.current}</td>
                      <td className={cn('px-3 py-2 font-mono', row.changed ? 'text-accent-cyan' : 'text-text-tertiary')}>
                        {row.next}
                      </td>
                    </tr>
                  ))}
                  {diffRows.length === 0 && (
                    <tr>
                      <td className="px-3 py-2 text-text-tertiary text-center" colSpan={3}>
                        No fields to display — this preset is a no-op for the project.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="rounded-md border border-accent-amber/30 bg-accent-amber/5 px-3 py-2 text-[10px] text-accent-amber leading-relaxed">
              <strong>Engine pins unchanged by this preset.</strong> Engine / model / min-tier per stage stay as-is —
              workflow mode and engine choice are orthogonal per-project decisions.
            </div>

            {banner && (
              <div
                className={cn(
                  'rounded-md border px-3 py-2 text-[11px] leading-relaxed',
                  banner.ok
                    ? 'border-accent-green/40 bg-accent-green/5 text-accent-green'
                    : 'border-accent-red/40 bg-accent-red/5 text-accent-red',
                )}
              >
                {banner.ok ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3 h-3" />
                    Preset applied — {banner.applied.length} step(s) succeeded.
                  </span>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="w-3 h-3" />
                      {banner.partial ? 'Preset partially applied' : 'Preset failed'} — re-apply to retry.
                    </span>
                    <ul className="mt-1 pl-4 list-disc">
                      {banner.failed.map(f => <li key={f.step}><code>{f.step}</code>: {f.error}</li>)}
                    </ul>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-3 mt-3 border-t border-border shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] px-3 py-1.5 rounded-md border border-border bg-bg-tertiary text-text-secondary hover:text-text-primary transition-colors min-h-[32px]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => apply.mutate()}
          disabled={isLoading || apply.isPending || (banner?.ok ?? false)}
          className={cn(
            'text-[11px] px-3 py-1.5 rounded-md border font-medium transition-colors min-h-[32px] inline-flex items-center gap-1.5',
            apply.isPending || isLoading
              ? 'border-border bg-bg-tertiary text-text-tertiary cursor-not-allowed'
              : 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20',
          )}
        >
          {apply.isPending && <Loader2 className="w-3 h-3 animate-spin" />}
          {banner?.ok ? 'Applied' : apply.isPending ? 'Applying…' : `Apply ${title}`}
        </button>
      </div>
    </Modal>
  )
}

// ─── Diff builder ─────────────────────────────────────────────────────────

interface BuildDiffInput {
  bundle: PresetBundle | undefined
  project: Record<string, unknown>
  stageSettings: Record<string, {
    approval_mode?: string
    qa_bug_routing?: string
    wireframe_mode?: string
  }>
  exec: { timeout_enabled: boolean; timeout_minutes: number; auto_retry_enabled: boolean; auto_retry_max: number } | null
  authorityRules: Array<{ scope: string; project_id: string | null; role: string | null; action: string; resolution: string }>
  notifChannels: { app?: boolean; telegram?: boolean; chat?: boolean } | null
}

function buildDiff({ bundle, project, stageSettings, exec, authorityRules, notifChannels }: BuildDiffInput): DiffRow[] {
  if (!bundle) return []
  const rows: DiffRow[] = []

  if (bundle.autonomy) {
    rows.push(row('Dex autonomy mode', String(project.dex_autonomy_mode ?? 'manual'), bundle.autonomy))
  }
  if (bundle.stage_approval) {
    const allMatch = SETTABLE_STAGES.every(s => (stageSettings[s]?.approval_mode ?? 'manual') === bundle.stage_approval)
    const current = allMatch ? bundle.stage_approval : 'mixed'
    rows.push(row('All stage approval', current, bundle.stage_approval))
  }
  if (bundle.qa_routing_all) {
    const allMatch = SETTABLE_STAGES.every(s => (stageSettings[s]?.qa_bug_routing ?? 'pause') === bundle.qa_routing_all)
    const current = allMatch ? bundle.qa_routing_all : 'mixed'
    rows.push(row('QA bug routing (all stages)', current, bundle.qa_routing_all))
  } else if (bundle.qa_routing_test) {
    rows.push(row('QA bug routing (test)', stageSettings.test?.qa_bug_routing ?? 'pause', bundle.qa_routing_test))
  }
  if (bundle.wireframe_design) {
    rows.push(row('Wireframe mode (design)', stageSettings.design?.wireframe_mode ?? 'manual', bundle.wireframe_design))
  }
  if (bundle.auto_run_qa_fixes) {
    const rule = authorityRules.find(
      r => r.scope === 'project' && r.role === 'dex' && r.action === 'auto_run_qa_fixes',
    )
    rows.push(row('Authority: auto_run_qa_fixes', rule?.resolution ?? 'inherit', bundle.auto_run_qa_fixes))
  }
  if (bundle.timeout) {
    rows.push(row('Task timeout', `${exec?.timeout_enabled ? exec.timeout_minutes + 'm' : 'off'}`, `${bundle.timeout.enabled ? bundle.timeout.minutes + 'm' : 'off'}`))
  }
  if (bundle.auto_retry) {
    rows.push(row('Auto-retry max', `${exec?.auto_retry_enabled ? exec.auto_retry_max : 'off'}`, `${bundle.auto_retry.enabled ? bundle.auto_retry.max : 'off'}`))
  }
  if (bundle.notification_mode) {
    rows.push(row('Notification mode', channelsToMode(notifChannels), bundle.notification_mode))
  }
  if (bundle.reports_mode) {
    rows.push(row('Reports mode', String(project.reports_mode ?? 'final_only'), bundle.reports_mode))
  }
  if (bundle.qa_block_mode) {
    rows.push(row('QA block mode', String(project.qa_block_mode ?? 'pause_until_authority'), bundle.qa_block_mode))
  }

  return rows
}

function row(field: string, current: string, next: string): DiffRow {
  return { field, current, next, changed: current !== next }
}
