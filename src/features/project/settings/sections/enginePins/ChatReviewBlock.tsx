/**
 * Chat + Review session engine/model selectors for the Engine pins pill.
 * Same four endpoints as StageSettingsDialog — kept accessible in Phase 2
 * per the parity checklist (05-migration.md:67).
 * @module features/project/settings/sections/enginePins/ChatReviewBlock
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquare, ClipboardCheck } from 'lucide-react'
import type { BuildEngine, EngineModel, EngineModelsMap } from '@/services/ProjectService'
import { fetchJson } from '@/services/apiClient'
import { renderModelOptions, getModelsForEngine } from '@/utils/modelOptions'

interface Props {
  projectId: string
  gatewayModels: EngineModel[]
  engineModelsMap: EngineModelsMap
}

const CLI_ENGINES = ['claude-code', 'codex', 'cursor'] as const

export function ChatReviewBlock({ projectId, gatewayModels, engineModelsMap }: Props) {
  return (
    <div className="grid grid-cols-1 gap-3">
      <SessionRow
        kind="chat"
        projectId={projectId}
        icon={<MessageSquare className="w-3.5 h-3.5 text-accent-cyan" />}
        accent="cyan"
        label="Project Chat"
        description="Engine + model for Project Chat sessions. CLI engines have full file access."
        gatewayModels={gatewayModels}
        engineModelsMap={engineModelsMap}
      />
      <SessionRow
        kind="review"
        projectId={projectId}
        icon={<ClipboardCheck className="w-3.5 h-3.5 text-accent-amber" />}
        accent="amber"
        label="Project Review"
        description="Engine + model for Project Review and Task Review chat sessions."
        gatewayModels={gatewayModels}
        engineModelsMap={engineModelsMap}
      />
    </div>
  )
}

function SessionRow({ kind, projectId, icon, accent, label, description, gatewayModels, engineModelsMap }: {
  kind: 'chat' | 'review'
  projectId: string
  icon: React.ReactNode
  accent: 'cyan' | 'amber'
  label: string
  description: string
  gatewayModels: EngineModel[]
  engineModelsMap: EngineModelsMap
}) {
  const queryClient = useQueryClient()
  const engineKey = `${kind}-engine`
  const modelKey = `${kind}-model`

  const engineQuery = useQuery({
    queryKey: [engineKey, projectId],
    queryFn: async () => {
      const data = await fetchJson<Record<string, string>>(`/project-chat/${projectId}/${engineKey}`)
      return data[`${kind}_engine`] as string
    },
    staleTime: 10_000,
  })
  const modelQuery = useQuery({
    queryKey: [modelKey, projectId],
    queryFn: async () => {
      const data = await fetchJson<Record<string, string | null>>(`/project-chat/${projectId}/${modelKey}`)
      return (data[`${kind}_model`] ?? null) as string | null
    },
    staleTime: 10_000,
  })

  const engineMutation = useMutation({
    mutationFn: async (engine: string) => {
      await fetchJson(`/project-chat/${projectId}/${engineKey}`, {
        method: 'PUT',
        body: JSON.stringify({ [`${kind}_engine`]: engine }),
      })
      return engine
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [engineKey, projectId] })
      queryClient.invalidateQueries({ queryKey: [modelKey, projectId] })
    },
  })

  const modelMutation = useMutation({
    mutationFn: async (model: string | null) => {
      await fetchJson(`/project-chat/${projectId}/${modelKey}`, {
        method: 'PUT',
        body: JSON.stringify({ [`${kind}_model`]: model }),
      })
      return model
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [modelKey, projectId] }) },
  })

  const currentEngine = (engineQuery.data ?? 'claude-code') as string
  const currentModel = modelQuery.data ?? null
  const borderClass = accent === 'cyan' ? 'border-accent-cyan/20 bg-accent-cyan/5' : 'border-accent-amber/20 bg-accent-amber/5'
  const focusClass = accent === 'cyan' ? 'focus:ring-accent-cyan/30' : 'focus:ring-accent-amber/30'

  return (
    <div className={`rounded-lg border p-3 space-y-2 ${borderClass}`}>
      <div className="flex items-center gap-1.5">
        {icon}
        <span className="text-xs font-semibold text-text-primary">{label}</span>
      </div>
      <p className="text-[10px] text-text-tertiary leading-relaxed">{description}</p>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <span className="text-[10px] text-text-tertiary shrink-0">Engine:</span>
        <select
          value={currentEngine}
          onChange={e => {
            engineMutation.mutate(e.target.value)
            modelMutation.mutate(null)
          }}
          className={`flex-1 min-h-[36px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary focus:outline-none focus:ring-1 ${focusClass}`}
        >
          {CLI_ENGINES.map(e => (
            <option key={e} value={e}>
              {e === 'claude-code' ? 'Claude Code' : e === 'codex' ? 'Codex CLI' : 'Cursor CLI'}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <span className="text-[10px] text-text-tertiary shrink-0">Model:</span>
        <select
          value={currentModel || ''}
          onChange={e => modelMutation.mutate(e.target.value || null)}
          className={`flex-1 min-h-[36px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary focus:outline-none focus:ring-1 ${focusClass}`}
        >
          <option value="">Engine default</option>
          {renderModelOptions(getModelsForEngine(currentEngine as BuildEngine, currentEngine as BuildEngine, gatewayModels, engineModelsMap))}
        </select>
      </div>
    </div>
  )
}
