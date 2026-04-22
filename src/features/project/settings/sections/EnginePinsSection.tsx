/**
 * Engine pins pill — project default engine + model, chat/review session
 * engine+model, and per-stage overrides (engine, model, approval mode,
 * wireframe mode, min tier). Deliberately excluded from preset bundles
 * per CEO decision (engine choice is orthogonal to workflow mode).
 *
 * Root composes three sub-blocks living under sections/enginePins/ to
 * stay under the 400-line target.
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §2.
 * @module features/project/settings/sections/EnginePinsSection
 */
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { getBuildEngine, getStageSettings, getEngineModels } from '@/services/ProjectService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { ProjectDefaultsBlock } from './enginePins/ProjectDefaultsBlock'
import { ChatReviewBlock } from './enginePins/ChatReviewBlock'
import { StageTable } from './enginePins/StageTable'

interface Props {
  projectId: string
}

export function EnginePinsSection({ projectId }: Props) {
  const { isConnected } = useGatewayStatus()

  const engineQuery = useQuery({
    queryKey: ['build-engine', projectId],
    queryFn: () => getBuildEngine(projectId),
    staleTime: 10_000,
  })
  const stageSettingsQuery = useQuery({
    queryKey: ['stage-settings', projectId],
    queryFn: () => getStageSettings(projectId),
    staleTime: 5_000,
  })
  const gatewayModelsQuery = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    enabled: isConnected,
    staleTime: 60_000,
  })
  const engineModelsQuery = useQuery({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })

  if (engineQuery.isLoading || stageSettingsQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading…</span>
      </div>
    )
  }

  const engine = engineQuery.data?.engine ?? 'openclaw'
  const defaultModel = engineQuery.data?.default_model ?? null
  const gatewayModels = (gatewayModelsQuery.data?.models ?? []).map(m => ({ id: m.id, label: m.name ?? m.id }))
  const engineModelsMap = engineModelsQuery.data ?? {}
  const settings = stageSettingsQuery.data ?? {}

  return (
    <div className="space-y-4">
      <ProjectDefaultsBlock
        projectId={projectId}
        engine={engine}
        defaultModel={defaultModel}
        gatewayModels={gatewayModels}
        engineModelsMap={engineModelsMap}
        onChanged={() => engineQuery.refetch()}
      />

      <ChatReviewBlock
        projectId={projectId}
        gatewayModels={gatewayModels}
        engineModelsMap={engineModelsMap}
      />

      <div className="rounded-lg border border-border p-3 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-text-primary">Per-stage overrides</p>
          <p className="text-[10px] text-text-tertiary">Task override → Stage override → Project default</p>
        </div>
        <StageTable
          projectId={projectId}
          projectEngine={engine}
          settings={settings}
          gatewayModels={gatewayModels}
          engineModelsMap={engineModelsMap}
        />
      </div>

      <div className="rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2 text-[10px] text-text-tertiary leading-relaxed">
        <strong className="text-text-secondary">Engine pins are not touched by presets.</strong>{' '}
        Clicking Production / Smoke / Background / Off-hours (P2b) will not change any field on this pill
        — engine choice is an orthogonal per-project decision.
      </div>
    </div>
  )
}
