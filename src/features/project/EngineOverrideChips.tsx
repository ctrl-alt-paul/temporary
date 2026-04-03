/**
 * EngineOverrideChips — per-task engine and model override selector.
 * @module components/project/EngineOverrideChips
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { updateTask, getEngineModels } from '@/services/ProjectService'
import { renderEngineModelOptions } from './TaskExpandedDetails'

/**
 * Renders engine/model override chip selectors for queued engineering build tasks.
 * Shows a model picker when the selected engine supports multiple models.
 */
export function EngineOverrideChips({ taskId, projectId, currentEngine, currentModel }: {
  taskId: string; projectId: string; currentEngine: string | null; currentModel: string | null;
}) {
  const queryClient = useQueryClient()

  const engineModelsQuery = useQuery({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })

  const updateMut = useMutation({
    mutationFn: (updates: Record<string, unknown>) => updateTask(taskId, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    },
  })

  const engines = engineModelsQuery.data || {}
  const selectedEngine = currentEngine || ''

  const engineModels = selectedEngine ? (engines[selectedEngine] || []) : []
  const showModelPicker = selectedEngine && selectedEngine !== 'openclaw' && engineModels.length > 0

  const modelDefaultLabel = selectedEngine === 'claude-code'
    ? '(subscription default)'
    : selectedEngine === 'cursor'
    ? '(engine default)'
    : '(project default)'

  return (
    <div className="flex flex-wrap items-center gap-2 py-1">
      <span className="text-[10px] text-text-tertiary font-medium">Engine:</span>
      <select
        value={selectedEngine}
        onChange={(e) => {
          const val = e.target.value || null
          updateMut.mutate({ engine_override: val, model_override: null })
        }}
        className={cn(
          'text-[10px] rounded-md px-1.5 py-0.5 border transition-all cursor-pointer',
          'focus:outline-none focus:ring-1 focus:ring-accent-yellow/30',
          selectedEngine
            ? 'bg-accent-yellow/10 border-accent-yellow/30 text-accent-yellow font-medium'
            : 'bg-bg-tertiary border-border text-text-tertiary'
        )}
      >
        <option value="">(project default)</option>
        <option value="openclaw">🤖 OpenClaw</option>
        <option value="claude-code">⚡ Claude Code</option>
        <option value="cursor">⚡ Cursor</option>
      </select>

      {showModelPicker && (
        <>
          <span className="text-[10px] text-text-tertiary font-medium">Model:</span>
          <select
            value={currentModel || ''}
            onChange={(e) => updateMut.mutate({ model_override: e.target.value || null })}
            className={cn(
              'text-[10px] rounded-md px-1.5 py-0.5 border transition-all cursor-pointer',
              'focus:outline-none focus:ring-1 focus:ring-accent-purple/30',
              currentModel
                ? 'bg-accent-purple/10 border-accent-purple/30 text-accent-purple font-medium'
                : 'bg-bg-tertiary border-border text-text-tertiary'
            )}
          >
            <option value="">{modelDefaultLabel}</option>
            {renderEngineModelOptions(engineModels)}
          </select>
        </>
      )}

      {updateMut.isPending && <Loader2 className="w-3 h-3 text-text-tertiary animate-spin" />}
    </div>
  )
}
