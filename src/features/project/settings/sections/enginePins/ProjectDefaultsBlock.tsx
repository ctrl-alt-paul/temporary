/**
 * Project-default engine + model for the Engine pins pill.
 * @module features/project/settings/sections/enginePins/ProjectDefaultsBlock
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { setBuildEngine, type BuildEngine, type EngineModelsMap } from '@/services/ProjectService'
import type { EngineModel } from '@/services/ProjectService'
import { renderModelOptions, getModelsForEngine } from '@/utils/modelOptions'
import { ENGINE_OPTIONS } from './constants'

interface Props {
  projectId: string
  engine: BuildEngine
  defaultModel: string | null
  gatewayModels: EngineModel[]
  engineModelsMap: EngineModelsMap
  onChanged: () => void
}

export function ProjectDefaultsBlock({
  projectId, engine, defaultModel, gatewayModels, engineModelsMap, onChanged,
}: Props) {
  const queryClient = useQueryClient()

  const engineMutation = useMutation({
    mutationFn: (nextEngine: BuildEngine) => setBuildEngine(projectId, { engine: nextEngine, default_model: null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['build-engine', projectId] })
      queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })
      onChanged()
    },
  })
  const modelMutation = useMutation({
    mutationFn: (model: string | null) => setBuildEngine(projectId, { default_model: model }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['build-engine', projectId] })
      onChanged()
    },
  })

  const engineOption = ENGINE_OPTIONS.find(e => e.value === engine) || ENGINE_OPTIONS[0]

  return (
    <div className="rounded-lg border border-accent-yellow/20 bg-accent-yellow/5 p-3 space-y-2">
      <div className="flex items-center gap-1.5">
        <Zap className="w-3.5 h-3.5 text-accent-yellow" />
        <span className="text-xs font-semibold text-text-primary">Project default engine</span>
      </div>
      <div className="grid grid-cols-2 sm:flex gap-1.5">
        {ENGINE_OPTIONS.map(opt => (
          <button
            key={opt.value}
            type="button"
            onClick={() => engineMutation.mutate(opt.value)}
            disabled={engineMutation.isPending}
            className={cn(
              'px-2.5 py-1.5 rounded-md text-xs font-medium border transition-all text-center',
              engine === opt.value
                ? 'border-accent-yellow/50 bg-accent-yellow/15 text-accent-yellow'
                : 'border-border bg-bg-tertiary text-text-secondary hover:text-text-primary hover:border-border/80',
            )}
          >
            {opt.icon} {opt.label}
          </button>
        ))}
      </div>
      <p className="text-[10px] text-text-tertiary leading-relaxed">{engineOption.desc}</p>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-1">
        <span className="text-[10px] text-text-tertiary shrink-0">Default model:</span>
        <select
          value={defaultModel || ''}
          onChange={e => modelMutation.mutate(e.target.value || null)}
          disabled={modelMutation.isPending}
          className="flex-1 min-h-[36px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
        >
          <option value="">
            {engine === 'claude-code' ? 'Subscription default'
              : engine === 'cursor' ? 'Engine default'
              : 'Gateway default'}
          </option>
          {renderModelOptions(getModelsForEngine(null, engine, gatewayModels, engineModelsMap))}
        </select>
      </div>
    </div>
  )
}
