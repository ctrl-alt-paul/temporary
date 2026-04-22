/**
 * Per-stage engine / model / approval / wireframe / min-tier override table
 * for the Engine pins pill.
 *
 * `approval_mode` is three-state (`manual` | `auto` | `force_manual`) —
 * force_manual is a hard lock per L5a #015 and renders a lock icon.
 * Wireframe mode only applies to the design stage.
 *
 * @module features/project/settings/sections/enginePins/StageTable
 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, ShieldAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { updateStageSettings, type BuildEngine, type EngineModel, type EngineModelsMap } from '@/services/ProjectService'
import { listAuthorityRules } from '@/services/DexAuthorityService'
import type { StageSetting, StageSettingsMap } from '@/types/project'
import { renderModelOptions, getModelsForEngine, resolveAutoHint } from '@/utils/modelOptions'
import { stageApprovalOverriddenByAuthority } from '../../authorityConstraints'
import { SETTABLE_STAGES, ENGINE_OPTIONS, type ApprovalMode, type WireframeMode } from './constants'

interface Props {
  projectId: string
  projectEngine: BuildEngine
  settings: StageSettingsMap
  gatewayModels: EngineModel[]
  engineModelsMap: EngineModelsMap
}

const APPROVAL_OPTIONS: { value: ApprovalMode; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'auto', label: 'Auto' },
  { value: 'force_manual', label: 'Force manual' },
]

const WIREFRAME_OPTIONS: { value: WireframeMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'manual', label: 'Manual' },
  { value: 'auto', label: 'Auto' },
]

export function StageTable({ projectId, projectEngine, settings, gatewayModels, engineModelsMap }: Props) {
  const queryClient = useQueryClient()
  const [localSettings, setLocalSettings] = useState<StageSettingsMap>(settings)
  useEffect(() => { setLocalSettings(settings) }, [settings])

  const rulesQuery = useQuery({
    queryKey: ['authority-rules-all'],
    queryFn: () => listAuthorityRules(),
    staleTime: 10_000,
  })

  // Override constraint — when `approve_deliverable_when_stage_manual=auto`
  // is granted, per-stage 'manual' selections are moot; disable the select
  // and surface the override reason.
  const approvalOverride = stageApprovalOverriddenByAuthority(
    rulesQuery.data?.rules ?? [],
    projectId,
  )

  const mutation = useMutation({
    mutationFn: (next: StageSettingsMap) => updateStageSettings(projectId, next),
    onSuccess: (fresh) => {
      setLocalSettings(fresh)
      queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })
    },
  })

  const writeStage = (stage: string, patch: Partial<StageSetting>) => {
    const current = localSettings[stage] ?? {} as StageSetting
    const next: StageSettingsMap = { ...localSettings, [stage]: { ...current, ...patch } }
    setLocalSettings(next)
    mutation.mutate({ [stage]: next[stage] } as StageSettingsMap)
  }

  return (
    <div className="space-y-1">
      {approvalOverride && (
        <div
          className="rounded-md border border-accent-purple/30 bg-accent-purple/5 px-3 py-2 flex items-start gap-2 text-[10px] text-accent-purple leading-relaxed"
          title={approvalOverride.reason}
        >
          <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5" />
          <span>
            <strong>Authority override in effect.</strong> {approvalOverride.reason}{' '}
            <code>force_manual</code> still works as an escape hatch and is not disabled by the grant.
          </span>
        </div>
      )}
      <div className="hidden md:grid grid-cols-[80px_140px_1fr_130px_130px_90px] gap-3 px-2 text-[10px] uppercase tracking-wider text-text-tertiary font-medium">
        <div>Stage</div>
        <div>Engine</div>
        <div>Model</div>
        <div>Approval</div>
        <div>Wireframe</div>
        <div>Min tier</div>
      </div>
      {SETTABLE_STAGES.map(stage => {
        const setting = (localSettings[stage.key] ?? {}) as StageSetting
        const stageEngine = (setting.engine_override as BuildEngine | null) || null
        const stageModels = getModelsForEngine(stageEngine, projectEngine, gatewayModels, engineModelsMap)
        const modelValue = stageEngine ? (setting.model_engine_override || '') : (setting.model_override || '')
        const autoHint = resolveAutoHint(stageEngine || projectEngine, stage.key)
        const approval = (setting.approval_mode || 'manual') as ApprovalMode
        const isForceManual = approval === 'force_manual'
        const wireframe = (setting.wireframe_mode || 'manual') as WireframeMode
        const minTier = setting.min_tier_override ?? ''

        return (
          <div
            key={stage.key}
            className={cn(
              'rounded-lg border p-2.5 transition-all',
              stageEngine || modelValue || setting.min_tier_override
                ? 'border-accent-purple/30 bg-accent-purple/5'
                : 'border-border/50',
            )}
          >
            <div className="md:hidden flex items-center gap-1.5 mb-2">
              <span className="text-base leading-none">{stage.emoji}</span>
              <span className="text-sm font-medium text-text-primary">{stage.label}</span>
              {isForceManual && <Lock className="w-3 h-3 text-accent-amber" aria-label="force_manual — authority cannot override" />}
              {autoHint && <span className="text-[9px] text-text-quaternary ml-auto">{autoHint}</span>}
            </div>
            <div className="md:grid md:grid-cols-[90px_160px_1fr_150px_150px_90px] md:gap-3 md:items-center grid grid-cols-2 gap-2">
              <div className="hidden md:flex items-center gap-1.5">
                <span className="text-base leading-none">{stage.emoji}</span>
                <span className="text-sm font-medium text-text-primary">{stage.label}</span>
                {isForceManual && <Lock className="w-3 h-3 text-accent-amber" aria-label="force_manual lock" />}
              </div>

              {/* Engine */}
              <select
                value={stageEngine || ''}
                onChange={e => writeStage(stage.key, { engine_override: e.target.value || null, model_engine_override: null })}
                className="min-h-[36px] text-[11px] bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
              >
                <option value="">Default{autoHint ? ` (${autoHint})` : ''}</option>
                {ENGINE_OPTIONS.map(e => <option key={e.value} value={e.value}>{e.icon} {e.label}</option>)}
              </select>

              {/* Model */}
              <select
                value={modelValue}
                onChange={e => {
                  const model = e.target.value || null
                  if (stageEngine) writeStage(stage.key, { model_engine_override: model })
                  else writeStage(stage.key, { model_override: model })
                }}
                className="min-h-[36px] text-[11px] bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
              >
                <option value="">
                  {stageEngine === 'claude-code' ? 'Subscription default'
                    : stageEngine === 'cursor' ? 'Engine default'
                    : 'Department default'}
                </option>
                {renderModelOptions(stageModels)}
              </select>

              {/* Approval — disabled when an authority override is in effect
                  UNLESS the row is force_manual (CEO can still lift it). */}
              <select
                value={approval}
                onChange={e => writeStage(stage.key, { approval_mode: e.target.value as ApprovalMode })}
                disabled={!!approvalOverride && !isForceManual}
                title={approvalOverride && !isForceManual ? approvalOverride.reason : undefined}
                className={cn(
                  'min-h-[36px] text-[11px] bg-bg-primary border rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-accent-cyan/30 disabled:opacity-60 disabled:cursor-not-allowed',
                  isForceManual ? 'border-accent-amber/40 text-accent-amber' : 'border-border text-text-tertiary',
                )}
              >
                {APPROVAL_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>

              {/* Wireframe (design stage only) */}
              {stage.key === 'design' ? (
                <select
                  value={wireframe}
                  onChange={e => writeStage(stage.key, { wireframe_mode: e.target.value as WireframeMode })}
                  className="min-h-[36px] text-[11px] bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
                >
                  {WIREFRAME_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <div className="text-[10px] text-text-quaternary text-center">—</div>
              )}

              {/* Min tier */}
              <input
                type="number"
                min={1}
                max={5}
                placeholder="—"
                value={minTier}
                onChange={e => {
                  const raw = e.target.value.trim()
                  if (raw === '') return writeStage(stage.key, { min_tier_override: null })
                  const parsed = parseInt(raw, 10)
                  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 5) {
                    writeStage(stage.key, { min_tier_override: parsed })
                  }
                }}
                className="min-h-[36px] text-[11px] bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary text-center focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
