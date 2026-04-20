/**
 * Agents settings tab — Dex HQ chat engine/model, sub-agent tier ladders,
 * concurrency caps, and task-type max-tier configurations.
 * Spec: docs/dex/01-agents-and-tiers.md, docs/dex/10c-settings-page.md
 * @module features/dex/settings/AgentsTab
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { ToggleSwitch } from '@/components/ui'
import { cn } from '@/lib/utils'
import { listAgents, updateAgent } from '@/services/DexHqService'
import { getEngineModels } from '@/services/ProjectService'
import { listModels } from '@/services/ModelService'
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'
import type { AgentConfig, AgentTierEntry } from '@/types/dex'
import type { EngineModelsMap } from '@/types/project'

interface Props {
  settings: DexSettingsState
}

const ENGINES = ['openclaw', 'claude-code', 'codex', 'cursor'] as const

// Roster per docs/dex/phase-e/01-authority-model.md §1 + slice-02 §6 —
// every non-Nova label was wrong (Knox/Stride/Rift/Echo were fully swapped,
// Stitch was mislabelled as QA). Correcting so the Settings UI matches the
// resolver's DEPARTMENT_ROLE_MAP and the spec roster.
const AGENT_LABELS: Record<string, { name: string; role: string }> = {
  dex: { name: 'Dex', role: 'Orchestrator / Chief of Staff' },
  knox: { name: 'Knox', role: 'Architect — scaffolding, structural work' },
  nova: { name: 'Nova', role: 'Design — visual system, wireframes' },
  stitch: { name: 'Stitch', role: 'Wireframe / quick UI' },
  stride: { name: 'Stride', role: 'Engineering — build + integration' },
  rift: { name: 'Rift', role: 'QA / test' },
  echo: { name: 'Echo', role: 'Publish / ops / deploy' },
}

export function AgentsTab({ settings }: Props) {
  const queryClient = useQueryClient()

  const { data: agentsData } = useQuery({
    queryKey: ['dex-agents'],
    queryFn: listAgents,
  })
  const agents = agentsData?.agents ?? []

  const { data: engineModels } = useQuery<EngineModelsMap>({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })

  const { data: gatewayModels } = useQuery({
    queryKey: ['gateway-models'],
    queryFn: async () => { const { models } = await listModels(); return models },
    staleTime: 60_000,
  })

  /** Get model options for an engine. */
  const getModels = (engine: string) => {
    if (engine === 'openclaw') {
      return (gatewayModels ?? []).map(m => ({ id: m.id, label: m.name || m.id }))
    }
    return (engineModels?.[engine] ?? []).map(m => ({ id: m.id, label: m.label || m.id }))
  }

  const dexEngine = settings.get('dex_chat_engine', 'openclaw') as string
  const dexModel = settings.get<string | null>('dex_chat_model', null)

  return (
    <div className="space-y-6">
      {/* Dex HQ Chat section */}
      <SettingSection title="Dex HQ Chat">
        <SettingRow
          label="Chat engine"
          description="The engine Dex uses for HQ conversations. OC Gateway provides WebSocket chat. CLI engines (Claude Code, Codex, Cursor) provide repo-aware sessions at session-based pricing."
        >
          <select
            value={dexEngine}
            onChange={e => settings.set('dex_chat_engine', e.target.value)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            {ENGINES.map(e => <option key={e} value={e}>{e === 'openclaw' ? 'OC Gateway' : e}</option>)}
          </select>
        </SettingRow>

        <SettingRow
          label="Chat model"
          description="Default model for Dex HQ chat. Can be overridden per-session via the header dropdown. Leave blank for the engine's default."
        >
          <select
            value={dexModel ?? ''}
            onChange={e => settings.set('dex_chat_model', e.target.value || null)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          >
            <option value="">Default model</option>
            {getModels(dexEngine).map(m => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </SettingRow>

        {dexEngine !== 'openclaw' && (
          <SettingRow
            label="Global CLI project path"
            description="Working directory used when the Global session is on a CLI engine. Defaults to the Project Studio codebase. Set to a different path to inspect other repos."
          >
            <input
              type="text"
              value={settings.get('dex_global_project_path', '') as string ?? ''}
              onChange={e => settings.set('dex_global_project_path', e.target.value || null)}
              placeholder="~/.openclaw/workspace/projects/mission-control"
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary"
            />
          </SettingRow>
        )}
      </SettingSection>

      {/* Sub-agent cards */}
      <SettingSection title="Sub-agents">
        {agents.map(agent => (
          <AgentCard
            key={agent.agent_key}
            agent={agent}
            getModels={getModels}
            onUpdate={async (patch) => {
              try {
                await updateAgent(agent.agent_key, patch)
                queryClient.invalidateQueries({ queryKey: ['dex-agents'] })
              } catch (err) {
                console.error('[AgentsTab] Update failed:', err)
              }
            }}
          />
        ))}
      </SettingSection>
    </div>
  )
}

/** Expandable card for a single sub-agent. */
function AgentCard({ agent, getModels, onUpdate }: {
  agent: AgentConfig
  getModels: (engine: string) => { id: string; label: string }[]
  onUpdate: (patch: Partial<AgentConfig>) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const info = AGENT_LABELS[agent.agent_key] ?? { name: agent.agent_key, role: 'Unknown' }

  const handleTierChange = (tierIndex: number, field: keyof AgentTierEntry, value: string | number | null) => {
    const newTiers = [...agent.tiers]
    newTiers[tierIndex] = { ...newTiers[tierIndex], [field]: value }
    onUpdate({ tiers: newTiers })
  }

  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-2 text-left flex-1 min-w-0"
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5 text-text-tertiary shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-text-tertiary shrink-0" />}
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary">{info.name}</p>
            <p className="text-[10px] text-text-tertiary">{info.role}</p>
          </div>
        </button>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[10px] text-text-tertiary">max {agent.max_parallel_sessions} parallel</span>
          <ToggleSwitch
            enabled={agent.enabled}
            onToggle={() => onUpdate({ enabled: !agent.enabled })}
            label={`Enable ${info.name}`}
          />
        </div>
      </div>

      {expanded && (
        <div className="mt-3 ml-5.5 space-y-4">
          {/* Concurrency */}
          <div className="flex items-center gap-3">
            <label className="text-xs text-text-tertiary w-36">Max parallel sessions</label>
            <input
              type="number"
              min={1}
              max={10}
              value={agent.max_parallel_sessions}
              onChange={e => onUpdate({ max_parallel_sessions: Number(e.target.value) })}
              className="w-20 min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-sm text-text-primary"
            />
          </div>

          {/* Tier ladder */}
          <div>
            <p className="text-xs text-text-tertiary mb-2">Tier ladder — T1 is highest quality, T3 is cheapest</p>
            <div className="space-y-2">
              {agent.tiers.map((tier, i) => (
                <div key={tier.tier} className="flex items-center gap-2">
                  <span className={cn(
                    'text-[10px] font-bold w-6 text-center',
                    tier.tier === 1 ? 'text-accent-cyan' : tier.tier === 2 ? 'text-accent-amber' : 'text-text-tertiary'
                  )}>
                    T{tier.tier}
                  </span>
                  <select
                    value={tier.engine}
                    onChange={e => handleTierChange(i, 'engine', e.target.value)}
                    className="flex-1 min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary"
                  >
                    {ENGINES.map(e => <option key={e} value={e}>{e === 'openclaw' ? 'OC Gateway' : e}</option>)}
                  </select>
                  <select
                    value={tier.model ?? ''}
                    onChange={e => handleTierChange(i, 'model', e.target.value || null)}
                    className="flex-1 min-h-[32px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary"
                  >
                    <option value="">Default</option>
                    {getModels(tier.engine).map(m => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Task-type caps */}
          {Object.keys(agent.task_type_caps).length > 0 && (
            <div>
              <p className="text-xs text-text-tertiary mb-2">Task-type max tier caps</p>
              <div className="space-y-1.5">
                {Object.entries(agent.task_type_caps).map(([taskType, maxTier]) => (
                  <div key={taskType} className="flex items-center gap-2">
                    <span className="text-xs text-text-secondary w-32 truncate">{taskType}</span>
                    <select
                      value={maxTier}
                      onChange={e => {
                        const caps = { ...agent.task_type_caps, [taskType]: Number(e.target.value) }
                        onUpdate({ task_type_caps: caps })
                      }}
                      className="w-16 min-h-[28px] bg-bg-tertiary border border-border rounded-md px-2 py-0.5 text-xs text-text-primary"
                    >
                      <option value={1}>T1</option>
                      <option value={2}>T2</option>
                      <option value={3}>T3</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
